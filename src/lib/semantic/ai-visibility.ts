import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { computeDeltaPct, computeWeightedPosition } from "./metrics";
import { resolveSiteDateWindow, type DateRangeOptions } from "./queries";

function classifyPageGroup(url: string): string {
  const path = url.replace(/^https?:\/\/[^/]+/, "").toLowerCase() || "/";
  if (path === "/") return "Homepage";
  if (/\/(blog|guide|article|learn|resource|news|insight|post)\b/.test(path)) return "Blog & Guides";
  if (/\/(product|products|p|item|shop|sku)\b/.test(path)) return "Products";
  if (/\/(collection|collections|category|categories|c|catalog)\b/.test(path)) return "Collections & Categories";
  if (/\/(pricing|plans|demo|contact|franchise|dealer)\b/.test(path)) return "Commercial & Lead Gen";
  if (/\/(docs|help|faq|support)\b/.test(path)) return "Docs & Support";
  return "Other Pages";
}

export async function getSiteAiVisibilityReport(
  user: AuthContext,
  siteId: string,
  opts: DateRangeOptions = { days: 28 }
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const win = await resolveSiteDateWindow(siteId, opts);
  const minDate = win.previousStart < win.currentStart ? win.previousStart : win.currentStart;
  const maxDate = win.previousEnd > win.currentEnd ? win.previousEnd : win.currentEnd;

  const [
    site,
    crawlerLogs,
    crawlerUrls,
    ga4AiChannels,
    gscQueries,
    bingLatest,
    trackedGroups,
  ] = await Promise.all([
    prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      select: { hostname: true, logServerType: true, ga4Property: true, bingProperty: true },
    }),
    prisma.crawlerLogSummary.findMany({
      where: { siteId, date: { gte: minDate, lte: maxDate } },
    }),
    prisma.crawlerUrlStat.findMany({
      where: { siteId },
      orderBy: { aiViews: "desc" },
      take: 120,
    }),
    prisma.ga4ChannelFact.findMany({
      where: { siteId, isAiReferral: true, date: { gte: minDate, lte: maxDate } },
    }),
    prisma.gscQueryFact.findMany({
      where: {
        siteId,
        searchType: "WEB",
        date: { gte: win.currentStart, lte: win.currentEnd },
        isProvisional: false,
      },
      select: { query: true, clicks: true, impressions: true, positionSum: true },
    }),
    prisma.bingDailyFact.findFirst({
      where: { siteId },
      orderBy: { date: "desc" },
    }),
    prisma.trackedGroup.findMany({
      where: { siteId, groupType: "PAGE_GROUP" },
      select: { id: true, name: true, itemsJson: true },
    }),
  ]);

  // 1. Server-Log AI Crawler Funnel
  const isAiBot = (cat: string, bot: string) =>
    cat === "AI_ASSISTANT" ||
    cat === "AI_TRAINING" ||
    /gpt|chatgpt|claude|perplexity|anthropic|oai/i.test(bot);

  const curAiLogs = crawlerLogs.filter(
    (l) => l.date >= win.currentStart && l.date <= win.currentEnd && isAiBot(l.botCategory, l.botFamily)
  );
  const prevAiLogs = crawlerLogs.filter(
    (l) => l.date >= win.previousStart && l.date <= win.previousEnd && isAiBot(l.botCategory, l.botFamily)
  );

  const aiCrawlerHits = curAiLogs.reduce((s, l) => s + l.requests, 0);
  const prevAiCrawlerHits = prevAiLogs.reduce((s, l) => s + l.requests, 0);
  const totalAiViews = crawlerUrls.reduce((s, u) => s + u.aiViews, 0);

  // 2. GA4 AI Referral Users & Key Events
  const curGa4Ai = ga4AiChannels.filter(
    (c) => c.date >= win.currentStart && c.date <= win.currentEnd
  );
  const prevGa4Ai = ga4AiChannels.filter(
    (c) => c.date >= win.previousStart && c.date <= win.previousEnd
  );

  const aiReferralSessions = curGa4Ai.reduce((s, c) => s + c.sessions, 0);
  const prevAiReferralSessions = prevGa4Ai.reduce((s, c) => s + c.sessions, 0);
  const aiKeyEvents = curGa4Ai.reduce((s, c) => s + c.keyEvents, 0);
  const aiRevenue = curGa4Ai.reduce((s, c) => s + c.revenue, 0);

  const referrerMap = new Map<
    string,
    { sourceMedium: string; sessions: number; keyEvents: number; revenue: number }
  >();
  for (const c of curGa4Ai) {
    const cur = referrerMap.get(c.sourceMedium) ?? {
      sourceMedium: c.sourceMedium,
      sessions: 0,
      keyEvents: 0,
      revenue: 0,
    };
    cur.sessions += c.sessions;
    cur.keyEvents += c.keyEvents;
    cur.revenue += c.revenue;
    referrerMap.set(c.sourceMedium, cur);
  }
  const aiReferrers = Array.from(referrerMap.values()).sort((a, b) => b.sessions - a.sessions);

  // 3. Pages Newly Appearing / Rising in AI (backed by server logs)
  const newlyAppearingInAi = crawlerUrls
    .filter((u) => u.aiViews > 0 && u.changePct >= 10)
    .sort((a, b) => b.changePct - a.changePct || b.aiViews - a.aiViews)
    .slice(0, 15)
    .map((u) => ({
      url: u.url,
      pageGroup: classifyPageGroup(u.url),
      aiViews: u.aiViews,
      botRequests: u.requests,
      changePct: u.changePct,
      statusCode: u.statusCode,
    }));

  // 4. Massively Cited Page Types / Groups (backed by server data)
  const groupMap = new Map<
    string,
    { groupName: string; urlCount: number; aiViews: number; botRequests: number }
  >();
  for (const u of crawlerUrls) {
    const grp = classifyPageGroup(u.url);
    const cur = groupMap.get(grp) ?? {
      groupName: grp,
      urlCount: 0,
      aiViews: 0,
      botRequests: 0,
    };
    cur.urlCount += 1;
    cur.aiViews += u.aiViews;
    cur.botRequests += u.requests;
    groupMap.set(grp, cur);
  }
  const citedPageGroups = Array.from(groupMap.values())
    .map((g) => ({
      ...g,
      shareOfAiViewsPct: totalAiViews > 0 ? (g.aiViews / totalAiViews) * 100 : 0,
    }))
    .sort((a, b) => b.aiViews - a.aiViews || b.botRequests - a.botRequests);

  // Also check custom Page Silos against server AI views
  const citedCustomSilos = trackedGroups.map((tg) => {
    let items: string[] = [];
    try {
      items = JSON.parse(tg.itemsJson);
    } catch {
      items = [];
    }
    const normTargets = items.map((x) =>
      x.replace(/^https?:\/\/[^/]+/, "").toLowerCase().trim()
    );
    const matched = crawlerUrls.filter((u) => {
      const p = u.url.replace(/^https?:\/\/[^/]+/, "").toLowerCase();
      return normTargets.some((t) => t && p.includes(t));
    });
    return {
      id: tg.id,
      name: tg.name,
      matchedUrls: matched.length,
      aiViews: matched.reduce((s, u) => s + u.aiViews, 0),
      botRequests: matched.reduce((s, u) => s + u.requests, 0),
    };
  });

  // 5. GSC Generative / Conversational Queries (5+ words or question triggers for AI Overviews)
  const qMap = new Map<
    string,
    { query: string; clicks: number; impressions: number; positionSum: number }
  >();
  for (const q of gscQueries) {
    const cur = qMap.get(q.query) ?? {
      query: q.query,
      clicks: 0,
      impressions: 0,
      positionSum: 0,
    };
    cur.clicks += q.clicks;
    cur.impressions += q.impressions;
    cur.positionSum += q.positionSum;
    qMap.set(q.query, cur);
  }
  const conversationalQueries = Array.from(qMap.values())
    .filter(
      (q) =>
        q.query.trim().split(/\s+/).length >= 5 ||
        /^(how|what|why|when|where|which|best|compare|vs)\b/i.test(q.query)
    )
    .map((q) => ({
      query: q.query,
      clicks: q.clicks,
      impressions: q.impressions,
      weightedPosition: computeWeightedPosition(q.positionSum, q.impressions),
    }))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 20);

  // 6. Funnel Relationship Metrics (Crawler -> Citation -> User -> Key Event)
  const crawlToUserRatioPct =
    aiCrawlerHits > 0 ? (aiReferralSessions / aiCrawlerHits) * 100 : 0;
  const aiConversionRatePct =
    aiReferralSessions > 0 ? (aiKeyEvents / aiReferralSessions) * 100 : 0;

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    comparisonRange: `${win.previousStart} to ${win.previousEnd}`,
    capabilities: {
      hasCrawlerLogs: crawlerLogs.length > 0 || crawlerUrls.length > 0,
      hasGa4AiReferrals: ga4AiChannels.length > 0,
      hasGa4KeyEvents: aiKeyEvents > 0,
      hasBingData: Boolean(bingLatest),
      logServerType: site.logServerType,
    },
    funnel: {
      aiCrawlerHits,
      aiCrawlerDeltaPct: computeDeltaPct(aiCrawlerHits, prevAiCrawlerHits),
      totalAiViews,
      aiReferralSessions,
      aiReferralDeltaPct: computeDeltaPct(aiReferralSessions, prevAiReferralSessions),
      aiKeyEvents,
      aiRevenue,
      crawlToUserRatioPct,
      aiConversionRatePct,
    },
    aiReferrers,
    newlyAppearingInAi,
    citedPageGroups,
    citedCustomSilos,
    conversationalQueries,
    bingReadiness: bingLatest
      ? {
          inIndex: bingLatest.inIndex,
          pagesCrawled: bingLatest.pagesCrawled,
          crawlErrors: bingLatest.crawlErrors,
        }
      : null,
  };
}
