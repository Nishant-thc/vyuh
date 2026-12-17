import { prisma } from "@/lib/db";
import {
  assertPermission,
  assertSiteAccess,
  type AuthContext,
} from "@/lib/auth/rbac";
import {
  aggregateMetrics,
  computeCtr,
  computeDeltaPct,
  computeWeightedPosition,
} from "./metrics";
import {
  resolveSiteDateWindow,
  type DateRangeOptions,
} from "./queries";

export type ToolSourceKey = "gsc" | "ga4" | "cloudflare" | "bing";
export const ALL_TOOL_SOURCES: ToolSourceKey[] = [
  "gsc",
  "ga4",
  "cloudflare",
  "bing",
];

export type ToolDataStatus =
  | "live"
  | "preliminary"
  | "demo"
  | "syncing"
  | "disconnected"
  | "empty";

export type GscRowDataState = "finalized" | "preliminary";

export interface GscToolPayload {
  source: "gsc";
  label: "Google Search Console";
  status: ToolDataStatus;
  dataState: "finalized_and_preliminary" | "finalized_only" | "preliminary_only" | "empty";
  property: string | null;
  lastSyncAt: string | null;
  isDemo: boolean;
  finalized: {
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
    daysCount: number;
    dateRange: string;
    previousClicks: number;
    clicksDeltaPct: number;
    impressionsDeltaPct: number;
    positionDelta: number;
  };
  preliminary: {
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
    daysCount: number;
    dateRange: string | null;
    dates: string[];
  };
  combined: {
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
    daysCount: number;
    dateRange: string;
    note: string;
  };
  dailySeries: Array<{
    date: string;
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
    dataState: GscRowDataState;
    isProvisional: boolean;
    previousClicks: number | null;
  }>;
  topQueries: Array<{
    query: string;
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
    isBranded: boolean;
    hasPreliminaryData: boolean;
  }>;
  topPages: Array<{
    pageUrl: string;
    pageType: string;
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
    hasPreliminaryData: boolean;
  }>;
}

export interface Ga4ToolPayload {
  source: "ga4";
  label: "Google Analytics 4";
  status: ToolDataStatus;
  property: string | null;
  dateRange: string;
  lastSyncAt: string | null;
  isDemo: boolean;
  metrics: {
    organicSessions: number;
    totalSessions: number;
    organicSharePct: number;
    users: number;
    views: number;
    engagementRate: number;
    bounceRate: number;
    avgSessionSec: number;
    keyEvents: number;
    revenue: number;
    aiReferralSessions: number;
  };
  deltas: {
    sessionsPct: number;
    usersPct: number;
    keyEventsPct: number;
    revenuePct: number;
  };
  channels: Array<{
    name: string;
    sessions: number;
    keyEvents: number;
    share: number;
    deltaPct: number;
  }>;
  topLandingPages: Array<{
    pagePath: string;
    pageTitle: string;
    sessions: number;
    keyEvents: number;
    is404: boolean;
  }>;
  notFoundPagesCount: number;
}

export interface CloudflareToolPayload {
  source: "cloudflare";
  label: "Cloudflare Edge & Bots";
  status: ToolDataStatus;
  serverType: string | null;
  dateRange: string;
  lastSyncAt: string | null;
  isDemo: boolean;
  metrics: {
    totalRequests: number;
    bandwidthBytes: number;
    cachedRequests: number;
    cachedBytes: number;
    cacheHitRate: number;
    availabilityPct: number;
    avgEdgeResponseMs: number;
    threatsBlocked: number;
    status2xx: number;
    status3xx: number;
    status4xx: number;
    status5xx: number;
    totalBotRequests: number;
    searchBotRequests: number;
    aiBotRequests: number;
  };
  deltas: {
    requestsPct: number;
    cacheHitRateDeltaPp: number;
  };
  botBreakdown: Array<{
    botFamily: string;
    botCategory: string;
    verified: boolean;
    requests: number;
    urlsCrawled: number;
  }>;
  topUrls: Array<{
    url: string;
    requests: number;
    changePct: number;
    statusCode: number;
    googleIndexStatus: string;
  }>;
  dailySeries: Array<{
    date: string;
    totalRequests: number;
    cachedRequests: number;
    cacheHitRate: number;
    status2xx: number;
    status3xx: number;
    status4xx: number;
    status5xx: number;
  }>;
}

export interface BingToolPayload {
  source: "bing";
  label: "Bing Webmaster Tools";
  status: ToolDataStatus;
  property: string | null;
  dateRange: string;
  lastSyncAt: string | null;
  isDemo: boolean;
  metrics: {
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
    inIndex: number;
    pagesCrawled: number;
    crawlErrors: number;
    inboundLinks: number;
  };
  deltas: {
    clicksPct: number;
    impressionsPct: number;
    inIndexPct: number;
    crawlErrorsPct: number;
  };
  topQueries: Array<{
    query: string;
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  }>;
  topPages: Array<{
    pageUrl: string;
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  }>;
  issues: Array<{
    url: string;
    issueType: string;
    statusCode: number;
    inboundLinks: number;
  }>;
}

export interface CrossToolComparison {
  gscFinalizedClicks: number;
  gscPreliminaryClicks: number;
  gscCombinedClicks: number;
  ga4OrganicSessions: number;
  ga4TotalSessions: number;
  ga4KeyEvents: number;
  cloudflareEdgeRequests: number;
  cloudflareSearchBotRequests: number;
  cloudflareCacheHitRate: number;
  bingClicks: number;
  bingImpressions: number;
  bingInIndex: number;
  ga4OrganicToGscClickRatio: number | null;
  bingToGscClickSharePct: number | null;
  reconciliationNotes: string[];
}

export interface FourToolSiteOverview {
  scope: "site";
  site: {
    id: string;
    clientId: string;
    clientName: string;
    hostname: string;
    syncStatus: string;
    isDemo: boolean;
    lastSyncAt: string | null;
  };
  dateRange: string;
  comparisonRange: string;
  requestedSources: ToolSourceKey[];
  includePreliminary: boolean;
  gsc: GscToolPayload;
  ga4: Ga4ToolPayload;
  cloudflare: CloudflareToolPayload;
  bing: BingToolPayload;
  crossToolComparison: CrossToolComparison;
}

export interface FourToolPortfolioOverview {
  scope: "portfolio";
  authorizedClientCount: number;
  siteCount: number;
  dateRange: string;
  comparisonRange: string;
  requestedSources: ToolSourceKey[];
  includePreliminary: boolean;
  gsc: GscToolPayload;
  ga4: Ga4ToolPayload;
  cloudflare: CloudflareToolPayload;
  bing: BingToolPayload;
  crossToolComparison: CrossToolComparison;
  perSiteSummary: Array<{
    siteId: string;
    clientId: string;
    clientName: string;
    hostname: string;
    gscFinalizedClicks: number;
    gscPreliminaryClicks: number;
    ga4OrganicSessions: number;
    ga4KeyEvents: number;
    cloudflareEdgeRequests: number;
    cloudflareCacheHitRate: number;
    bingClicks: number;
    statuses: Record<ToolSourceKey, ToolDataStatus>;
  }>;
}

function normalizeSources(sources?: ToolSourceKey[]): ToolSourceKey[] {
  if (!sources || sources.length === 0) return [...ALL_TOOL_SOURCES];
  const valid = new Set<ToolSourceKey>();
  for (const s of sources) {
    if (ALL_TOOL_SOURCES.includes(s)) valid.add(s);
  }
  return valid.size > 0 ? Array.from(valid) : [...ALL_TOOL_SOURCES];
}

function resolveToolStatus(params: {
  hasData: boolean;
  isConfigured: boolean;
  isDemo: boolean;
  syncStatus: string;
  hasPreliminary?: boolean;
}): ToolDataStatus {
  if (params.syncStatus === "SYNCING") return "syncing";
  if (!params.isConfigured && !params.hasData) return "disconnected";
  if (!params.hasData) return "empty";
  if (params.isDemo) return "demo";
  if (params.hasPreliminary) return "preliminary";
  return "live";
}

function buildCrossToolComparison(params: {
  gsc: GscToolPayload;
  ga4: Ga4ToolPayload;
  cloudflare: CloudflareToolPayload;
  bing: BingToolPayload;
}): CrossToolComparison {
  const { gsc, ga4, cloudflare, bing } = params;
  const gscFin = gsc.finalized.clicks;
  const gscPre = gsc.preliminary.clicks;
  const gscComb = gsc.combined.clicks;
  const ga4Org = ga4.metrics.organicSessions;
  const bingClicks = bing.metrics.clicks;

  const ga4OrganicToGscClickRatio =
    gscFin > 0 && ga4Org > 0 ? Number((ga4Org / gscFin).toFixed(2)) : null;
  const searchEngineClicks = gscFin + bingClicks;
  const bingToGscClickSharePct =
    searchEngineClicks > 0
      ? Number(((bingClicks / searchEngineClicks) * 100).toFixed(1))
      : null;

  const reconciliationNotes = [
    "Each tool's metrics remain strictly attributed to its source — GSC clicks, GA4 sessions, Cloudflare edge HTTP requests, and Bing clicks are never summed together.",
    gsc.preliminary.daysCount > 0
      ? `GSC separates ${gsc.finalized.daysCount} finalized days (${gscFin.toLocaleString()} clicks) from ${gsc.preliminary.daysCount} fresh/preliminary days (${gscPre.toLocaleString()} clicks, subject to revision) for transparent reporting.`
      : `GSC reflects ${gsc.finalized.daysCount} finalized days (${gscFin.toLocaleString()} clicks); no preliminary days are currently in window.`,
    "Cloudflare edge requests count all HTTP hits (HTML, assets, APIs, bots), whereas GA4 counts JavaScript-tracked user sessions and GSC/Bing count search-result clicks.",
  ];

  return {
    gscFinalizedClicks: gscFin,
    gscPreliminaryClicks: gscPre,
    gscCombinedClicks: gscComb,
    ga4OrganicSessions: ga4Org,
    ga4TotalSessions: ga4.metrics.totalSessions,
    ga4KeyEvents: ga4.metrics.keyEvents,
    cloudflareEdgeRequests: cloudflare.metrics.totalRequests,
    cloudflareSearchBotRequests: cloudflare.metrics.searchBotRequests,
    cloudflareCacheHitRate: cloudflare.metrics.cacheHitRate,
    bingClicks,
    bingImpressions: bing.metrics.impressions,
    bingInIndex: bing.metrics.inIndex,
    ga4OrganicToGscClickRatio,
    bingToGscClickSharePct,
    reconciliationNotes,
  };
}

/**
 * Canonical 4-tool overview for a single authorized site.
 * Always returns all 4 tools (`gsc`, `ga4`, `cloudflare`, `bing`) with explicit statuses,
 * GSC finalized + fresh/preliminary separation, and clean cross-tool reconciliation.
 */
export async function getFourToolSiteOverview(
  user: AuthContext,
  siteId: string,
  options: DateRangeOptions & {
    sources?: ToolSourceKey[];
    includePreliminary?: boolean;
    topLimit?: number;
  } = {}
): Promise<FourToolSiteOverview> {
  await assertSiteAccess(user, siteId, "view_analytics");
  const requestedSources = normalizeSources(options.sources);
  const includePreliminary = options.includePreliminary ?? true;
  const topLimit = Math.min(options.topLimit ?? 8, 25);

  const site = await prisma.site.findUniqueOrThrow({
    where: { id: siteId },
    include: { client: true },
  });

  const win = await resolveSiteDateWindow(siteId, options);
  const minDate =
    win.previousStart < win.currentStart ? win.previousStart : win.currentStart;

  // Query up to the absolute latest date available so fresh/preliminary GSC days after
  // `win.currentEnd` are preserved and explicitly labeled instead of hidden!
  const [
    gscDailyAll,
    gscQueryRows,
    gscPageRows,
    ga4DailyRows,
    ga4ChannelRows,
    ga4LandingPages,
    cfEdgeRows,
    cfCrawlerRows,
    cfUrlStats,
    bingDailyRows,
    bingQueryRows,
    bingPageRows,
    bingIssues,
  ] = await Promise.all([
    prisma.gscDailyTotal.findMany({
      where: {
        siteId,
        searchType: "WEB",
        date: { gte: minDate },
      },
      orderBy: { date: "asc" },
    }),
    prisma.gscQueryFact.findMany({
      where: {
        siteId,
        searchType: "WEB",
        date: { gte: win.currentStart },
        ...(includePreliminary ? {} : { isProvisional: false }),
      },
    }),
    prisma.gscPageFact.findMany({
      where: {
        siteId,
        date: { gte: win.currentStart },
        ...(includePreliminary ? {} : { isProvisional: false }),
      },
    }),
    prisma.ga4DailyFact.findMany({
      where: { siteId, date: { gte: minDate } },
      orderBy: { date: "asc" },
    }),
    prisma.ga4ChannelFact.findMany({
      where: { siteId, date: { gte: minDate } },
    }),
    prisma.ga4LandingPageFact.findMany({
      where: {
        siteId,
        date: { gte: win.currentStart, lte: win.currentEnd },
      },
      orderBy: { sessions: "desc" },
    }),
    prisma.cloudflareEdgeDailyFact.findMany({
      where: { siteId, date: { gte: minDate } },
      orderBy: { date: "asc" },
    }),
    prisma.crawlerLogSummary.findMany({
      where: { siteId, date: { gte: win.currentStart } },
      orderBy: { date: "asc" },
    }),
    prisma.crawlerUrlStat.findMany({
      where: { siteId },
      orderBy: { requests: "desc" },
      take: topLimit,
    }),
    prisma.bingDailyFact.findMany({
      where: { siteId, date: { gte: minDate } },
      orderBy: { date: "asc" },
    }),
    prisma.bingQueryFact.findMany({
      where: { siteId, date: { gte: win.currentStart } },
    }),
    prisma.bingPageFact.findMany({
      where: { siteId, date: { gte: win.currentStart } },
    }),
    prisma.bingIssueFact.findMany({
      where: { siteId },
      orderBy: { inboundLinks: "desc" },
      take: topLimit,
    }),
  ]);

  const isDemo = site.client.isDemo;
  const lastSyncIso = site.lastSyncAt ? site.lastSyncAt.toISOString() : null;

  // ---------- 1. GOOGLE SEARCH CONSOLE (FINALIZED + PRELIMINARY) ----------
  const gscPrevRows = gscDailyAll.filter(
    (r) => r.date >= win.previousStart && r.date <= win.previousEnd
  );
  const gscFinalizedRows = gscDailyAll.filter(
    (r) => r.date >= win.currentStart && r.date <= win.currentEnd && !r.isProvisional
  );
  const gscPreliminaryRows = includePreliminary
    ? gscDailyAll.filter((r) => r.date >= win.currentStart && r.isProvisional)
    : [];
  const gscCurrentAllRows = includePreliminary
    ? [...gscFinalizedRows, ...gscPreliminaryRows].sort((a, b) =>
        a.date.localeCompare(b.date)
      )
    : gscFinalizedRows;

  const gscPrevAgg = aggregateMetrics(gscPrevRows, { includeProvisional: true });
  const gscFinAgg = aggregateMetrics(gscFinalizedRows, { includeProvisional: false });
  const gscPreAgg = aggregateMetrics(gscPreliminaryRows, { includeProvisional: true });
  const gscCombAgg = aggregateMetrics(gscCurrentAllRows, { includeProvisional: true });

  const gscQueryMap = new Map<
    string,
    {
      clicks: number;
      impressions: number;
      positionSum: number;
      isBranded: boolean;
      hasPreliminaryData: boolean;
    }
  >();
  for (const q of gscQueryRows) {
    const cur = gscQueryMap.get(q.query) ?? {
      clicks: 0,
      impressions: 0,
      positionSum: 0,
      isBranded: q.isBranded,
      hasPreliminaryData: false,
    };
    cur.clicks += q.clicks;
    cur.impressions += q.impressions;
    cur.positionSum += q.positionSum;
    if (q.isProvisional) cur.hasPreliminaryData = true;
    gscQueryMap.set(q.query, cur);
  }
  const gscTopQueries = Array.from(gscQueryMap.entries())
    .map(([query, v]) => ({
      query,
      clicks: v.clicks,
      impressions: v.impressions,
      ctr: computeCtr(v.clicks, v.impressions),
      weightedPosition: computeWeightedPosition(v.positionSum, v.impressions),
      isBranded: v.isBranded,
      hasPreliminaryData: v.hasPreliminaryData,
    }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, topLimit);

  const gscPageMap = new Map<
    string,
    {
      pageType: string;
      clicks: number;
      impressions: number;
      positionSum: number;
      hasPreliminaryData: boolean;
    }
  >();
  for (const p of gscPageRows) {
    const cur = gscPageMap.get(p.pageUrl) ?? {
      pageType: p.pageType,
      clicks: 0,
      impressions: 0,
      positionSum: 0,
      hasPreliminaryData: false,
    };
    cur.clicks += p.clicks;
    cur.impressions += p.impressions;
    cur.positionSum += p.positionSum;
    if (p.isProvisional) cur.hasPreliminaryData = true;
    gscPageMap.set(p.pageUrl, cur);
  }
  const gscTopPages = Array.from(gscPageMap.entries())
    .map(([pageUrl, v]) => ({
      pageUrl,
      pageType: v.pageType,
      clicks: v.clicks,
      impressions: v.impressions,
      ctr: computeCtr(v.clicks, v.impressions),
      weightedPosition: computeWeightedPosition(v.positionSum, v.impressions),
      hasPreliminaryData: v.hasPreliminaryData,
    }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, topLimit);

  const gscPreDates = gscPreliminaryRows.map((r) => r.date);
  const gscCombinedEnd =
    gscCurrentAllRows[gscCurrentAllRows.length - 1]?.date ?? win.currentEnd;

  const gscPayload: GscToolPayload = {
    source: "gsc",
    label: "Google Search Console",
    status: resolveToolStatus({
      hasData: gscCurrentAllRows.length > 0,
      isConfigured: Boolean(site.gscProperty),
      isDemo,
      syncStatus: site.syncStatus,
      hasPreliminary: gscPreliminaryRows.length > 0,
    }),
    dataState:
      gscFinalizedRows.length > 0 && gscPreliminaryRows.length > 0
        ? "finalized_and_preliminary"
        : gscFinalizedRows.length > 0
          ? "finalized_only"
          : gscPreliminaryRows.length > 0
            ? "preliminary_only"
            : "empty",
    property: site.gscProperty,
    lastSyncAt: lastSyncIso,
    isDemo,
    finalized: {
      clicks: gscFinAgg.clicks,
      impressions: gscFinAgg.impressions,
      ctr: gscFinAgg.ctr,
      weightedPosition: gscFinAgg.weightedPosition,
      daysCount: gscFinalizedRows.length,
      dateRange: `${win.currentStart} to ${win.currentEnd}`,
      previousClicks: gscPrevAgg.clicks,
      clicksDeltaPct: computeDeltaPct(gscFinAgg.clicks, gscPrevAgg.clicks),
      impressionsDeltaPct: computeDeltaPct(gscFinAgg.impressions, gscPrevAgg.impressions),
      positionDelta:
        gscPrevAgg.weightedPosition > 0 && gscFinAgg.weightedPosition > 0
          ? Number((gscPrevAgg.weightedPosition - gscFinAgg.weightedPosition).toFixed(2))
          : 0,
    },
    preliminary: {
      clicks: gscPreAgg.clicks,
      impressions: gscPreAgg.impressions,
      ctr: gscPreAgg.ctr,
      weightedPosition: gscPreAgg.weightedPosition,
      daysCount: gscPreliminaryRows.length,
      dateRange:
        gscPreDates.length > 0
          ? `${gscPreDates[0]} to ${gscPreDates[gscPreDates.length - 1]}`
          : null,
      dates: gscPreDates,
    },
    combined: {
      clicks: gscCombAgg.clicks,
      impressions: gscCombAgg.impressions,
      ctr: gscCombAgg.ctr,
      weightedPosition: gscCombAgg.weightedPosition,
      daysCount: gscCurrentAllRows.length,
      dateRange: `${win.currentStart} to ${gscCombinedEnd}`,
      note:
        gscPreliminaryRows.length > 0
          ? `Includes ${gscFinalizedRows.length} finalized days + ${gscPreliminaryRows.length} fresh/preliminary days (subject to Google processing revision).`
          : `All ${gscFinalizedRows.length} days in range are finalized.`,
    },
    dailySeries: gscCurrentAllRows.map((d, idx) => ({
      date: d.date,
      clicks: d.clicks,
      impressions: d.impressions,
      ctr: computeCtr(d.clicks, d.impressions),
      weightedPosition: computeWeightedPosition(d.positionSum, d.impressions),
      dataState: d.isProvisional ? "preliminary" : "finalized",
      isProvisional: d.isProvisional,
      previousClicks: gscPrevRows[idx]?.clicks ?? null,
    })),
    topQueries: gscTopQueries,
    topPages: gscTopPages,
  };

  // ---------- 2. GOOGLE ANALYTICS 4 (GA4) ----------
  const ga4Curr = ga4DailyRows.filter((r) => r.date >= win.currentStart && r.date <= win.currentEnd);
  const ga4Prev = ga4DailyRows.filter(
    (r) => r.date >= win.previousStart && r.date <= win.previousEnd
  );

  const sumGa4 = (rows: typeof ga4Curr) => {
    const totalSessions = rows.reduce((s, r) => s + r.sessions, 0);
    const users = rows.reduce((s, r) => s + r.users, 0);
    const views = rows.reduce((s, r) => s + r.views, 0);
    const keyEvents = rows.reduce((s, r) => s + r.keyEvents, 0);
    const revenue = rows.reduce((s, r) => s + r.revenue, 0);
    const engagementRate =
      rows.length > 0
        ? rows.reduce((s, r) => s + r.engagementRate, 0) / rows.length
        : 0;
    const avgSessionSec =
      rows.length > 0
        ? Math.round(rows.reduce((s, r) => s + r.avgSessionSec, 0) / rows.length)
        : 0;
    return {
      totalSessions,
      users,
      views,
      keyEvents,
      revenue,
      engagementRate,
      bounceRate: rows.length > 0 ? Math.max(0, 1 - engagementRate) : 0,
      avgSessionSec,
    };
  };

  const ga4CurrTotals = sumGa4(ga4Curr);
  const ga4PrevTotals = sumGa4(ga4Prev);

  const chMap = new Map<
    string,
    { sessions: number; prevSessions: number; keyEvents: number; isAi: boolean }
  >();
  let aiReferralSessions = 0;
  for (const r of ga4ChannelRows) {
    if (r.date > win.currentEnd) continue;
    const isCur = r.date >= win.currentStart;
    const entry = chMap.get(r.channel) ?? {
      sessions: 0,
      prevSessions: 0,
      keyEvents: 0,
      isAi: r.isAiReferral,
    };
    if (isCur) {
      entry.sessions += r.sessions;
      entry.keyEvents += r.keyEvents;
      if (r.isAiReferral) aiReferralSessions += r.sessions;
    } else if (r.date >= win.previousStart && r.date <= win.previousEnd) {
      entry.prevSessions += r.sessions;
    }
    chMap.set(r.channel, entry);
  }
  const totalChSessions = Math.max(
    1,
    Array.from(chMap.values()).reduce((s, c) => s + c.sessions, 0)
  );
  const ga4Channels = Array.from(chMap.entries())
    .map(([name, v]) => ({
      name,
      sessions: v.sessions,
      keyEvents: v.keyEvents,
      share: v.sessions / totalChSessions,
      deltaPct: computeDeltaPct(v.sessions, v.prevSessions),
    }))
    .sort((a, b) => b.sessions - a.sessions);

  const organicChannel = ga4Channels.find((c) =>
    c.name.toLowerCase().includes("organic search")
  );
  const organicSessions = organicChannel?.sessions ?? 0;

  const ga4Payload: Ga4ToolPayload = {
    source: "ga4",
    label: "Google Analytics 4",
    status: resolveToolStatus({
      hasData: ga4Curr.length > 0,
      isConfigured: Boolean(site.ga4Property),
      isDemo,
      syncStatus: site.syncStatus,
    }),
    property: site.ga4Property,
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    lastSyncAt: lastSyncIso,
    isDemo,
    metrics: {
      organicSessions,
      totalSessions: ga4CurrTotals.totalSessions,
      organicSharePct:
        ga4CurrTotals.totalSessions > 0
          ? Number(((organicSessions / ga4CurrTotals.totalSessions) * 100).toFixed(1))
          : 0,
      users: ga4CurrTotals.users,
      views: ga4CurrTotals.views,
      engagementRate: Number(ga4CurrTotals.engagementRate.toFixed(4)),
      bounceRate: Number(ga4CurrTotals.bounceRate.toFixed(4)),
      avgSessionSec: ga4CurrTotals.avgSessionSec,
      keyEvents: ga4CurrTotals.keyEvents,
      revenue: Math.round(ga4CurrTotals.revenue),
      aiReferralSessions,
    },
    deltas: {
      sessionsPct: computeDeltaPct(
        ga4CurrTotals.totalSessions,
        ga4PrevTotals.totalSessions
      ),
      usersPct: computeDeltaPct(ga4CurrTotals.users, ga4PrevTotals.users),
      keyEventsPct: computeDeltaPct(ga4CurrTotals.keyEvents, ga4PrevTotals.keyEvents),
      revenuePct: computeDeltaPct(ga4CurrTotals.revenue, ga4PrevTotals.revenue),
    },
    channels: ga4Channels,
    topLandingPages: (() => {
      const lpMap = new Map<
        string,
        { pagePath: string; pageTitle: string; sessions: number; keyEvents: number; is404: boolean }
      >();
      for (const p of ga4LandingPages) {
        const cur = lpMap.get(p.pagePath);
        if (cur) {
          cur.sessions += p.sessions;
          cur.keyEvents += p.keyEvents;
          cur.is404 = cur.is404 || p.is404;
          if (!cur.pageTitle && p.pageTitle) cur.pageTitle = p.pageTitle;
        } else {
          lpMap.set(p.pagePath, {
            pagePath: p.pagePath,
            pageTitle: p.pageTitle,
            sessions: p.sessions,
            keyEvents: p.keyEvents,
            is404: p.is404,
          });
        }
      }
      return Array.from(lpMap.values())
        .filter((p) => !p.is404)
        .sort((a, b) => b.sessions - a.sessions)
        .slice(0, topLimit);
    })(),
    notFoundPagesCount: new Set(
      ga4LandingPages.filter((p) => p.is404).map((p) => p.pagePath)
    ).size,
  };

  // ---------- 3. CLOUDFLARE EDGE & BOTS ----------
  const cfCurr = cfEdgeRows.filter(
    (r) => r.date >= win.currentStart && r.date <= win.currentEnd
  );
  const cfPrev = cfEdgeRows.filter(
    (r) => r.date >= win.previousStart && r.date <= win.previousEnd
  );

  const sumCf = (rows: typeof cfCurr) => {
    const totalRequests = rows.reduce((s, r) => s + r.totalRequests, 0);
    const cachedRequests = rows.reduce((s, r) => s + r.cachedRequests, 0);
    const bandwidthBytes = rows.reduce((s, r) => s + r.bandwidthBytes, 0);
    const cachedBytes = rows.reduce((s, r) => s + r.cachedBytes, 0);
    const status2xx = rows.reduce((s, r) => s + r.status2xx, 0);
    const status3xx = rows.reduce((s, r) => s + r.status3xx, 0);
    const status4xx = rows.reduce((s, r) => s + r.status4xx, 0);
    const status5xx = rows.reduce((s, r) => s + r.status5xx, 0);
    const threatsBlocked = rows.reduce((s, r) => s + r.threats, 0);
    const avgEdgeResponseMs =
      rows.length > 0
        ? Math.round(rows.reduce((s, r) => s + r.avgEdgeResponseMs, 0) / rows.length)
        : 0;
    const cacheHitRate = totalRequests > 0 ? cachedRequests / totalRequests : 0;
    const availabilityPct =
      totalRequests > 0
        ? Number((((totalRequests - status5xx) / totalRequests) * 100).toFixed(3))
        : 100;
    return {
      totalRequests,
      cachedRequests,
      bandwidthBytes,
      cachedBytes,
      cacheHitRate,
      availabilityPct,
      avgEdgeResponseMs,
      threatsBlocked,
      status2xx,
      status3xx,
      status4xx,
      status5xx,
    };
  };

  const cfCurrTotals = sumCf(cfCurr);
  const cfPrevTotals = sumCf(cfPrev);

  // Bot & crawler activity from CrawlerLogSummary
  const botMap = new Map<
    string,
    {
      botFamily: string;
      botCategory: string;
      verified: boolean;
      requests: number;
      urlsCrawled: number;
    }
  >();
  let totalBotRequests = 0;
  let searchBotRequests = 0;
  let aiBotRequests = 0;
  let fallbackBotS2 = 0;
  let fallbackBotS3 = 0;
  let fallbackBotS4 = 0;
  let fallbackBotS5 = 0;

  for (const l of cfCrawlerRows) {
    if (l.date > win.currentEnd) continue;
    totalBotRequests += l.requests;
    if (l.botCategory === "SEARCH") searchBotRequests += l.requests;
    if (l.botCategory === "AI_ASSISTANT" || l.botCategory === "AI_TRAINING") {
      aiBotRequests += l.requests;
    }
    fallbackBotS2 += l.status2xx;
    fallbackBotS3 += l.status3xx;
    fallbackBotS4 += l.status4xx;
    fallbackBotS5 += l.status5xx;

    const existing = botMap.get(l.botFamily) ?? {
      botFamily: l.botFamily,
      botCategory: l.botCategory,
      verified: l.verified,
      requests: 0,
      urlsCrawled: 0,
    };
    existing.requests += l.requests;
    existing.urlsCrawled += l.urlsCrawled;
    botMap.set(l.botFamily, existing);
  }

  const cfHasEdge = cfCurr.length > 0;
  const cfHasBots = cfCrawlerRows.length > 0;
  const cfEffectiveTotal = cfHasEdge ? cfCurrTotals.totalRequests : totalBotRequests;

  const cloudflarePayload: CloudflareToolPayload = {
    source: "cloudflare",
    label: "Cloudflare Edge & Bots",
    status: resolveToolStatus({
      hasData: cfHasEdge || cfHasBots,
      isConfigured: Boolean(site.logServerType === "CLOUDFLARE" || site.logServerType),
      isDemo,
      syncStatus: site.syncStatus,
    }),
    serverType: site.logServerType,
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    lastSyncAt: lastSyncIso,
    isDemo,
    metrics: {
      totalRequests: cfEffectiveTotal,
      bandwidthBytes: cfCurrTotals.bandwidthBytes,
      cachedRequests: cfCurrTotals.cachedRequests,
      cachedBytes: cfCurrTotals.cachedBytes,
      cacheHitRate: Number(cfCurrTotals.cacheHitRate.toFixed(4)),
      availabilityPct: cfHasEdge
        ? cfCurrTotals.availabilityPct
        : cfEffectiveTotal > 0
          ? Number((((cfEffectiveTotal - fallbackBotS5) / cfEffectiveTotal) * 100).toFixed(3))
          : 100,
      avgEdgeResponseMs: cfCurrTotals.avgEdgeResponseMs,
      threatsBlocked: cfCurrTotals.threatsBlocked,
      status2xx: cfHasEdge ? cfCurrTotals.status2xx : fallbackBotS2,
      status3xx: cfHasEdge ? cfCurrTotals.status3xx : fallbackBotS3,
      status4xx: cfHasEdge ? cfCurrTotals.status4xx : fallbackBotS4,
      status5xx: cfHasEdge ? cfCurrTotals.status5xx : fallbackBotS5,
      totalBotRequests,
      searchBotRequests,
      aiBotRequests,
    },
    deltas: {
      requestsPct: computeDeltaPct(
        cfCurrTotals.totalRequests,
        cfPrevTotals.totalRequests
      ),
      cacheHitRateDeltaPp: Number(
        ((cfCurrTotals.cacheHitRate - cfPrevTotals.cacheHitRate) * 100).toFixed(2)
      ),
    },
    botBreakdown: Array.from(botMap.values()).sort((a, b) => b.requests - a.requests),
    topUrls: cfUrlStats.map((u) => ({
      url: u.url,
      requests: u.requests,
      changePct: u.changePct,
      statusCode: u.statusCode,
      googleIndexStatus: u.googleIndexStatus,
    })),
    dailySeries: cfCurr.map((r) => ({
      date: r.date,
      totalRequests: r.totalRequests,
      cachedRequests: r.cachedRequests,
      cacheHitRate:
        r.totalRequests > 0
          ? Number((r.cachedRequests / r.totalRequests).toFixed(4))
          : 0,
      status2xx: r.status2xx,
      status3xx: r.status3xx,
      status4xx: r.status4xx,
      status5xx: r.status5xx,
    })),
  };

  // ---------- 4. BING WEBMASTER TOOLS ----------
  const bingCurr = bingDailyRows.filter(
    (r) => r.date >= win.currentStart && r.date <= win.currentEnd
  );
  const bingPrev = bingDailyRows.filter(
    (r) => r.date >= win.previousStart && r.date <= win.previousEnd
  );

  const sumBing = (rows: typeof bingCurr) => {
    const clicks = rows.reduce((s, r) => s + r.clicks, 0);
    const impressions = rows.reduce((s, r) => s + r.impressions, 0);
    const positionSum = rows.reduce((s, r) => s + r.positionSum, 0);
    const pagesCrawled = rows.reduce((s, r) => s + r.pagesCrawled, 0);
    const crawlErrors = rows.reduce((s, r) => s + r.crawlErrors, 0);
    const latest = rows[rows.length - 1];
    return {
      clicks,
      impressions,
      ctr: computeCtr(clicks, impressions),
      weightedPosition: computeWeightedPosition(positionSum, impressions),
      inIndex: latest?.inIndex ?? 0,
      pagesCrawled,
      crawlErrors,
      inboundLinks: latest?.inboundLinks ?? 0,
    };
  };

  const bingCurrTotals = sumBing(bingCurr);
  const bingPrevTotals = sumBing(bingPrev);

  const bqMap = new Map<
    string,
    { clicks: number; impressions: number; positionSum: number }
  >();
  for (const r of bingQueryRows) {
    if (r.date > win.currentEnd) continue;
    const cur = bqMap.get(r.query) ?? { clicks: 0, impressions: 0, positionSum: 0 };
    cur.clicks += r.clicks;
    cur.impressions += r.impressions;
    cur.positionSum += r.positionSum;
    bqMap.set(r.query, cur);
  }
  const bingTopQueries = Array.from(bqMap.entries())
    .map(([query, v]) => ({
      query,
      clicks: v.clicks,
      impressions: v.impressions,
      ctr: computeCtr(v.clicks, v.impressions),
      weightedPosition: computeWeightedPosition(v.positionSum, v.impressions),
    }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, topLimit);

  const bpMap = new Map<
    string,
    { clicks: number; impressions: number; positionSum: number }
  >();
  for (const r of bingPageRows) {
    if (r.date > win.currentEnd) continue;
    const cur = bpMap.get(r.pageUrl) ?? { clicks: 0, impressions: 0, positionSum: 0 };
    cur.clicks += r.clicks;
    cur.impressions += r.impressions;
    cur.positionSum += r.positionSum;
    bpMap.set(r.pageUrl, cur);
  }
  const bingTopPages = Array.from(bpMap.entries())
    .map(([pageUrl, v]) => ({
      pageUrl,
      clicks: v.clicks,
      impressions: v.impressions,
      ctr: computeCtr(v.clicks, v.impressions),
      weightedPosition: computeWeightedPosition(v.positionSum, v.impressions),
    }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, topLimit);

  const bingPayload: BingToolPayload = {
    source: "bing",
    label: "Bing Webmaster Tools",
    status: resolveToolStatus({
      hasData: bingCurr.length > 0,
      isConfigured: Boolean(site.bingProperty),
      isDemo,
      syncStatus: site.syncStatus,
    }),
    property: site.bingProperty,
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    lastSyncAt: lastSyncIso,
    isDemo,
    metrics: bingCurrTotals,
    deltas: {
      clicksPct: computeDeltaPct(bingCurrTotals.clicks, bingPrevTotals.clicks),
      impressionsPct: computeDeltaPct(
        bingCurrTotals.impressions,
        bingPrevTotals.impressions
      ),
      inIndexPct: computeDeltaPct(bingCurrTotals.inIndex, bingPrevTotals.inIndex),
      crawlErrorsPct: computeDeltaPct(
        bingCurrTotals.crawlErrors,
        bingPrevTotals.crawlErrors
      ),
    },
    topQueries: bingTopQueries,
    topPages: bingTopPages,
    issues: bingIssues.map((i) => ({
      url: i.url,
      issueType: i.issueType,
      statusCode: i.statusCode,
      inboundLinks: i.inboundLinks,
    })),
  };

  return {
    scope: "site",
    site: {
      id: site.id,
      clientId: site.clientId,
      clientName: site.client.name,
      hostname: site.hostname,
      syncStatus: site.syncStatus,
      isDemo,
      lastSyncAt: lastSyncIso,
    },
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    comparisonRange: `${win.previousStart} to ${win.previousEnd}`,
    requestedSources,
    includePreliminary,
    gsc: gscPayload,
    ga4: ga4Payload,
    cloudflare: cloudflarePayload,
    bing: bingPayload,
    crossToolComparison: buildCrossToolComparison({
      gsc: gscPayload,
      ga4: ga4Payload,
      cloudflare: cloudflarePayload,
      bing: bingPayload,
    }),
  };
}

/**
 * Canonical 4-tool portfolio overview scoped strictly to the user's authorized clients.
 */
export async function getFourToolPortfolioOverview(
  user: AuthContext,
  options: DateRangeOptions & {
    sources?: ToolSourceKey[];
    includePreliminary?: boolean;
    topLimit?: number;
  } = {}
): Promise<FourToolPortfolioOverview> {
  assertPermission(user, "view_analytics");
  const requestedSources = normalizeSources(options.sources);
  const includePreliminary = options.includePreliminary ?? true;
  const topLimit = Math.min(options.topLimit ?? 8, 25);

  const sites = await prisma.site.findMany({
    where: { clientId: { in: user.authorizedClientIds } },
    select: { id: true, clientId: true },
    orderBy: [{ pinned: "desc" }, { hostname: "asc" }],
  });

  // Batch per-site queries (concurrency 2) so Prisma's 5-connection pool never times out
  const siteOverviews: Awaited<ReturnType<typeof getFourToolSiteOverview>>[] = [];
  for (let i = 0; i < sites.length; i += 2) {
    const batch = sites.slice(i, i + 2);
    const batchRes = await Promise.all(
      batch.map((s) =>
        getFourToolSiteOverview(user, s.id, {
          ...options,
          sources: requestedSources,
          includePreliminary,
          topLimit,
        })
      )
    );
    siteOverviews.push(...batchRes);
  }

  const uniqueClients = new Set(sites.map((s) => s.clientId));
  const first = siteOverviews[0];
  const anyDemo = siteOverviews.some((s) => s.site.isDemo);
  const latestSync =
    siteOverviews
      .map((s) => s.site.lastSyncAt)
      .filter((x): x is string => Boolean(x))
      .sort()
      .pop() ?? null;

  // Aggregate GSC across authorized sites (preserving finalized vs preliminary cleanly)
  const gscFinClicks = siteOverviews.reduce((s, o) => s + o.gsc.finalized.clicks, 0);
  const gscFinImpr = siteOverviews.reduce((s, o) => s + o.gsc.finalized.impressions, 0);
  const gscFinPrevClicks = siteOverviews.reduce(
    (s, o) => s + o.gsc.finalized.previousClicks,
    0
  );
  const gscFinPosWeighted = siteOverviews.reduce(
    (s, o) => s + o.gsc.finalized.weightedPosition * o.gsc.finalized.impressions,
    0
  );

  const gscPreClicks = siteOverviews.reduce((s, o) => s + o.gsc.preliminary.clicks, 0);
  const gscPreImpr = siteOverviews.reduce((s, o) => s + o.gsc.preliminary.impressions, 0);
  const gscPrePosWeighted = siteOverviews.reduce(
    (s, o) => s + o.gsc.preliminary.weightedPosition * o.gsc.preliminary.impressions,
    0
  );
  const gscPreDates = Array.from(
    new Set(siteOverviews.flatMap((o) => o.gsc.preliminary.dates))
  ).sort();

  const gscCombClicks = gscFinClicks + gscPreClicks;
  const gscCombImpr = gscFinImpr + gscPreImpr;

  const gscDailyMap = new Map<
    string,
    {
      clicks: number;
      impressions: number;
      posSum: number;
      isProvisional: boolean;
      previousClicks: number;
      hasPrev: boolean;
    }
  >();
  for (const o of siteOverviews) {
    for (const d of o.gsc.dailySeries) {
      const cur = gscDailyMap.get(d.date) ?? {
        clicks: 0,
        impressions: 0,
        posSum: 0,
        isProvisional: d.isProvisional,
        previousClicks: 0,
        hasPrev: false,
      };
      cur.clicks += d.clicks;
      cur.impressions += d.impressions;
      cur.posSum += d.weightedPosition * d.impressions;
      if (d.isProvisional) cur.isProvisional = true;
      if (d.previousClicks !== null) {
        cur.previousClicks += d.previousClicks;
        cur.hasPrev = true;
      }
      gscDailyMap.set(d.date, cur);
    }
  }

  const gscQueryAgg = new Map<
    string,
    {
      clicks: number;
      impressions: number;
      posSum: number;
      isBranded: boolean;
      hasPreliminaryData: boolean;
    }
  >();
  const gscPageAgg = new Map<
    string,
    {
      pageType: string;
      clicks: number;
      impressions: number;
      posSum: number;
      hasPreliminaryData: boolean;
    }
  >();
  for (const o of siteOverviews) {
    for (const q of o.gsc.topQueries) {
      const cur = gscQueryAgg.get(q.query) ?? {
        clicks: 0,
        impressions: 0,
        posSum: 0,
        isBranded: q.isBranded,
        hasPreliminaryData: false,
      };
      cur.clicks += q.clicks;
      cur.impressions += q.impressions;
      cur.posSum += q.weightedPosition * q.impressions;
      if (q.hasPreliminaryData) cur.hasPreliminaryData = true;
      gscQueryAgg.set(q.query, cur);
    }
    for (const p of o.gsc.topPages) {
      const cur = gscPageAgg.get(p.pageUrl) ?? {
        pageType: p.pageType,
        clicks: 0,
        impressions: 0,
        posSum: 0,
        hasPreliminaryData: false,
      };
      cur.clicks += p.clicks;
      cur.impressions += p.impressions;
      cur.posSum += p.weightedPosition * p.impressions;
      if (p.hasPreliminaryData) cur.hasPreliminaryData = true;
      gscPageAgg.set(p.pageUrl, cur);
    }
  }

  const gscPortfolio: GscToolPayload = {
    source: "gsc",
    label: "Google Search Console",
    status:
      siteOverviews.length === 0
        ? "empty"
        : anyDemo
          ? "demo"
          : gscPreDates.length > 0
            ? "preliminary"
            : "live",
    dataState:
      gscFinClicks > 0 && gscPreDates.length > 0
        ? "finalized_and_preliminary"
        : gscFinClicks > 0
          ? "finalized_only"
          : gscPreDates.length > 0
            ? "preliminary_only"
            : "empty",
    property: `${siteOverviews.length} authorized site(s)`,
    lastSyncAt: latestSync,
    isDemo: anyDemo,
    finalized: {
      clicks: gscFinClicks,
      impressions: gscFinImpr,
      ctr: computeCtr(gscFinClicks, gscFinImpr),
      weightedPosition: computeWeightedPosition(gscFinPosWeighted, gscFinImpr),
      daysCount: first?.gsc.finalized.daysCount ?? 0,
      dateRange: first?.dateRange ?? `Last ${options.days ?? 28}d`,
      previousClicks: gscFinPrevClicks,
      clicksDeltaPct: computeDeltaPct(gscFinClicks, gscFinPrevClicks),
      impressionsDeltaPct:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce(
                  (s, o) => s + o.gsc.finalized.impressionsDeltaPct,
                  0
                ) / siteOverviews.length
              ).toFixed(1)
            )
          : 0,
      positionDelta:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce((s, o) => s + o.gsc.finalized.positionDelta, 0) /
                siteOverviews.length
              ).toFixed(2)
            )
          : 0,
    },
    preliminary: {
      clicks: gscPreClicks,
      impressions: gscPreImpr,
      ctr: computeCtr(gscPreClicks, gscPreImpr),
      weightedPosition: computeWeightedPosition(gscPrePosWeighted, gscPreImpr),
      daysCount: gscPreDates.length,
      dateRange:
        gscPreDates.length > 0
          ? `${gscPreDates[0]} to ${gscPreDates[gscPreDates.length - 1]}`
          : null,
      dates: gscPreDates,
    },
    combined: {
      clicks: gscCombClicks,
      impressions: gscCombImpr,
      ctr: computeCtr(gscCombClicks, gscCombImpr),
      weightedPosition: computeWeightedPosition(
        gscFinPosWeighted + gscPrePosWeighted,
        gscCombImpr
      ),
      daysCount: gscDailyMap.size,
      dateRange: first?.gsc.combined.dateRange ?? `Last ${options.days ?? 28}d`,
      note:
        gscPreDates.length > 0
          ? `Portfolio total combines finalized window (${gscFinClicks.toLocaleString()} clicks) + ${gscPreDates.length} fresh/preliminary days (${gscPreClicks.toLocaleString()} clicks).`
          : "All days in portfolio window are finalized.",
    },
    dailySeries: Array.from(gscDailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({
        date,
        clicks: v.clicks,
        impressions: v.impressions,
        ctr: computeCtr(v.clicks, v.impressions),
        weightedPosition: computeWeightedPosition(v.posSum, v.impressions),
        dataState: v.isProvisional ? "preliminary" : "finalized",
        isProvisional: v.isProvisional,
        previousClicks: v.hasPrev ? v.previousClicks : null,
      })),
    topQueries: Array.from(gscQueryAgg.entries())
      .map(([query, v]) => ({
        query,
        clicks: v.clicks,
        impressions: v.impressions,
        ctr: computeCtr(v.clicks, v.impressions),
        weightedPosition: computeWeightedPosition(v.posSum, v.impressions),
        isBranded: v.isBranded,
        hasPreliminaryData: v.hasPreliminaryData,
      }))
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, topLimit),
    topPages: Array.from(gscPageAgg.entries())
      .map(([pageUrl, v]) => ({
        pageUrl,
        pageType: v.pageType,
        clicks: v.clicks,
        impressions: v.impressions,
        ctr: computeCtr(v.clicks, v.impressions),
        weightedPosition: computeWeightedPosition(v.posSum, v.impressions),
        hasPreliminaryData: v.hasPreliminaryData,
      }))
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, topLimit),
  };

  // Aggregate GA4 across authorized sites
  const ga4TotalSessions = siteOverviews.reduce(
    (s, o) => s + o.ga4.metrics.totalSessions,
    0
  );
  const ga4OrganicSessions = siteOverviews.reduce(
    (s, o) => s + o.ga4.metrics.organicSessions,
    0
  );
  const ga4Users = siteOverviews.reduce((s, o) => s + o.ga4.metrics.users, 0);
  const ga4Views = siteOverviews.reduce((s, o) => s + o.ga4.metrics.views, 0);
  const ga4KeyEvents = siteOverviews.reduce((s, o) => s + o.ga4.metrics.keyEvents, 0);
  const ga4Revenue = siteOverviews.reduce((s, o) => s + o.ga4.metrics.revenue, 0);
  const ga4AiSessions = siteOverviews.reduce(
    (s, o) => s + o.ga4.metrics.aiReferralSessions,
    0
  );
  const ga4EngWeighted =
    ga4TotalSessions > 0
      ? siteOverviews.reduce(
          (s, o) => s + o.ga4.metrics.engagementRate * o.ga4.metrics.totalSessions,
          0
        ) / ga4TotalSessions
      : 0;
  const ga4AvgSec =
    siteOverviews.length > 0
      ? Math.round(
          siteOverviews.reduce((s, o) => s + o.ga4.metrics.avgSessionSec, 0) /
            siteOverviews.length
        )
      : 0;

  const chPortMap = new Map<string, { sessions: number; keyEvents: number }>();
  for (const o of siteOverviews) {
    for (const c of o.ga4.channels) {
      const cur = chPortMap.get(c.name) ?? { sessions: 0, keyEvents: 0 };
      cur.sessions += c.sessions;
      cur.keyEvents += c.keyEvents;
      chPortMap.set(c.name, cur);
    }
  }
  const chPortTotal = Math.max(
    1,
    Array.from(chPortMap.values()).reduce((s, v) => s + v.sessions, 0)
  );

  const ga4Portfolio: Ga4ToolPayload = {
    source: "ga4",
    label: "Google Analytics 4",
    status: ga4TotalSessions === 0 ? "empty" : anyDemo ? "demo" : "live",
    property: `${siteOverviews.filter((o) => Boolean(o.ga4.property)).length} connected GA4 property(ies)`,
    dateRange: first?.dateRange ?? `Last ${options.days ?? 28}d`,
    lastSyncAt: latestSync,
    isDemo: anyDemo,
    metrics: {
      organicSessions: ga4OrganicSessions,
      totalSessions: ga4TotalSessions,
      organicSharePct:
        ga4TotalSessions > 0
          ? Number(((ga4OrganicSessions / ga4TotalSessions) * 100).toFixed(1))
          : 0,
      users: ga4Users,
      views: ga4Views,
      engagementRate: Number(ga4EngWeighted.toFixed(4)),
      bounceRate: Number(Math.max(0, 1 - ga4EngWeighted).toFixed(4)),
      avgSessionSec: ga4AvgSec,
      keyEvents: ga4KeyEvents,
      revenue: ga4Revenue,
      aiReferralSessions: ga4AiSessions,
    },
    deltas: {
      sessionsPct:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce((s, o) => s + o.ga4.deltas.sessionsPct, 0) /
                siteOverviews.length
              ).toFixed(1)
            )
          : 0,
      usersPct:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce((s, o) => s + o.ga4.deltas.usersPct, 0) /
                siteOverviews.length
              ).toFixed(1)
            )
          : 0,
      keyEventsPct:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce((s, o) => s + o.ga4.deltas.keyEventsPct, 0) /
                siteOverviews.length
              ).toFixed(1)
            )
          : 0,
      revenuePct:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce((s, o) => s + o.ga4.deltas.revenuePct, 0) /
                siteOverviews.length
              ).toFixed(1)
            )
          : 0,
    },
    channels: Array.from(chPortMap.entries())
      .map(([name, v]) => ({
        name,
        sessions: v.sessions,
        keyEvents: v.keyEvents,
        share: v.sessions / chPortTotal,
        deltaPct: 0,
      }))
      .sort((a, b) => b.sessions - a.sessions),
    topLandingPages: siteOverviews
      .flatMap((o) =>
        o.ga4.topLandingPages.map((p) => ({
          ...p,
          pagePath: `${o.site.hostname}${p.pagePath.startsWith("/") ? p.pagePath : `/${p.pagePath}`}`,
        }))
      )
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, topLimit),
    notFoundPagesCount: siteOverviews.reduce(
      (s, o) => s + o.ga4.notFoundPagesCount,
      0
    ),
  };

  // Aggregate Cloudflare across authorized sites
  const cfTotalReqs = siteOverviews.reduce(
    (s, o) => s + o.cloudflare.metrics.totalRequests,
    0
  );
  const cfCachedReqs = siteOverviews.reduce(
    (s, o) => s + o.cloudflare.metrics.cachedRequests,
    0
  );
  const cfBytes = siteOverviews.reduce(
    (s, o) => s + o.cloudflare.metrics.bandwidthBytes,
    0
  );
  const cfCachedBytes = siteOverviews.reduce(
    (s, o) => s + o.cloudflare.metrics.cachedBytes,
    0
  );
  const cfS2 = siteOverviews.reduce((s, o) => s + o.cloudflare.metrics.status2xx, 0);
  const cfS3 = siteOverviews.reduce((s, o) => s + o.cloudflare.metrics.status3xx, 0);
  const cfS4 = siteOverviews.reduce((s, o) => s + o.cloudflare.metrics.status4xx, 0);
  const cfS5 = siteOverviews.reduce((s, o) => s + o.cloudflare.metrics.status5xx, 0);
  const cfThreats = siteOverviews.reduce(
    (s, o) => s + o.cloudflare.metrics.threatsBlocked,
    0
  );
  const cfTotalBots = siteOverviews.reduce(
    (s, o) => s + o.cloudflare.metrics.totalBotRequests,
    0
  );
  const cfSearchBots = siteOverviews.reduce(
    (s, o) => s + o.cloudflare.metrics.searchBotRequests,
    0
  );
  const cfAiBots = siteOverviews.reduce(
    (s, o) => s + o.cloudflare.metrics.aiBotRequests,
    0
  );
  const cfAvgMs =
    siteOverviews.length > 0
      ? Math.round(
          siteOverviews.reduce(
            (s, o) => s + o.cloudflare.metrics.avgEdgeResponseMs,
            0
          ) / siteOverviews.length
        )
      : 0;

  const botPortMap = new Map<
    string,
    {
      botFamily: string;
      botCategory: string;
      verified: boolean;
      requests: number;
      urlsCrawled: number;
    }
  >();
  for (const o of siteOverviews) {
    for (const b of o.cloudflare.botBreakdown) {
      const cur = botPortMap.get(b.botFamily) ?? {
        botFamily: b.botFamily,
        botCategory: b.botCategory,
        verified: b.verified,
        requests: 0,
        urlsCrawled: 0,
      };
      cur.requests += b.requests;
      cur.urlsCrawled += b.urlsCrawled;
      botPortMap.set(b.botFamily, cur);
    }
  }

  const cloudflarePortfolio: CloudflareToolPayload = {
    source: "cloudflare",
    label: "Cloudflare Edge & Bots",
    status: cfTotalReqs === 0 ? "empty" : anyDemo ? "demo" : "live",
    serverType: "CLOUDFLARE",
    dateRange: first?.dateRange ?? `Last ${options.days ?? 28}d`,
    lastSyncAt: latestSync,
    isDemo: anyDemo,
    metrics: {
      totalRequests: cfTotalReqs,
      bandwidthBytes: cfBytes,
      cachedRequests: cfCachedReqs,
      cachedBytes: cfCachedBytes,
      cacheHitRate:
        cfTotalReqs > 0 ? Number((cfCachedReqs / cfTotalReqs).toFixed(4)) : 0,
      availabilityPct:
        cfTotalReqs > 0
          ? Number((((cfTotalReqs - cfS5) / cfTotalReqs) * 100).toFixed(3))
          : 100,
      avgEdgeResponseMs: cfAvgMs,
      threatsBlocked: cfThreats,
      status2xx: cfS2,
      status3xx: cfS3,
      status4xx: cfS4,
      status5xx: cfS5,
      totalBotRequests: cfTotalBots,
      searchBotRequests: cfSearchBots,
      aiBotRequests: cfAiBots,
    },
    deltas: {
      requestsPct:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce(
                  (s, o) => s + o.cloudflare.deltas.requestsPct,
                  0
                ) / siteOverviews.length
              ).toFixed(1)
            )
          : 0,
      cacheHitRateDeltaPp:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce(
                  (s, o) => s + o.cloudflare.deltas.cacheHitRateDeltaPp,
                  0
                ) / siteOverviews.length
              ).toFixed(2)
            )
          : 0,
    },
    botBreakdown: Array.from(botPortMap.values()).sort(
      (a, b) => b.requests - a.requests
    ),
    topUrls: siteOverviews
      .flatMap((o) =>
        o.cloudflare.topUrls.map((u) => ({
          ...u,
          url: `${o.site.hostname}${u.url.startsWith("/") ? u.url : `/${u.url}`}`,
        }))
      )
      .sort((a, b) => b.requests - a.requests)
      .slice(0, topLimit),
    dailySeries: [],
  };

  // Aggregate Bing across authorized sites
  const bingClicks = siteOverviews.reduce((s, o) => s + o.bing.metrics.clicks, 0);
  const bingImpr = siteOverviews.reduce((s, o) => s + o.bing.metrics.impressions, 0);
  const bingPosWeighted = siteOverviews.reduce(
    (s, o) => s + o.bing.metrics.weightedPosition * o.bing.metrics.impressions,
    0
  );
  const bingInIndex = siteOverviews.reduce((s, o) => s + o.bing.metrics.inIndex, 0);
  const bingCrawled = siteOverviews.reduce(
    (s, o) => s + o.bing.metrics.pagesCrawled,
    0
  );
  const bingErrors = siteOverviews.reduce(
    (s, o) => s + o.bing.metrics.crawlErrors,
    0
  );
  const bingInLinks = siteOverviews.reduce(
    (s, o) => s + o.bing.metrics.inboundLinks,
    0
  );

  const bingPortfolio: BingToolPayload = {
    source: "bing",
    label: "Bing Webmaster Tools",
    status: bingClicks === 0 && bingImpr === 0 ? "empty" : anyDemo ? "demo" : "live",
    property: `${siteOverviews.filter((o) => Boolean(o.bing.property)).length} connected Bing site(s)`,
    dateRange: first?.dateRange ?? `Last ${options.days ?? 28}d`,
    lastSyncAt: latestSync,
    isDemo: anyDemo,
    metrics: {
      clicks: bingClicks,
      impressions: bingImpr,
      ctr: computeCtr(bingClicks, bingImpr),
      weightedPosition: computeWeightedPosition(bingPosWeighted, bingImpr),
      inIndex: bingInIndex,
      pagesCrawled: bingCrawled,
      crawlErrors: bingErrors,
      inboundLinks: bingInLinks,
    },
    deltas: {
      clicksPct:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce((s, o) => s + o.bing.deltas.clicksPct, 0) /
                siteOverviews.length
              ).toFixed(1)
            )
          : 0,
      impressionsPct:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce((s, o) => s + o.bing.deltas.impressionsPct, 0) /
                siteOverviews.length
              ).toFixed(1)
            )
          : 0,
      inIndexPct:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce((s, o) => s + o.bing.deltas.inIndexPct, 0) /
                siteOverviews.length
              ).toFixed(1)
            )
          : 0,
      crawlErrorsPct:
        siteOverviews.length > 0
          ? Number(
              (
                siteOverviews.reduce((s, o) => s + o.bing.deltas.crawlErrorsPct, 0) /
                siteOverviews.length
              ).toFixed(1)
            )
          : 0,
    },
    topQueries: siteOverviews
      .flatMap((o) => o.bing.topQueries)
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, topLimit),
    topPages: siteOverviews
      .flatMap((o) => o.bing.topPages)
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, topLimit),
    issues: siteOverviews
      .flatMap((o) =>
        o.bing.issues.map((i) => ({
          ...i,
          url: `${o.site.hostname}${i.url.startsWith("/") ? i.url : `/${i.url}`}`,
        }))
      )
      .slice(0, topLimit),
  };

  return {
    scope: "portfolio",
    authorizedClientCount: uniqueClients.size,
    siteCount: siteOverviews.length,
    dateRange: first?.dateRange ?? `Last ${options.days ?? 28}d`,
    comparisonRange: first?.comparisonRange ?? `Previous ${options.days ?? 28}d`,
    requestedSources,
    includePreliminary,
    gsc: gscPortfolio,
    ga4: ga4Portfolio,
    cloudflare: cloudflarePortfolio,
    bing: bingPortfolio,
    crossToolComparison: buildCrossToolComparison({
      gsc: gscPortfolio,
      ga4: ga4Portfolio,
      cloudflare: cloudflarePortfolio,
      bing: bingPortfolio,
    }),
    perSiteSummary: siteOverviews.map((o) => ({
      siteId: o.site.id,
      clientId: o.site.clientId,
      clientName: o.site.clientName,
      hostname: o.site.hostname,
      gscFinalizedClicks: o.gsc.finalized.clicks,
      gscPreliminaryClicks: o.gsc.preliminary.clicks,
      ga4OrganicSessions: o.ga4.metrics.organicSessions,
      ga4KeyEvents: o.ga4.metrics.keyEvents,
      cloudflareEdgeRequests: o.cloudflare.metrics.totalRequests,
      cloudflareCacheHitRate: o.cloudflare.metrics.cacheHitRate,
      bingClicks: o.bing.metrics.clicks,
      statuses: {
        gsc: o.gsc.status,
        ga4: o.ga4.status,
        cloudflare: o.cloudflare.status,
        bing: o.bing.status,
      },
    })),
  };
}
