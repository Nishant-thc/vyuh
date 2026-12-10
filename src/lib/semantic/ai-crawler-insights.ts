import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { computeDeltaPct } from "./metrics";
import { resolveSiteDateWindow } from "./queries";

export type AiCrawlerInsightSlug =
  | "ai-crawler-visibility"
  | "ai-training-vs-search-bots"
  | "ai-bot-blocked-pages"
  | "ai-bot-uncrawled-pages"
  | "ai-crawler-velocity"
  | "verified-vs-spoofed-bots";

export async function getAiCrawlerInsightDetail(
  user: AuthContext,
  siteId: string,
  slug: AiCrawlerInsightSlug,
  days = 28
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const safeDays = [7, 28, 60, 90].includes(days) ? days : 28;
  const win = await resolveSiteDateWindow(siteId, safeDays);

  const [site, logs, urlStats, topGscPages] = await Promise.all([
    prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      select: { hostname: true, logServerType: true },
    }),
    prisma.crawlerLogSummary.findMany({
      where: { siteId, date: { gte: win.previousStart, lte: win.currentEnd } },
      orderBy: { date: "asc" },
    }),
    prisma.crawlerUrlStat.findMany({
      where: { siteId },
      orderBy: { requests: "desc" },
      take: 100,
    }),
    slug === "ai-bot-uncrawled-pages"
      ? prisma.gscPageFact.groupBy({
          by: ["pageUrl"],
          where: { siteId, date: { gte: win.currentStart, lte: win.currentEnd }, isProvisional: false },
          _sum: { clicks: true, impressions: true },
          orderBy: { _sum: { clicks: "desc" } },
          take: 60,
        })
      : Promise.resolve([]),
  ]);

  const hasLogData = logs.length > 0 || urlStats.length > 0;

  const curLogs = logs.filter((l) => l.date >= win.currentStart && l.date <= win.currentEnd);
  const prevLogs = logs.filter((l) => l.date >= win.previousStart && l.date <= win.previousEnd);

  const isAi = (cat: string, bot: string) =>
    cat === "AI_ASSISTANT" ||
    cat === "AI_TRAINING" ||
    /gpt|chatgpt|claude|perplexity|anthropic|oai/i.test(bot);

  const curAiHits = curLogs
    .filter((l) => isAi(l.botCategory, l.botFamily))
    .reduce((s, l) => s + l.requests, 0);
  const prevAiHits = prevLogs
    .filter((l) => isAi(l.botCategory, l.botFamily))
    .reduce((s, l) => s + l.requests, 0);
  const curTotalHits = curLogs.reduce((s, l) => s + l.requests, 0);
  const curAiErrors = curLogs
    .filter((l) => isAi(l.botCategory, l.botFamily))
    .reduce((s, l) => s + l.status4xx + l.status5xx, 0);
  const verifiedHits = curLogs
    .filter((l) => l.verified)
    .reduce((s, l) => s + l.requests, 0);

  // Aggregate by bot family
  const botMap = new Map<
    string,
    {
      botFamily: string;
      botCategory: string;
      verified: boolean;
      requests: number;
      prevRequests: number;
      status2xx: number;
      status4xx: number;
      status5xx: number;
    }
  >();

  for (const l of curLogs) {
    const cur = botMap.get(l.botFamily) ?? {
      botFamily: l.botFamily,
      botCategory: l.botCategory,
      verified: l.verified,
      requests: 0,
      prevRequests: 0,
      status2xx: 0,
      status4xx: 0,
      status5xx: 0,
    };
    cur.requests += l.requests;
    cur.status2xx += l.status2xx;
    cur.status4xx += l.status4xx;
    cur.status5xx += l.status5xx;
    botMap.set(l.botFamily, cur);
  }
  for (const l of prevLogs) {
    const cur = botMap.get(l.botFamily);
    if (cur) cur.prevRequests += l.requests;
  }

  const bots = Array.from(botMap.values())
    .map((b) => ({
      ...b,
      deltaPct: computeDeltaPct(b.requests, b.prevRequests),
      errorRatePct:
        b.requests > 0 ? ((b.status4xx + b.status5xx) / b.requests) * 100 : 0,
    }))
    .sort((a, b) => b.requests - a.requests);

  // Uncrawled top GSC pages
  const crawledPathSet = new Set(
    urlStats.map((u) => u.url.replace(/^https?:\/\/[^/]+/, "").toLowerCase() || "/")
  );
  const uncrawledPages = topGscPages
    .filter((p) => {
      const path = p.pageUrl.replace(/^https?:\/\/[^/]+/, "").toLowerCase() || "/";
      return !crawledPathSet.has(path);
    })
    .map((p) => ({
      url: p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
      clicks: p._sum.clicks ?? 0,
      impressions: p._sum.impressions ?? 0,
    }));

  const blockedUrls = urlStats.filter((u) => u.statusCode >= 400);

  return {
    slug,
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    days: safeDays,
    hasLogData,
    logServerType: site.logServerType,
    kpis: {
      aiHits: curAiHits,
      aiDeltaPct: computeDeltaPct(curAiHits, prevAiHits),
      aiSharePct: curTotalHits > 0 ? (curAiHits / curTotalHits) * 100 : 0,
      aiErrors: curAiErrors,
      verifiedSharePct: curTotalHits > 0 ? (verifiedHits / curTotalHits) * 100 : 0,
      uncrawledTopPagesCount: uncrawledPages.length,
    },
    bots,
    topCrawledUrls: urlStats.slice(0, 40).map((u) => ({
      url: u.url,
      requests: u.requests,
      aiViews: u.aiViews,
      statusCode: u.statusCode,
      changePct: u.changePct,
    })),
    blockedUrls: blockedUrls.map((u) => ({
      url: u.url,
      requests: u.requests,
      statusCode: u.statusCode,
      googleIndexStatus: u.googleIndexStatus,
    })),
    uncrawledPages,
  };
}
