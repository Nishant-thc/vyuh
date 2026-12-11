import { prisma } from "@/lib/db";

/**
 * Live Bing Webmaster Tools API & OAuth 2.0 Connector (PRD §4.1 & §4.8)
 * Supports BOTH:
 * 1. 1-Click Bing Webmaster OAuth 2.0 (BING_CLIENT_ID / BING_CLIENT_SECRET)
 * 2. Instant Bing Webmaster API Key (GetUserSites + GetRankAndTrafficStats + GetCrawlStats)
 */

export function isBingOAuthConfigured(): boolean {
  return Boolean(process.env.BING_CLIENT_ID && process.env.BING_CLIENT_SECRET);
}

export function getBingRedirectUri(): string {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3005";
  return process.env.BING_REDIRECT_URI || `${base}/api/auth/bing/callback`;
}

export function buildBingAuthUrl(state: string, redirectUri?: string): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: process.env.BING_CLIENT_ID ?? "",
    redirect_uri: redirectUri ?? getBingRedirectUri(),
    scope: "webmaster.manage",
    state,
  });
  return `https://www.bing.com/webmasters/oauth/authorize?${params.toString()}`;
}

export async function exchangeBingOAuthCode(
  code: string,
  redirectUri?: string
): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
}> {
  const res = await fetch("https://www.bing.com/webmasters/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.BING_CLIENT_ID ?? "",
      client_secret: process.env.BING_CLIENT_SECRET ?? "",
      redirect_uri: redirectUri ?? getBingRedirectUri(),
      grant_type: "authorization_code",
    }),
  });
  const json = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description ?? "Bing OAuth token exchange failed");
  }
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    expiresIn: json.expires_in ?? 3600,
  };
}

export async function listBingSitesWithBearer(accessToken: string): Promise<{
  sites: Array<{ url: string; isVerified: boolean }>;
}> {
  const res = await fetch(
    "https://ssl.bing.com/webmaster/api.svc/json/GetUserSites",
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    throw new Error(`Bing GetUserSites failed (HTTP ${res.status})`);
  }
  const json = (await res.json()) as {
    d?: Array<{ Url: string; IsVerified: boolean }>;
  };
  return {
    sites: (json.d ?? []).map((s) => ({
      url: s.Url,
      isVerified: Boolean(s.IsVerified),
    })),
  };
}

function parseBingWcfDate(raw: string): string {
  // Bing returns /Date(1732924800000-0800)/
  const match = /\/Date\((\d+)/.exec(raw);
  if (!match) return new Date().toISOString().slice(0, 10);
  return new Date(Number(match[1])).toISOString().slice(0, 10);
}

export async function verifyBingApiKeyAndListSites(apiKey: string): Promise<{
  sites: Array<{ url: string; isVerified: boolean }>;
}> {
  const url = `https://ssl.bing.com/webmaster/api.svc/json/GetUserSites?apikey=${encodeURIComponent(
    apiKey.trim()
  )}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Bing Webmaster API rejected key (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as {
    d?: Array<{ Url: string; IsVerified: boolean }>;
  };
  return {
    sites: (json.d ?? []).map((s) => ({
      url: s.Url,
      isVerified: Boolean(s.IsVerified),
    })),
  };
}

export async function syncLiveBingForSite(params: {
  siteId: string;
  apiKey: string;
  bingSiteUrl: string;
}) {
  const base = "https://ssl.bing.com/webmaster/api.svc/json";
  const qs = `siteUrl=${encodeURIComponent(params.bingSiteUrl)}&apikey=${encodeURIComponent(
    params.apiKey.trim()
  )}`;

  const [trafficRes, crawlRes] = await Promise.all([
    fetch(`${base}/GetRankAndTrafficStats?${qs}`),
    fetch(`${base}/GetCrawlStats?${qs}`),
  ]);

  if (!trafficRes.ok) {
    throw new Error(`Bing GetRankAndTrafficStats failed (${trafficRes.status})`);
  }

  const trafficJson = (await trafficRes.json()) as {
    d?: Array<{ Date: string; Clicks: number; Impressions: number }>;
  };
  const crawlJson = crawlRes.ok
    ? ((await crawlRes.json()) as {
        d?: Array<{
          Date: string;
          InIndex: number;
          CrawledPages: number;
          CrawlErrors: number;
          InLinks: number;
        }>;
      })
    : { d: [] };

  const crawlByDate = new Map<
    string,
    { inIndex: number; pagesCrawled: number; crawlErrors: number; inboundLinks: number }
  >();
  for (const c of crawlJson.d ?? []) {
    const date = parseBingWcfDate(c.Date);
    crawlByDate.set(date, {
      inIndex: c.InIndex ?? 0,
      pagesCrawled: c.CrawledPages ?? 0,
      crawlErrors: c.CrawlErrors ?? 0,
      inboundLinks: c.InLinks ?? 0,
    });
  }

  // Batch write all Bing days in 2 DB queries instead of 180 sequential round-trips (fast on Vercel serverless!)
  const rowsToInsert = (trafficJson.d ?? []).map((t) => {
    const date = parseBingWcfDate(t.Date);
    const crawl = crawlByDate.get(date) ?? {
      inIndex: 0,
      pagesCrawled: 0,
      crawlErrors: 0,
      inboundLinks: 0,
    };
    return {
      siteId: params.siteId,
      date,
      clicks: t.Clicks ?? 0,
      impressions: t.Impressions ?? 0,
      positionSum: (t.Impressions ?? 0) * 10,
      inIndex: crawl.inIndex,
      pagesCrawled: crawl.pagesCrawled,
      crawlErrors: crawl.crawlErrors,
      inboundLinks: crawl.inboundLinks,
    };
  });

  // Deduplicate by date (keep latest)
  const dedupMap = new Map<string, (typeof rowsToInsert)[number]>();
  for (const r of rowsToInsert) {
    dedupMap.set(r.date, r);
  }
  const uniqueRows = Array.from(dedupMap.values());

  if (uniqueRows.length > 0) {
    const dates = uniqueRows.map((r) => r.date);
    await prisma.$transaction([
      prisma.bingDailyFact.deleteMany({
        where: { siteId: params.siteId, date: { in: dates } },
      }),
      prisma.bingDailyFact.createMany({
        data: uniqueRows,
        skipDuplicates: true,
      }),
    ]);
  }

  return { upsertedDays: uniqueRows.length };
}
