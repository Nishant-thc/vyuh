import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { recordAuditEvent } from "@/lib/audit";
import { syncLiveGa4ForSite, syncLiveGscForSite } from "@/lib/connectors/google";
import { syncLiveBingForSite } from "@/lib/connectors/bing";
import { syncLiveCloudflareZoneAnalytics } from "@/lib/connectors/cloudflare";
import { fetchAndStoreLiveCrux } from "@/lib/connectors/crux";
import {
  resolveCloudflareTokenForSite,
  withBingFailover,
  withGoogleFailover,
} from "@/lib/connectors/credential-resolver";

export const maxDuration = 300;

/**
 * Scheduled Daily/Cron Sync Endpoint (`vercel.json`)
 * - Fail-closed CRON_SECRET in production
 * - Uses property-aware multi-account failover (GSC, GA4, Bing, Cloudflare)
 * - Bounded concurrency across sites + truthful per-site syncStatus
 * - Cleans up old OAuth bookkeeping rows (>7 days)
 */
async function syncSingleSite(site: {
  id: string;
  clientId: string;
  hostname: string;
  gscProperty: string;
  ga4Property: string | null;
  bingProperty: string | null;
  client: { orgId: string };
}) {
  const synced: string[] = [];
  const errors: string[] = [];
  const orgId = site.client.orgId;

  if (site.gscProperty) {
    try {
      await withGoogleFailover(orgId, { gscProperty: site.gscProperty }, async ({ connectionId }) => {
        await syncLiveGscForSite({
          orgId,
          siteId: site.id,
          connectionId,
          gscProperty: site.gscProperty,
          days: 7,
        });
      });
      synced.push("GSC");
    } catch (err) {
      errors.push(`GSC: ${err instanceof Error ? err.message : "failed"}`);
    }
  }

  if (site.ga4Property) {
    try {
      await withGoogleFailover(orgId, { ga4Property: site.ga4Property }, async ({ connectionId }) => {
        await syncLiveGa4ForSite({
          siteId: site.id,
          connectionId,
          ga4Property: site.ga4Property!,
          days: 7,
        });
      });
      synced.push("GA4");
    } catch (err) {
      errors.push(`GA4: ${err instanceof Error ? err.message : "failed"}`);
    }
  }

  if (site.bingProperty) {
    try {
      await withBingFailover(orgId, site.bingProperty, async ({ apiKey, accessToken }) => {
        await syncLiveBingForSite({
          siteId: site.id,
          apiKey,
          accessToken,
          bingSiteUrl: site.bingProperty!,
        });
      });
      synced.push("BING");
    } catch (err) {
      errors.push(`BING: ${err instanceof Error ? err.message : "failed"}`);
    }
  }

  try {
    const cf = await resolveCloudflareTokenForSite(orgId, site.hostname);
    if (cf.zoneId) {
      await syncLiveCloudflareZoneAnalytics({
        siteId: site.id,
        apiToken: cf.apiToken,
        zoneId: cf.zoneId,
        days: 7,
      });
      synced.push("CLOUDFLARE");
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "failed";
    if (!msg.includes("No connected Cloudflare")) {
      errors.push(`CLOUDFLARE: ${msg}`);
    }
  }

  if (process.env.CRUX_API_KEY) {
    try {
      await fetchAndStoreLiveCrux({
        siteId: site.id,
        hostname: site.hostname,
      });
      synced.push("CRUX");
    } catch (err) {
      errors.push(`CRUX: ${err instanceof Error ? err.message : "failed"}`);
    }
  }

  await prisma.site
    .update({
      where: { id: site.id },
      data: {
        ...(synced.length > 0 ? { lastSyncAt: new Date() } : {}),
        syncStatus: errors.length > 0 ? "DEGRADED" : "HEALTHY",
        syncError: errors.length > 0 ? errors.join(" | ").slice(0, 500) : null,
      },
    })
    .catch(() => null);

  await recordAuditEvent({
    orgId,
    clientId: site.clientId,
    channel: "SYNC",
    action: "SCHEDULED_SYNC",
    target: site.id,
    metadata: { synced, errors },
  }).catch(() => null);

  return { siteId: site.id, hostname: site.hostname, synced, errors };
}

async function runScheduledSync(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 401 });
    }
  } else {
    const auth = request.headers.get("authorization") ?? "";
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized cron trigger" }, { status: 401 });
    }
  }

  const sites = await prisma.site.findMany({
    where: {
      status: "ACTIVE",
      client: { isDemo: false },
    },
    include: { client: true },
  });

  const results: Array<{
    siteId: string;
    hostname: string;
    synced: string[];
    errors: string[];
  }> = [];

  const CONCURRENCY = 4;
  for (let i = 0; i < sites.length; i += CONCURRENCY) {
    const batch = sites.slice(i, i + CONCURRENCY);
    const settled = await Promise.all(batch.map((s) => syncSingleSite(s)));
    results.push(...settled);
  }

  // Prune old OAuth bookkeeping rows (> 7 days) so SourceConnection stays lean
  const pruneBefore = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  await prisma.sourceConnection
    .deleteMany({
      where: {
        provider: { in: ["VYUH_OAUTH_CODE", "VYUH_OAUTH_REFRESH"] },
        status: { in: ["CONSUMED", "ROTATED", "REVOKED"] },
        updatedAt: { lt: pruneBefore },
      },
    })
    .catch(() => null);

  return NextResponse.json({
    ok: true,
    sitesProcessed: sites.length,
    results,
    timestamp: new Date().toISOString(),
  });
}

export async function GET(request: Request) {
  return runScheduledSync(request);
}

export async function POST(request: Request) {
  return runScheduledSync(request);
}
