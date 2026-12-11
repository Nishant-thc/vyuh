import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { decryptSecret } from "@/lib/crypto";

export type BingExploreTab = "queries" | "pages" | "backlinks" | "issues";

/**
 * Live Bing Webmaster API Explorer (GetQueryStats, GetPageStats, GetLinkCounts, GetCrawlIssues)
 * Gives O+ the same full native explorer depth for Bing as GA4 & GSC.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      siteId?: string;
      tab?: BingExploreTab;
    };

    const siteId = body.siteId ?? "";
    const tab: BingExploreTab = body.tab ?? "queries";
    if (!siteId) {
      return NextResponse.json({ error: "siteId is required" }, { status: 400 });
    }

    const user = await getCurrentUser();
    await assertSiteAccess(user, siteId, "view_analytics");

    const site = await prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      select: { bingProperty: true, hostname: true },
    });

    const bingConn = await prisma.sourceConnection.findFirst({
      where: { orgId: user.orgId, provider: "BING", status: "CONNECTED" },
      orderBy: { updatedAt: "desc" },
    });

    let storedApiKey: string | null = null;
    if (bingConn?.encryptedCredentials) {
      try {
        const parsed = JSON.parse(decryptSecret(bingConn.encryptedCredentials)) as {
          apiKey?: string;
          accessToken?: string;
        };
        storedApiKey = parsed.apiKey ?? parsed.accessToken ?? null;
      } catch {
        storedApiKey = null;
      }
    }

    const apiKey = storedApiKey || process.env.BING_API_KEY || null;

    if (!apiKey) {
      return NextResponse.json({
        live: false,
        reason: "Connect Bing Webmaster Tools in Connect Sources to load live Bing queries, pages, and backlinks.",
        rows: [],
      });
    }

    const cleanHost = site.hostname.replace(/^www\./, "").toLowerCase();
    let bingSiteUrl = `https://${site.hostname}/`;
    if (site.bingProperty) {
      try {
        const storedHost = new URL(site.bingProperty).hostname.replace(/^www\./, "").toLowerCase();
        if (storedHost === cleanHost) bingSiteUrl = site.bingProperty;
      } catch {
        // fallback to https://hostname/
      }
    }
    const base = "https://ssl.bing.com/webmaster/api.svc/json";
    const qs = `siteUrl=${encodeURIComponent(bingSiteUrl)}&apikey=${encodeURIComponent(apiKey.trim())}`;

    if (tab === "queries" || tab === "pages") {
      const endpoint = tab === "queries" ? "GetQueryStats" : "GetPageStats";
      const res = await fetch(`${base}/${endpoint}?${qs}`);
      if (!res.ok) {
        return NextResponse.json({
          live: false,
          reason: `Bing ${endpoint} returned HTTP ${res.status}`,
          rows: [],
        });
      }
      const json = (await res.json()) as {
        d?: Array<{
          Query: string;
          Clicks: number;
          Impressions: number;
          AvgClickPosition: number;
          AvgImpressionPosition: number;
        }>;
      };

      // Aggregate by Query / Page across returned dates
      const agg = new Map<
        string,
        { label: string; clicks: number; impressions: number; posSum: number }
      >();
      for (const item of json.d ?? []) {
        const key = item.Query || "(unknown)";
        const cur = agg.get(key) ?? { label: key, clicks: 0, impressions: 0, posSum: 0 };
        cur.clicks += item.Clicks ?? 0;
        cur.impressions += item.Impressions ?? 0;
        const pos = item.AvgImpressionPosition || item.AvgClickPosition || 0;
        cur.posSum += pos * Math.max(1, item.Impressions ?? 1);
        agg.set(key, cur);
      }

      const rows = Array.from(agg.values())
        .map((r) => ({
          id: r.label,
          label: r.label,
          clicks: r.clicks,
          impressions: r.impressions,
          ctr: r.impressions > 0 ? r.clicks / r.impressions : 0,
          avgPosition: r.impressions > 0 ? Number((r.posSum / r.impressions).toFixed(1)) : 0,
        }))
        .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
        .slice(0, 500);

      return NextResponse.json({ live: true, tab, rows, rowCount: rows.length });
    }

    if (tab === "backlinks") {
      const res = await fetch(`${base}/GetLinkCounts?${qs}&page=0`);
      if (!res.ok) {
        return NextResponse.json({
          live: false,
          reason: `Bing GetLinkCounts returned HTTP ${res.status}`,
          rows: [],
        });
      }
      const json = (await res.json()) as {
        d?: { Links?: Array<{ Url: string; Count: number }> };
      };
      const rows = (json.d?.Links ?? []).map((l) => ({
        id: l.Url,
        label: l.Url,
        inboundLinks: l.Count ?? 0,
      }));
      return NextResponse.json({ live: true, tab, rows, rowCount: rows.length });
    }

    // Crawl issues
    const res = await fetch(`${base}/GetCrawlIssues?${qs}`);
    if (!res.ok) {
      return NextResponse.json({
        live: false,
        reason: `Bing GetCrawlIssues returned HTTP ${res.status}`,
        rows: [],
      });
    }
    const json = (await res.json()) as {
      d?: Array<{
        Url: string;
        Issues: number;
        HttpCode: number;
        InLinks: number;
      }>;
    };
    const rows = (json.d ?? []).map((i) => ({
      id: i.Url,
      url: i.Url,
      issueType: `HTTP ${i.HttpCode || "Issue"} (code ${i.Issues})`,
      statusCode: i.HttpCode ?? 0,
      inboundLinks: i.InLinks ?? 0,
    }));
    return NextResponse.json({ live: true, tab, rows, rowCount: rows.length });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Bing live explore failed" },
      { status: 500 }
    );
  }
}
