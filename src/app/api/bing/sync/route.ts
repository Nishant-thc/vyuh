import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { decryptSecret } from "@/lib/crypto";
import {
  getFreshBingAccessToken,
  listBingSitesWithBearer,
  syncLiveBingForSite,
  verifyBingApiKeyAndListSites,
} from "@/lib/connectors/bing";
import { recordAuditEvent } from "@/lib/audit";

/**
 * 1-Click Live Bing Webmaster Sync:
 * - Resolves the agency's Bing API key (workspace connection or BING_API_KEY env var)
 * - Auto-matches the site's hostname to a verified Bing Webmaster property
 * - Syncs daily Clicks, Impressions, In-Index, Pages Crawled, Crawl Errors, Inbound Links & Crawl Issues
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { siteId?: string };
    const siteId = body.siteId ?? "";
    if (!siteId) {
      return NextResponse.json({ error: "siteId is required" }, { status: 400 });
    }

    const user = await getCurrentUser();
    const { clientId } = await assertSiteAccess(user, siteId, "view_analytics");

    const site = await prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      select: { id: true, hostname: true, bingProperty: true },
    });

    const bingConn = await prisma.sourceConnection.findFirst({
      where: { orgId: user.orgId, provider: "BING", status: "CONNECTED" },
      orderBy: { updatedAt: "desc" },
    });

    let storedApiKey: string | null = null;
    let oauthAccessToken: string | null = null;
    if (bingConn?.encryptedCredentials) {
      try {
        const parsed = JSON.parse(decryptSecret(bingConn.encryptedCredentials)) as {
          apiKey?: string;
          accessToken?: string;
        };
        storedApiKey = parsed.apiKey ?? null;
        if (!storedApiKey && parsed.accessToken) {
          oauthAccessToken = await getFreshBingAccessToken(bingConn.id);
        }
      } catch {
        storedApiKey = null;
      }
    }

    const apiKey = storedApiKey || (!oauthAccessToken ? process.env.BING_API_KEY || null : null);
    if (!apiKey && !oauthAccessToken) {
      return NextResponse.json({
        synced: false,
        reason:
          "No Bing Webmaster account connected yet. Connect Bing via 1-Click OAuth or API key in Connect Sources.",
      });
    }

    // Auto-discover verified Bing sites and match this site's EXACT hostname (avoid matching subdomains!)
    let bingSiteUrl = site.bingProperty;
    try {
      const { sites } = oauthAccessToken
        ? await listBingSitesWithBearer(oauthAccessToken)
        : await verifyBingApiKeyAndListSites(apiKey!);
      const cleanHost = site.hostname.replace(/^www\./, "").toLowerCase();
      const matched = sites.find((s) => {
        try {
          const parsedHost = new URL(s.url).hostname.replace(/^www\./, "").toLowerCase();
          return parsedHost === cleanHost;
        } catch {
          return false;
        }
      });
      if (matched) {
        bingSiteUrl = matched.url;
        if (site.bingProperty !== matched.url) {
          await prisma.site.update({
            where: { id: site.id },
            data: { bingProperty: matched.url },
          });
        }
      } else if (sites.length === 0) {
        return NextResponse.json({
          synced: false,
          needsBingImport: true,
          reason:
            "Your Bing Webmaster account has 0 verified sites yet. Import your GSC properties into Bing Webmaster Tools (takes 10 seconds), then click Sync Bing again.",
        });
      }
    } catch {
      // fall through to try default https://hostname/
    }

    const targetUrl = bingSiteUrl || `https://${site.hostname}/`;
    const result = await syncLiveBingForSite({
      siteId: site.id,
      apiKey: apiKey ?? undefined,
      accessToken: oauthAccessToken ?? undefined,
      bingSiteUrl: targetUrl,
    });

    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId,
      channel: "UI",
      action: "BING_LIVE_SYNC",
      target: targetUrl,
      metadata: { upsertedDays: result.upsertedDays },
    });

    return NextResponse.json({
      synced: true,
      bingSiteUrl: targetUrl,
      upsertedDays: result.upsertedDays,
    });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      {
        synced: false,
        reason: err instanceof Error ? err.message : "Bing sync failed",
      },
      { status: 200 }
    );
  }
}
