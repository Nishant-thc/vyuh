import { prisma } from "@/lib/db";
import { withReadCache } from "@/lib/cache";
import {
  assertClientAccess,
  assertPermission,
  assertSiteAccess,
  type AuthContext,
} from "@/lib/auth/rbac";
import {
  deriveLegacyAlertDedupeKey,
  parseAlertSupportingEvidence,
} from "./alert-evidence";
import {
  aggregateMetrics,
  computeCtr,
  computeDeltaPct,
  computeHiddenQueryGap,
  computeWeightedPosition,
  detectContentDecay,
  detectStrikingDistance,
  type AggregatedMetrics,
  type ContentDecayCandidate,
  type HiddenTermGap,
  type StrikingDistanceCandidate,
} from "./metrics";

export type CompareMode = "prev" | "dod" | "wow" | "mom" | "custom";

export interface DateRangeOptions {
  days?: number;
  start?: string;
  end?: string;
  compare?: CompareMode;
  compareStart?: string;
  compareEnd?: string;
}

export interface DateWindow {
  days: number;
  currentStart: string;
  currentEnd: string;
  previousStart: string;
  previousEnd: string;
  compareMode: CompareMode;
}

export interface ProvenanceMeta {
  source: string;
  dateRange: string;
  comparisonRange: string;
  includeProvisional: boolean;
  provisionalDaysExcludedNote: string;
  lastSyncAt: string | null;
  isDemo: boolean;
}

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function isIsoDate(s?: string): s is string {
  return Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));
}

export function computeDateWindowFromAnchor(
  anchorEndStr: string,
  opts: DateRangeOptions = {}
): DateWindow {
  const compareMode: CompareMode = opts.compare ?? "prev";
  let currentEnd = isIsoDate(opts.end)
    ? new Date(opts.end + "T00:00:00Z")
    : new Date(anchorEndStr + "T00:00:00Z");

  let days = Math.min(480, Math.max(1, opts.days ?? 28));
  let currentStart: Date;

  if (isIsoDate(opts.start) && isIsoDate(opts.end)) {
    currentStart = new Date(opts.start + "T00:00:00Z");
    if (currentStart > currentEnd) {
      const tmp = currentStart;
      currentStart = currentEnd;
      currentEnd = tmp;
    }
    days = Math.max(
      1,
      Math.round((currentEnd.getTime() - currentStart.getTime()) / (1000 * 60 * 60 * 24)) + 1
    );
  } else if (compareMode === "dod") {
    days = 1;
    currentStart = new Date(currentEnd);
  } else if (compareMode === "wow" && !opts.days) {
    days = 7;
    currentStart = new Date(currentEnd);
    currentStart.setUTCDate(currentStart.getUTCDate() - 6);
  } else if (compareMode === "mom" && !opts.days) {
    days = 30;
    currentStart = new Date(currentEnd);
    currentStart.setUTCDate(currentStart.getUTCDate() - 29);
  } else {
    currentStart = new Date(currentEnd);
    currentStart.setUTCDate(currentStart.getUTCDate() - (days - 1));
  }

  let previousStart: Date;
  let previousEnd: Date;

  if (compareMode === "custom" && isIsoDate(opts.compareStart) && isIsoDate(opts.compareEnd)) {
    previousStart = new Date(opts.compareStart + "T00:00:00Z");
    previousEnd = new Date(opts.compareEnd + "T00:00:00Z");
    if (previousStart > previousEnd) {
      const tmp = previousStart;
      previousStart = previousEnd;
      previousEnd = tmp;
    }
  } else if (compareMode === "dod") {
    previousEnd = new Date(currentStart);
    previousEnd.setUTCDate(previousEnd.getUTCDate() - 1);
    previousStart = new Date(previousEnd);
  } else if (compareMode === "wow") {
    previousStart = new Date(currentStart);
    previousStart.setUTCDate(previousStart.getUTCDate() - 7);
    previousEnd = new Date(currentEnd);
    previousEnd.setUTCDate(previousEnd.getUTCDate() - 7);
  } else if (compareMode === "mom") {
    previousStart = new Date(currentStart);
    previousStart.setUTCMonth(previousStart.getUTCMonth() - 1);
    previousEnd = new Date(currentEnd);
    previousEnd.setUTCMonth(previousEnd.getUTCMonth() - 1);
  } else {
    previousEnd = new Date(currentStart);
    previousEnd.setUTCDate(previousEnd.getUTCDate() - 1);
    previousStart = new Date(previousEnd);
    previousStart.setUTCDate(previousStart.getUTCDate() - (days - 1));
  }

  return {
    days,
    currentStart: toIsoDate(currentStart),
    currentEnd: toIsoDate(currentEnd),
    previousStart: toIsoDate(previousStart),
    previousEnd: toIsoDate(previousEnd),
    compareMode,
  };
}

export async function resolveSiteDateWindow(
  siteId: string,
  daysOrOpts: number | DateRangeOptions
): Promise<DateWindow> {
  const opts: DateRangeOptions =
    typeof daysOrOpts === "number" ? { days: daysOrOpts } : daysOrOpts;

  const latest = await prisma.gscDailyTotal.findFirst({
    where: { siteId, isProvisional: false },
    orderBy: { date: "desc" },
    select: { date: true },
  });

  let anchor = latest?.date;
  if (!anchor) {
    const latestAnyGsc = await prisma.gscDailyTotal.findFirst({
      where: { siteId },
      orderBy: { date: "desc" },
      select: { date: true },
    });
    anchor = latestAnyGsc?.date;
  }
  if (!anchor) {
    const latestGa4 = await prisma.ga4DailyFact.findFirst({
      where: { siteId },
      orderBy: { date: "desc" },
      select: { date: true },
    });
    anchor = latestGa4?.date;
  }

  return computeDateWindowFromAnchor(anchor ?? toIsoDate(new Date()), opts);
}

/**
 * Ultra-fast site header loader (~50ms vs ~2500ms for full getSiteOverview).
 * Use this for SiteSubNav on GA4, Bing, Crawlers, AI, Insights, and Groups tabs!
 */
export async function getSiteHeader(user: AuthContext, siteId: string) {
  await assertSiteAccess(user, siteId, "view_analytics");
  return withReadCache(`site-header:${user.orgId}:${siteId}`, 60_000, async () => {
    const [site, openAlertsCount] = await Promise.all([
      prisma.site.findUniqueOrThrow({
        where: { id: siteId },
        select: {
          id: true,
          hostname: true,
          gscProperty: true,
          ga4Property: true,
          bingProperty: true,
          client: { select: { id: true, name: true, isDemo: true } },
        },
      }),
      prisma.alert.count({ where: { siteId, status: "OPEN" } }),
    ]);
    return {
      siteId: site.id,
      clientId: site.client.id,
      clientName: site.client.name,
      isDemo: site.client.isDemo,
      hostname: site.hostname,
      gscProperty: site.gscProperty,
      ga4Property: site.ga4Property,
      bingProperty: site.bingProperty,
      openAlertsCount,
    };
  });
}

export interface PortfolioSiteRow {
  siteId: string;
  clientId: string;
  clientName: string;
  clientSlug: string;
  groupName: string;
  isDemo: boolean;
  hostname: string;
  gscProperty: string;
  pinned: boolean;
  syncStatus: string;
  lastSyncAt: string | null;
  current: AggregatedMetrics;
  previous: AggregatedMetrics;
  clicksDeltaPct: number;
  impressionsDeltaPct: number;
  positionDelta: number;
  openAlertsCount: number;
  highestAlertSeverity: string | null;
  daysBetterThanPrev: number;
  trendStatus: "Growing" | "Steady" | "Declining";
  sparkline: Array<{
    date: string;
    clicks: number;
    previousClicks: number | null;
    isProvisional: boolean;
  }>;
}

export async function getPortfolioSummary(
  user: AuthContext,
  options: DateRangeOptions & { includeProvisional?: boolean } = {}
): Promise<{
  sites: PortfolioSiteRow[];
  aggregateSeries: Array<{
    date: string;
    clicks: number;
    impressions: number;
    weightedPosition: number;
    isProvisional: boolean;
    previousClicks: number | null;
  }>;
  totals: {
    siteCount: number;
    clientCount: number;
    clicks: number;
    impressions: number;
    clicksDeltaPct: number;
    openAlertsCount: number;
  };
  provenance: ProvenanceMeta;
}> {
  assertPermission(user, "view_analytics");
  const days = options.days ?? 28;
  const includeProvisional = options.includeProvisional ?? false;

  const sites = await prisma.site.findMany({
    where: { clientId: { in: user.authorizedClientIds } },
    include: {
      client: true,
      alerts: { where: { status: "OPEN" } },
    },
    orderBy: [{ pinned: "desc" }, { hostname: "asc" }],
  });

  const severityRank: Record<string, number> = {
    CRITICAL: 4,
    HIGH: 3,
    MEDIUM: 2,
    LOW: 1,
  };

  const rows: PortfolioSiteRow[] = [];
  let totalClicks = 0;
  let totalPrevClicks = 0;
  let totalImpressions = 0;
  let totalOpenAlerts = 0;
  let latestSync: Date | null = null;
  let anyDemo = false;
  let sampleWindow: DateWindow | null = null;
  const aggDateMap = new Map<
    string,
    {
      clicks: number;
      impressions: number;
      positionSum: number;
      previousClicks: number;
      isProvisional: boolean;
    }
  >();

  for (const site of sites) {
    if (site.client.isDemo) anyDemo = true;
    if (site.lastSyncAt && (!latestSync || site.lastSyncAt > latestSync)) {
      latestSync = site.lastSyncAt;
    }

    const win = await resolveSiteDateWindow(site.id, options);
    if (!sampleWindow) sampleWindow = win;

    const minDate = win.previousStart < win.currentStart ? win.previousStart : win.currentStart;
    const maxDate = win.previousEnd > win.currentEnd ? win.previousEnd : win.currentEnd;

    const allRows = await prisma.gscDailyTotal.findMany({
      where: {
        siteId: site.id,
        searchType: "WEB",
        date: { gte: minDate },
      },
      orderBy: { date: "asc" },
    });

    const currRows = allRows.filter(
      (r) =>
        (r.date >= win.currentStart && r.date <= win.currentEnd) ||
        (r.date > win.currentEnd && r.isProvisional)
    );
    const prevRows = allRows.filter(
      (r) => r.date >= win.previousStart && r.date <= win.previousEnd
    );

    const current = aggregateMetrics(currRows, { includeProvisional });
    const previous = aggregateMetrics(prevRows, { includeProvisional: true });

    totalClicks += current.clicks;
    totalPrevClicks += previous.clicks;
    totalImpressions += current.impressions;
    totalOpenAlerts += site.alerts.length;

    const highestAlert = [...site.alerts].sort(
      (a, b) => (severityRank[b.severity] ?? 0) - (severityRank[a.severity] ?? 0)
    )[0];

    let daysBetterThanPrev = 0;
    const sparkline = currRows.map((r, idx) => {
      const prevClicks = prevRows[idx]?.clicks ?? null;
      if (prevClicks !== null && r.clicks > prevClicks) daysBetterThanPrev += 1;
      const existing = aggDateMap.get(r.date) ?? {
        clicks: 0,
        impressions: 0,
        positionSum: 0,
        previousClicks: 0,
        isProvisional: r.isProvisional,
      };
      existing.clicks += r.clicks;
      existing.impressions += r.impressions;
      existing.positionSum += r.positionSum;
      existing.previousClicks += prevClicks ?? 0;
      aggDateMap.set(r.date, existing);
      return {
        date: r.date,
        clicks: r.clicks,
        previousClicks: prevClicks,
        isProvisional: r.isProvisional,
      };
    });

    const hasAdequateBaseline = prevRows.length >= Math.floor(win.days * 0.9);
    const clicksDeltaPct = hasAdequateBaseline
      ? computeDeltaPct(current.clicks, previous.clicks)
      : 0;
    const trendStatus: "Growing" | "Steady" | "Declining" =
      !hasAdequateBaseline
        ? "Steady"
        : clicksDeltaPct >= 5
          ? "Growing"
          : clicksDeltaPct <= -5
            ? "Declining"
            : "Steady";

    rows.push({
      siteId: site.id,
      clientId: site.clientId,
      clientName: site.client.name,
      clientSlug: site.client.slug,
      groupName: site.client.groupName,
      isDemo: site.client.isDemo,
      hostname: site.hostname,
      gscProperty: site.gscProperty,
      pinned: site.pinned,
      syncStatus: site.syncStatus,
      lastSyncAt: site.lastSyncAt ? site.lastSyncAt.toISOString() : null,
      current,
      previous,
      clicksDeltaPct,
      impressionsDeltaPct: computeDeltaPct(current.impressions, previous.impressions),
      positionDelta:
        previous.weightedPosition > 0 && current.weightedPosition > 0
          ? previous.weightedPosition - current.weightedPosition // positive = improved rank
          : 0,
      openAlertsCount: site.alerts.length,
      highestAlertSeverity: highestAlert?.severity ?? null,
      daysBetterThanPrev,
      trendStatus,
      sparkline,
    });
  }

  const uniqueClients = new Set(rows.map((r) => r.clientId));
  const aggregateSeries = Array.from(aggDateMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      date,
      clicks: v.clicks,
      impressions: v.impressions,
      weightedPosition: computeWeightedPosition(v.positionSum, v.impressions),
      isProvisional: v.isProvisional,
      previousClicks: v.previousClicks,
    }));

  return {
    sites: rows,
    aggregateSeries,
    totals: {
      siteCount: rows.length,
      clientCount: uniqueClients.size,
      clicks: totalClicks,
      impressions: totalImpressions,
      clicksDeltaPct: computeDeltaPct(totalClicks, totalPrevClicks),
      openAlertsCount: totalOpenAlerts,
    },
    provenance: {
      source: "Google Search Console (Web)",
      dateRange: sampleWindow
        ? `${sampleWindow.currentStart} to ${sampleWindow.currentEnd}`
        : `Last ${days} days`,
      comparisonRange: sampleWindow
        ? `${sampleWindow.previousStart} to ${sampleWindow.previousEnd}`
        : `Previous ${days} days`,
      includeProvisional,
      provisionalDaysExcludedNote: includeProvisional
        ? "Includes latest 3 provisional GSC days (subject to revision)."
        : "Latest 3 provisional GSC days excluded from headline totals and alerts.",
      lastSyncAt: latestSync ? latestSync.toISOString() : null,
      isDemo: anyDemo,
    },
  };
}

export async function getSiteOverview(
  user: AuthContext,
  siteId: string,
  options: DateRangeOptions & { includeProvisional?: boolean; searchType?: string } = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const includeProvisional = options.includeProvisional ?? false;
  const searchType = options.searchType ?? "WEB";

  const site = await prisma.site.findUniqueOrThrow({
    where: { id: siteId },
    include: {
      client: true,
      annotations: { orderBy: { date: "desc" }, take: 20 },
      alerts: { where: { status: "OPEN" }, orderBy: { detectedAt: "desc" } },
    },
  });

  const win = await resolveSiteDateWindow(siteId, options);
  const minDate = win.previousStart < win.currentStart ? win.previousStart : win.currentStart;
  const maxDate = win.previousEnd > win.currentEnd ? win.previousEnd : win.currentEnd;

  const dailyTotals = await prisma.gscDailyTotal.findMany({
    where: {
      siteId,
      searchType,
      date: { gte: minDate },
    },
    orderBy: { date: "asc" },
  });

  const currDaily = dailyTotals.filter(
    (r) =>
      (r.date >= win.currentStart && r.date <= win.currentEnd) ||
      (r.date > win.currentEnd && r.isProvisional)
  );
  const prevDaily = dailyTotals.filter(
    (r) => r.date >= win.previousStart && r.date <= win.previousEnd
  );
  const preliminaryRows = currDaily.filter((r) => r.isProvisional);
  const preliminary = aggregateMetrics(preliminaryRows, { includeProvisional: true });

  const current = aggregateMetrics(currDaily, { includeProvisional });
  const previous = aggregateMetrics(prevDaily, { includeProvisional: true });

  // Branded vs Non-branded + Hidden Term Gap from query facts
  const queryFacts = await prisma.gscQueryFact.findMany({
    where: {
      siteId,
      searchType,
      date: { gte: win.currentStart, lte: win.currentEnd },
      ...(includeProvisional ? {} : { isProvisional: false }),
    },
  });

  const brandedAgg = aggregateMetrics(queryFacts.filter((q) => q.isBranded));
  const nonBrandedAgg = aggregateMetrics(queryFacts.filter((q) => !q.isBranded));
  const visibleQueryAgg = aggregateMetrics(queryFacts);
  const hiddenTermGap: HiddenTermGap = computeHiddenQueryGap(current, visibleQueryAgg);

  // Bucket breakdown
  const bucketMap = new Map<
    string,
    { clicks: number; impressions: number; positionSum: number; queries: Set<string> }
  >();
  for (const q of queryFacts) {
    const key = q.bucketName ?? "Unclassified";
    const entry = bucketMap.get(key) ?? {
      clicks: 0,
      impressions: 0,
      positionSum: 0,
      queries: new Set<string>(),
    };
    entry.clicks += q.clicks;
    entry.impressions += q.impressions;
    entry.positionSum += q.positionSum;
    entry.queries.add(q.query);
    bucketMap.set(key, entry);
  }

  const buckets = Array.from(bucketMap.entries())
    .map(([name, v]) => ({
      name,
      clicks: v.clicks,
      impressions: v.impressions,
      ctr: computeCtr(v.clicks, v.impressions),
      weightedPosition: computeWeightedPosition(v.positionSum, v.impressions),
      queryCount: v.queries.size,
    }))
    .sort((a, b) => b.clicks - a.clicks);

  return {
    site: {
      id: site.id,
      clientId: site.clientId,
      clientName: site.client.name,
      isDemo: site.client.isDemo,
      hostname: site.hostname,
      gscProperty: site.gscProperty,
      ga4Property: site.ga4Property,
      timezone: site.timezone,
      syncStatus: site.syncStatus,
      lastSyncAt: site.lastSyncAt ? site.lastSyncAt.toISOString() : null,
      brandedTerms: JSON.parse(site.client.brandedTermsJson) as string[],
      brandBook: JSON.parse(site.client.brandBookJson) as Record<string, unknown>,
    },
    window: win,
    current,
    previous,
    preliminary: {
      ...preliminary,
      daysCount: preliminaryRows.length,
      dates: preliminaryRows.map((r) => r.date),
    },
    deltas: {
      clicksPct: computeDeltaPct(current.clicks, previous.clicks),
      impressionsPct: computeDeltaPct(current.impressions, previous.impressions),
      ctrDelta: current.ctr - previous.ctr,
      positionDelta: previous.weightedPosition - current.weightedPosition,
    },
    brandedSplit: {
      branded: brandedAgg,
      nonBranded: nonBrandedAgg,
    },
    hiddenTermGap,
    buckets,
    dailySeries: currDaily.map((d, idx) => ({
      date: d.date,
      clicks: d.clicks,
      impressions: d.impressions,
      ctr: computeCtr(d.clicks, d.impressions),
      weightedPosition: computeWeightedPosition(d.positionSum, d.impressions),
      isProvisional: d.isProvisional,
      previousClicks: prevDaily[idx]?.clicks ?? null,
    })),
    annotations: site.annotations,
    openAlerts: site.alerts.map((a) => {
      const supportingEvidence = parseAlertSupportingEvidence(a.evidenceJson, {
        type: a.type,
        title: a.title,
        summary: a.summary,
        metricKey: a.metricKey,
        baselineValue: a.baselineValue,
        currentValue: a.currentValue,
        detectedAt: a.detectedAt,
      });
      return {
        ...a,
        dedupeKey: a.dedupeKey ?? deriveLegacyAlertDedupeKey(a),
        supportingEvidence,
        validReasoning: supportingEvidence.validReasoning,
        incorrectReasoning: supportingEvidence.incorrectReasoning,
        validityAssessment: supportingEvidence.validityAssessment,
      };
    }),
    provenance: {
      source: `Google Search Console (${searchType})`,
      dateRange:
        currDaily.length > 0
          ? `${currDaily[0].date} to ${currDaily[currDaily.length - 1].date}`
          : `${win.currentStart} to ${win.currentEnd}`,
      requestedRange: `${win.currentStart} to ${win.currentEnd}`,
      coverageDays: currDaily.length,
      requestedDays: win.days,
      comparisonRange: `${win.previousStart} to ${win.previousEnd}`,
      includeProvisional,
      provisionalDaysExcludedNote: includeProvisional
        ? "Includes latest 3 provisional GSC days."
        : "Latest 3 provisional GSC days excluded from totals; shown visually on daily chart.",
      lastSyncAt: site.lastSyncAt ? site.lastSyncAt.toISOString() : null,
      isDemo: site.client.isDemo,
    },
  };
}

export async function getKeywordIntelligence(
  user: AuthContext,
  siteId: string,
  options: {
    days?: number;
    branded?: "ALL" | "BRANDED" | "NON_BRANDED";
    bucket?: string;
    search?: string;
    limit?: number;
    offset?: number;
  } = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = options.days ?? 28;
  const limit = Math.min(options.limit ?? 25, 50); // Bounded for UI & MCP context efficiency
  const offset = options.offset ?? 0;

  const win = await resolveSiteDateWindow(siteId, days);

  const facts = await prisma.gscQueryFact.findMany({
    where: {
      siteId,
      searchType: "WEB",
      date: { gte: win.previousStart, lte: win.currentEnd },
      isProvisional: false,
      ...(options.branded === "BRANDED" ? { isBranded: true } : {}),
      ...(options.branded === "NON_BRANDED" ? { isBranded: false } : {}),
      ...(options.bucket ? { bucketName: options.bucket } : {}),
    },
  });

  const currentMap = new Map<
    string,
    {
      clicks: number;
      impressions: number;
      positionSum: number;
      isBranded: boolean;
      bucketName: string | null;
    }
  >();
  const prevMap = new Map<string, { clicks: number; impressions: number }>();

  for (const f of facts) {
    if (options.search && !f.query.toLowerCase().includes(options.search.toLowerCase())) {
      continue;
    }
    if (f.date >= win.currentStart) {
      const cur = currentMap.get(f.query) ?? {
        clicks: 0,
        impressions: 0,
        positionSum: 0,
        isBranded: f.isBranded,
        bucketName: f.bucketName,
      };
      cur.clicks += f.clicks;
      cur.impressions += f.impressions;
      cur.positionSum += f.positionSum;
      currentMap.set(f.query, cur);
    } else {
      const prev = prevMap.get(f.query) ?? { clicks: 0, impressions: 0 };
      prev.clicks += f.clicks;
      prev.impressions += f.impressions;
      prevMap.set(f.query, prev);
    }
  }

  const rows = Array.from(currentMap.entries())
    .map(([query, v]) => {
      const prev = prevMap.get(query) ?? { clicks: 0, impressions: 0 };
      return {
        query,
        clicks: v.clicks,
        previousClicks: prev.clicks,
        clicksDelta: v.clicks - prev.clicks,
        clicksDeltaPct: computeDeltaPct(v.clicks, prev.clicks),
        impressions: v.impressions,
        ctr: computeCtr(v.clicks, v.impressions),
        weightedPosition: computeWeightedPosition(v.positionSum, v.impressions),
        isBranded: v.isBranded,
        bucketName: v.bucketName,
      };
    })
    .sort((a, b) => b.clicks - a.clicks);

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    totalCount: rows.length,
    limit,
    offset,
    hasMore: offset + limit < rows.length,
    rows: rows.slice(offset, offset + limit),
  };
}

export async function getStrikingDistanceReport(
  user: AuthContext,
  siteId: string,
  options: {
    days?: number;
    minImpressions?: number;
    minPos?: number;
    maxPos?: number;
    limit?: number;
  } = {}
): Promise<{
  dateRange: string;
  candidates: StrikingDistanceCandidate[];
}> {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = options.days ?? 28;
  const win = await resolveSiteDateWindow(siteId, days);

  const facts = await prisma.gscQueryFact.findMany({
    where: {
      siteId,
      searchType: "WEB",
      date: { gte: win.currentStart, lte: win.currentEnd },
      isProvisional: false,
    },
  });

  const byQuery = new Map<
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

  let top3Clicks = 0;
  let top3Impressions = 0;

  for (const f of facts) {
    const cur = byQuery.get(f.query) ?? {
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
    byQuery.set(f.query, cur);
  }

  for (const q of byQuery.values()) {
    const pos = computeWeightedPosition(q.positionSum, q.impressions);
    if (pos > 0 && pos <= 3.5 && !q.isBranded) {
      top3Clicks += q.clicks;
      top3Impressions += q.impressions;
    }
  }

  const siteTop3Ctr =
    top3Impressions >= 1000 ? computeCtr(top3Clicks, top3Impressions) : null;

  const candidates = detectStrikingDistance(Array.from(byQuery.values()), {
    minPosition: options.minPos ?? 4,
    maxPosition: options.maxPos ?? 20,
    minImpressions: options.minImpressions ?? 200,
    siteTop3Ctr,
    limit: Math.min(options.limit ?? 25, 50),
  });

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    candidates,
  };
}

export async function getContentDecayReport(
  user: AuthContext,
  siteId: string,
  options: { limit?: number } = {}
): Promise<{
  recentWindow: string;
  peakWindow: string;
  candidates: ContentDecayCandidate[];
}> {
  await assertSiteAccess(user, siteId, "view_analytics");
  const win = await resolveSiteDateWindow(siteId, 28);

  const facts = await prisma.gscPageFact.findMany({
    where: {
      siteId,
      date: { gte: win.previousStart, lte: win.currentEnd },
      isProvisional: false,
    },
  });

  const pageMap = new Map<
    string,
    {
      pageUrl: string;
      pageType: string;
      peakPeriodClicks: number;
      recentPeriodClicks: number;
      recentImpressions: number;
      recentPositionSum: number;
    }
  >();

  for (const f of facts) {
    const entry = pageMap.get(f.pageUrl) ?? {
      pageUrl: f.pageUrl,
      pageType: f.pageType,
      peakPeriodClicks: 0,
      recentPeriodClicks: 0,
      recentImpressions: 0,
      recentPositionSum: 0,
    };
    if (f.date >= win.currentStart) {
      entry.recentPeriodClicks += f.clicks;
      entry.recentImpressions += f.impressions;
      entry.recentPositionSum += f.positionSum;
    } else {
      entry.peakPeriodClicks += f.clicks;
    }
    pageMap.set(f.pageUrl, entry);
  }

  const candidates = detectContentDecay(Array.from(pageMap.values()), {
    minPeakClicks: 40,
    minDecayPercent: 12,
    limit: Math.min(options.limit ?? 25, 50),
  });

  return {
    recentWindow: `${win.currentStart} to ${win.currentEnd}`,
    peakWindow: `${win.previousStart} to ${win.previousEnd}`,
    candidates,
  };
}

export async function getPageIntelligence(
  user: AuthContext,
  siteId: string,
  options: { days?: number; limit?: number } = {}
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const days = options.days ?? 28;
  const limit = Math.min(options.limit ?? 25, 50);
  const win = await resolveSiteDateWindow(siteId, days);

  const facts = await prisma.gscPageFact.findMany({
    where: {
      siteId,
      date: { gte: win.previousStart, lte: win.currentEnd },
      isProvisional: false,
    },
  });

  const curMap = new Map<
    string,
    { pageType: string; clicks: number; impressions: number; positionSum: number }
  >();
  const prevMap = new Map<string, number>();

  for (const f of facts) {
    if (f.date >= win.currentStart) {
      const c = curMap.get(f.pageUrl) ?? {
        pageType: f.pageType,
        clicks: 0,
        impressions: 0,
        positionSum: 0,
      };
      c.clicks += f.clicks;
      c.impressions += f.impressions;
      c.positionSum += f.positionSum;
      curMap.set(f.pageUrl, c);
    } else {
      prevMap.set(f.pageUrl, (prevMap.get(f.pageUrl) ?? 0) + f.clicks);
    }
  }

  const pages = Array.from(curMap.entries())
    .map(([pageUrl, v]) => {
      const prevClicks = prevMap.get(pageUrl) ?? 0;
      return {
        pageUrl,
        pageType: v.pageType,
        clicks: v.clicks,
        previousClicks: prevClicks,
        clicksDelta: v.clicks - prevClicks,
        clicksDeltaPct: computeDeltaPct(v.clicks, prevClicks),
        impressions: v.impressions,
        ctr: computeCtr(v.clicks, v.impressions),
        weightedPosition: computeWeightedPosition(v.positionSum, v.impressions),
      };
    })
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, limit);

  const decay = await getContentDecayReport(user, siteId, { limit: 15 });

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    topPages: pages,
    contentDecay: decay.candidates,
  };
}

export async function getTechnicalSeoSummary(user: AuthContext, siteId: string) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const inspections = await prisma.urlInspection.findMany({
    where: { siteId },
    orderBy: { lastCheckedAt: "desc" },
  });

  const summary = {
    totalChecked: inspections.length,
    indexed: inspections.filter((i) => i.verdict === "PASS").length,
    notIndexed: inspections.filter((i) => i.verdict !== "PASS").length,
    canonicalMismatches: inspections.filter(
      (i) =>
        i.declaredCanonical &&
        i.googleCanonical &&
        i.declaredCanonical !== i.googleCanonical
    ).length,
  };

  return { summary, inspections };
}

export async function getAlertsAndChanges(
  user: AuthContext,
  options: { siteId?: string; status?: string; limit?: number } = {}
) {
  assertPermission(user, "view_analytics");
  const limit = Math.min(options.limit ?? 30, 50);

  if (options.siteId) {
    await assertSiteAccess(user, options.siteId, "view_analytics");
  }

  const authorizedSites = await prisma.site.findMany({
    where: {
      clientId: { in: user.authorizedClientIds },
      ...(options.siteId ? { id: options.siteId } : {}),
    },
    select: { id: true },
  });

  const siteIds = authorizedSites.map((s) => s.id);

  const [rawAlerts, annotations] = await Promise.all([
    prisma.alert.findMany({
      where: {
        siteId: { in: siteIds },
        ...(options.status ? { status: options.status } : {}),
      },
      include: { site: { include: { client: true } } },
      orderBy: [{ status: "asc" }, { lastDetectedAt: "desc" }, { detectedAt: "desc" }],
      take: limit * 2,
    }),
    prisma.annotation.findMany({
      where: { siteId: { in: siteIds } },
      include: { site: { include: { client: true } } },
      orderBy: { date: "desc" },
      take: 20,
    }),
  ]);

  // Defensive deduplication + structured supporting evidence parsing
  const seenKeys = new Set<string>();
  const alerts = [];
  for (const a of rawAlerts) {
    const key = `${a.siteId}::${deriveLegacyAlertDedupeKey(a)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const supportingEvidence = parseAlertSupportingEvidence(a.evidenceJson, {
      type: a.type,
      title: a.title,
      summary: a.summary,
      metricKey: a.metricKey,
      baselineValue: a.baselineValue,
      currentValue: a.currentValue,
      detectedAt: a.detectedAt,
    });
    alerts.push({
      ...a,
      dedupeKey: a.dedupeKey ?? deriveLegacyAlertDedupeKey(a),
      supportingEvidence,
      validReasoning: supportingEvidence.validReasoning,
      incorrectReasoning: supportingEvidence.incorrectReasoning,
      validityAssessment: supportingEvidence.validityAssessment,
    });
    if (alerts.length >= limit) break;
  }

  return { alerts, annotations };
}

export async function getGbpIntelligence(user: AuthContext, clientId: string) {
  assertClientAccess(user, clientId, "view_analytics");

  const locations = await prisma.gbpLocation.findMany({
    where: { clientId },
    include: {
      reviews: {
        include: { analysis: true },
        orderBy: { reviewCreateTime: "desc" },
        take: 25,
      },
    },
  });

  const sentimentCounts: Record<string, number> = {
    POSITIVE: 0,
    NEUTRAL: 0,
    NEGATIVE: 0,
    MIXED: 0,
    UNCLEAR: 0,
  };
  const topicCounts = new Map<string, number>();
  let totalAnalyzed = 0;
  let disagreementCount = 0;

  for (const loc of locations) {
    for (const r of loc.reviews) {
      if (!r.analysis) continue;
      totalAnalyzed += 1;
      sentimentCounts[r.analysis.sentiment] =
        (sentimentCounts[r.analysis.sentiment] ?? 0) + 1;
      if (r.analysis.ratingSentimentDisagreement) disagreementCount += 1;
      try {
        const topics = JSON.parse(r.analysis.topicsJson) as string[];
        for (const t of topics) {
          topicCounts.set(t, (topicCounts.get(t) ?? 0) + 1);
        }
      } catch {
        // ignore
      }
    }
  }

  return {
    provenanceNote:
      "GBP metrics reflect official Business Profile API data from coverage start date. Sentiment and topic tags are O+ derived analyses (versioned, independent of star rating).",
    locations: locations.map((l) => ({
      id: l.id,
      locationName: l.locationName,
      storeCode: l.storeCode,
      region: l.region,
      verified: l.verified,
      permissionStatus: l.permissionStatus,
      coverageStartDate: l.coverageStartDate,
      currentRating: l.currentRating,
      totalReviews: l.totalReviews,
      unansweredCount: l.unansweredCount,
      profileViews28d: l.profileViews28d,
      websiteClicks28d: l.websiteClicks28d,
      calls28d: l.calls28d,
      directions28d: l.directions28d,
      lastSyncAt: l.lastSyncAt?.toISOString() ?? null,
      recentReviews: l.reviews.slice(0, 10),
    })),
    sentimentSummary: {
      totalAnalyzed,
      mix: sentimentCounts,
      ratingSentimentDisagreements: disagreementCount,
      topTopics: Array.from(topicCounts.entries())
        .map(([topic, count]) => ({ topic, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
    },
  };
}

export async function getSocialSerpIntelligence(user: AuthContext, clientId: string) {
  assertClientAccess(user, clientId, "view_analytics");

  const [profiles, observations] = await Promise.all([
    prisma.socialProfile.findMany({
      where: { clientId },
      orderBy: [{ verificationState: "asc" }, { confidence: "desc" }],
    }),
    prisma.serpObservation.findMany({
      where: { clientId },
      include: { profile: true },
      orderBy: [{ observedAt: "desc" }, { observedPosition: "asc" }],
      take: 30,
    }),
  ]);

  const uniqueQueries = new Set(observations.map((o) => o.query));
  const top3Count = observations.filter((o) => o.observedPosition <= 3).length;
  const top10Count = observations.filter((o) => o.observedPosition <= 10).length;

  return {
    scopeNotice:
      "SERP-only visibility intelligence. No social media account OAuth, follower counts, or engagement analytics.",
    summary: {
      totalProfiles: profiles.length,
      confirmedOfficial: profiles.filter((p) => p.verificationState === "CONFIRMED_OFFICIAL")
        .length,
      trackedQueriesObserved: uniqueQueries.size,
      top3Appearances: top3Count,
      top10Appearances: top10Count,
    },
    profiles,
    observations,
  };
}
