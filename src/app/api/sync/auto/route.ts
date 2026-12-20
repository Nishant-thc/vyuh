import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { syncLiveGa4ForSite, syncLiveGscForSite } from "@/lib/connectors/google";
import { syncLiveBingForSite } from "@/lib/connectors/bing";
import { syncLiveCloudflareZoneAnalytics } from "@/lib/connectors/cloudflare";
import {
  resolveCloudflareTokenForSite,
  withBingFailover,
  withGoogleFailover,
} from "@/lib/connectors/credential-resolver";
import { detectAndAlertSiloIntentShifts } from "@/lib/semantic/intent-shift-detector";
import { getMultiHorizonAnomalyRadar } from "@/lib/semantic/multi-horizon-radar";
import { detectAndPersistSiteOpportunities } from "@/lib/semantic/opportunity-engine";

const FRESHNESS_MS = 4 * 60 * 60 * 1000; // 4 hours
const inFlightSiteSyncs = new Map<string, Promise<NextResponse>>();

/**
 * Non-blocking background auto-sync endpoint with per-site single-flight lock,
 * property-aware multi-account failover, and truthful syncStatus/syncError reporting.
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

    const existingFlight = inFlightSiteSyncs.get(siteId);
    if (existingFlight && !body.force) {
      return existingFlight;
    }

    const run = (async () => {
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

      const [gscCount, ga4Count, bingCount, cfCount] = await Promise.all([
        prisma.gscDailyTotal.count({ where: { siteId } }),
        prisma.ga4DailyFact.count({ where: { siteId } }),
        prisma.bingDailyFact.count({ where: { siteId } }),
        prisma.cloudflareEdgeDailyFact.count({ where: { siteId } }),
      ]);

      const isStale =
        Boolean(body.force) ||
        !site.lastSyncAt ||
        Date.now() - site.lastSyncAt.getTime() > FRESHNESS_MS;

      const needsGsc = Boolean(site.gscProperty) && (gscCount === 0 || isStale);
      const needsGa4 = Boolean(site.ga4Property) && (ga4Count === 0 || isStale);
      const needsBing = Boolean(site.bingProperty) && (bingCount === 0 || isStale);
      const needsCf = cfCount === 0 || isStale;

      if (!needsGsc && !needsGa4 && !needsBing && !needsCf) {
        return NextResponse.json({ synced: false, fresh: true });
      }

      const tasks: Array<Promise<{ source: string; ok: boolean; error?: string }>> = [];

      if (needsGsc && site.gscProperty) {
        tasks.push(
          withGoogleFailover(user.orgId, { gscProperty: site.gscProperty }, async ({ connectionId }) => {
            await syncLiveGscForSite({
              orgId: user.orgId,
              siteId: site.id,
              connectionId,
              gscProperty: site.gscProperty,
              days: gscCount === 0 ? 90 : 28,
            });
          })
            .then(() => ({ source: "gsc", ok: true }))
            .catch((err) => ({
              source: "gsc",
              ok: false,
              error: err instanceof Error ? err.message : "GSC sync failed",
            }))
        );
      }

      if (needsGa4 && site.ga4Property) {
        tasks.push(
          withGoogleFailover(user.orgId, { ga4Property: site.ga4Property }, async ({ connectionId }) => {
            await syncLiveGa4ForSite({
              siteId: site.id,
              connectionId,
              ga4Property: site.ga4Property!,
              days: ga4Count === 0 ? 60 : 28,
            });
          })
            .then(() => ({ source: "ga4", ok: true }))
            .catch((err) => ({
              source: "ga4",
              ok: false,
              error: err instanceof Error ? err.message : "GA4 sync failed",
            }))
        );
      }

      if (needsBing && site.bingProperty) {
        tasks.push(
          withBingFailover(user.orgId, site.bingProperty, async ({ apiKey, accessToken }) => {
            await syncLiveBingForSite({
              siteId: site.id,
              apiKey,
              accessToken,
              bingSiteUrl: site.bingProperty!,
            });
          })
            .then(() => ({ source: "bing", ok: true }))
            .catch((err) => ({
              source: "bing",
              ok: false,
              error: err instanceof Error ? err.message : "Bing sync failed",
            }))
        );
      }

      if (needsCf) {
        tasks.push(
          (async () => {
            const cf = await resolveCloudflareTokenForSite(user.orgId, site.hostname);
            if (!cf.zoneId) return { source: "cloudflare", ok: true };
            await syncLiveCloudflareZoneAnalytics({
              siteId: site.id,
              apiToken: cf.apiToken,
              zoneId: cf.zoneId,
              days: cfCount === 0 ? 28 : 7,
            });
            return { source: "cloudflare", ok: true };
          })().catch((err) => {
            const msg = err instanceof Error ? err.message : "";
            if (msg.includes("No connected Cloudflare")) {
              return { source: "cloudflare", ok: true };
            }
            return { source: "cloudflare", ok: false, error: msg || "Cloudflare sync failed" };
          })
        );
      }

      if (tasks.length === 0) {
        return NextResponse.json({ synced: false, fresh: true });
      }

      const results = await Promise.all(tasks);
      const failures = results.filter((r) => !r.ok);
      const anySuccess = results.some((r) => r.ok);

      await prisma.site.update({
        where: { id: site.id },
        data: {
          ...(failures.length === 0 && anySuccess ? { lastSyncAt: new Date() } : {}),
          syncStatus: failures.length > 0 ? "DEGRADED" : "HEALTHY",
          syncError:
            failures.length > 0
              ? failures.map((f) => `${f.source}: ${f.error}`).join(" | ").slice(0, 500)
              : null,
        },
      });

      const [intentShifts] = await Promise.all([
        detectAndAlertSiloIntentShifts(user, site.id).catch(() => []),
        getMultiHorizonAnomalyRadar(user, site.id).catch(() => null),
        detectAndPersistSiteOpportunities(user, site.id, 28).catch(() => null),
      ]);

      return NextResponse.json({
        synced: anySuccess || intentShifts.some((s) => s.alertCreated),
        fresh: !anySuccess,
        results,
        intentShiftsDetected: intentShifts.length,
      });
    })();

    inFlightSiteSyncs.set(siteId, run);
    try {
      return await run;
    } finally {
      inFlightSiteSyncs.delete(siteId);
    }
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { synced: false, error: err instanceof Error ? err.message : "Sync failed" },
      { status: 500 }
    );
  }
}
