import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { decryptSecret } from "@/lib/crypto";
import {
  syncLiveGa4ForSite,
  syncLiveGscForSite,
} from "@/lib/connectors/google";
import {
  syncLiveBingForSite,
  verifyBingApiKeyAndListSites,
} from "@/lib/connectors/bing";
import { detectAndAlertSiloIntentShifts } from "@/lib/semantic/intent-shift-detector";
import { getMultiHorizonAnomalyRadar } from "@/lib/semantic/multi-horizon-radar";
import { detectAndPersistSiteOpportunities } from "@/lib/semantic/opportunity-engine";

const FRESHNESS_MS = 4 * 60 * 60 * 1000; // 4 hours

/**
 * Silent, non-blocking background auto-sync endpoint.
 * Called automatically when a user opens a project — never requires an extra Sync button!
 * - Returns instantly (~10ms) if GSC, GA4, and Bing are already fresh (<4h old and non-empty).
 * - Otherwise syncs only the missing/stale sources in parallel using fast batched writes.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      siteId?: string;
      force?: boolean;
    };
    const siteId = body.siteId ?? "";
    if (!siteId) {
      return NextResponse.json({ error: "siteId is required" }, { status: 400 });
    }

    const user = await getCurrentUser();
    await assertSiteAccess(user, siteId, "view_analytics");

    const site = await prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      select: {
        id: true,
        hostname: true,
        gscProperty: true,
        ga4Property: true,
        bingProperty: true,
        lastSyncAt: true,
      },
    });

    const [gscCount, ga4Count, bingCount] = await Promise.all([
      prisma.gscDailyTotal.count({ where: { siteId } }),
      prisma.ga4DailyFact.count({ where: { siteId } }),
      prisma.bingDailyFact.count({ where: { siteId } }),
    ]);

    const isStale =
      Boolean(body.force) ||
      !site.lastSyncAt ||
      Date.now() - site.lastSyncAt.getTime() > FRESHNESS_MS;

    const needsGsc = Boolean(site.gscProperty) && (gscCount === 0 || isStale);
    const needsGa4 = Boolean(site.ga4Property) && (ga4Count === 0 || isStale);
    const needsBing = bingCount === 0 || isStale;

    if (!needsGsc && !needsGa4 && !needsBing) {
      return NextResponse.json({ synced: false, fresh: true });
    }

    const [googleConn, bingConn] = await Promise.all([
      needsGsc || needsGa4
        ? prisma.sourceConnection.findFirst({
            where: { orgId: user.orgId, provider: "GOOGLE", status: "CONNECTED" },
            orderBy: { updatedAt: "desc" },
          })
        : Promise.resolve(null),
      needsBing
        ? prisma.sourceConnection.findFirst({
            where: { orgId: user.orgId, provider: "BING", status: "CONNECTED" },
            orderBy: { updatedAt: "desc" },
          })
        : Promise.resolve(null),
    ]);

    const tasks: Array<Promise<{ source: string; ok: boolean }>> = [];

    if (needsGsc && googleConn && site.gscProperty) {
      tasks.push(
        syncLiveGscForSite({
          orgId: user.orgId,
          siteId: site.id,
          connectionId: googleConn.id,
          gscProperty: site.gscProperty,
          days: gscCount === 0 ? 90 : 28,
        })
          .then(() => ({ source: "gsc", ok: true }))
          .catch(() => ({ source: "gsc", ok: false }))
      );
    }

    if (needsGa4 && googleConn && site.ga4Property) {
      tasks.push(
        syncLiveGa4ForSite({
          siteId: site.id,
          connectionId: googleConn.id,
          ga4Property: site.ga4Property,
          days: ga4Count === 0 ? 60 : 28,
        })
          .then(() => ({ source: "ga4", ok: true }))
          .catch(() => ({ source: "ga4", ok: false }))
      );
    }

    if (needsBing) {
      let storedApiKey: string | null = null;
      if (bingConn?.encryptedCredentials) {
        try {
          const parsed = JSON.parse(decryptSecret(bingConn.encryptedCredentials)) as {
            apiKey?: string;
          };
          storedApiKey = parsed.apiKey ?? null;
        } catch {
          storedApiKey = null;
        }
      }
      const apiKey = storedApiKey || process.env.BING_API_KEY || null;

      if (apiKey) {
        tasks.push(
          (async () => {
            const cleanHost = site.hostname.replace(/^www\./, "").toLowerCase();
            let targetUrl = `https://${site.hostname}/`;
            try {
              const { sites } = await verifyBingApiKeyAndListSites(apiKey);
              const matched = sites.find((s) => {
                try {
                  return new URL(s.url).hostname.replace(/^www\./, "").toLowerCase() === cleanHost;
                } catch {
                  return false;
                }
              });
              if (matched) {
                targetUrl = matched.url;
                if (site.bingProperty !== matched.url) {
                  await prisma.site.update({
                    where: { id: site.id },
                    data: { bingProperty: matched.url },
                  });
                }
              }
            } catch {
              // fallback to https://hostname/
            }
            const res = await syncLiveBingForSite({
              siteId: site.id,
              apiKey,
              bingSiteUrl: targetUrl,
            });
            return { source: "bing", ok: res.upsertedDays > 0 };
          })().catch(() => ({ source: "bing", ok: false }))
        );
      }
    }

    if (tasks.length === 0) {
      return NextResponse.json({ synced: false, fresh: true });
    }

    const results = await Promise.all(tasks);
    const refreshed = results.some((r) => r.ok);

    if (refreshed) {
      await prisma.site.update({
        where: { id: site.id },
        data: { lastSyncAt: new Date(), syncStatus: "HEALTHY" },
      });
    }

    // Run built-in multi-horizon (7d/28d/90d) anomaly, intent-shift, and opportunity detection
    // silently under the hood so native Insights cards & Alerts cards stay continuously up to date!
    const [intentShifts] = await Promise.all([
      detectAndAlertSiloIntentShifts(user, site.id).catch(() => []),
      getMultiHorizonAnomalyRadar(user, site.id).catch(() => null),
      detectAndPersistSiteOpportunities(user, site.id, 28).catch(() => null),
    ]);

    return NextResponse.json({
      synced: refreshed || intentShifts.some((s) => s.alertCreated),
      fresh: !refreshed,
      results,
      intentShiftsDetected: intentShifts.length,
    });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ synced: false }, { status: 200 });
  }
}
