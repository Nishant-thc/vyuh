import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { ingestGscSiteBatch } from "@/lib/services/sync";

export const GOOGLE_OAUTH_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/webmasters.readonly",
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/spreadsheets",
];

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function getGoogleRedirectUri(): string {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3005";
  return process.env.GOOGLE_REDIRECT_URI || `${base}/api/auth/google/callback`;
}

export function buildGoogleAuthUrl(
  state: string,
  redirectUri?: string,
  loginHint?: string
): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri ?? getGoogleRedirectUri(),
    response_type: "code",
    scope: GOOGLE_OAUTH_SCOPES.join(" "),
    access_type: "offline",
    prompt: "select_account consent",
    include_granted_scopes: "true",
    state,
    ...(loginHint ? { login_hint: loginHint } : {}),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

/**
 * Separate, narrow consent for Keyword Planner. Kept apart from the main Google sign-in so nobody
 * who only shares Search Console is asked for Ads access, and so the Ads login can be a different
 * Google account from the one that owns the Search Console properties.
 */
export const GOOGLE_ADS_OAUTH_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/adwords"];

export function buildGoogleAdsAuthUrl(state: string, redirectUri: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_ADS_OAUTH_SCOPES.join(" "),
    access_type: "offline",
    prompt: "select_account consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleCode(
  code: string,
  redirectUri?: string
): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  email: string;
  name: string;
}> {
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: redirectUri ?? getGoogleRedirectUri(),
      grant_type: "authorization_code",
    }),
  });
  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(
      tokenJson.error_description || tokenJson.error || "Google OAuth token exchange failed"
    );
  }

  const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const userJson = (await userRes.json()) as { email?: string; name?: string };

  return {
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token ?? null,
    expiresIn: tokenJson.expires_in ?? 3600,
    email: userJson.email ?? "google-account@unknown",
    name: userJson.name ?? userJson.email?.split("@")[0] ?? "Agency Owner",
  };
}

const googleTokenRefreshLocks = new Map<string, Promise<string>>();

export async function getFreshGoogleAccessToken(connectionId: string): Promise<string> {
  const inflight = googleTokenRefreshLocks.get(connectionId);
  if (inflight) return inflight;

  const task = (async () => {
    const conn = await prisma.sourceConnection.findUniqueOrThrow({
      where: { id: connectionId },
    });
    if (!conn.encryptedCredentials) {
      throw new Error("No encrypted Google credentials stored for this connection.");
    }
    const creds = JSON.parse(decryptSecret(conn.encryptedCredentials)) as {
      accessToken?: string;
      refreshToken?: string;
      expiresAt?: number;
    };

    if (creds.accessToken && creds.expiresAt && creds.expiresAt > Date.now() + 60_000) {
      return creds.accessToken;
    }

    if (!creds.refreshToken) {
      throw new Error("Google refresh token missing — please reconnect Google account.");
    }

    const refreshOnce = async () => {
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: process.env.GOOGLE_CLIENT_ID ?? "",
          client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
          refresh_token: creds.refreshToken!,
          grant_type: "refresh_token",
        }),
      });
      const json = (await res.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };
      return { res, json };
    };

    let attempt = await refreshOnce();
    if (!attempt.res.ok && attempt.res.status >= 500) {
      await new Promise((r) => setTimeout(r, 400));
      attempt = await refreshOnce();
    }

    const { res, json } = attempt;
    if (!res.ok || !json.access_token) {
      const isRevoked =
        json.error === "invalid_grant" || res.status === 400 || res.status === 401;
      if (isRevoked) {
        await prisma.sourceConnection.update({
          where: { id: connectionId },
          data: {
            status: "NEEDS_RECONNECT",
            errorMessage: json.error_description ?? json.error ?? "Token refresh failed",
          },
        });
      }
      throw new Error(json.error_description ?? json.error ?? "Google token refresh failed");
    }

    const updatedCreds = {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? creds.refreshToken,
      expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
    };
    await prisma.sourceConnection.update({
      where: { id: connectionId },
      data: {
        encryptedCredentials: encryptSecret(JSON.stringify(updatedCreds)),
        status: "CONNECTED",
        errorMessage: null,
        lastSuccessAt: new Date(),
      },
    });
    return json.access_token;
  })();

  googleTokenRefreshLocks.set(connectionId, task);
  try {
    return await task;
  } finally {
    googleTokenRefreshLocks.delete(connectionId);
  }
}

export async function listGoogleProperties(accessToken: string): Promise<{
  gscSites: Array<{ siteUrl: string; permissionLevel: string }>;
  ga4Properties: Array<{ propertyId: string; displayName: string; accountName?: string }>;
}> {
  // Fetch ALL GSC properties via official Search Console v1 API (fallback to legacy webmasters v3)
  let gscRes = await fetch("https://searchconsole.googleapis.com/webmasters/v3/sites", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!gscRes.ok) {
    gscRes = await fetch("https://www.googleapis.com/webmasters/v3/sites", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  }

  const gscSites: Array<{ siteUrl: string; permissionLevel: string }> = [];
  if (gscRes.ok) {
    const gscJson = (await gscRes.json()) as {
      siteEntry?: Array<{ siteUrl: string; permissionLevel: string }>;
    };
    for (const s of gscJson.siteEntry ?? []) {
      if (s.siteUrl) {
        gscSites.push({ siteUrl: s.siteUrl, permissionLevel: s.permissionLevel });
      }
    }
    gscSites.sort((a, b) => a.siteUrl.localeCompare(b.siteUrl));
  }

  // Paginate ALL GA4 accountSummaries (pageSize=200 + nextPageToken) so agency accounts with >50 properties never truncate
  const ga4Properties: Array<{ propertyId: string; displayName: string; accountName?: string }> = [];
  let nextPageToken: string | undefined = undefined;
  let pagesFetched = 0;

  while (pagesFetched < 20) {
    const ga4Url = new URL("https://analyticsadmin.googleapis.com/v1beta/accountSummaries");
    ga4Url.searchParams.set("pageSize", "200");
    if (nextPageToken) ga4Url.searchParams.set("pageToken", nextPageToken);

    const ga4Res = await fetch(ga4Url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!ga4Res.ok) break;

    const ga4Json = (await ga4Res.json()) as {
      accountSummaries?: Array<{
        displayName?: string;
        propertySummaries?: Array<{ property: string; displayName: string }>;
      }>;
      nextPageToken?: string;
    };
    for (const acc of ga4Json.accountSummaries ?? []) {
      for (const p of acc.propertySummaries ?? []) {
        ga4Properties.push({
          propertyId: p.property,
          displayName: p.displayName,
          accountName: acc.displayName,
        });
      }
    }
    nextPageToken = ga4Json.nextPageToken;
    pagesFetched += 1;
    if (!nextPageToken) break;
  }

  ga4Properties.sort((a, b) => a.displayName.localeCompare(b.displayName));

  return { gscSites, ga4Properties };
}

function isoDateDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

/**
 * Paginated GSC Search Analytics fetcher (up to 25,000 rows per page, bypassing the 1,000-row GSC UI cap).
 */
async function fetchGscPaginated(
  url: string,
  accessToken: string,
  body: Record<string, unknown>,
  maxRows = 50_000
): Promise<
  Array<{ keys: string[]; clicks: number; impressions: number; position: number }>
> {
  const pageSize = 25_000;
  const allRows: Array<{
    keys: string[];
    clicks: number;
    impressions: number;
    position: number;
  }> = [];
  let startRow = 0;

  while (allRows.length < maxRows) {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...body,
        rowLimit: Math.min(pageSize, maxRows - allRows.length),
        startRow,
      }),
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`GSC API error (${res.status}): ${txt.slice(0, 200)}`);
    }
    const json = (await res.json()) as {
      rows?: Array<{
        keys: string[];
        clicks: number;
        impressions: number;
        position: number;
      }>;
    };
    const batch = json.rows ?? [];
    allRows.push(...batch);
    if (batch.length < pageSize) break;
    startRow += pageSize;
  }

  return allRows;
}

/**
 * Live GSC Search Analytics sync (supports 28d fast-start OR full 16-month / 480d backfill).
 * Bypasses GSC UI's 1,000-row limit using 25,000-row paginated API calls across:
 * - Daily authoritative totals
 * - Queries (paginated beyond 1,000 rows)
 * - Pages (paginated)
 * - Device & Country dimensions
 */
export async function syncLiveGscForSite(params: {
  orgId: string;
  siteId: string;
  connectionId: string;
  gscProperty: string;
  days?: number;
}) {
  const accessToken = await getFreshGoogleAccessToken(params.connectionId);
  const requestedDays = params.days ?? 28;
  // Sync at least 2x window (min 60d, max 480d) so both current AND baseline periods are populated
  const days = Math.min(Math.max(requestedDays * 2 + 4, 60), 480);
  const startDate = isoDateDaysAgo(days + 2);
  const endDate = isoDateDaysAgo(1);
  const provisionalCutoff = isoDateDaysAgo(3);

  const encoded = encodeURIComponent(params.gscProperty);
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encoded}/searchAnalytics/query`;

  // Fetch BOTH finalized and fresh/preliminary GSC data (`dataState: "all"`)
  // and tag recent rows (`date >= provisionalCutoff`) with `isProvisional: true`
  // so fresh data is preserved and clearly labeled rather than dropped.
  const [dailyApiRows, queryApiRows, pageApiRows, deviceApiRows, countryApiRows] =
    await Promise.all([
      fetchGscPaginated(
        url,
        accessToken,
        { startDate, endDate, dimensions: ["date"], dataState: "all" },
        600
      ),
      fetchGscPaginated(
        url,
        accessToken,
        { startDate, endDate, dimensions: ["date", "query"], dataState: "all" },
        days > 90 ? 100_000 : 75_000
      ),
      fetchGscPaginated(
        url,
        accessToken,
        { startDate, endDate, dimensions: ["date", "page"], dataState: "all" },
        days > 90 ? 100_000 : 75_000
      ),
      fetchGscPaginated(
        url,
        accessToken,
        { startDate, endDate, dimensions: ["date", "device"], dataState: "all" },
        2000
      ),
      fetchGscPaginated(
        url,
        accessToken,
        { startDate, endDate, dimensions: ["date", "country"], dataState: "all" },
        5000
      ),
    ]);

  const dailyTotals = dailyApiRows.map((r) => ({
    date: r.keys[0],
    clicks: Math.round(r.clicks),
    impressions: Math.round(r.impressions),
    positionSum: r.position * r.impressions,
    isProvisional: r.keys[0] >= provisionalCutoff,
  }));

  const queryRows = queryApiRows.map((r) => ({
    date: r.keys[0],
    query: r.keys[1],
    clicks: Math.round(r.clicks),
    impressions: Math.round(r.impressions),
    positionSum: r.position * r.impressions,
    isProvisional: r.keys[0] >= provisionalCutoff,
  }));

  // Batch replace Pages grain (ingest full window, no premature 5k truncation)
  const pageBatch = pageApiRows;
  if (pageBatch.length > 0) {
    const pDates = Array.from(new Set(pageBatch.map((r) => r.keys[0])));
    await prisma.gscPageFact.deleteMany({
      where: { siteId: params.siteId, date: { in: pDates } },
    });
    for (let i = 0; i < pageBatch.length; i += 1000) {
      await prisma.gscPageFact.createMany({
        data: pageBatch.slice(i, i + 1000).map((r) => ({
          siteId: params.siteId,
          date: r.keys[0],
          pageUrl: r.keys[1],
          pageType: r.keys[1].includes("/blog") ? "Editorial" : "Page",
          clicks: Math.round(r.clicks),
          impressions: Math.round(r.impressions),
          positionSum: r.position * r.impressions,
          isProvisional: r.keys[0] >= provisionalCutoff,
        })),
        skipDuplicates: true,
      });
    }
  }

  // Batch replace Device & Country dimensions
  const dimRecords = [
    ...deviceApiRows.map((r) => ({
      siteId: params.siteId,
      date: r.keys[0],
      dimensionType: "DEVICE",
      dimensionValue: (r.keys[1] || "DESKTOP").toUpperCase(),
      clicks: Math.round(r.clicks),
      impressions: Math.round(r.impressions),
      positionSum: r.position * r.impressions,
      isProvisional: r.keys[0] >= provisionalCutoff,
    })),
    ...countryApiRows.map((r) => ({
      siteId: params.siteId,
      date: r.keys[0],
      dimensionType: "COUNTRY",
      dimensionValue: (r.keys[1] || "UNK").toUpperCase(),
      clicks: Math.round(r.clicks),
      impressions: Math.round(r.impressions),
      positionSum: r.position * r.impressions,
      isProvisional: r.keys[0] >= provisionalCutoff,
    })),
  ];

  if (dimRecords.length > 0) {
    const dDates = Array.from(new Set(dimRecords.map((r) => r.date)));
    await prisma.gscDimensionFact.deleteMany({
      where: {
        siteId: params.siteId,
        dimensionType: { in: ["DEVICE", "COUNTRY"] },
        date: { in: dDates },
      },
    });
    for (let i = 0; i < dimRecords.length; i += 1000) {
      await prisma.gscDimensionFact.createMany({
        data: dimRecords.slice(i, i + 1000),
        skipDuplicates: true,
      });
    }
  }

  const sourceTotals = {
    clicks: dailyTotals.reduce((s, r) => s + r.clicks, 0),
    impressions: dailyTotals.reduce((s, r) => s + r.impressions, 0),
  };

  const baseRes = await ingestGscSiteBatch({
    orgId: params.orgId,
    siteId: params.siteId,
    dailyTotals,
    queryRows,
    sourceTotalsForReconciliation: sourceTotals,
  });

  // Prune granular query/page rows older than 45 days to keep Postgres storage lean (GscDailyTotal keeps full history)
  const retentionCutoff = isoDateDaysAgo(45);
  await Promise.all([
    prisma.gscQueryFact.deleteMany({ where: { siteId: params.siteId, date: { lt: retentionCutoff } } }),
    prisma.gscPageFact.deleteMany({ where: { siteId: params.siteId, date: { lt: retentionCutoff } } }),
  ]).catch(() => null);

  return {
    ...baseRes,
    daysRequested: days,
    pagesSynced: pageApiRows.length,
    devicesSynced: deviceApiRows.length,
    countriesSynced: countryApiRows.length,
  };
}

const AI_REFERRER_RE =
  /chatgpt|openai|perplexity|claude\.ai|anthropic|gemini|bard|copilot|you\.com|phind/i;

/**
 * Live GA4 Data API sync:
 * 1. Daily totals -> Ga4DailyFact
 * 2. Channel + Source/Medium (including AI referrals & Paid Search) -> Ga4ChannelFact
 * 3. Landing Pages + 404 detection -> Ga4LandingPageFact
 */
export async function syncLiveGa4ForSite(params: {
  siteId: string;
  connectionId: string;
  ga4Property: string;
  days?: number;
}) {
  const accessToken = await getFreshGoogleAccessToken(params.connectionId);
  const days = params.days ?? 60;
  const prop = params.ga4Property.startsWith("properties/")
    ? params.ga4Property
    : `properties/${params.ga4Property}`;

  async function runGa4Report(body: Record<string, unknown>) {
    const res = await fetch(
      `https://analyticsdata.googleapis.com/v1beta/${prop}:runReport`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      }
    );
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`GA4 Data API error (${res.status}): ${txt.slice(0, 200)}`);
    }
    return (await res.json()) as {
      rows?: Array<{
        dimensionValues: Array<{ value: string }>;
        metricValues: Array<{ value: string }>;
      }>;
    };
  }

  async function runGa4ReportPaginated(
    body: Record<string, unknown>,
    maxRows = 25_000
  ) {
    const pageSize = 5_000;
    const allRows: Array<{
      dimensionValues: Array<{ value: string }>;
      metricValues: Array<{ value: string }>;
    }> = [];
    let offset = 0;
    while (allRows.length < maxRows) {
      const json = await runGa4Report({
        ...body,
        limit: Math.min(pageSize, maxRows - allRows.length),
        offset,
      });
      const batch = json.rows ?? [];
      allRows.push(...batch);
      if (batch.length < pageSize) break;
      offset += pageSize;
    }
    return { rows: allRows };
  }

  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: "yesterday" }];

  // Fetch all 3 reports in parallel (fail loudly instead of silently returning empty rows)
  const [dailyJson, channelJson, landingJson] = await Promise.all([
    runGa4Report({
      dateRanges,
      dimensions: [{ name: "date" }],
      metrics: [
        { name: "sessions" },
        { name: "totalUsers" },
        { name: "screenPageViews" },
        { name: "engagementRate" },
        { name: "averageSessionDuration" },
        { name: "keyEvents" },
        { name: "totalRevenue" },
      ],
      limit: 1000,
    }),
    runGa4ReportPaginated({
      dateRanges,
      dimensions: [
        { name: "date" },
        { name: "sessionDefaultChannelGroup" },
        { name: "sessionSourceMedium" },
      ],
      metrics: [
        { name: "sessions" },
        { name: "keyEvents" },
        { name: "totalRevenue" },
      ],
    }),
    runGa4ReportPaginated({
      dateRanges,
      dimensions: [
        { name: "date" },
        { name: "landingPage" },
        { name: "pageTitle" },
      ],
      metrics: [{ name: "sessions" }, { name: "keyEvents" }],
    }),
  ]);

  const fmtDate = (raw: string) =>
    raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}` : null;

  // 1. Daily totals
  const ga4Rows = (dailyJson.rows ?? [])
    .map((row) => {
      const date = fmtDate(row.dimensionValues[0]?.value ?? "");
      if (!date) return null;
      const m = row.metricValues.map((v) => Number(v.value) || 0);
      return {
        siteId: params.siteId,
        date,
        sessions: Math.round(m[0]),
        users: Math.round(m[1]),
        views: Math.round(m[2]),
        engagementRate: m[3],
        avgSessionSec: Math.round(m[4]),
        keyEvents: Math.round(m[5]),
        revenue: m[6],
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (ga4Rows.length > 0) {
    await prisma.$transaction(async (tx) => {
      await tx.ga4DailyFact.deleteMany({
        where: { siteId: params.siteId, date: { in: ga4Rows.map((r) => r.date) } },
      });
      await tx.ga4DailyFact.createMany({ data: ga4Rows, skipDuplicates: true });
    });
  }

  // 2. Channels & Source/Medium
  const channelRecords = (channelJson.rows ?? [])
    .map((row) => {
      const date = fmtDate(row.dimensionValues[0]?.value ?? "");
      if (!date) return null;
      const channel = row.dimensionValues[1]?.value || "Unassigned";
      const sourceMedium = row.dimensionValues[2]?.value || "(direct) / (none)";
      const isAiReferral =
        AI_REFERRER_RE.test(sourceMedium) || /ai assistant|ai referral/i.test(channel);
      const m = row.metricValues.map((v) => Number(v.value) || 0);
      return {
        siteId: params.siteId,
        date,
        channel,
        sourceMedium,
        isAiReferral,
        sessions: Math.round(m[0]),
        keyEvents: Math.round(m[1]),
        revenue: m[2],
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (channelRecords.length > 0) {
    const channelDates = Array.from(new Set(channelRecords.map((r) => r.date)));
    await prisma.$transaction(async (tx) => {
      await tx.ga4ChannelFact.deleteMany({
        where: { siteId: params.siteId, date: { in: channelDates } },
      });
      for (let i = 0; i < channelRecords.length; i += 1000) {
        await tx.ga4ChannelFact.createMany({
          data: channelRecords.slice(i, i + 1000),
          skipDuplicates: true,
        });
      }
    });
  }

  // 3. Landing Pages & 404s
  const landingRecords = (landingJson.rows ?? [])
    .map((row) => {
      const date = fmtDate(row.dimensionValues[0]?.value ?? "");
      if (!date) return null;
      const pagePath = row.dimensionValues[1]?.value || "/";
      const pageTitle = row.dimensionValues[2]?.value || "(not set)";
      const is404 = /\b404\b|not found|page doesn['’]?t exist/i.test(pageTitle);
      const m = row.metricValues.map((v) => Number(v.value) || 0);
      return {
        siteId: params.siteId,
        date,
        pagePath,
        pageTitle: pageTitle.slice(0, 200),
        is404,
        sessions: Math.round(m[0]),
        keyEvents: Math.round(m[1]),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (landingRecords.length > 0) {
    const lpDates = Array.from(new Set(landingRecords.map((r) => r.date)));
    await prisma.$transaction(async (tx) => {
      await tx.ga4LandingPageFact.deleteMany({
        where: { siteId: params.siteId, date: { in: lpDates } },
      });
      for (let i = 0; i < landingRecords.length; i += 1000) {
        await tx.ga4LandingPageFact.createMany({
          data: landingRecords.slice(i, i + 1000),
          skipDuplicates: true,
        });
      }
    });
  }

  return {
    upsertedDays: ga4Rows.length,
    channelsSynced: channelRecords.length,
    landingPagesSynced: landingRecords.length,
  };
}

/**
 * Official Google Search Console Generative AI Search Performance (scope=generativeAi).
 * Supported dimensions: date, page, country, device. (No query or average position breakdown.)
 * Fails gracefully with `{ available: false, reason }` if the property or API version
 * does not expose `scope=generativeAi` yet, without ever breaking standard GSC sync.
 */
export async function syncLiveGscGenerativeAiForSite(params: {
  siteId: string;
  connectionId: string;
  gscProperty: string;
  days?: number;
}): Promise<{ available: boolean; upsertedRows: number; reason?: string }> {
  const accessToken = await getFreshGoogleAccessToken(params.connectionId);
  const days = Math.min(params.days ?? 90, 365);
  const startDate = isoDateDaysAgo(days + 2);
  const endDate = isoDateDaysAgo(1);

  const encoded = encodeURIComponent(params.gscProperty);
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encoded}/searchAnalytics/query`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        startDate,
        endDate,
        dimensions: ["date", "page"],
        scope: "generativeAi",
        rowLimit: 5000,
      }),
    });

    if (!res.ok) {
      const errTxt = await res.text();
      return {
        available: false,
        upsertedRows: 0,
        reason: `GSC scope=generativeAi returned HTTP ${res.status}: ${errTxt.slice(0, 140)}`,
      };
    }

    const json = (await res.json()) as {
      rows?: Array<{
        keys: string[];
        clicks: number;
        impressions: number;
        ctr?: number;
      }>;
    };

    const rows = (json.rows ?? []).map((r) => {
      const clicks = Math.round(r.clicks ?? 0);
      const impressions = Math.round(r.impressions ?? 0);
      return {
        siteId: params.siteId,
        date: r.keys[0],
        pageUrl: r.keys[1] || "ALL",
        country: "ALL",
        device: "ALL",
        searchType: "WEB",
        clicks,
        impressions,
        ctr: typeof r.ctr === "number" ? r.ctr : impressions > 0 ? clicks / impressions : 0,
        sourceConnectionId: params.connectionId,
      };
    });

    if (rows.length > 0) {
      const dates = Array.from(new Set(rows.map((r) => r.date)));
      await prisma.$transaction([
        prisma.gscGenerativeAiDailyFact.deleteMany({
          where: { siteId: params.siteId, date: { in: dates } },
        }),
        prisma.gscGenerativeAiDailyFact.createMany({
          data: rows,
          skipDuplicates: true,
        }),
      ]);
    }

    return { available: true, upsertedRows: rows.length };
  } catch (err) {
    return {
      available: false,
      upsertedRows: 0,
      reason: err instanceof Error ? err.message : "GSC scope=generativeAi unavailable",
    };
  }
}
