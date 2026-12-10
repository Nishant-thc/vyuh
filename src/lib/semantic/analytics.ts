import { prisma } from "@/lib/db";
import { withReadCache } from "@/lib/cache";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import {
  computeCtr,
  computeDeltaPct,
  computeWeightedPosition,
} from "./metrics";
import { resolveSiteDateWindow } from "./queries";

export async function getSiteDimensions(
  user: AuthContext,
  siteId: string,
  options: { days?: number } = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = options.days ?? 28;
  const win = await resolveSiteDateWindow(siteId, days);

  const facts = await prisma.gscDimensionFact.findMany({
    where: {
      siteId,
      date: { gte: win.previousStart, lte: win.currentEnd },
      isProvisional: false,
    },
  });

  function aggregateBy(dimType: string) {
    const curMap = new Map<
      string,
      { clicks: number; impressions: number; positionSum: number }
    >();
    const prevMap = new Map<string, number>();

    for (const f of facts) {
      if (f.dimensionType !== dimType) continue;
      if (f.date >= win.currentStart) {
        const c = curMap.get(f.dimensionValue) ?? {
          clicks: 0,
          impressions: 0,
          positionSum: 0,
        };
        c.clicks += f.clicks;
        c.impressions += f.impressions;
        c.positionSum += f.positionSum;
        curMap.set(f.dimensionValue, c);
      } else {
        prevMap.set(
          f.dimensionValue,
          (prevMap.get(f.dimensionValue) ?? 0) + f.clicks
        );
      }
    }

    const totalClicks = Math.max(
      1,
      Array.from(curMap.values()).reduce((s, v) => s + v.clicks, 0)
    );

    return Array.from(curMap.entries())
      .map(([value, v]) => {
        const prevClicks = prevMap.get(value) ?? 0;
        return {
          value,
          clicks: v.clicks,
          previousClicks: prevClicks,
          clicksDeltaPct: computeDeltaPct(v.clicks, prevClicks),
          share: v.clicks / totalClicks,
          impressions: v.impressions,
          ctr: computeCtr(v.clicks, v.impressions),
          weightedPosition: computeWeightedPosition(v.positionSum, v.impressions),
        };
      })
      .sort((a, b) => b.clicks - a.clicks);
  }

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    devices: aggregateBy("DEVICE"),
    countries: aggregateBy("COUNTRY"),
    searchTypes: aggregateBy("SEARCH_TYPE"),
  };
}

export async function getGa4Analytics(
  user: AuthContext,
  siteId: string,
  options: { days?: number } = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = options.days ?? 28;
  return withReadCache(`ga4:${user.orgId}:${siteId}:${days}`, 45_000, async () =>
    loadGa4Analytics(siteId, days)
  );
}

async function loadGa4Analytics(siteId: string, days: number) {
  const win = await resolveSiteDateWindow(siteId, days);

  const [dailyRows, channelRows, landingPages] = await Promise.all([
    prisma.ga4DailyFact.findMany({
      where: { siteId, date: { gte: win.previousStart, lte: win.currentEnd } },
      orderBy: { date: "asc" },
    }),
    prisma.ga4ChannelFact.findMany({
      where: { siteId, date: { gte: win.previousStart, lte: win.currentEnd } },
    }),
    prisma.ga4LandingPageFact.findMany({
      where: { siteId },
      orderBy: { sessions: "desc" },
    }),
  ]);

  const curr = dailyRows.filter((r) => r.date >= win.currentStart);
  const prev = dailyRows.filter(
    (r) => r.date >= win.previousStart && r.date <= win.previousEnd
  );

  const sum = (rows: typeof curr) => {
    const sessions = rows.reduce((s, r) => s + r.sessions, 0);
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
      sessions,
      users,
      views,
      keyEvents,
      revenue,
      engagementRate,
      avgSessionSec,
    };
  };

  const currentTotals = sum(curr);
  const previousTotals = sum(prev);

  // Aggregate channels & source/medium
  const smMap = new Map<
    string,
    {
      channel: string;
      sourceMedium: string;
      isAiReferral: boolean;
      sessions: number;
      prevSessions: number;
      keyEvents: number;
    }
  >();
  const chMap = new Map<
    string,
    { sessions: number; prevSessions: number; keyEvents: number }
  >();

  for (const r of channelRows) {
    const isCur = r.date >= win.currentStart;
    const sm = smMap.get(r.sourceMedium) ?? {
      channel: r.channel,
      sourceMedium: r.sourceMedium,
      isAiReferral: r.isAiReferral,
      sessions: 0,
      prevSessions: 0,
      keyEvents: 0,
    };
    const ch = chMap.get(r.channel) ?? {
      sessions: 0,
      prevSessions: 0,
      keyEvents: 0,
    };
    if (isCur) {
      sm.sessions += r.sessions;
      sm.keyEvents += r.keyEvents;
      ch.sessions += r.sessions;
      ch.keyEvents += r.keyEvents;
    } else {
      sm.prevSessions += r.sessions;
      ch.prevSessions += r.sessions;
    }
    smMap.set(r.sourceMedium, sm);
    chMap.set(r.channel, ch);
  }

  const totalChSessions = Math.max(
    1,
    Array.from(chMap.values()).reduce((s, c) => s + c.sessions, 0)
  );

  const channels = Array.from(chMap.entries())
    .map(([name, v]) => ({
      name,
      sessions: v.sessions,
      keyEvents: v.keyEvents,
      share: v.sessions / totalChSessions,
      deltaPct: computeDeltaPct(v.sessions, v.prevSessions),
    }))
    .sort((a, b) => b.sessions - a.sessions);

  const sourceMediums = Array.from(smMap.values())
    .map((v) => ({
      ...v,
      deltaPct: computeDeltaPct(v.sessions, v.prevSessions),
    }))
    .sort((a, b) => b.sessions - a.sessions);

  const aiReferrals = sourceMediums.filter((s) => s.isAiReferral);

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    comparisonRange: `${win.previousStart} to ${win.previousEnd}`,
    current: currentTotals,
    previous: previousTotals,
    deltas: {
      sessionsPct: computeDeltaPct(currentTotals.sessions, previousTotals.sessions),
      usersPct: computeDeltaPct(currentTotals.users, previousTotals.users),
      viewsPct: computeDeltaPct(currentTotals.views, previousTotals.views),
      keyEventsPct: computeDeltaPct(currentTotals.keyEvents, previousTotals.keyEvents),
      revenuePct: computeDeltaPct(currentTotals.revenue, previousTotals.revenue),
    },
    dailySeries: curr.map((d, i) => ({
      date: d.date,
      clicks: d.sessions, // reusing TrendChart series key for clean rendering
      impressions: d.views,
      weightedPosition: 0,
      isProvisional: false,
      previousClicks: prev[i]?.sessions ?? null,
    })),
    dailyMetrics: curr.map((d, i) => ({
      date: d.date,
      sessions: d.sessions,
      prevSessions: prev[i]?.sessions ?? null,
      users: d.users,
      prevUsers: prev[i]?.users ?? null,
      views: d.views,
      prevViews: prev[i]?.views ?? null,
      engagementRate: Number((d.engagementRate * 100).toFixed(1)),
      prevEngagementRate:
        prev[i] !== undefined ? Number((prev[i].engagementRate * 100).toFixed(1)) : null,
      avgSessionSec: d.avgSessionSec,
      keyEvents: d.keyEvents,
      prevKeyEvents: prev[i]?.keyEvents ?? null,
      revenue: Math.round(d.revenue),
      prevRevenue: prev[i] !== undefined ? Math.round(prev[i].revenue) : null,
    })),
    channels,
    sourceMediums,
    aiReferrals,
    aiReferralSessions: aiReferrals.reduce((s, a) => s + a.sessions, 0),
    landingPages: landingPages.filter((p) => !p.is404),
    notFoundPages: landingPages.filter((p) => p.is404),
  };
}

export async function getBingAnalytics(
  user: AuthContext,
  siteId: string,
  options: { days?: number } = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = options.days ?? 28;
  const win = await resolveSiteDateWindow(siteId, days);

  const [dailyRows, issues] = await Promise.all([
    prisma.bingDailyFact.findMany({
      where: { siteId, date: { gte: win.previousStart, lte: win.currentEnd } },
      orderBy: { date: "asc" },
    }),
    prisma.bingIssueFact.findMany({
      where: { siteId },
      orderBy: { inboundLinks: "desc" },
    }),
  ]);

  const curr = dailyRows.filter((r) => r.date >= win.currentStart);
  const prev = dailyRows.filter(
    (r) => r.date >= win.previousStart && r.date <= win.previousEnd
  );

  const agg = (rows: typeof curr) => {
    const clicks = rows.reduce((s, r) => s + r.clicks, 0);
    const impressions = rows.reduce((s, r) => s + r.impressions, 0);
    const posSum = rows.reduce((s, r) => s + r.positionSum, 0);
    const pagesCrawled = rows.reduce((s, r) => s + r.pagesCrawled, 0);
    const crawlErrors = rows.reduce((s, r) => s + r.crawlErrors, 0);
    const latest = rows[rows.length - 1];
    return {
      clicks,
      impressions,
      ctr: computeCtr(clicks, impressions),
      weightedPosition: computeWeightedPosition(posSum, impressions),
      inIndex: latest?.inIndex ?? 0,
      pagesCrawled,
      crawlErrors,
      inboundLinks: latest?.inboundLinks ?? 0,
    };
  };

  const current = agg(curr);
  const previous = agg(prev);

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    comparisonRange: `${win.previousStart} to ${win.previousEnd}`,
    current,
    previous,
    deltas: {
      clicksPct: computeDeltaPct(current.clicks, previous.clicks),
      impressionsPct: computeDeltaPct(current.impressions, previous.impressions),
      inIndexPct: computeDeltaPct(current.inIndex, previous.inIndex),
      crawlErrorsPct: computeDeltaPct(current.crawlErrors, previous.crawlErrors),
    },
    dailySeries: curr.map((d, i) => ({
      date: d.date,
      clicks: d.clicks,
      impressions: d.impressions,
      weightedPosition: computeWeightedPosition(d.positionSum, d.impressions),
      isProvisional: false,
      previousClicks: prev[i]?.clicks ?? null,
    })),
    issues,
  };
}

export async function getCrawlerAnalytics(
  user: AuthContext,
  siteId: string,
  options: { days?: number; hideUnverified?: boolean } = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = Math.min(options.days ?? 28, 28);
  const hideUnverified = options.hideUnverified ?? false;

  const [logs, urlStats] = await Promise.all([
    prisma.crawlerLogSummary.findMany({
      where: {
        siteId,
        ...(hideUnverified ? { verified: true } : {}),
      },
      orderBy: { date: "asc" },
    }),
    prisma.crawlerUrlStat.findMany({
      where: { siteId },
      orderBy: { requests: "desc" },
    }),
  ]);

  // Slice to requested days
  const uniqueDates = Array.from(new Set(logs.map((l) => l.date))).sort();
  const keptDates = new Set(uniqueDates.slice(-days));
  const filtered = logs.filter((l) => keptDates.has(l.date));

  const categoryTotals: Record<string, number> = {
    SEARCH: 0,
    AI_ASSISTANT: 0,
    AI_TRAINING: 0,
    SEO_TOOL: 0,
    OTHER: 0,
  };
  let status2xx = 0;
  let status3xx = 0;
  let status4xx = 0;
  let status5xx = 0;

  const botMap = new Map<
    string,
    {
      botFamily: string;
      botCategory: string;
      verified: boolean;
      requests: number;
      urlsCrawled: number;
      lastDate: string;
    }
  >();

  const dateMap = new Map<string, number>();

  for (const l of filtered) {
    categoryTotals[l.botCategory] =
      (categoryTotals[l.botCategory] ?? 0) + l.requests;
    status2xx += l.status2xx;
    status3xx += l.status3xx;
    status4xx += l.status4xx;
    status5xx += l.status5xx;
    dateMap.set(l.date, (dateMap.get(l.date) ?? 0) + l.requests);

    const b = botMap.get(l.botFamily) ?? {
      botFamily: l.botFamily,
      botCategory: l.botCategory,
      verified: l.verified,
      requests: 0,
      urlsCrawled: 0,
      lastDate: l.date,
    };
    b.requests += l.requests;
    b.urlsCrawled = Math.max(b.urlsCrawled, l.urlsCrawled);
    if (l.date > b.lastDate) b.lastDate = l.date;
    botMap.set(l.botFamily, b);
  }

  const totalRequests = status2xx + status3xx + status4xx + status5xx;

  return {
    days,
    hideUnverified,
    totalRequests,
    categoryTotals,
    responses: {
      total: totalRequests,
      status2xx,
      status3xx,
      status4xx,
      status5xx,
    },
    dailySeries: Array.from(dateMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, reqs]) => ({
        date,
        clicks: reqs,
        impressions: reqs,
        weightedPosition: 0,
        isProvisional: false,
        previousClicks: null,
      })),
    bots: Array.from(botMap.values()).sort((a, b) => b.requests - a.requests),
    urls: urlStats,
  };
}
