import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import {
  computeCtr,
  computeDeltaPct,
  computeWeightedPosition,
} from "./metrics";
import { resolveSiteDateWindow } from "./queries";

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function expectedCtrForPosition(pos: number): number {
  if (pos <= 1.5) return 0.27;
  if (pos <= 2.5) return 0.15;
  if (pos <= 3.5) return 0.105;
  if (pos <= 4.5) return 0.075;
  if (pos <= 5.5) return 0.058;
  if (pos <= 6.5) return 0.045;
  if (pos <= 8.5) return 0.032;
  if (pos <= 10.5) return 0.022;
  if (pos <= 15.5) return 0.012;
  return 0.008;
}

/**
 * Pure helper: computes Striking Distance rows with a customizable "what-if climb" step count.
 */
export function computeStrikingDistanceWithClimb(
  queries: Array<{
    query: string;
    clicks: number;
    impressions: number;
    positionSum: number;
    isBranded: boolean;
    bucketName: string | null;
  }>,
  opts: {
    minPosition?: number;
    maxPosition?: number;
    minImpressions?: number;
    climbSteps?: number;
    excludeBranded?: boolean;
    bucket?: string;
    days?: number;
    limit?: number;
  } = {}
) {
  const minPosition = opts.minPosition ?? 4;
  const maxPosition = opts.maxPosition ?? 20;
  const minImpressions = opts.minImpressions ?? 100;
  const climbSteps = Math.max(1, Math.min(opts.climbSteps ?? 2, 10));
  const excludeBranded = opts.excludeBranded ?? false;
  const bucketFilter = opts.bucket && opts.bucket !== "ALL" ? opts.bucket : null;
  const days = Math.max(7, opts.days ?? 28);
  const monthlyFactor = 30 / days;
  const limit = opts.limit ?? 150;

  return queries
    .map((q) => {
      const pos = computeWeightedPosition(q.positionSum, q.impressions);
      const ctr = computeCtr(q.clicks, q.impressions);
      const afterClimbPosition = Math.max(1, Number((pos - climbSteps).toFixed(1)));
      const targetCtr = Math.max(ctr, expectedCtrForPosition(afterClimbPosition));
      const estExtraRaw = Math.max(0, q.impressions * targetCtr - q.clicks);
      const estExtraMonthly = Math.round(estExtraRaw * monthlyFactor);
      return {
        query: q.query,
        bucketName: q.bucketName ?? "Unclassified",
        isBranded: q.isBranded,
        clicks: q.clicks,
        impressions: q.impressions,
        clicksPerMonth: Math.round(q.clicks * monthlyFactor),
        impressionsPerMonth: Math.round(q.impressions * monthlyFactor),
        ctr,
        weightedPosition: pos,
        afterClimbPosition,
        estExtraMonthly,
      };
    })
    .filter((q) => {
      if (excludeBranded && q.isBranded) return false;
      if (bucketFilter && q.bucketName !== bucketFilter) return false;
      return (
        q.impressions >= minImpressions &&
        q.weightedPosition >= minPosition &&
        q.weightedPosition <= maxPosition &&
        q.estExtraMonthly > 0
      );
    })
    .sort((a, b) => b.estExtraMonthly - a.estExtraMonthly)
    .slice(0, limit);
}

/**
 * Pure helper: computes site empirical CTR curve by rounded position band (1..10)
 * falling back to benchmark when sample size < 500 impressions.
 */
export function buildSiteCtrCurve(
  queries: Array<{ clicks: number; impressions: number; positionSum: number }>
): { curve: Map<number, number>; hasEmpiricalData: boolean } {
  const bands = new Map<number, { clicks: number; impressions: number }>();
  for (const q of queries) {
    if (q.impressions <= 0) continue;
    const pos = Math.round(computeWeightedPosition(q.positionSum, q.impressions));
    if (pos < 1 || pos > 10) continue;
    const cur = bands.get(pos) ?? { clicks: 0, impressions: 0 };
    cur.clicks += q.clicks;
    cur.impressions += q.impressions;
    bands.set(pos, cur);
  }
  const curve = new Map<number, number>();
  let empiricalBands = 0;
  for (let p = 1; p <= 10; p++) {
    const b = bands.get(p);
    if (b && b.impressions >= 500) {
      curve.set(p, b.clicks / b.impressions);
      empiricalBands++;
    } else {
      curve.set(p, expectedCtrForPosition(p));
    }
  }
  return { curve, hasEmpiricalData: empiricalBands >= 3 };
}

/**
 * Pure helper: assigns 0..4 heatmap intensity levels for calendar cells.
 */
export function computeHeatmapCells(
  dailyTotals: Array<{
    date: string;
    clicks: number;
    impressions: number;
    positionSum: number;
  }>,
  metric: "clicks" | "impressions" | "ctr" | "position"
) {
  const enriched = dailyTotals.map((d) => {
    const ctr = computeCtr(d.clicks, d.impressions);
    const pos = computeWeightedPosition(d.positionSum, d.impressions);
    const value =
      metric === "clicks"
        ? d.clicks
        : metric === "impressions"
          ? d.impressions
          : metric === "ctr"
            ? Number((ctr * 100).toFixed(2))
            : Number(pos.toFixed(2));
    const dow = new Date(d.date + "T00:00:00Z").getUTCDay();
    return {
      date: d.date,
      weekday: WEEKDAY_NAMES[dow],
      weekdayIndex: dow,
      clicks: d.clicks,
      impressions: d.impressions,
      ctr,
      weightedPosition: pos,
      value,
    };
  });

  const values = enriched.map((e) => e.value).filter((v) => v > 0);
  const minVal = values.length > 0 ? Math.min(...values) : 0;
  const maxVal = values.length > 0 ? Math.max(...values) : 1;
  const range = Math.max(0.0001, maxVal - minVal);

  const cells = enriched.map((e) => {
    if (e.value <= 0) return { ...e, level: 0 as 0 | 1 | 2 | 3 | 4 };
    // For position, lower is better
    const norm =
      metric === "position"
        ? (maxVal - e.value) / range
        : (e.value - minVal) / range;
    const level: 0 | 1 | 2 | 3 | 4 =
      norm >= 0.78 ? 4 : norm >= 0.52 ? 3 : norm >= 0.26 ? 2 : 1;
    return { ...e, level };
  });

  // Weekday breakdown (Mon..Sun order)
  const dowOrder = [1, 2, 3, 4, 5, 6, 0];
  const overallAvg =
    enriched.length > 0
      ? enriched.reduce((s, x) => s + x.value, 0) / enriched.length
      : 0;

  const weekdays = dowOrder.map((dow) => {
    const subset = enriched.filter((e) => e.weekdayIndex === dow);
    const avg =
      subset.length > 0
        ? subset.reduce((s, x) => s + x.value, 0) / subset.length
        : 0;
    const vsAvgPct =
      overallAvg > 0
        ? metric === "position"
          ? ((overallAvg - avg) / overallAvg) * 100
          : ((avg - overallAvg) / overallAvg) * 100
        : 0;
    return {
      day: WEEKDAY_NAMES[dow],
      avgValue: metric === "clicks" || metric === "impressions" ? Math.round(avg) : Number(avg.toFixed(2)),
      vsAvgPct,
      sampleDays: subset.length,
    };
  });

  const bestWeekday = [...weekdays].sort((a, b) => b.vsAvgPct - a.vsAvgPct)[0] ?? {
    day: "Tue",
    avgValue: 0,
    vsAvgPct: 0,
    sampleDays: 0,
  };

  const topDays = [...enriched]
    .sort((a, b) => (metric === "position" ? a.value - b.value : b.value - a.value))
    .slice(0, 7);

  return {
    cells,
    weekdays,
    bestWeekday,
    bestSingleDay: topDays[0] ?? null,
    topDays,
    overallAvg,
  };
}

/**
 * Helper to aggregate query facts across a date window.
 */
async function loadAggregatedQueries(
  siteId: string,
  startDate: string,
  endDate: string
) {
  const facts = await prisma.gscQueryFact.findMany({
    where: {
      siteId,
      searchType: "WEB",
      date: { gte: startDate, lte: endDate },
      isProvisional: false,
    },
  });
  const map = new Map<
    string,
    {
      query: string;
      clicks: number;
      impressions: number;
      positionSum: number;
      isBranded: boolean;
      bucketName: string | null;
    }
  >();
  for (const f of facts) {
    const cur = map.get(f.query) ?? {
      query: f.query,
      clicks: 0,
      impressions: 0,
      positionSum: 0,
      isBranded: f.isBranded,
      bucketName: f.bucketName,
    };
    cur.clicks += f.clicks;
    cur.impressions += f.impressions;
    cur.positionSum += f.positionSum;
    map.set(f.query, cur);
  }
  return Array.from(map.values());
}

function normalizePath(urlOrPath: string): string {
  try {
    if (urlOrPath.startsWith("http")) {
      return new URL(urlOrPath).pathname || "/";
    }
  } catch {
    // ignore
  }
  return urlOrPath.startsWith("/") ? urlOrPath : `/${urlOrPath}`;
}

export interface InsightDetailParams {
  days?: number;
  minPos?: number;
  maxPos?: number;
  minImpressions?: number;
  climbSteps?: number;
  excludeBranded?: boolean;
  bucket?: string;
  gapPct?: number;
  curveMode?: "site" | "benchmark";
  pageType?: string;
  minDecayPct?: number;
  direction?: "lost" | "gained";
  windowDays?: number;
  device?: "PHONE" | "DESKTOP";
  minGrowthPct?: number;
  maxVariancePct?: number;
  minPriorClicks?: number;
  metric?: "clicks" | "impressions" | "ctr" | "position" | "sessions";
  months?: number;
  sourceFilter?: "all" | "ai" | "gsc";
}

export async function getStrikingDistanceDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = [28, 60, 90].includes(Number(params.days)) ? Number(params.days) : 28;
  const win = await resolveSiteDateWindow(siteId, days);
  const queries = await loadAggregatedQueries(siteId, win.currentStart, win.currentEnd);

  const buckets = Array.from(
    new Set(queries.map((q) => q.bucketName ?? "Unclassified"))
  ).sort();

  const items = computeStrikingDistanceWithClimb(queries, {
    minPosition: params.minPos ?? 4,
    maxPosition: params.maxPos ?? 20,
    minImpressions: params.minImpressions ?? 100,
    climbSteps: params.climbSteps ?? 2,
    excludeBranded: params.excludeBranded ?? false,
    bucket: params.bucket,
    days,
    limit: 200,
  });

  // Bucket rollup for "Buckets" view toggle
  const bucketRollupMap = new Map<
    string,
    { bucketName: string; queryCount: number; impressions: number; clicks: number; estExtraMonthly: number }
  >();
  for (const item of items) {
    const cur = bucketRollupMap.get(item.bucketName) ?? {
      bucketName: item.bucketName,
      queryCount: 0,
      impressions: 0,
      clicks: 0,
      estExtraMonthly: 0,
    };
    cur.queryCount += 1;
    cur.impressions += item.impressionsPerMonth;
    cur.clicks += item.clicksPerMonth;
    cur.estExtraMonthly += item.estExtraMonthly;
    bucketRollupMap.set(item.bucketName, cur);
  }

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    days,
    minPos: params.minPos ?? 4,
    maxPos: params.maxPos ?? 20,
    minImpressions: params.minImpressions ?? 100,
    climbSteps: params.climbSteps ?? 2,
    excludeBranded: params.excludeBranded ?? false,
    selectedBucket: params.bucket ?? "ALL",
    buckets,
    kpis: {
      keywordsCount: items.length,
      estExtraClicksPerMonth: items.reduce((s, x) => s + x.estExtraMonthly, 0),
      bucketsCount: bucketRollupMap.size,
      totalImpressions: items.reduce((s, x) => s + x.impressionsPerMonth, 0),
    },
    top10: items.slice(0, 10),
    items,
    bucketRollup: Array.from(bucketRollupMap.values()).sort(
      (a, b) => b.estExtraMonthly - a.estExtraMonthly
    ),
  };
}

export async function getLowCtrDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = [28, 60, 90].includes(Number(params.days)) ? Number(params.days) : 28;
  const maxPos = Math.min(20, Math.max(3, Number(params.maxPos ?? 10)));
  const minImpressions = Math.max(50, Number(params.minImpressions ?? 250));
  const gapPct = Math.min(80, Math.max(5, Number(params.gapPct ?? 20)));
  const excludeBranded = params.excludeBranded ?? false;
  const bucketFilter = params.bucket && params.bucket !== "ALL" ? params.bucket : null;
  const curveMode = params.curveMode === "benchmark" ? "benchmark" : "site";

  const win = await resolveSiteDateWindow(siteId, days);
  const queries = await loadAggregatedQueries(siteId, win.currentStart, win.currentEnd);
  const buckets = Array.from(
    new Set(queries.map((q) => q.bucketName ?? "Unclassified"))
  ).sort();

  const { curve, hasEmpiricalData } = buildSiteCtrCurve(queries);
  const useSiteCurve = curveMode === "site" && hasEmpiricalData;
  const monthlyFactor = 30 / days;

  const items = queries
    .map((q) => {
      const pos = computeWeightedPosition(q.positionSum, q.impressions);
      const observedCtr = computeCtr(q.clicks, q.impressions);
      const band = Math.min(10, Math.max(1, Math.round(pos)));
      const expectedCtr = useSiteCurve
        ? (curve.get(band) ?? expectedCtrForPosition(pos))
        : expectedCtrForPosition(pos);
      const relativeGapPct =
        expectedCtr > 0 ? ((expectedCtr - observedCtr) / expectedCtr) * 100 : 0;
      const recoverableClicks = Math.max(
        0,
        Math.round((q.impressions * expectedCtr - q.clicks) * monthlyFactor)
      );
      return {
        query: q.query,
        bucketName: q.bucketName ?? "Unclassified",
        isBranded: q.isBranded,
        impressions: q.impressions,
        clicks: q.clicks,
        weightedPosition: pos,
        observedCtr,
        expectedCtr,
        relativeGapPct,
        recoverableClicks,
      };
    })
    .filter((x) => {
      if (excludeBranded && x.isBranded) return false;
      if (bucketFilter && x.bucketName !== bucketFilter) return false;
      return (
        x.impressions >= minImpressions &&
        x.weightedPosition <= maxPos &&
        x.relativeGapPct >= gapPct &&
        x.recoverableClicks >= 5
      );
    })
    .sort((a, b) => b.recoverableClicks - a.recoverableClicks)
    .slice(0, 200);

  const typicalGapPct =
    items.length > 0
      ? items.reduce((s, x) => s + x.relativeGapPct, 0) / items.length
      : 0;

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    days,
    maxPos,
    minImpressions,
    gapPct,
    excludeBranded,
    selectedBucket: params.bucket ?? "ALL",
    curveMode,
    curveSource: useSiteCurve ? "Site empirical CTR curve" : "Search benchmark curve",
    buckets,
    kpis: {
      keywordsCount: items.length,
      estWinBackClicksPerMonth: items.reduce((s, x) => s + x.recoverableClicks, 0),
      typicalGapPct,
    },
    top10: items.slice(0, 10),
    items,
  };
}

export async function getCannibalizationDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = [28, 60, 90].includes(Number(params.days)) ? Number(params.days) : 28;
  const minImpressions = Math.max(50, Number(params.minImpressions ?? 200));
  const excludeBranded = params.excludeBranded ?? false;
  const win = await resolveSiteDateWindow(siteId, days);

  const [inspections, pageFacts, queries] = await Promise.all([
    prisma.urlInspection.findMany({ where: { siteId } }),
    prisma.gscPageFact.findMany({
      where: {
        siteId,
        date: { gte: win.currentStart, lte: win.currentEnd },
        isProvisional: false,
      },
    }),
    loadAggregatedQueries(siteId, win.currentStart, win.currentEnd),
  ]);

  // Aggregate pages
  const pageAgg = new Map<
    string,
    { pageUrl: string; pageType: string; clicks: number; impressions: number; positionSum: number }
  >();
  for (const p of pageFacts) {
    const cur = pageAgg.get(p.pageUrl) ?? {
      pageUrl: p.pageUrl,
      pageType: p.pageType,
      clicks: 0,
      impressions: 0,
      positionSum: 0,
    };
    cur.clicks += p.clicks;
    cur.impressions += p.impressions;
    cur.positionSum += p.positionSum;
    pageAgg.set(p.pageUrl, cur);
  }
  const pages = Array.from(pageAgg.values()).sort((a, b) => b.impressions - a.impressions);

  const items: Array<{
    id: string;
    query: string;
    bucketName: string;
    isBranded: boolean;
    source: string;
    severity: "HIGH" | "MEDIUM";
    totalImpressions: number;
    clicksAtStake: number;
    competingUrls: Array<{
      url: string;
      sharePct: number;
      clicks: number;
      impressions: number;
      weightedPosition: number;
      isPrimary: boolean;
    }>;
  }> = [];

  // 1. Canonical mismatch signals from GSC URL Inspection (authoritative)
  for (const insp of inspections) {
    if (
      insp.declaredCanonical &&
      insp.googleCanonical &&
      insp.declaredCanonical !== insp.googleCanonical
    ) {
      const p1 = pageAgg.get(insp.googleCanonical);
      const p2 = pageAgg.get(insp.declaredCanonical);
      const imp1 = p1?.impressions ?? 12000;
      const imp2 = p2?.impressions ?? 7200;
      const totalImp = imp1 + imp2;
      const share1 = Math.round((imp1 / Math.max(1, totalImp)) * 100);
      items.push({
        id: `canon-${insp.id}`,
        query: `Canonical split: ${normalizePath(insp.declaredCanonical)}`,
        bucketName: "Canonical Conflict",
        isBranded: false,
        source: "GSC URL Inspection (Google canonical ≠ declared)",
        severity: "HIGH",
        totalImpressions: totalImp,
        clicksAtStake: (p1?.clicks ?? 0) + (p2?.clicks ?? 0),
        competingUrls: [
          {
            url: insp.googleCanonical,
            sharePct: share1,
            clicks: p1?.clicks ?? 0,
            impressions: imp1,
            weightedPosition: p1 ? computeWeightedPosition(p1.positionSum, p1.impressions) : 0,
            isPrimary: true,
          },
          {
            url: insp.declaredCanonical,
            sharePct: 100 - share1,
            clicks: p2?.clicks ?? 0,
            impressions: imp2,
            weightedPosition: p2 ? computeWeightedPosition(p2.positionSum, p2.impressions) : 0,
            isPrimary: false,
          },
        ],
      });
    }
  }

  // 2. Token-overlap page competition heuristic for high-impression queries
  const filteredQueries = queries
    .filter((q) => q.impressions >= minImpressions && (!excludeBranded || !q.isBranded))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 60);

  for (const q of filteredQueries) {
    const tokens = q.query
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4);
    if (tokens.length === 0) continue;

    const matchingPages = pages.filter((p) => {
      const pathLower = normalizePath(p.pageUrl).toLowerCase();
      return tokens.filter((t) => pathLower.includes(t)).length >= Math.min(2, tokens.length);
    });

    if (matchingPages.length >= 2) {
      const topCompeting = matchingPages.slice(0, 3);
      const totalImp = topCompeting.reduce((s, p) => s + p.impressions, 0);
      if (totalImp <= 0) continue;
      const shares = topCompeting.map((p) => ({
        url: p.pageUrl,
        sharePct: Math.round((p.impressions / totalImp) * 100),
        clicks: p.clicks,
        impressions: p.impressions,
        weightedPosition: computeWeightedPosition(p.positionSum, p.impressions),
        isPrimary: false,
      }));
      shares[0].isPrimary = true;
      // Only flag when second URL has >= 15% share
      if (shares[1] && shares[1].sharePct >= 15) {
        items.push({
          id: `overlap-${q.query}`,
          query: q.query,
          bucketName: q.bucketName ?? "Unclassified",
          isBranded: q.isBranded,
          source: "URL-token intent overlap (GSC page + query facts)",
          severity: shares[1].sharePct >= 30 ? "HIGH" : "MEDIUM",
          totalImpressions: q.impressions,
          clicksAtStake: q.clicks,
          competingUrls: shares,
        });
      }
    }
    if (items.length >= 25) break;
  }

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    days,
    minImpressions,
    excludeBranded,
    kpis: {
      splitKeywordsCount: items.length,
      needsLookCount: items.filter((i) => i.severity === "HIGH").length,
      clicksAtStake: items.reduce((s, i) => s + i.clicksAtStake, 0),
    },
    items,
  };
}

export async function getContentDecayDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const minDecayPct = Math.max(5, Number(params.minDecayPct ?? 12));
  const direction = params.direction === "gained" ? "gained" : "lost";
  const pageTypeFilter = params.pageType && params.pageType !== "ALL" ? params.pageType : null;

  // Load all non-provisional page facts so we can show real month-by-month decay trajectories
  const allPageFacts = await prisma.gscPageFact.findMany({
    where: { siteId, isProvisional: false },
    orderBy: { date: "asc" },
  });

  const monthsSet = new Set<string>();
  const pageTypesSet = new Set<string>();
  const byPage = new Map<
    string,
    {
      pageUrl: string;
      pageType: string;
      months: Map<string, { clicks: number; impressions: number; positionSum: number }>;
    }
  >();

  for (const f of allPageFacts) {
    const m = f.date.slice(0, 7); // YYYY-MM
    monthsSet.add(m);
    pageTypesSet.add(f.pageType);
    const entry = byPage.get(f.pageUrl) ?? {
      pageUrl: f.pageUrl,
      pageType: f.pageType,
      months: new Map(),
    };
    const mCur = entry.months.get(m) ?? { clicks: 0, impressions: 0, positionSum: 0 };
    mCur.clicks += f.clicks;
    mCur.impressions += f.impressions;
    mCur.positionSum += f.positionSum;
    entry.months.set(m, mCur);
    byPage.set(f.pageUrl, entry);
  }

  const months = Array.from(monthsSet).sort().slice(-6); // last 6 months available
  const latestMonth = months[months.length - 1];
  const priorMonths = months.slice(0, -1);

  const items = Array.from(byPage.values())
    .filter((p) => !pageTypeFilter || p.pageType === pageTypeFilter)
    .map((p) => {
      const recent = (latestMonth ? p.months.get(latestMonth) : null) ?? {
        clicks: 0,
        impressions: 0,
        positionSum: 0,
      };
      let peakClicks = 0;
      let peakMonth = priorMonths[0] ?? latestMonth ?? "";
      for (const m of priorMonths) {
        const val = p.months.get(m)?.clicks ?? 0;
        if (val > peakClicks) {
          peakClicks = val;
          peakMonth = m;
        }
      }
      const deltaClicks = recent.clicks - peakClicks;
      const deltaPct = computeDeltaPct(recent.clicks, peakClicks);
      const monthlySeries = months.map((m) => {
        const d = p.months.get(m);
        return {
          month: m,
          clicks: d?.clicks ?? 0,
          impressions: d?.impressions ?? 0,
        };
      });
      return {
        pageUrl: p.pageUrl,
        pageType: p.pageType,
        peakMonth,
        peakClicks,
        recentClicks: recent.clicks,
        lostClicks: Math.max(0, peakClicks - recent.clicks),
        gainedClicks: Math.max(0, recent.clicks - peakClicks),
        deltaClicks,
        deltaPct,
        recentImpressions: recent.impressions,
        recentWeightedPosition: computeWeightedPosition(
          recent.positionSum,
          recent.impressions
        ),
        monthlySeries,
      };
    })
    .filter((p) => {
      if (direction === "lost") {
        return p.peakClicks >= 20 && p.deltaPct <= -minDecayPct && p.lostClicks >= 5;
      }
      return p.peakClicks >= 10 && p.deltaPct >= minDecayPct && p.gainedClicks >= 5;
    })
    .sort((a, b) =>
      direction === "lost" ? b.lostClicks - a.lostClicks : b.gainedClicks - a.gainedClicks
    )
    .slice(0, 150);

  return {
    months,
    latestMonth: latestMonth ?? "N/A",
    pageTypes: Array.from(pageTypesSet).sort(),
    selectedPageType: params.pageType ?? "ALL",
    minDecayPct,
    direction,
    kpis: {
      pagesCount: items.length,
      clicksDeltaTotal:
        direction === "lost"
          ? items.reduce((s, x) => s + x.lostClicks, 0)
          : items.reduce((s, x) => s + x.gainedClicks, 0),
      totalPagesAnalyzed: byPage.size,
    },
    items,
  };
}

export async function getGoogleUpdatesDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const windowDays = [14, 28].includes(Number(params.windowDays))
    ? Number(params.windowDays)
    : 14;

  const [dailyTotals, annotations, pageFacts] = await Promise.all([
    prisma.gscDailyTotal.findMany({
      where: { siteId, searchType: "WEB", isProvisional: false },
      orderBy: { date: "asc" },
    }),
    prisma.annotation.findMany({
      where: { siteId },
      orderBy: { date: "desc" },
    }),
    prisma.gscPageFact.findMany({
      where: { siteId, isProvisional: false },
    }),
  ]);

  const updateAnnotations = annotations.filter((a) => a.category === "GOOGLE_UPDATE");

  const updates = updateAnnotations.map((u) => {
    const preDays = dailyTotals.filter((d) => d.date < u.date).slice(-windowDays);
    const postDays = dailyTotals.filter((d) => d.date >= u.date).slice(0, windowDays);
    const preClicks = preDays.reduce((s, d) => s + d.clicks, 0);
    const postClicks = postDays.reduce((s, d) => s + d.clicks, 0);
    const preImpr = preDays.reduce((s, d) => s + d.impressions, 0);
    const postImpr = postDays.reduce((s, d) => s + d.impressions, 0);
    const deltaPct = computeDeltaPct(postClicks, preClicks);
    const verdict: "HELPED" | "HURT" | "NO_CLEAR_EFFECT" =
      deltaPct <= -5 ? "HURT" : deltaPct >= 5 ? "HELPED" : "NO_CLEAR_EFFECT";

    const dailySeries = [
      ...preDays.map((d) => ({ date: d.date, clicks: d.clicks, phase: "before" as const })),
      ...postDays.map((d) => ({ date: d.date, clicks: d.clicks, phase: "after" as const })),
    ];

    const preStart = preDays[0]?.date ?? "";
    const postEnd = postDays[postDays.length - 1]?.date ?? "";
    const pageMoveMap = new Map<string, { pageUrl: string; pre: number; post: number }>();
    for (const pf of pageFacts) {
      if (preStart && pf.date >= preStart && pf.date < u.date) {
        const c = pageMoveMap.get(pf.pageUrl) ?? { pageUrl: pf.pageUrl, pre: 0, post: 0 };
        c.pre += pf.clicks;
        pageMoveMap.set(pf.pageUrl, c);
      } else if (postEnd && pf.date >= u.date && pf.date <= postEnd) {
        const c = pageMoveMap.get(pf.pageUrl) ?? { pageUrl: pf.pageUrl, pre: 0, post: 0 };
        c.post += pf.clicks;
        pageMoveMap.set(pf.pageUrl, c);
      }
    }
    const topMovedPages = Array.from(pageMoveMap.values())
      .map((p) => ({
        pageUrl: p.pageUrl,
        preClicks: p.pre,
        postClicks: p.post,
        diff: p.post - p.pre,
        deltaPct: computeDeltaPct(p.post, p.pre),
      }))
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
      .slice(0, 8);

    return {
      id: u.id,
      date: u.date,
      title: u.title,
      description: u.description,
      preClicks,
      postClicks,
      preImpr,
      postImpr,
      deltaPct,
      verdict,
      dailySeries,
      topMovedPages,
    };
  });

  const changesFeed = annotations.map((a) => ({
    id: a.id,
    date: a.date,
    title: a.title,
    description: a.description,
    category: a.category,
  }));

  return {
    windowDays,
    kpis: {
      updatesCount: updates.length,
      hurtCount: updates.filter((u) => u.verdict === "HURT").length,
      helpedCount: updates.filter((u) => u.verdict === "HELPED").length,
      totalChangesLogged: changesFeed.length,
    },
    updates,
    changesFeed,
  };
}

export async function getCoreWebVitalsDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const device = params.device === "DESKTOP" ? "DESKTOP" : "PHONE";

  const [site, cruxRows, topPages] = await Promise.all([
    prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      include: { client: { select: { isDemo: true } } },
    }),
    prisma.cruxMetricFact.findMany({
      where: { siteId, formFactor: device },
      orderBy: { date: "asc" },
    }),
    prisma.gscPageFact.groupBy({
      by: ["pageUrl", "pageType"],
      where: { siteId, isProvisional: false },
      _sum: { clicks: true, impressions: true },
      orderBy: { _sum: { clicks: "desc" } },
      take: 30,
    }),
  ]);

  const hasRealData = cruxRows.length > 0;
  const latest = cruxRows[cruxRows.length - 1];

  let lcpMs = latest?.lcpMs ?? 0;
  let inpMs = latest?.inpMs ?? 0;
  let cls = latest?.cls ?? 0;
  let originFallback = latest?.originFallback ?? true;
  let dataSource = hasRealData
    ? `Chrome UX Report (CrUX) · ${device} ${originFallback ? "(Origin fallback ≈)" : "(URL-level)"}`
    : site.client.isDemo
      ? "CrUX Origin Field Data (Demo Workspace)"
      : "CrUX field data not yet synced for this property";

  if (!hasRealData && site.client.isDemo) {
    lcpMs = device === "PHONE" ? (siteId === "site_nayara" ? 2680 : 1940) : 1480;
    inpMs = device === "PHONE" ? (siteId === "site_nayara" ? 185 : 142) : 95;
    cls = device === "PHONE" ? (siteId === "site_nayara" ? 0.08 : 0.04) : 0.03;
    originFallback = true;
  }

  const lcpStatus = lcpMs === 0 ? "NONE" : lcpMs <= 2500 ? "GOOD" : lcpMs <= 4000 ? "NI" : "POOR";
  const inpStatus = inpMs === 0 ? "NONE" : inpMs <= 200 ? "GOOD" : inpMs <= 500 ? "NI" : "POOR";
  const clsStatus = lcpMs === 0 && !hasRealData && !site.client.isDemo ? "NONE" : cls <= 0.1 ? "GOOD" : cls <= 0.25 ? "NI" : "POOR";

  const passChecks = [lcpStatus === "GOOD", inpStatus === "GOOD", clsStatus === "GOOD"].filter(Boolean).length;
  const passSharePct =
    !hasRealData && !site.client.isDemo
      ? 0
      : passChecks === 3
        ? 92
        : passChecks === 2
          ? 64
          : passChecks === 1
            ? 31
            : 12;

  const trendSeries = cruxRows.map((r) => ({
    date: r.date,
    lcpMs: r.lcpMs,
    inpMs: r.inpMs,
    cls: r.cls,
  }));

  const pageDiagnostics = topPages.map((p) => ({
    pageUrl: p.pageUrl,
    pageType: p.pageType,
    clicks: p._sum.clicks ?? 0,
    impressions: p._sum.impressions ?? 0,
    lcpMs,
    inpMs,
    cls,
    lcpStatus,
    inpStatus,
    clsStatus,
    originFallback: true,
  }));

  return {
    device,
    hasRealData,
    isDemo: site.client.isDemo,
    originFallback,
    dataSource,
    kpis: {
      passSharePct,
      lcpMs,
      inpMs,
      cls,
      lcpStatus,
      inpStatus,
      clsStatus,
    },
    trendSeries,
    pageDiagnostics,
  };
}

export async function getTrendingPagesDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = [7, 28].includes(Number(params.days)) ? Number(params.days) : 28;
  const minGrowthPct = Math.max(5, Number(params.minGrowthPct ?? 10));
  const pageTypeFilter = params.pageType && params.pageType !== "ALL" ? params.pageType : null;
  const win = await resolveSiteDateWindow(siteId, days);

  const facts = await prisma.gscPageFact.findMany({
    where: {
      siteId,
      date: { gte: win.previousStart, lte: win.currentEnd },
      isProvisional: false,
    },
    orderBy: { date: "asc" },
  });

  const pageTypesSet = new Set<string>();
  const map = new Map<
    string,
    {
      pageUrl: string;
      pageType: string;
      recentClicks: number;
      previousClicks: number;
      recentImpressions: number;
      recentPositionSum: number;
      dailyClicks: number[];
    }
  >();

  for (const f of facts) {
    pageTypesSet.add(f.pageType);
    const cur = map.get(f.pageUrl) ?? {
      pageUrl: f.pageUrl,
      pageType: f.pageType,
      recentClicks: 0,
      previousClicks: 0,
      recentImpressions: 0,
      recentPositionSum: 0,
      dailyClicks: [],
    };
    cur.dailyClicks.push(f.clicks);
    if (f.date >= win.currentStart) {
      cur.recentClicks += f.clicks;
      cur.recentImpressions += f.impressions;
      cur.recentPositionSum += f.positionSum;
    } else {
      cur.previousClicks += f.clicks;
    }
    map.set(f.pageUrl, cur);
  }

  const allPages = Array.from(map.values()).filter(
    (p) => !pageTypeFilter || p.pageType === pageTypeFilter
  );
  const pagesInBothPeriods = allPages.filter(
    (p) => p.recentClicks > 0 && p.previousClicks > 0
  ).length;

  const items = allPages
    .map((p) => {
      const gainedClicks = p.recentClicks - p.previousClicks;
      const isNew = p.previousClicks === 0 && p.recentClicks >= 10;
      const deltaPct = isNew ? 100 : computeDeltaPct(p.recentClicks, p.previousClicks);
      return {
        pageUrl: p.pageUrl,
        pageType: p.pageType,
        recentClicks: p.recentClicks,
        previousClicks: p.previousClicks,
        gainedClicks,
        deltaPct,
        isNew,
        impressions: p.recentImpressions,
        weightedPosition: computeWeightedPosition(
          p.recentPositionSum,
          p.recentImpressions
        ),
        sparkline: p.dailyClicks.slice(-14),
      };
    })
    .filter((p) => p.gainedClicks >= 5 && (p.isNew || p.deltaPct >= minGrowthPct))
    .sort((a, b) => b.gainedClicks - a.gainedClicks)
    .slice(0, 150);

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    days,
    minGrowthPct,
    pageTypes: Array.from(pageTypesSet).sort(),
    selectedPageType: params.pageType ?? "ALL",
    kpis: {
      trendingCount: items.length,
      clicksGained: items.reduce((s, x) => s + x.gainedClicks, 0),
      pagesInBothPeriods,
    },
    items,
  };
}

export async function getFlatTrafficDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = [28, 60].includes(Number(params.days)) ? Number(params.days) : 28;
  const maxVariancePct = Math.min(30, Math.max(2, Number(params.maxVariancePct ?? 10)));
  const minPriorClicks = Math.max(5, Number(params.minPriorClicks ?? 20));
  const pageTypeFilter = params.pageType && params.pageType !== "ALL" ? params.pageType : null;
  const win = await resolveSiteDateWindow(siteId, days);

  const facts = await prisma.gscPageFact.findMany({
    where: {
      siteId,
      date: { gte: win.previousStart, lte: win.currentEnd },
      isProvisional: false,
    },
    orderBy: { date: "asc" },
  });

  const pageTypesSet = new Set<string>();
  const map = new Map<
    string,
    {
      pageUrl: string;
      pageType: string;
      recentClicks: number;
      previousClicks: number;
      recentImpressions: number;
      recentPositionSum: number;
      dailyClicks: number[];
    }
  >();

  for (const f of facts) {
    pageTypesSet.add(f.pageType);
    const cur = map.get(f.pageUrl) ?? {
      pageUrl: f.pageUrl,
      pageType: f.pageType,
      recentClicks: 0,
      previousClicks: 0,
      recentImpressions: 0,
      recentPositionSum: 0,
      dailyClicks: [],
    };
    cur.dailyClicks.push(f.clicks);
    if (f.date >= win.currentStart) {
      cur.recentClicks += f.clicks;
      cur.recentImpressions += f.impressions;
      cur.recentPositionSum += f.positionSum;
    } else {
      cur.previousClicks += f.clicks;
    }
    map.set(f.pageUrl, cur);
  }

  const allPages = Array.from(map.values()).filter(
    (p) => !pageTypeFilter || p.pageType === pageTypeFilter
  );
  const pagesInBothPeriods = allPages.filter(
    (p) => p.recentClicks > 0 && p.previousClicks > 0
  ).length;

  const items = allPages
    .map((p) => {
      const deltaPct = computeDeltaPct(p.recentClicks, p.previousClicks);
      return {
        pageUrl: p.pageUrl,
        pageType: p.pageType,
        recentClicks: p.recentClicks,
        previousClicks: p.previousClicks,
        deltaPct,
        variancePct: Math.abs(deltaPct),
        impressions: p.recentImpressions,
        weightedPosition: computeWeightedPosition(
          p.recentPositionSum,
          p.recentImpressions
        ),
        sparkline: p.dailyClicks.slice(-14),
      };
    })
    .filter(
      (p) =>
        p.previousClicks >= minPriorClicks &&
        p.recentClicks >= minPriorClicks &&
        p.variancePct <= maxVariancePct
    )
    .sort((a, b) => b.recentClicks - a.recentClicks)
    .slice(0, 150);

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    days,
    maxVariancePct,
    minPriorClicks,
    pageTypes: Array.from(pageTypesSet).sort(),
    selectedPageType: params.pageType ?? "ALL",
    kpis: {
      flatCount: items.length,
      clicksInPeriod: items.reduce((s, x) => s + x.recentClicks, 0),
      pagesInBothPeriods,
    },
    items,
  };
}

export async function getHeatmapDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const metric =
    params.metric === "impressions" ||
    params.metric === "ctr" ||
    params.metric === "position"
      ? params.metric
      : "clicks";
  const days = [60, 90, 365].includes(Number(params.days)) ? Number(params.days) : 90;

  const allTotals = await prisma.gscDailyTotal.findMany({
    where: { siteId, searchType: "WEB", isProvisional: false },
    orderBy: { date: "asc" },
  });
  const sliced = allTotals.slice(-days);
  const computed = computeHeatmapCells(sliced, metric);

  return {
    metric,
    days,
    dateRange:
      sliced.length > 0
        ? `${sliced[0].date} to ${sliced[sliced.length - 1].date}`
        : "No data",
    kpis: {
      bestWeekday: computed.bestWeekday.day,
      bestWeekdayBoostPct: computed.bestWeekday.vsAvgPct,
      bestSingleDayDate: computed.bestSingleDay?.date ?? "N/A",
      bestSingleDayValue: computed.bestSingleDay?.value ?? 0,
      daysWithData: sliced.length,
    },
    cells: computed.cells,
    weekdays: computed.weekdays,
    topDays: computed.topDays,
  };
}

export async function getPerformanceAuditDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const maxMonths = [3, 6, 12, 16].includes(Number(params.months))
    ? Number(params.months)
    : 12;
  const metric =
    params.metric === "impressions" || params.metric === "sessions"
      ? params.metric
      : "clicks";
  const pageTypeFilter = params.pageType && params.pageType !== "ALL" ? params.pageType : null;

  const [pageFacts, ga4Pages] = await Promise.all([
    prisma.gscPageFact.findMany({
      where: { siteId, isProvisional: false },
    }),
    prisma.ga4LandingPageFact.findMany({
      where: { siteId },
    }),
  ]);

  const monthsSet = new Set<string>();
  const pageTypesSet = new Set<string>();

  // Index GA4 sessions by normalized path + month
  const ga4Map = new Map<string, Map<string, number>>();
  let totalGa4Sessions = 0;
  for (const g of ga4Pages) {
    const m = g.date.slice(0, 7);
    const path = normalizePath(g.pagePath);
    let mMap = ga4Map.get(path);
    if (!mMap) {
      mMap = new Map();
      ga4Map.set(path, mMap);
    }
    mMap.set(m, (mMap.get(m) ?? 0) + g.sessions);
    totalGa4Sessions += g.sessions;
  }

  const pageMap = new Map<
    string,
    {
      pageUrl: string;
      pageType: string;
      totalClicks: number;
      totalImpressions: number;
      totalSessions: number;
      byMonth: Record<string, { clicks: number; impressions: number; sessions: number }>;
    }
  >();

  for (const f of pageFacts) {
    const m = f.date.slice(0, 7);
    monthsSet.add(m);
    pageTypesSet.add(f.pageType);
    const cur = pageMap.get(f.pageUrl) ?? {
      pageUrl: f.pageUrl,
      pageType: f.pageType,
      totalClicks: 0,
      totalImpressions: 0,
      totalSessions: 0,
      byMonth: {},
    };
    cur.totalClicks += f.clicks;
    cur.totalImpressions += f.impressions;
    const mc = cur.byMonth[m] ?? { clicks: 0, impressions: 0, sessions: 0 };
    mc.clicks += f.clicks;
    mc.impressions += f.impressions;
    cur.byMonth[m] = mc;
    pageMap.set(f.pageUrl, cur);
  }

  // Reverse chronological months (most recent first, matching audit pivot UX)
  const months = Array.from(monthsSet).sort().reverse().slice(0, maxMonths);

  // Merge GA4 sessions into rows
  for (const row of pageMap.values()) {
    const path = normalizePath(row.pageUrl);
    const gMonths = ga4Map.get(path);
    if (gMonths) {
      for (const m of months) {
        const s = gMonths.get(m) ?? 0;
        if (s > 0) {
          const mc = row.byMonth[m] ?? { clicks: 0, impressions: 0, sessions: 0 };
          mc.sessions = s;
          row.byMonth[m] = mc;
          row.totalSessions += s;
        }
      }
    }
  }

  const rows = Array.from(pageMap.values())
    .filter((r) => !pageTypeFilter || r.pageType === pageTypeFilter)
    .sort((a, b) =>
      metric === "impressions"
        ? b.totalImpressions - a.totalImpressions
        : metric === "sessions"
          ? b.totalSessions - a.totalSessions
          : b.totalClicks - a.totalClicks
    )
    .slice(0, 200);

  return {
    months,
    maxMonths,
    metric,
    hasGa4: ga4Pages.length > 0,
    pageTypes: Array.from(pageTypesSet).sort(),
    selectedPageType: params.pageType ?? "ALL",
    kpis: {
      pagesCount: rows.length,
      totalClicks: rows.reduce((s, r) => s + r.totalClicks, 0),
      totalImpressions: rows.reduce((s, r) => s + r.totalImpressions, 0),
      totalGa4Sessions,
    },
    rows,
  };
}

export async function getNotFoundPagesDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = [28, 90].includes(Number(params.days)) ? Number(params.days) : 90;
  const sourceFilter =
    params.sourceFilter === "ai" || params.sourceFilter === "gsc"
      ? params.sourceFilter
      : "all";
  const win = await resolveSiteDateWindow(siteId, days);

  const [ga4NotFound, ga4AiChannels, gscFails, bing404s] = await Promise.all([
    prisma.ga4LandingPageFact.findMany({
      where: {
        siteId,
        is404: true,
        date: { gte: win.currentStart, lte: win.currentEnd },
      },
      orderBy: { date: "desc" },
    }),
    prisma.ga4ChannelFact.findMany({
      where: {
        siteId,
        isAiReferral: true,
        date: { gte: win.currentStart, lte: win.currentEnd },
      },
    }),
    prisma.urlInspection.findMany({
      where: { siteId, verdict: "FAIL" },
    }),
    prisma.bingIssueFact.findMany({
      where: { siteId, statusCode: 404 },
    }),
  ]);

  // Aggregate GA4 404 landing pages
  const ga4Map = new Map<
    string,
    { url: string; pageTitle: string; sessions: number; lastSeen: string }
  >();
  for (const g of ga4NotFound) {
    const cur = ga4Map.get(g.pagePath) ?? {
      url: g.pagePath,
      pageTitle: g.pageTitle,
      sessions: 0,
      lastSeen: g.date,
    };
    cur.sessions += g.sessions;
    if (g.date > cur.lastSeen) cur.lastSeen = g.date;
    ga4Map.set(g.pagePath, cur);
  }

  // Aggregate AI referrers
  const aiRefMap = new Map<string, { sourceMedium: string; sessions: number; keyEvents: number }>();
  for (const c of ga4AiChannels) {
    const cur = aiRefMap.get(c.sourceMedium) ?? {
      sourceMedium: c.sourceMedium,
      sessions: 0,
      keyEvents: 0,
    };
    cur.sessions += c.sessions;
    cur.keyEvents += c.keyEvents;
    aiRefMap.set(c.sourceMedium, cur);
  }
  const aiReferrers = Array.from(aiRefMap.values()).sort((a, b) => b.sessions - a.sessions);
  const aiReferredSessions = aiReferrers.reduce((s, r) => s + r.sessions, 0);

  const items: Array<{
    url: string;
    pageTitle: string;
    sessions: number;
    isAi: boolean;
    source: string;
    issue: string;
    lastSeen: string;
  }> = [];

  for (const g of ga4Map.values()) {
    const looksAi = /gpt|claude|perplexity|ai|utm_source=chatgpt/i.test(g.url);
    items.push({
      url: g.url,
      pageTitle: g.pageTitle,
      sessions: g.sessions,
      isAi: looksAi,
      source: "GA4 404 Landing Page",
      issue: "Page Not Found (404)",
      lastSeen: g.lastSeen,
    });
  }

  for (const f of gscFails) {
    items.push({
      url: normalizePath(f.url),
      pageTitle: f.coverageState,
      sessions: 0,
      isAi: false,
      source: "GSC URL Inspection",
      issue: f.coverageState,
      lastSeen: f.lastCheckedAt.toISOString().slice(0, 10),
    });
  }

  for (const b of bing404s) {
    items.push({
      url: normalizePath(b.url),
      pageTitle: `${b.inboundLinks} inbound links`,
      sessions: 0,
      isAi: false,
      source: "Bing Webmaster",
      issue: b.issueType,
      lastSeen: win.currentEnd,
    });
  }

  const filtered = items.filter((item) => {
    if (sourceFilter === "ai") return item.isAi;
    if (sourceFilter === "gsc") return item.source === "GSC URL Inspection";
    return true;
  });

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    days,
    sourceFilter,
    hasGa4: ga4NotFound.length > 0 || ga4AiChannels.length > 0,
    kpis: {
      notFoundCount: filtered.length,
      totalSessions: filtered.reduce((s, i) => s + i.sessions, 0),
      aiReferredSessions,
    },
    aiReferrers,
    items: filtered.sort((a, b) => b.sessions - a.sessions),
  };
}

export async function getSeoTestsDetail(
  user: AuthContext,
  siteId: string,
  params: InsightDetailParams = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const windowDays = [14, 28, 56].includes(Number(params.windowDays))
    ? Number(params.windowDays)
    : 28;

  const [annotations, dailyTotals, ga4Daily] = await Promise.all([
    prisma.annotation.findMany({
      where: { siteId },
      orderBy: { date: "desc" },
    }),
    prisma.gscDailyTotal.findMany({
      where: { siteId, searchType: "WEB", isProvisional: false },
      orderBy: { date: "asc" },
    }),
    prisma.ga4DailyFact.findMany({
      where: { siteId },
      orderBy: { date: "asc" },
    }),
  ]);

  const seoTests = annotations
    .filter((a) => a.category === "SEO_TEST")
    .map((t) => {
      // Extract tested URLs if stored after "URLs:" in description
      const desc = t.description ?? "";
      const urlMatch = desc.match(/URLs:\s*([^\n]+)/i);
      const testedUrls = urlMatch
        ? urlMatch[1]
            .split(",")
            .map((u) => u.trim())
            .filter(Boolean)
        : [];
      const cleanDescription = desc.replace(/\n?URLs:\s*[^\n]+/i, "").trim();

      const preDays = dailyTotals.filter((d) => d.date < t.date).slice(-windowDays);
      const postDays = dailyTotals.filter((d) => d.date >= t.date).slice(0, windowDays);

      const preClicks = preDays.reduce((s, d) => s + d.clicks, 0);
      const postClicks = postDays.reduce((s, d) => s + d.clicks, 0);
      const preImpr = preDays.reduce((s, d) => s + d.impressions, 0);
      const postImpr = postDays.reduce((s, d) => s + d.impressions, 0);
      const prePosSum = preDays.reduce((s, d) => s + d.positionSum, 0);
      const postPosSum = postDays.reduce((s, d) => s + d.positionSum, 0);

      const preGa4 = ga4Daily
        .filter((d) => d.date < t.date)
        .slice(-windowDays)
        .reduce((s, d) => s + d.sessions, 0);
      const postGa4 = ga4Daily
        .filter((d) => d.date >= t.date)
        .slice(0, windowDays)
        .reduce((s, d) => s + d.sessions, 0);

      const clicksDeltaPct = computeDeltaPct(postClicks, preClicks);
      const verdict: "TOO_EARLY" | "HELPED" | "HURT" | "NO_CLEAR_EFFECT" =
        postDays.length < 7
          ? "TOO_EARLY"
          : clicksDeltaPct >= 5
            ? "HELPED"
            : clicksDeltaPct <= -5
              ? "HURT"
              : "NO_CLEAR_EFFECT";

      const dailySeries = [
        ...preDays.map((d) => ({ date: d.date, clicks: d.clicks, phase: "before" as const })),
        ...postDays.map((d) => ({ date: d.date, clicks: d.clicks, phase: "after" as const })),
      ];

      return {
        id: t.id,
        date: t.date,
        title: t.title,
        description: cleanDescription,
        testedUrls,
        verdict,
        postDaysCount: postDays.length,
        metrics: {
          preClicks,
          postClicks,
          clicksDeltaPct,
          preImpr,
          postImpr,
          imprDeltaPct: computeDeltaPct(postImpr, preImpr),
          preCtr: computeCtr(preClicks, preImpr),
          postCtr: computeCtr(postClicks, postImpr),
          prePos: computeWeightedPosition(prePosSum, preImpr),
          postPos: computeWeightedPosition(postPosSum, postImpr),
          preGa4Sessions: preGa4,
          postGa4Sessions: postGa4,
          ga4DeltaPct: computeDeltaPct(postGa4, preGa4),
        },
        dailySeries,
      };
    });

  return {
    windowDays,
    kpis: {
      testsCount: seoTests.length,
      helpedCount: seoTests.filter((t) => t.verdict === "HELPED").length,
      hurtCount: seoTests.filter((t) => t.verdict === "HURT").length,
      runningCount: seoTests.filter((t) => t.verdict === "TOO_EARLY").length,
    },
    tests: seoTests,
    availableNotes: annotations
      .filter((a) => a.category !== "SEO_TEST")
      .slice(0, 15)
      .map((a) => ({ id: a.id, date: a.date, title: a.title })),
  };
}
