import { prisma } from "@/lib/db";
import { resolveSiteDateWindow } from "@/lib/semantic/queries";

export function normalizeUrlPath(raw: string): string {
  if (!raw) return "/";
  let p = raw.trim();
  p = p.replace(/^https?:\/\/[^/]+/i, "");
  const qIdx = p.indexOf("?");
  if (qIdx !== -1) p = p.slice(0, qIdx);
  const hIdx = p.indexOf("#");
  if (hIdx !== -1) p = p.slice(0, hIdx);
  if (!p.startsWith("/")) p = `/${p}`;
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p.toLowerCase() || "/";
}

export interface UnifiedFunnelPage {
  path: string;
  fullUrl: string;
  gscClicks: number;
  gscImpressions: number;
  gscAvgPos: number;
  ga4Sessions: number;
  ga4OrganicSessions: number;
  ga4EngagedSessions: number;
  ga4KeyEvents: number;
  ga4Revenue: number;
  is404: boolean;
}

export interface CrossEngineQueryGap {
  query: string;
  bingClicks: number;
  bingImpressions: number;
  bingPos: number;
  gscClicks: number;
  gscImpressions: number;
  gscPos: number | null;
  opportunityReason: string;
}

export interface UnifiedSiteIntelligence {
  siteId: string;
  days: number;
  window: { currentStart: string; currentEnd: string };
  connections: {
    gsc: boolean;
    ga4: boolean;
    bing: boolean;
    cloudflare: boolean;
    ga4HasKeyEvents: boolean;
  };
  gscGa4Funnel: {
    topFunnelPages: UnifiedFunnelPage[];
    zeroConversionLeaks: UnifiedFunnelPage[];
    broken404Leaks: UnifiedFunnelPage[];
    gscClicksTotal: number;
    ga4OrganicSessionsTotal: number;
    trackingRatio: number | null;
    trackingStatus: "healthy" | "ga4_underreporting" | "unavailable";
  };
  gscBingParity: {
    gsc: { clicks: number; impressions: number; ctrPct: number; avgPos: number };
    bing: {
      clicks: number;
      impressions: number;
      ctrPct: number;
      avgPos: number;
      inIndex: number;
      pagesCrawled: number;
      crawlErrors: number;
      inboundLinks: number;
    };
    queryGaps: CrossEngineQueryGap[];
    topBingIssues: Array<{
      url: string;
      issueType: string;
      statusCode: number;
      inboundLinks: number;
    }>;
    urlInspectionSummary: { pass: number; neutral: number; fail: number; total: number };
  };
  cloudflareEdge: {
    totalRequests: number;
    cachedRequests: number;
    cacheHitRatePct: number;
    avgEdgeResponseMs: number;
    status2xx: number;
    status3xx: number;
    status4xx: number;
    status5xx: number;
    threats: number;
    searchBotRequests: number;
    aiBotRequests: number;
    blockedBotRequests: number;
    topBots: Array<{
      botFamily: string;
      botCategory: string;
      verified: boolean;
      requests: number;
      urlsCrawled: number;
      blocked4xx5xx: number;
    }>;
  };
  aiGeoLoop: {
    stage1CfAiBots: {
      requests: number;
      urlsCrawled: number;
      blocked4xx5xx: number;
    };
    stage2Citations: {
      bingAiCitations: number;
      bingCitedPages: number;
      gscGenAiImpressions: number;
      gscGenAiClicks: number;
    };
    stage3Ga4Referral: {
      sessions: number;
      keyEvents: number;
      revenue: number;
      topSources: Array<{ sourceMedium: string; sessions: number; keyEvents: number; revenue: number }>;
    };
  };
}

/**
 * Computes unified cross-source intelligence across GSC, GA4, Bing, and Cloudflare
 * for a given site and window, adhering to strict metric-hygiene rules.
 */
export async function getUnifiedSiteIntelligence(
  siteId: string,
  days = 28
): Promise<UnifiedSiteIntelligence> {
  const win = await resolveSiteDateWindow(siteId, days);
  const dateFilter = { gte: win.currentStart, lte: win.currentEnd };

  // Batch 1 (keep <= 5 concurrent queries for Prisma pool safety)
  const [site, gscDaily, gscPages, ga4Landing, ga4LpChannels] = await Promise.all([
    prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      select: {
        gscProperty: true,
        ga4Property: true,
        bingProperty: true,
        logServerType: true,
      },
    }),
    prisma.gscDailyTotal.findMany({
      where: { siteId, date: dateFilter, searchType: "WEB" },
      select: { clicks: true, impressions: true, positionSum: true },
    }),
    prisma.gscPageFact.findMany({
      where: { siteId, date: dateFilter },
      select: { pageUrl: true, clicks: true, impressions: true, positionSum: true },
    }),
    prisma.ga4LandingPageFact.findMany({
      where: { siteId, date: dateFilter },
      select: { pagePath: true, sessions: true, keyEvents: true, is404: true },
    }),
    prisma.ga4LandingPageChannelFact.findMany({
      where: { siteId, date: dateFilter },
      select: {
        landingPage: true,
        channel: true,
        sessions: true,
        engagedSessions: true,
        keyEvents: true,
        revenue: true,
      },
    }),
  ]);

  // Batch 2
  const [bingDaily, bingIssues, inspections, cfEdge, cfBots] = await Promise.all([
    prisma.bingDailyFact.findMany({
      where: { siteId, date: dateFilter },
      orderBy: { date: "asc" },
    }),
    prisma.bingIssueFact.findMany({
      where: { siteId },
      orderBy: { inboundLinks: "desc" },
      take: 15,
    }),
    prisma.urlInspection.findMany({
      where: { siteId },
      select: { verdict: true },
    }),
    prisma.cloudflareEdgeDailyFact.findMany({
      where: { siteId, date: dateFilter },
    }),
    prisma.crawlerLogSummary.findMany({
      where: { siteId, date: dateFilter },
    }),
  ]);

  // Batch 3
  const [gscQueries, bingQueries, ga4Channels, bingAiDaily, gscGenAi] = await Promise.all([
    prisma.gscQueryFact.findMany({
      where: { siteId, date: dateFilter, searchType: "WEB" },
      select: { query: true, clicks: true, impressions: true, positionSum: true },
    }),
    prisma.bingQueryFact.findMany({
      where: { siteId, date: dateFilter },
      select: { query: true, clicks: true, impressions: true, positionSum: true },
    }),
    prisma.ga4ChannelFact.findMany({
      where: { siteId, date: dateFilter },
      select: {
        channel: true,
        sourceMedium: true,
        isAiReferral: true,
        sessions: true,
        keyEvents: true,
        revenue: true,
      },
    }),
    prisma.bingAiCitationDailyFact.findMany({
      where: { siteId, date: dateFilter },
      select: { citationCount: true, citedPagesCount: true },
    }),
    prisma.gscGenerativeAiDailyFact.findMany({
      where: { siteId, date: dateFilter },
      select: { clicks: true, impressions: true },
    }),
  ]);

  // 1. GSC + GA4 Funnel Join
  const pageMap = new Map<
    string,
    {
      fullUrl: string;
      gscClicks: number;
      gscImpressions: number;
      gscPosSum: number;
      ga4Sessions: number;
      ga4OrganicSessions: number;
      ga4EngagedSessions: number;
      ga4KeyEvents: number;
      ga4Revenue: number;
      is404: boolean;
    }
  >();

  const ensurePage = (path: string, fullUrl?: string) => {
    let row = pageMap.get(path);
    if (!row) {
      row = {
        fullUrl: fullUrl || path,
        gscClicks: 0,
        gscImpressions: 0,
        gscPosSum: 0,
        ga4Sessions: 0,
        ga4OrganicSessions: 0,
        ga4EngagedSessions: 0,
        ga4KeyEvents: 0,
        ga4Revenue: 0,
        is404: false,
      };
      pageMap.set(path, row);
    } else if (fullUrl && fullUrl.startsWith("http") && !row.fullUrl.startsWith("http")) {
      row.fullUrl = fullUrl;
    }
    return row;
  };

  for (const r of gscPages) {
    const p = normalizeUrlPath(r.pageUrl);
    const row = ensurePage(p, r.pageUrl);
    row.gscClicks += r.clicks;
    row.gscImpressions += r.impressions;
    row.gscPosSum += r.positionSum;
  }

  let totalGa4KeyEvents = 0;
  for (const r of ga4Landing) {
    const p = normalizeUrlPath(r.pagePath);
    const row = ensurePage(p);
    row.ga4Sessions += r.sessions;
    row.ga4KeyEvents += r.keyEvents;
    totalGa4KeyEvents += r.keyEvents;
    if (r.is404) row.is404 = true;
  }

  let ga4OrganicFromLp = 0;
  for (const r of ga4LpChannels) {
    const p = normalizeUrlPath(r.landingPage);
    const row = ensurePage(p);
    if (r.channel === "Organic Search") {
      row.ga4OrganicSessions += r.sessions;
      ga4OrganicFromLp += r.sessions;
    }
    row.ga4EngagedSessions += r.engagedSessions;
    row.ga4Revenue += r.revenue;
  }

  const allFunnelPages: UnifiedFunnelPage[] = Array.from(pageMap.entries()).map(([path, v]) => ({
    path,
    fullUrl: v.fullUrl,
    gscClicks: v.gscClicks,
    gscImpressions: v.gscImpressions,
    gscAvgPos: v.gscImpressions > 0 ? v.gscPosSum / v.gscImpressions : 0,
    ga4Sessions: v.ga4Sessions,
    ga4OrganicSessions: v.ga4OrganicSessions,
    ga4EngagedSessions: v.ga4EngagedSessions,
    ga4KeyEvents: v.ga4KeyEvents,
    ga4Revenue: v.ga4Revenue,
    is404: v.is404,
  }));

  const topFunnelPages = [...allFunnelPages]
    .filter((p) => p.gscClicks > 0 || p.ga4Sessions > 0)
    .sort((a, b) => b.gscClicks + b.ga4Sessions - (a.gscClicks + a.ga4Sessions))
    .slice(0, 12);

  const ga4HasKeyEvents = totalGa4KeyEvents > 0;
  const zeroConversionLeaks = ga4HasKeyEvents
    ? allFunnelPages
        .filter((p) => p.ga4Sessions >= 50 && p.gscClicks >= 20 && p.ga4KeyEvents === 0)
        .sort((a, b) => b.ga4Sessions - a.ga4Sessions)
        .slice(0, 8)
    : [];

  const broken404Leaks = allFunnelPages
    .filter((p) => p.is404 && p.gscClicks > 0)
    .sort((a, b) => b.gscClicks - a.gscClicks)
    .slice(0, 8);

  const gscClicksTotal = gscDaily.reduce((s, r) => s + r.clicks, 0);
  const gscImprTotal = gscDaily.reduce((s, r) => s + r.impressions, 0);
  const gscPosSumTotal = gscDaily.reduce((s, r) => s + r.positionSum, 0);

  const ga4OrganicChannelTotal = ga4Channels
    .filter((c) => c.channel === "Organic Search")
    .reduce((s, c) => s + c.sessions, 0);
  const ga4OrganicSessionsTotal = ga4OrganicChannelTotal || ga4OrganicFromLp;

  let trackingRatio: number | null = null;
  let trackingStatus: "healthy" | "ga4_underreporting" | "unavailable" = "unavailable";
  if (gscClicksTotal > 0 && ga4OrganicSessionsTotal > 0) {
    trackingRatio = Number((ga4OrganicSessionsTotal / gscClicksTotal).toFixed(2));
    trackingStatus = trackingRatio < 0.45 ? "ga4_underreporting" : "healthy";
  }

  // 2. GSC + Bing Parity & Query Gaps
  const bingClicksTotal = bingDaily.reduce((s, r) => s + r.clicks, 0);
  const bingImprTotal = bingDaily.reduce((s, r) => s + r.impressions, 0);
  const bingPosSumTotal = bingDaily.reduce((s, r) => s + r.positionSum, 0);
  const latestBing = bingDaily[bingDaily.length - 1];

  const gscQueryAgg = new Map<string, { clicks: number; impressions: number; posSum: number }>();
  for (const r of gscQueries) {
    const k = r.query.toLowerCase();
    const cur = gscQueryAgg.get(k) ?? { clicks: 0, impressions: 0, posSum: 0 };
    cur.clicks += r.clicks;
    cur.impressions += r.impressions;
    cur.posSum += r.positionSum;
    gscQueryAgg.set(k, cur);
  }

  const bingQueryAgg = new Map<string, { raw: string; clicks: number; impressions: number; posSum: number }>();
  for (const r of bingQueries) {
    const k = r.query.toLowerCase();
    const cur = bingQueryAgg.get(k) ?? { raw: r.query, clicks: 0, impressions: 0, posSum: 0 };
    cur.clicks += r.clicks;
    cur.impressions += r.impressions;
    cur.posSum += r.positionSum;
    bingQueryAgg.set(k, cur);
  }

  const queryGaps: CrossEngineQueryGap[] = [];
  for (const [k, b] of bingQueryAgg.entries()) {
    if (b.impressions < 15) continue;
    const bPos = b.impressions > 0 ? b.posSum / b.impressions : 99;
    const g = gscQueryAgg.get(k);
    const gPos = g && g.impressions > 0 ? g.posSum / g.impressions : null;
    if (bPos <= 10 && (gPos === null || gPos > 12)) {
      queryGaps.push({
        query: b.raw,
        bingClicks: b.clicks,
        bingImpressions: b.impressions,
        bingPos: Number(bPos.toFixed(1)),
        gscClicks: g?.clicks ?? 0,
        gscImpressions: g?.impressions ?? 0,
        gscPos: gPos !== null ? Number(gPos.toFixed(1)) : null,
        opportunityReason:
          gPos === null
            ? `Ranks #${bPos.toFixed(1)} on Bing (${b.impressions} impr), not captured in Google top queries`
            : `Ranks #${bPos.toFixed(1)} on Bing vs #${gPos.toFixed(1)} on Google`,
      });
    }
  }
  queryGaps.sort((a, b) => b.bingImpressions - a.bingImpressions);

  let inspPass = 0;
  let inspNeutral = 0;
  let inspFail = 0;
  for (const i of inspections) {
    if (i.verdict === "PASS") inspPass++;
    else if (i.verdict === "FAIL") inspFail++;
    else inspNeutral++;
  }

  // 3. Cloudflare Edge & Crawler Health
  const cfTotals = cfEdge.reduce(
    (acc, r) => {
      acc.totalRequests += r.totalRequests;
      acc.cachedRequests += r.cachedRequests;
      acc.status2xx += r.status2xx;
      acc.status3xx += r.status3xx;
      acc.status4xx += r.status4xx;
      acc.status5xx += r.status5xx;
      acc.threats += r.threats;
      acc.respSum += r.avgEdgeResponseMs;
      acc.days += 1;
      return acc;
    },
    {
      totalRequests: 0,
      cachedRequests: 0,
      status2xx: 0,
      status3xx: 0,
      status4xx: 0,
      status5xx: 0,
      threats: 0,
      respSum: 0,
      days: 0,
    }
  );

  const botAgg = new Map<
    string,
    {
      botFamily: string;
      botCategory: string;
      verified: boolean;
      requests: number;
      urlsCrawled: number;
      blocked4xx5xx: number;
    }
  >();
  let searchBotRequests = 0;
  let aiBotRequests = 0;
  let aiBotUrls = 0;
  let aiBotBlocked = 0;
  let blockedBotRequests = 0;

  for (const b of cfBots) {
    const blocked = b.status4xx + b.status5xx;
    blockedBotRequests += blocked;
    if (b.botCategory === "SEARCH") searchBotRequests += b.requests;
    if (b.botCategory === "AI_ASSISTANT" || b.botCategory === "AI_TRAINING") {
      aiBotRequests += b.requests;
      aiBotUrls += b.urlsCrawled;
      aiBotBlocked += blocked;
    }
    const key = `${b.botFamily}:${b.verified}`;
    const cur = botAgg.get(key) ?? {
      botFamily: b.botFamily,
      botCategory: b.botCategory,
      verified: b.verified,
      requests: 0,
      urlsCrawled: 0,
      blocked4xx5xx: 0,
    };
    cur.requests += b.requests;
    cur.urlsCrawled = Math.max(cur.urlsCrawled, b.urlsCrawled);
    cur.blocked4xx5xx += blocked;
    botAgg.set(key, cur);
  }

  // 4. AI / GEO Attribution Loop
  const aiSourceAgg = new Map<
    string,
    { sourceMedium: string; sessions: number; keyEvents: number; revenue: number }
  >();
  let aiRefSessions = 0;
  let aiRefKeyEvents = 0;
  let aiRefRevenue = 0;
  for (const c of ga4Channels) {
    if (!c.isAiReferral) continue;
    aiRefSessions += c.sessions;
    aiRefKeyEvents += c.keyEvents;
    aiRefRevenue += c.revenue;
    const cur = aiSourceAgg.get(c.sourceMedium) ?? {
      sourceMedium: c.sourceMedium,
      sessions: 0,
      keyEvents: 0,
      revenue: 0,
    };
    cur.sessions += c.sessions;
    cur.keyEvents += c.keyEvents;
    cur.revenue += c.revenue;
    aiSourceAgg.set(c.sourceMedium, cur);
  }

  const gscConnected = Boolean(site.gscProperty) || gscImprTotal > 0;
  const ga4Connected =
    Boolean(site.ga4Property) || ga4Channels.length > 0 || ga4Landing.length > 0;
  const bingConnected = Boolean(site.bingProperty) || bingImprTotal > 0;
  const cfConnected =
    Boolean(site.logServerType) || cfTotals.totalRequests > 0 || cfBots.length > 0;

  return {
    siteId,
    days,
    window: { currentStart: win.currentStart, currentEnd: win.currentEnd },
    connections: {
      gsc: gscConnected,
      ga4: ga4Connected,
      bing: bingConnected,
      cloudflare: cfConnected,
      ga4HasKeyEvents,
    },
    gscGa4Funnel: {
      topFunnelPages,
      zeroConversionLeaks,
      broken404Leaks,
      gscClicksTotal,
      ga4OrganicSessionsTotal,
      trackingRatio,
      trackingStatus,
    },
    gscBingParity: {
      gsc: {
        clicks: gscClicksTotal,
        impressions: gscImprTotal,
        ctrPct: gscImprTotal > 0 ? Number(((gscClicksTotal / gscImprTotal) * 100).toFixed(2)) : 0,
        avgPos: gscImprTotal > 0 ? Number((gscPosSumTotal / gscImprTotal).toFixed(1)) : 0,
      },
      bing: {
        clicks: bingClicksTotal,
        impressions: bingImprTotal,
        ctrPct: bingImprTotal > 0 ? Number(((bingClicksTotal / bingImprTotal) * 100).toFixed(2)) : 0,
        avgPos: bingImprTotal > 0 ? Number((bingPosSumTotal / bingImprTotal).toFixed(1)) : 0,
        inIndex: latestBing?.inIndex ?? 0,
        pagesCrawled: bingDaily.reduce((s, r) => s + r.pagesCrawled, 0),
        crawlErrors: latestBing?.crawlErrors ?? 0,
        inboundLinks: latestBing?.inboundLinks ?? 0,
      },
      queryGaps: queryGaps.slice(0, 8),
      topBingIssues: bingIssues.map((i) => ({
        url: i.url,
        issueType: i.issueType,
        statusCode: i.statusCode,
        inboundLinks: i.inboundLinks,
      })),
      urlInspectionSummary: {
        pass: inspPass,
        neutral: inspNeutral,
        fail: inspFail,
        total: inspections.length,
      },
    },
    cloudflareEdge: {
      totalRequests: cfTotals.totalRequests,
      cachedRequests: cfTotals.cachedRequests,
      cacheHitRatePct:
        cfTotals.totalRequests > 0
          ? Number(((cfTotals.cachedRequests / cfTotals.totalRequests) * 100).toFixed(1))
          : 0,
      avgEdgeResponseMs: cfTotals.days > 0 ? Math.round(cfTotals.respSum / cfTotals.days) : 0,
      status2xx: cfTotals.status2xx,
      status3xx: cfTotals.status3xx,
      status4xx: cfTotals.status4xx,
      status5xx: cfTotals.status5xx,
      threats: cfTotals.threats,
      searchBotRequests,
      aiBotRequests,
      blockedBotRequests,
      topBots: Array.from(botAgg.values())
        .sort((a, b) => b.requests - a.requests)
        .slice(0, 10),
    },
    aiGeoLoop: {
      stage1CfAiBots: {
        requests: aiBotRequests,
        urlsCrawled: aiBotUrls,
        blocked4xx5xx: aiBotBlocked,
      },
      stage2Citations: {
        bingAiCitations: bingAiDaily.reduce((s, r) => s + r.citationCount, 0),
        bingCitedPages: bingAiDaily.reduce((s, r) => Math.max(s, r.citedPagesCount), 0),
        gscGenAiImpressions: gscGenAi.reduce((s, r) => s + r.impressions, 0),
        gscGenAiClicks: gscGenAi.reduce((s, r) => s + r.clicks, 0),
      },
      stage3Ga4Referral: {
        sessions: aiRefSessions,
        keyEvents: aiRefKeyEvents,
        revenue: aiRefRevenue,
        topSources: Array.from(aiSourceAgg.values()).sort((a, b) => b.sessions - a.sessions),
      },
    },
  };
}

export interface UnifiedUrl360Data {
  targetUrl: string;
  normalizedPath: string;
  gsc: {
    clicks: number;
    impressions: number;
    ctrPct: number;
    avgPos: number;
    dailySeries: Array<{ date: string; clicks: number; impressions: number }>;
    topQueries: Array<{ query: string; clicks: number; impressions: number; pos: number }>;
    inspection: {
      verdict: string;
      coverageState: string;
      declaredCanonical: string | null;
      googleCanonical: string | null;
      robotsTxtState: string;
    } | null;
    genAi: { clicks: number; impressions: number };
  };
  ga4: {
    totalSessions: number;
    organicSessions: number;
    aiReferralSessions: number;
    engagedSessions: number;
    keyEvents: number;
    purchases: number;
    revenue: number;
    is404: boolean;
    channels: Array<{ channel: string; sourceMedium: string; sessions: number; keyEvents: number }>;
  };
  bing: {
    clicks: number;
    impressions: number;
    ctrPct: number;
    avgPos: number;
    issues: Array<{ issueType: string; statusCode: number; inboundLinks: number }>;
    aiCitations: number;
  };
  cloudflare: {
    totalBotReads: number;
    bots: Array<{ label: string; requests: number; statusCode: number; verified?: string }>;
  };
}

/**
 * Fetches 360-degree cross-source diagnostics (GSC + GA4 + Bing + Cloudflare)
 * for a single URL on a site.
 */
export async function getUnifiedUrl360(
  siteId: string,
  targetUrl: string,
  days = 28
): Promise<UnifiedUrl360Data> {
  const win = await resolveSiteDateWindow(siteId, days);
  const dateFilter = { gte: win.currentStart, lte: win.currentEnd };
  const normPath = normalizeUrlPath(targetUrl);
  const pathVariants = Array.from(
    new Set([normPath, `${normPath}/`, targetUrl].filter(Boolean))
  );

  // Batch 1 (GSC)
  const [pageFacts, qpFacts, inspection, genAiFacts] = await Promise.all([
    prisma.gscPageFact.findMany({
      where: { siteId, pageUrl: targetUrl, date: dateFilter },
      orderBy: { date: "asc" },
    }),
    prisma.gscQueryPageFact.findMany({
      where: { siteId, pageUrl: targetUrl, date: dateFilter },
      take: 250,
    }),
    prisma.urlInspection.findFirst({
      where: { siteId, url: targetUrl },
    }),
    prisma.gscGenerativeAiDailyFact.findMany({
      where: { siteId, pageUrl: targetUrl, date: dateFilter },
      select: { clicks: true, impressions: true },
    }),
  ]);

  // Batch 2 (GA4 + Bing)
  const [ga4Landing, ga4LpChannels, bingPages, bingIssues, bingAiPages] = await Promise.all([
    prisma.ga4LandingPageFact.findMany({
      where: { siteId, pagePath: { in: pathVariants }, date: dateFilter },
    }),
    prisma.ga4LandingPageChannelFact.findMany({
      where: { siteId, landingPage: { in: pathVariants }, date: dateFilter },
    }),
    prisma.bingPageFact.findMany({
      where: { siteId, pageUrl: targetUrl, date: dateFilter },
    }),
    prisma.bingIssueFact.findMany({
      where: { siteId, url: targetUrl },
    }),
    prisma.bingAiPageCitationFact.findMany({
      where: { siteId, pageUrl: targetUrl },
      select: { citationCount: true },
    }),
  ]);

  // Batch 3 (Cloudflare)
  const [cfStats, cfDailyBots] = await Promise.all([
    prisma.crawlerUrlStat.findMany({
      where: { siteId, url: { in: [targetUrl, ...pathVariants] } },
      orderBy: { requests: "desc" },
    }),
    prisma.crawlerUrlDailyFact.findMany({
      where: { siteId, url: { in: [targetUrl, ...pathVariants] }, date: dateFilter },
    }),
  ]);

  const gscClicks = pageFacts.reduce((s, r) => s + r.clicks, 0);
  const gscImpr = pageFacts.reduce((s, r) => s + r.impressions, 0);
  const gscPosSum = pageFacts.reduce((s, r) => s + r.positionSum, 0);

  const queryAgg = new Map<string, { clicks: number; impressions: number; posSum: number }>();
  for (const r of qpFacts) {
    const cur = queryAgg.get(r.query) ?? { clicks: 0, impressions: 0, posSum: 0 };
    cur.clicks += r.clicks;
    cur.impressions += r.impressions;
    cur.posSum += r.positionSum;
    queryAgg.set(r.query, cur);
  }
  const topQueries = Array.from(queryAgg.entries())
    .map(([query, v]) => ({
      query,
      clicks: v.clicks,
      impressions: v.impressions,
      pos: v.impressions > 0 ? v.posSum / v.impressions : 0,
    }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
    .slice(0, 15);

  let ga4Organic = 0;
  let ga4AiRef = 0;
  let ga4Engaged = 0;
  let ga4Purchases = 0;
  let ga4Revenue = 0;
  const chAgg = new Map<string, { channel: string; sourceMedium: string; sessions: number; keyEvents: number }>();

  for (const r of ga4LpChannels) {
    if (r.channel === "Organic Search") ga4Organic += r.sessions;
    if (r.channel === "AI Referral" || /chatgpt|perplexity|claude|gemini|copilot/i.test(r.sourceMedium)) {
      ga4AiRef += r.sessions;
    }
    ga4Engaged += r.engagedSessions;
    ga4Purchases += r.purchases;
    ga4Revenue += r.revenue;
    const key = `${r.channel}|${r.sourceMedium}`;
    const cur = chAgg.get(key) ?? {
      channel: r.channel,
      sourceMedium: r.sourceMedium,
      sessions: 0,
      keyEvents: 0,
    };
    cur.sessions += r.sessions;
    cur.keyEvents += r.keyEvents;
    chAgg.set(key, cur);
  }

  const bingClicks = bingPages.reduce((s, r) => s + r.clicks, 0);
  const bingImpr = bingPages.reduce((s, r) => s + r.impressions, 0);
  const bingPosSum = bingPages.reduce((s, r) => s + r.positionSum, 0);

  const botRows: Array<{ label: string; requests: number; statusCode: number; verified?: string }> = [];
  if (cfDailyBots.length > 0) {
    const byBot = new Map<string, { requests: number; statusCode: number; verified: string }>();
    for (const r of cfDailyBots) {
      const cur = byBot.get(r.botName) ?? {
        requests: 0,
        statusCode: r.status5xx > 0 ? 500 : r.status4xx > 0 ? 404 : r.status3xx > 0 ? 301 : 200,
        verified: r.verificationStatus,
      };
      cur.requests += r.totalRequests;
      byBot.set(r.botName, cur);
    }
    for (const [botName, v] of byBot.entries()) {
      botRows.push({
        label: `${botName} (${v.statusCode})`,
        requests: v.requests,
        statusCode: v.statusCode,
        verified: v.verified,
      });
    }
  } else {
    for (const b of cfStats) {
      let topBot = "Bot";
      try {
        const parsed = JSON.parse(b.botBreakdownJson) as Record<string, number>;
        topBot = Object.entries(parsed).sort((x, y) => y[1] - x[1])[0]?.[0] ?? "Bot";
      } catch {
        // ignore malformed json
      }
      botRows.push({
        label: `${topBot} (${b.statusCode})`,
        requests: b.requests,
        statusCode: b.statusCode,
      });
    }
  }
  botRows.sort((a, b) => b.requests - a.requests);

  const totalBotReads =
    cfDailyBots.length > 0
      ? cfDailyBots.reduce((s, r) => s + r.totalRequests, 0)
      : cfStats.reduce((s, r) => s + r.requests, 0);

  return {
    targetUrl,
    normalizedPath: normPath,
    gsc: {
      clicks: gscClicks,
      impressions: gscImpr,
      ctrPct: gscImpr > 0 ? Number(((gscClicks / gscImpr) * 100).toFixed(2)) : 0,
      avgPos: gscImpr > 0 ? Number((gscPosSum / gscImpr).toFixed(1)) : 0,
      dailySeries: pageFacts.map((d) => ({ date: d.date, clicks: d.clicks, impressions: d.impressions })),
      topQueries,
      inspection: inspection
        ? {
            verdict: inspection.verdict,
            coverageState: inspection.coverageState,
            declaredCanonical: inspection.declaredCanonical,
            googleCanonical: inspection.googleCanonical,
            robotsTxtState: inspection.robotsTxtState,
          }
        : null,
      genAi: {
        clicks: genAiFacts.reduce((s, r) => s + r.clicks, 0),
        impressions: genAiFacts.reduce((s, r) => s + r.impressions, 0),
      },
    },
    ga4: {
      totalSessions: ga4Landing.reduce((s, r) => s + r.sessions, 0),
      organicSessions: ga4Organic,
      aiReferralSessions: ga4AiRef,
      engagedSessions: ga4Engaged,
      keyEvents: ga4Landing.reduce((s, r) => s + r.keyEvents, 0),
      purchases: ga4Purchases,
      revenue: ga4Revenue,
      is404: ga4Landing.some((r) => r.is404),
      channels: Array.from(chAgg.values()).sort((a, b) => b.sessions - a.sessions),
    },
    bing: {
      clicks: bingClicks,
      impressions: bingImpr,
      ctrPct: bingImpr > 0 ? Number(((bingClicks / bingImpr) * 100).toFixed(2)) : 0,
      avgPos: bingImpr > 0 ? Number((bingPosSum / bingImpr).toFixed(1)) : 0,
      issues: bingIssues.map((i) => ({
        issueType: i.issueType,
        statusCode: i.statusCode,
        inboundLinks: i.inboundLinks,
      })),
      aiCitations: bingAiPages.reduce((s, r) => s + r.citationCount, 0),
    },
    cloudflare: {
      totalBotReads,
      bots: botRows.slice(0, 10),
    },
  };
}
