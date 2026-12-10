import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { recordAuditEvent } from "@/lib/audit";
import { syncLiveGa4ForSite, syncLiveGscForSite } from "@/lib/connectors/google";
import { syncLiveBingForSite } from "@/lib/connectors/bing";
import { fetchAndStoreLiveCrux } from "@/lib/connectors/crux";

/**
 * Continuous 4-Hour Automated Sync Endpoint (PRD §2, §8.3)
 * Compatible with Vercel Cron (`vercel.json`), Trigger.dev, Inngest, or external schedulers.
 */
async function runScheduledSync(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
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

  for (const site of sites) {
    const synced: string[] = [];
    const errors: string[] = [];

    const [googleConn, bingConn] = await Promise.all([
      prisma.sourceConnection.findFirst({
        where: { orgId: site.client.orgId, provider: "GOOGLE", status: "CONNECTED" },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.sourceConnection.findFirst({
        where: { orgId: site.client.orgId, provider: "BING", status: "CONNECTED" },
        orderBy: { updatedAt: "desc" },
      }),
    ]);

    if (googleConn) {
      try {
        await syncLiveGscForSite({
          orgId: site.client.orgId,
          siteId: site.id,
          connectionId: googleConn.id,
          gscProperty: site.gscProperty,
          days: 7, // Incremental refresh + mutable 3-day provisional window
        });
        synced.push("GSC");
      } catch (err) {
        errors.push(`GSC: ${err instanceof Error ? err.message : "failed"}`);
      }

      if (site.ga4Property) {
        try {
          await syncLiveGa4ForSite({
            siteId: site.id,
            connectionId: googleConn.id,
            ga4Property: site.ga4Property,
            days: 7,
          });
          synced.push("GA4");
        } catch (err) {
          errors.push(`GA4: ${err instanceof Error ? err.message : "failed"}`);
        }
      }
    }

    if (bingConn?.encryptedCredentials && site.bingProperty) {
      try {
        const { apiKey } = JSON.parse(decryptSecret(bingConn.encryptedCredentials)) as {
          apiKey: string;
        };
        await syncLiveBingForSite({
          siteId: site.id,
          apiKey,
          bingSiteUrl: site.bingProperty,
        });
        synced.push("BING");
      } catch (err) {
        errors.push(`BING: ${err instanceof Error ? err.message : "failed"}`);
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

    await recordAuditEvent({
      orgId: site.client.orgId,
      clientId: site.clientId,
      channel: "SYNC",
      action: "SCHEDULED_4H_SYNC",
      target: site.id,
      metadata: { synced, errors },
    });

    results.push({ siteId: site.id, hostname: site.hostname, synced, errors });
  }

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
