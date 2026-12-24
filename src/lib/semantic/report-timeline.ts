import { prisma } from "@/lib/db";
import { resolveSiteDateWindow } from "@/lib/semantic/queries";
import { GOOGLE_SEARCH_UPDATES } from "@/lib/mcp/client-rules";
import { normalizeUrlPath } from "@/lib/semantic/unified-intelligence";

export interface CustomReportCardSpec {
  id: string;
  title: string;
  subtitle?: string;
  source: "gsc" | "ga4" | "bing" | "cloudflare" | "combined";
  dimension: "query" | "page" | "intent" | "brand" | "device" | "country" | "channel" | "bot" | "date" | "summary";
  metrics: string[];
  filters?: {
    queryRegex?: string;
    urlRegex?: string;
    isBranded?: boolean;
    intent?: string;
    minPosition?: number;
    maxPosition?: number;
    minImpressions?: number;
  };
  sortBy?: string;
  limit?: number;
  presentation: "kpi_grid" | "ranked_bars" | "split_comparison" | "table" | "trend_line";
}

export interface EvaluatedCustomCard {
  spec: CustomReportCardSpec;
  totals: Record<string, number>;
  rows: Array<Record<string, string | number>>;
}

export interface ReportScope {
  queries: string[];
  urls: string[];
  urlRegex?: string;
  queryRegex?: string;
  siloId?: string | null;
  cards?: string[];
  customCards?: CustomReportCardSpec[];
}

export interface TimelinePoint {
  date: string;
  gscClicks: number;
  gscImpressions: number;
  gscCtr: number;
  gscPosition: number;
  ga4Sessions: number;
  ga4KeyEvents: number;
  bingClicks: number;
  bingImpressions: number;
  isProvisional: boolean;
}

export interface PlottedReportEvent {
  id: string;
  siteId: string;
  reportId: string | null;
  date: string;
  title: string;
  category: string;
  note: string;
  affectedUrls: string[];
  affectedQueries: string[];
  trackedMetrics: string[];
  source: string;
  beforeSnapshotId: string | null;
  afterSnapshotId: string | null;
}

export type EventImpactVerdict = "POSITIVE" | "NEGATIVE" | "MIXED" | "NEUTRAL" | "TOO_EARLY";

export interface EventImpactEvaluation {
  event: PlottedReportEvent;
  windowDays: number;
  beforeRange: string;
  afterRange: string;
  postDaysAvailable: number;
  verdict: EventImpactVerdict;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  ga4HasKeyEvents: boolean;
  summary: string;
  confounders: string[];
  metrics: {
    gscClicks: { before: number; after: number; delta: number; deltaPct: number | null };
    gscImpressions: { before: number; after: number; delta: number; deltaPct: number | null };
    gscCtr: { before: number; after: number; delta: number };
    gscPosition: { before: number; after: number; delta: number };
    ga4Sessions: { before: number; after: number; delta: number; deltaPct: number | null };
    ga4KeyEvents: { before: number; after: number; delta: number; deltaPct: number | null };
  };
  topMovers: Array<{
    label: string;
    beforeClicks: number;
    afterClicks: number;
    deltaClicks: number;
  }>;
  snapshotDiff: {
    url: string;
    titleBefore: string | null;
    titleAfter: string | null;
    metaBefore: string | null;
    metaAfter: string | null;
    wordDelta: number;
  } | null;
}

function addDaysStr(dateStr: string, delta: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function safeJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p.map(String) : [];
  } catch {
    return [];
  }
}

export async function resolveReportScope(report: {
  id: string;
  siteId: string;
  siloId: string | null;
  scopeJson: string;
  modulesJson: string;
}): Promise<ReportScope> {
  let scopeObj: Partial<ReportScope> = {};
  try {
    scopeObj = JSON.parse(report.scopeJson) as Partial<ReportScope>;
  } catch {
    scopeObj = {};
  }

  let groupId = report.siloId ?? scopeObj.siloId ?? null;
  if (!groupId) {
    try {
      const mods = JSON.parse(report.modulesJson) as { groupId?: string | null };
      if (mods.groupId) groupId = mods.groupId;
    } catch {
      // ignore
    }
  }

  let queries = Array.isArray(scopeObj.queries) ? scopeObj.queries : [];
  let urls = Array.isArray(scopeObj.urls) ? scopeObj.urls : [];
  const cards = Array.isArray(scopeObj.cards) && scopeObj.cards.length > 0
    ? scopeObj.cards
    : ["branded_keywords", "intent_split", "conversion_events", "user_flow"];
  const customCards = Array.isArray(scopeObj.customCards) ? scopeObj.customCards : [];

  if (groupId) {
    const group = await prisma.trackedGroup.findFirst({
      where: { id: groupId, siteId: report.siteId, deletedAt: null },
    });
    if (group) {
      const items = safeJsonArray(group.itemsJson);
      if (group.groupType === "KEYWORD_GROUP") {
        queries = Array.from(new Set([...queries, ...items]));
      } else {
        urls = Array.from(new Set([...urls, ...items]));
      }
    }
  }

  return {
    queries,
    urls,
    urlRegex: scopeObj.urlRegex,
    queryRegex: scopeObj.queryRegex,
    siloId: groupId,
    cards,
    customCards,
  };
}

export async function buildReportTimeline(
  reportId: string,
  options?: { days?: number; startDate?: string; endDate?: string }
) {
  const report = await prisma.clientReport.findFirst({
    where: { id: reportId, deletedAt: null },
    include: { client: true, site: true },
  });
  if (!report) throw new Error(`Report "${reportId}" not found.`);

  const days = options?.days ?? 60;
  const win = await resolveSiteDateWindow(report.siteId, days);
  const startDate = options?.startDate ?? win.currentStart;
  const endDate = options?.endDate ?? win.currentEnd;

  const scope = await resolveReportScope(report);
  const dateFilter = { gte: startDate, lte: endDate };

  const hasQueryScope = scope.queries.length > 0 || Boolean(scope.queryRegex);
  const hasUrlScope = scope.urls.length > 0 || Boolean(scope.urlRegex);
  const urlPathSet = new Set(scope.urls.map((u) => normalizeUrlPath(u)));
  const urlRegex = scope.urlRegex ? new RegExp(scope.urlRegex, "i") : null;
  const queryRegex = scope.queryRegex ? new RegExp(scope.queryRegex, "i") : null;
  const querySet = new Set(scope.queries.map((q) => q.toLowerCase()));

  // Fetch GSC + GA4 + Bing + Events in compact batches
  const dailyMap = new Map<
    string,
    {
      gscClicks: number;
      gscImpr: number;
      gscPosSum: number;
      isProvisional: boolean;
      ga4Sessions: number;
      ga4KeyEvents: number;
      bingClicks: number;
      bingImpr: number;
    }
  >();

  const ensureDay = (date: string) => {
    let cur = dailyMap.get(date);
    if (!cur) {
      cur = {
        gscClicks: 0,
        gscImpr: 0,
        gscPosSum: 0,
        isProvisional: false,
        ga4Sessions: 0,
        ga4KeyEvents: 0,
        bingClicks: 0,
        bingImpr: 0,
      };
      dailyMap.set(date, cur);
    }
    return cur;
  };

  if (hasQueryScope) {
    const rows = await prisma.gscQueryFact.findMany({
      where: {
        siteId: report.siteId,
        date: dateFilter,
        ...(scope.queries.length > 0 && !queryRegex ? { query: { in: scope.queries } } : {}),
      },
    });
    for (const r of rows) {
      if (querySet.size > 0 && !querySet.has(r.query.toLowerCase()) && !(queryRegex && queryRegex.test(r.query))) {
        continue;
      }
      if (queryRegex && !queryRegex.test(r.query) && !querySet.has(r.query.toLowerCase())) continue;
      const d = ensureDay(r.date);
      d.gscClicks += r.clicks;
      d.gscImpr += r.impressions;
      d.gscPosSum += r.positionSum;
      if (r.isProvisional) d.isProvisional = true;
    }
  } else if (hasUrlScope) {
    const rows = await prisma.gscPageFact.findMany({
      where: { siteId: report.siteId, date: dateFilter },
    });
    for (const r of rows) {
      const p = normalizeUrlPath(r.pageUrl);
      const matches = urlPathSet.has(p) || (urlRegex ? urlRegex.test(r.pageUrl) : false);
      if (!matches) continue;
      const d = ensureDay(r.date);
      d.gscClicks += r.clicks;
      d.gscImpr += r.impressions;
      d.gscPosSum += r.positionSum;
      if (r.isProvisional) d.isProvisional = true;
    }
  } else {
    const rows = await prisma.gscDailyTotal.findMany({
      where: { siteId: report.siteId, date: dateFilter, searchType: "WEB" },
    });
    for (const r of rows) {
      const d = ensureDay(r.date);
      d.gscClicks += r.clicks;
      d.gscImpr += r.impressions;
      d.gscPosSum += r.positionSum;
      if (r.isProvisional) d.isProvisional = true;
    }
  }

  // GA4 & Bing
  const [ga4Rows, bingRows, eventRows, annotationRows] = await Promise.all([
    hasUrlScope
      ? prisma.ga4LandingPageFact.findMany({
          where: { siteId: report.siteId, date: dateFilter },
        })
      : prisma.ga4DailyFact.findMany({
          where: { siteId: report.siteId, date: dateFilter },
        }),
    prisma.bingDailyFact.findMany({
      where: { siteId: report.siteId, date: dateFilter },
    }),
    prisma.reportEvent.findMany({
      where: {
        siteId: report.siteId,
        OR: [{ reportId: report.id }, { reportId: null }],
      },
      orderBy: { date: "asc" },
    }),
    prisma.annotation.findMany({
      where: { siteId: report.siteId, date: dateFilter },
      orderBy: { date: "asc" },
    }),
  ]);

  if (hasUrlScope) {
    for (const r of ga4Rows as Array<{ date: string; pagePath: string; sessions: number; keyEvents: number }>) {
      const p = normalizeUrlPath(r.pagePath);
      if (!urlPathSet.has(p) && !(urlRegex && urlRegex.test(r.pagePath))) continue;
      const d = ensureDay(r.date);
      d.ga4Sessions += r.sessions;
      d.ga4KeyEvents += r.keyEvents;
    }
  } else {
    for (const r of ga4Rows as Array<{ date: string; sessions: number; keyEvents: number }>) {
      const d = ensureDay(r.date);
      d.ga4Sessions += r.sessions;
      d.ga4KeyEvents += r.keyEvents;
    }
  }

  for (const r of bingRows) {
    const d = ensureDay(r.date);
    d.bingClicks += r.clicks;
    d.bingImpr += r.impressions;
  }

  const series: TimelinePoint[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, v]) => ({
      date,
      gscClicks: v.gscClicks,
      gscImpressions: v.gscImpr,
      gscCtr: v.gscImpr > 0 ? Number(((v.gscClicks / v.gscImpr) * 100).toFixed(2)) : 0,
      gscPosition: v.gscImpr > 0 ? Number((v.gscPosSum / v.gscImpr).toFixed(1)) : 0,
      ga4Sessions: v.ga4Sessions,
      ga4KeyEvents: v.ga4KeyEvents,
      bingClicks: v.bingClicks,
      bingImpressions: v.bingImpr,
      isProvisional: v.isProvisional,
    }));

  const events: PlottedReportEvent[] = eventRows.map((e) => ({
    id: e.id,
    siteId: e.siteId,
    reportId: e.reportId,
    date: e.date,
    title: e.title,
    category: e.category,
    note: e.note,
    affectedUrls: safeJsonArray(e.affectedUrlsJson),
    affectedQueries: safeJsonArray(e.affectedQueriesJson),
    trackedMetrics: safeJsonArray(e.trackedMetricsJson),
    source: e.source,
    beforeSnapshotId: e.beforeSnapshotId,
    afterSnapshotId: e.afterSnapshotId,
  }));

  const googleUpdates = GOOGLE_SEARCH_UPDATES.filter((u) => u.date >= startDate && u.date <= endDate);

  // Build Week-on-Week buckets (7-day windows ending on latest date)
  const weeklySeries: Array<{
    weekLabel: string;
    start: string;
    end: string;
    gscClicks: number;
    gscImpressions: number;
    gscCtr: number;
    gscPosition: number;
    ga4Sessions: number;
    ga4KeyEvents: number;
    bingClicks: number;
    bingImpressions: number;
    clicksDeltaPct: number | null;
    impressionsDeltaPct: number | null;
    sessionsDeltaPct: number | null;
  }> = [];

  for (let i = series.length; i > 0; i -= 7) {
    const startIdx = Math.max(0, i - 7);
    const slice = series.slice(startIdx, i);
    if (slice.length === 0) continue;
    const clicks = slice.reduce((s, p) => s + p.gscClicks, 0);
    const impr = slice.reduce((s, p) => s + p.gscImpressions, 0);
    const posWeighted = slice.reduce((s, p) => s + p.gscPosition * p.gscImpressions, 0);
    weeklySeries.unshift({
      weekLabel: `${slice[0].date.slice(5)}..${slice[slice.length - 1].date.slice(5)}`,
      start: slice[0].date,
      end: slice[slice.length - 1].date,
      gscClicks: clicks,
      gscImpressions: impr,
      gscCtr: impr > 0 ? Number(((clicks / impr) * 100).toFixed(2)) : 0,
      gscPosition: impr > 0 ? Number((posWeighted / impr).toFixed(1)) : 0,
      ga4Sessions: slice.reduce((s, p) => s + p.ga4Sessions, 0),
      ga4KeyEvents: slice.reduce((s, p) => s + p.ga4KeyEvents, 0),
      bingClicks: slice.reduce((s, p) => s + p.bingClicks, 0),
      bingImpressions: slice.reduce((s, p) => s + p.bingImpressions, 0),
      clicksDeltaPct: null,
      impressionsDeltaPct: null,
      sessionsDeltaPct: null,
    });
  }
  for (let i = 1; i < weeklySeries.length; i++) {
    const prev = weeklySeries[i - 1];
    const cur = weeklySeries[i];
    cur.clicksDeltaPct =
      prev.gscClicks > 0 ? Number((((cur.gscClicks - prev.gscClicks) / prev.gscClicks) * 100).toFixed(1)) : null;
    cur.impressionsDeltaPct =
      prev.gscImpressions > 0
        ? Number((((cur.gscImpressions - prev.gscImpressions) / prev.gscImpressions) * 100).toFixed(1))
        : null;
    cur.sessionsDeltaPct =
      prev.ga4Sessions > 0
        ? Number((((cur.ga4Sessions - prev.ga4Sessions) / prev.ga4Sessions) * 100).toFixed(1))
        : null;
  }

  // Build Month-on-Month buckets (YYYY-MM)
  const monthMap = new Map<string, TimelinePoint[]>();
  for (const p of series) {
    const m = p.date.slice(0, 7);
    const arr = monthMap.get(m) ?? [];
    arr.push(p);
    monthMap.set(m, arr);
  }
  const monthlySeries = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, slice]) => {
      const clicks = slice.reduce((s, p) => s + p.gscClicks, 0);
      const impr = slice.reduce((s, p) => s + p.gscImpressions, 0);
      const posWeighted = slice.reduce((s, p) => s + p.gscPosition * p.gscImpressions, 0);
      return {
        month,
        gscClicks: clicks,
        gscImpressions: impr,
        gscCtr: impr > 0 ? Number(((clicks / impr) * 100).toFixed(2)) : 0,
        gscPosition: impr > 0 ? Number((posWeighted / impr).toFixed(1)) : 0,
        ga4Sessions: slice.reduce((s, p) => s + p.ga4Sessions, 0),
        ga4KeyEvents: slice.reduce((s, p) => s + p.ga4KeyEvents, 0),
        bingClicks: slice.reduce((s, p) => s + p.bingClicks, 0),
        bingImpressions: slice.reduce((s, p) => s + p.bingImpressions, 0),
        clicksDeltaPct: null as number | null,
        sessionsDeltaPct: null as number | null,
      };
    });
  for (let i = 1; i < monthlySeries.length; i++) {
    const prev = monthlySeries[i - 1];
    const cur = monthlySeries[i];
    cur.clicksDeltaPct =
      prev.gscClicks > 0 ? Number((((cur.gscClicks - prev.gscClicks) / prev.gscClicks) * 100).toFixed(1)) : null;
    cur.sessionsDeltaPct =
      prev.ga4Sessions > 0
        ? Number((((cur.ga4Sessions - prev.ga4Sessions) / prev.ga4Sessions) * 100).toFixed(1))
        : null;
  }

  // Presentation-ready period buckets (labelled, with completeness metadata) for the WoW / MoM matrix
  const fmtShort = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const sumBucket = (slice: TimelinePoint[]) => {
    const clicks = slice.reduce((s, p) => s + p.gscClicks, 0);
    const impr = slice.reduce((s, p) => s + p.gscImpressions, 0);
    const posWeighted = slice.reduce((s, p) => s + p.gscPosition * p.gscImpressions, 0);
    return {
      gscClicks: clicks,
      gscImpressions: impr,
      gscCtr: impr > 0 ? Number(((clicks / impr) * 100).toFixed(2)) : 0,
      gscPosition: impr > 0 ? Number((posWeighted / impr).toFixed(1)) : 0,
      ga4Sessions: slice.reduce((s, p) => s + p.ga4Sessions, 0),
      ga4KeyEvents: slice.reduce((s, p) => s + p.ga4KeyEvents, 0),
      bingClicks: slice.reduce((s, p) => s + p.bingClicks, 0),
      bingImpressions: slice.reduce((s, p) => s + p.bingImpressions, 0),
    };
  };
  const weekBuckets = weeklySeries.map((w, i) => {
    const slice = series.filter((p) => p.date >= w.start && p.date <= w.end);
    return {
      key: `${w.start}`,
      label: `Wk ${i + 1}`,
      range: `${fmtShort(w.start)} – ${fmtShort(w.end)}`,
      days: slice.length,
      expectedDays: 7,
      ...sumBucket(slice),
    };
  });
  const monthBuckets = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, slice]) => {
      const [y, mo] = month.split("-").map(Number);
      const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      return {
        key: month,
        label: new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }),
        range: `${fmtShort(slice[0].date)} – ${fmtShort(slice[slice.length - 1].date)}`,
        days: slice.length,
        expectedDays: dim,
        ...sumBucket(slice),
      };
    });
  const ga4HasData = series.some((p) => p.ga4Sessions > 0);
  const bingHasData = series.some((p) => p.bingClicks > 0 || p.bingImpressions > 0);

  // Compute modular Card Data (Branded, Intent Split, Conversions, User Flow, Tracked Queries/Pages, AI)
  const [qFacts, pFacts, qClasses, ga4LpCh, aiChFacts, cfBotAgg, bingAiAgg, siloRow] = await Promise.all([
    prisma.gscQueryFact.findMany({
      where: {
        siteId: report.siteId,
        date: dateFilter,
        ...(hasQueryScope && scope.queries.length > 0 && !queryRegex ? { query: { in: scope.queries } } : {}),
      },
      select: { query: true, clicks: true, impressions: true, positionSum: true, isBranded: true },
    }),
    prisma.gscPageFact.findMany({
      where: { siteId: report.siteId, date: dateFilter },
      select: { pageUrl: true, clicks: true, impressions: true, positionSum: true },
    }),
    prisma.queryClassification.findMany({
      where: { siteId: report.siteId },
      select: { query: true, primaryIntent: true },
    }),
    prisma.ga4LandingPageChannelFact.findMany({
      where: { siteId: report.siteId, date: dateFilter },
      select: { landingPage: true, sessions: true, engagedSessions: true, keyEvents: true, revenue: true },
    }),
    prisma.ga4ChannelFact.findMany({
      where: { siteId: report.siteId, date: dateFilter, isAiReferral: true },
      select: { sessions: true },
    }),
    prisma.crawlerLogSummary.aggregate({
      where: { siteId: report.siteId, date: dateFilter, botCategory: { in: ["AI_ASSISTANT", "AI_TRAINING"] } },
      _sum: { requests: true },
    }),
    prisma.bingAiCitationDailyFact.aggregate({
      where: { siteId: report.siteId, date: dateFilter },
      _sum: { citationCount: true },
    }),
    scope.siloId
      ? prisma.trackedGroup.findFirst({ where: { id: scope.siloId }, select: { itemsMetaJson: true } })
      : Promise.resolve(null),
  ]);

  let siloMeta: Record<string, { targetKeywords?: Array<{ keyword: string; volume?: number }> }> = {};
  if (siloRow?.itemsMetaJson) {
    try {
      siloMeta = JSON.parse(siloRow.itemsMetaJson);
    } catch {
      siloMeta = {};
    }
  }

  const intentByQuery = new Map(qClasses.map((c) => [c.query.toLowerCase(), c.primaryIntent]));
  let brandedClicks = 0;
  let brandedImpr = 0;
  let nonBrandedClicks = 0;
  let nonBrandedImpr = 0;
  const queryAgg = new Map<string, { clicks: number; impr: number; posSum: number; isBranded: boolean; intent: string }>();
  const intentAgg = new Map<string, { queries: Set<string>; clicks: number; impressions: number }>();

  for (const r of qFacts) {
    if (hasQueryScope) {
      const m = querySet.has(r.query.toLowerCase()) || (queryRegex ? queryRegex.test(r.query) : false);
      if (!m) continue;
    }
    if (r.isBranded) {
      brandedClicks += r.clicks;
      brandedImpr += r.impressions;
    } else {
      nonBrandedClicks += r.clicks;
      nonBrandedImpr += r.impressions;
    }
    const intent = intentByQuery.get(r.query.toLowerCase()) ?? "Unclassified";
    const curQ = queryAgg.get(r.query) ?? { clicks: 0, impr: 0, posSum: 0, isBranded: r.isBranded, intent };
    curQ.clicks += r.clicks;
    curQ.impr += r.impressions;
    curQ.posSum += r.positionSum;
    queryAgg.set(r.query, curQ);

    const curI = intentAgg.get(intent) ?? { queries: new Set<string>(), clicks: 0, impressions: 0 };
    curI.queries.add(r.query);
    curI.clicks += r.clicks;
    curI.impressions += r.impressions;
    intentAgg.set(intent, curI);
  }

  const ga4PathAgg = new Map<string, { sessions: number; engaged: number; keyEvents: number; revenue: number }>();
  let totalEngaged = 0;
  let totalRevenue = 0;
  let totalGa4Sess = 0;
  let totalGa4Ke = 0;
  for (const r of ga4LpCh) {
    const p = normalizeUrlPath(r.landingPage);
    if (hasUrlScope && !urlPathSet.has(p) && !(urlRegex && urlRegex.test(r.landingPage))) continue;
    const cur = ga4PathAgg.get(p) ?? { sessions: 0, engaged: 0, keyEvents: 0, revenue: 0 };
    cur.sessions += r.sessions;
    cur.engaged += r.engagedSessions;
    cur.keyEvents += r.keyEvents;
    cur.revenue += r.revenue;
    ga4PathAgg.set(p, cur);
    totalEngaged += r.engagedSessions;
    totalRevenue += r.revenue;
    totalGa4Sess += r.sessions;
    totalGa4Ke += r.keyEvents;
  }

  const pageAgg = new Map<string, { fullUrl: string; clicks: number; impr: number; posSum: number }>();
  for (const r of pFacts) {
    const p = normalizeUrlPath(r.pageUrl);
    if (hasUrlScope && !urlPathSet.has(p) && !(urlRegex && urlRegex.test(r.pageUrl))) continue;
    const cur = pageAgg.get(p) ?? { fullUrl: r.pageUrl, clicks: 0, impr: 0, posSum: 0 };
    cur.clicks += r.clicks;
    cur.impr += r.impressions;
    cur.posSum += r.positionSum;
    pageAgg.set(p, cur);
  }

  const trackedQueries = Array.from(queryAgg.entries())
    .map(([query, v]) => ({
      query,
      clicks: v.clicks,
      impressions: v.impr,
      ctr: v.impr > 0 ? Number(((v.clicks / v.impr) * 100).toFixed(2)) : 0,
      position: v.impr > 0 ? Number((v.posSum / v.impr).toFixed(1)) : 0,
      isBranded: v.isBranded,
      intent: v.intent,
    }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
    .slice(0, 50);

  const trackedPages = Array.from(pageAgg.entries())
    .map(([path, v]) => {
      const g = ga4PathAgg.get(path) ?? { sessions: 0, engaged: 0, keyEvents: 0, revenue: 0 };
      const metaEntry = siloMeta[v.fullUrl] ?? siloMeta[path] ?? {};
      return {
        pageUrl: v.fullUrl,
        path,
        clicks: v.clicks,
        impressions: v.impr,
        ctr: v.impr > 0 ? Number(((v.clicks / v.impr) * 100).toFixed(2)) : 0,
        position: v.impr > 0 ? Number((v.posSum / v.impr).toFixed(1)) : 0,
        ga4Sessions: g.sessions,
        ga4EngagedSessions: g.engaged,
        ga4KeyEvents: g.keyEvents,
        targetKeywords: metaEntry.targetKeywords ?? [],
      };
    })
    .sort((a, b) => b.clicks - a.clicks || b.ga4Sessions - a.ga4Sessions)
    .slice(0, 50);

  const cardData = {
    brandedKeywords: {
      brandedClicks,
      brandedImpr,
      nonBrandedClicks,
      nonBrandedImpr,
    },
    intentSplit: Array.from(intentAgg.entries())
      .map(([intent, v]) => ({
        intent,
        queries: v.queries.size,
        clicks: v.clicks,
        impressions: v.impressions,
      }))
      .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
      .slice(0, 8),
    conversionEvents: {
      sessions: totalGa4Sess || series.reduce((s, p) => s + p.ga4Sessions, 0),
      engagedSessions: totalEngaged,
      keyEvents: totalGa4Ke || series.reduce((s, p) => s + p.ga4KeyEvents, 0),
      revenue: totalRevenue,
    },
    userFlow: trackedPages.slice(0, 8),
    trackedQueries,
    trackedPages,
    aiVisibility: {
      cfAiBotReads: cfBotAgg._sum.requests ?? 0,
      bingAiCitations: bingAiAgg._sum.citationCount ?? 0,
      ga4AiSessions: aiChFacts.reduce((s, r) => s + r.sessions, 0),
    },
  };

  // Evaluate dynamic N-variation CustomReportCardSpec[] cards
  const customSpecs = scope.customCards ?? [];
  const needDims = customSpecs.some((c) => c.dimension === "device" || c.dimension === "country");
  const needCh = customSpecs.some((c) => c.dimension === "channel");
  const needBots = customSpecs.some((c) => c.dimension === "bot" || c.source === "cloudflare");
  const needBingQ = customSpecs.some((c) => c.source === "bing" && c.dimension === "query");

  const [dimFacts, chFacts, botFacts, bingQFacts] = await Promise.all([
    needDims
      ? prisma.gscDimensionFact.findMany({ where: { siteId: report.siteId, date: dateFilter } })
      : Promise.resolve([]),
    needCh
      ? prisma.ga4ChannelFact.findMany({ where: { siteId: report.siteId, date: dateFilter } })
      : Promise.resolve([]),
    needBots
      ? prisma.crawlerLogSummary.findMany({ where: { siteId: report.siteId, date: dateFilter } })
      : Promise.resolve([]),
    needBingQ
      ? prisma.bingQueryFact.findMany({ where: { siteId: report.siteId, date: dateFilter } })
      : Promise.resolve([]),
  ]);

  const evaluatedCustomCards: EvaluatedCustomCard[] = customSpecs.map((spec) => {
    const lim = Math.min(25, Math.max(1, spec.limit ?? 8));
    const qRe = spec.filters?.queryRegex ? new RegExp(spec.filters.queryRegex, "i") : null;
    const uRe = spec.filters?.urlRegex ? new RegExp(spec.filters.urlRegex, "i") : null;
    let rows: Array<Record<string, string | number>> = [];

    if (spec.dimension === "query" && spec.source === "bing") {
      const agg = new Map<string, { clicks: number; impressions: number; posSum: number }>();
      for (const r of bingQFacts) {
        if (qRe && !qRe.test(r.query)) continue;
        const cur = agg.get(r.query) ?? { clicks: 0, impressions: 0, posSum: 0 };
        cur.clicks += r.clicks;
        cur.impressions += r.impressions;
        cur.posSum += r.positionSum;
        agg.set(r.query, cur);
      }
      rows = Array.from(agg.entries()).map(([label, v]) => ({
        label,
        clicks: v.clicks,
        impressions: v.impressions,
        ctr: v.impressions > 0 ? Number(((v.clicks / v.impressions) * 100).toFixed(2)) : 0,
        position: v.impressions > 0 ? Number((v.posSum / v.impressions).toFixed(1)) : 0,
      }));
    } else if (spec.dimension === "query") {
      rows = Array.from(queryAgg.entries())
        .filter(([q, v]) => {
          if (qRe && !qRe.test(q)) return false;
          if (spec.filters?.isBranded !== undefined && v.isBranded !== spec.filters.isBranded) return false;
          if (spec.filters?.intent && v.intent.toLowerCase() !== spec.filters.intent.toLowerCase()) return false;
          const pos = v.impr > 0 ? v.posSum / v.impr : 0;
          if (spec.filters?.minPosition !== undefined && pos < spec.filters.minPosition) return false;
          if (spec.filters?.maxPosition !== undefined && pos > spec.filters.maxPosition) return false;
          if (spec.filters?.minImpressions !== undefined && v.impr < spec.filters.minImpressions) return false;
          return true;
        })
        .map(([label, v]) => ({
          label,
          clicks: v.clicks,
          impressions: v.impr,
          ctr: v.impr > 0 ? Number(((v.clicks / v.impr) * 100).toFixed(2)) : 0,
          position: v.impr > 0 ? Number((v.posSum / v.impr).toFixed(1)) : 0,
        }));
    } else if (spec.dimension === "page") {
      rows = trackedPages
        .filter((p) => (!uRe || uRe.test(p.pageUrl)) && (spec.filters?.minImpressions === undefined || p.impressions >= spec.filters.minImpressions))
        .map((p) => ({
          label: p.path,
          clicks: p.clicks,
          impressions: p.impressions,
          ctr: p.ctr,
          position: p.position,
          sessions: p.ga4Sessions,
          keyEvents: p.ga4KeyEvents,
        }));
    } else if (spec.dimension === "intent") {
      rows = cardData.intentSplit.map((i) => ({
        label: i.intent,
        queries: i.queries,
        clicks: i.clicks,
        impressions: i.impressions,
      }));
    } else if (spec.dimension === "brand") {
      rows = [
        { label: "Branded", clicks: brandedClicks, impressions: brandedImpr },
        { label: "Non-Branded", clicks: nonBrandedClicks, impressions: nonBrandedImpr },
      ];
    } else if (spec.dimension === "device" || spec.dimension === "country") {
      const targetType = spec.dimension === "device" ? "DEVICE" : "COUNTRY";
      const agg = new Map<string, { clicks: number; impressions: number; posSum: number }>();
      for (const r of dimFacts) {
        if (r.dimensionType !== targetType) continue;
        const cur = agg.get(r.dimensionValue) ?? { clicks: 0, impressions: 0, posSum: 0 };
        cur.clicks += r.clicks;
        cur.impressions += r.impressions;
        cur.posSum += r.positionSum;
        agg.set(r.dimensionValue, cur);
      }
      rows = Array.from(agg.entries()).map(([label, v]) => ({
        label,
        clicks: v.clicks,
        impressions: v.impressions,
        ctr: v.impressions > 0 ? Number(((v.clicks / v.impressions) * 100).toFixed(2)) : 0,
        position: v.impressions > 0 ? Number((v.posSum / v.impressions).toFixed(1)) : 0,
      }));
    } else if (spec.dimension === "channel") {
      const agg = new Map<string, { sessions: number; keyEvents: number; revenue: number }>();
      for (const r of chFacts) {
        const cur = agg.get(r.channel) ?? { sessions: 0, keyEvents: 0, revenue: 0 };
        cur.sessions += r.sessions;
        cur.keyEvents += r.keyEvents;
        cur.revenue += r.revenue;
        agg.set(r.channel, cur);
      }
      rows = Array.from(agg.entries()).map(([label, v]) => ({
        label,
        sessions: v.sessions,
        keyEvents: v.keyEvents,
        revenue: Number(v.revenue.toFixed(2)),
      }));
    } else if (spec.dimension === "bot") {
      const agg = new Map<string, { requests: number; urlsCrawled: number; errors: number }>();
      for (const r of botFacts) {
        const cur = agg.get(r.botFamily) ?? { requests: 0, urlsCrawled: 0, errors: 0 };
        cur.requests += r.requests;
        cur.urlsCrawled = Math.max(cur.urlsCrawled, r.urlsCrawled);
        cur.errors += r.status4xx + r.status5xx;
        agg.set(r.botFamily, cur);
      }
      rows = Array.from(agg.entries()).map(([label, v]) => ({
        label,
        requests: v.requests,
        urlsCrawled: v.urlsCrawled,
        errors: v.errors,
      }));
    } else if (spec.dimension === "date") {
      rows = series.slice(-lim).map((p) => ({
        label: p.date,
        clicks: p.gscClicks,
        impressions: p.gscImpressions,
        ctr: p.gscCtr,
        position: p.gscPosition,
        sessions: p.ga4Sessions,
        keyEvents: p.ga4KeyEvents,
      }));
    } else {
      rows = [
        {
          label: "Total",
          clicks: series.reduce((s, p) => s + p.gscClicks, 0),
          impressions: series.reduce((s, p) => s + p.gscImpressions, 0),
          sessions: series.reduce((s, p) => s + p.ga4Sessions, 0),
          keyEvents: series.reduce((s, p) => s + p.ga4KeyEvents, 0),
          bingClicks: series.reduce((s, p) => s + p.bingClicks, 0),
        },
      ];
    }

    const sortKey = spec.sortBy ?? spec.metrics[0] ?? "clicks";
    if (spec.dimension !== "date") {
      rows.sort((a, b) => Number(b[sortKey] ?? 0) - Number(a[sortKey] ?? 0));
    }
    const sliced = rows.slice(0, lim);
    const totals: Record<string, number> = {};
    for (const m of spec.metrics) {
      totals[m] = sliced.reduce((s, r) => s + Number(r[m] ?? 0), 0);
    }
    return { spec, totals, rows: sliced };
  });

  return {
    report: {
      id: report.id,
      siteId: report.siteId,
      clientName: report.client.name,
      hostname: report.site.hostname,
      title: report.title,
      reportType: report.reportType,
      createdVia: report.createdVia,
      siloId: scope.siloId ?? null,
      scope,
      cards: scope.cards ?? ["branded_keywords", "intent_split", "conversion_events", "user_flow"],
      customCards: scope.customCards ?? [],
      properties: {
        gscProperty: report.site.gscProperty || null,
        ga4Property: report.site.ga4Property || null,
        bingProperty: report.site.bingProperty || null,
        cloudflareConnected: report.site.logServerType === "CLOUDFLARE",
      },
    },
    dateRange: { startDate, endDate },
    series,
    weeklySeries,
    monthlySeries,
    weekBuckets,
    monthBuckets,
    ga4HasData,
    bingHasData,
    cardData,
    evaluatedCustomCards,
    events,
    annotations: annotationRows.map((a) => ({ id: a.id, date: a.date, title: a.title, category: a.category })),
    googleUpdates,
  };
}

export async function evaluateReportEvents(
  reportId: string,
  options?: { eventId?: string; windowDays?: number }
): Promise<{
  reportId: string;
  overallVerdict: EventImpactVerdict;
  evaluations: EventImpactEvaluation[];
}> {
  const windowDays = Math.min(28, Math.max(7, options?.windowDays ?? 14));
  const timeline = await buildReportTimeline(reportId, { days: 90 });
  const targetEvents = options?.eventId
    ? timeline.events.filter((e) => e.id === options.eventId)
    : timeline.events;

  const siteKeyEventsAgg = await prisma.ga4DailyFact.aggregate({
    where: { siteId: timeline.report.siteId },
    _sum: { keyEvents: true },
  });
  const ga4HasKeyEvents = (siteKeyEventsAgg._sum.keyEvents ?? 0) > 0;

  const maxDate =
    timeline.series[timeline.series.length - 1]?.date ??
    new Date().toISOString().slice(0, 10);

  const evaluations: EventImpactEvaluation[] = [];

  for (const ev of targetEvents) {
    const beforeStart = addDaysStr(ev.date, -windowDays);
    const beforeEnd = addDaysStr(ev.date, -1);
    const afterStart = ev.date;
    const rawAfterEnd = addDaysStr(ev.date, windowDays - 1);
    const afterEnd = rawAfterEnd > maxDate ? maxDate : rawAfterEnd;

    const beforePts = timeline.series.filter((p) => p.date >= beforeStart && p.date <= beforeEnd);
    const afterPts = timeline.series.filter((p) => p.date >= afterStart && p.date <= afterEnd);
    const postDaysAvailable = afterPts.length;

    const sumPts = (pts: TimelinePoint[]) => {
      const clicks = pts.reduce((s, p) => s + p.gscClicks, 0);
      const impr = pts.reduce((s, p) => s + p.gscImpressions, 0);
      const posWeighted = pts.reduce((s, p) => s + p.gscPosition * p.gscImpressions, 0);
      const sess = pts.reduce((s, p) => s + p.ga4Sessions, 0);
      const ke = pts.reduce((s, p) => s + p.ga4KeyEvents, 0);
      return {
        clicks,
        impr,
        ctr: impr > 0 ? Number(((clicks / impr) * 100).toFixed(2)) : 0,
        pos: impr > 0 ? Number((posWeighted / impr).toFixed(1)) : 0,
        sess,
        ke,
      };
    };

    const b = sumPts(beforePts);
    const a = sumPts(afterPts);

    const calcDelta = (beforeVal: number, afterVal: number) => ({
      before: beforeVal,
      after: afterVal,
      delta: Number((afterVal - beforeVal).toFixed(2)),
      deltaPct: beforeVal > 0 ? Number((((afterVal - beforeVal) / beforeVal) * 100).toFixed(1)) : null,
    });

    const clicksMetric = calcDelta(b.clicks, a.clicks);
    const imprMetric = calcDelta(b.impr, a.impr);
    const ctrDelta = Number((a.ctr - b.ctr).toFixed(2));
    const posDelta = Number((a.pos - b.pos).toFixed(1));
    const sessMetric = calcDelta(b.sess, a.sess);
    const keMetric = calcDelta(b.ke, a.ke);

    const confounders = GOOGLE_SEARCH_UPDATES.filter(
      (u) => u.date >= beforeStart && u.date <= afterEnd
    ).map((u) => `${u.name} (${u.date})`);

    const totalClicks = b.clicks + a.clicks;
    const totalImpr = b.impr + a.impr;
    const confidence: "HIGH" | "MEDIUM" | "LOW" =
      postDaysAvailable < 5 || (totalClicks < 20 && totalImpr < 200)
        ? "LOW"
        : totalClicks >= 200
          ? "HIGH"
          : "MEDIUM";

    let verdict: EventImpactVerdict = "NEUTRAL";
    if (postDaysAvailable < 3) {
      verdict = "TOO_EARLY";
    } else {
      const clicksPct = clicksMetric.deltaPct ?? 0;
      const posImproved = b.pos > 0 && a.pos > 0 && posDelta <= -0.5;
      const posDeclined = b.pos > 0 && a.pos > 0 && posDelta >= 0.5;
      const posSignal = clicksPct >= 5 || ctrDelta >= 0.2 || posImproved;
      const negSignal = clicksPct <= -5 || ctrDelta <= -0.2 || posDeclined;
      if (posSignal && negSignal) verdict = "MIXED";
      else if (posSignal) verdict = "POSITIVE";
      else if (negSignal) verdict = "NEGATIVE";
    }

    // Top query movers in report site/scope between before and after
    const [bQueries, aQueries] = await Promise.all([
      prisma.gscQueryFact.groupBy({
        by: ["query"],
        where: {
          siteId: timeline.report.siteId,
          date: { gte: beforeStart, lte: beforeEnd },
          ...(timeline.report.scope.queries.length > 0
            ? { query: { in: timeline.report.scope.queries } }
            : {}),
        },
        _sum: { clicks: true },
      }),
      prisma.gscQueryFact.groupBy({
        by: ["query"],
        where: {
          siteId: timeline.report.siteId,
          date: { gte: afterStart, lte: afterEnd },
          ...(timeline.report.scope.queries.length > 0
            ? { query: { in: timeline.report.scope.queries } }
            : {}),
        },
        _sum: { clicks: true },
      }),
    ]);

    const bQMap = new Map(bQueries.map((q) => [q.query, q._sum.clicks ?? 0]));
    const allQ = new Set([...bQMap.keys(), ...aQueries.map((q) => q.query)]);
    const topMovers = Array.from(allQ)
      .map((q) => {
        const bc = bQMap.get(q) ?? 0;
        const ac = aQueries.find((x) => x.query === q)?._sum.clicks ?? 0;
        return { label: q, beforeClicks: bc, afterClicks: ac, deltaClicks: ac - bc };
      })
      .filter((m) => m.deltaClicks !== 0)
      .sort((x, y) => Math.abs(y.deltaClicks) - Math.abs(x.deltaClicks))
      .slice(0, 8);

    // Optional snapshot diff
    let snapshotDiff: EventImpactEvaluation["snapshotDiff"] = null;
    if (ev.affectedUrls[0]) {
      const snaps = await prisma.pageSnapshot.findMany({
        where: { siteId: timeline.report.siteId, url: ev.affectedUrls[0] },
        orderBy: { capturedAt: "asc" },
        take: 10,
      });
      if (snaps.length >= 2) {
        const first = snaps[0];
        const last = snaps[snaps.length - 1];
        snapshotDiff = {
          url: ev.affectedUrls[0],
          titleBefore: first.title,
          titleAfter: last.title,
          metaBefore: first.metaDescription,
          metaAfter: last.metaDescription,
          wordDelta: last.wordCount - first.wordCount,
        };
      }
    }

    const summary =
      verdict === "TOO_EARLY"
        ? `Only ${postDaysAvailable} post-event day(s) available since ${ev.date}; wait at least 3–7 days for reliable impact.`
        : verdict === "POSITIVE"
          ? `Positive movement after "${ev.title}" (${ev.date}): GSC clicks ${clicksMetric.delta >= 0 ? "+" : ""}${clicksMetric.delta} (${clicksMetric.deltaPct ?? 0}%), CTR ${ctrDelta >= 0 ? "+" : ""}${ctrDelta}pp.`
          : verdict === "NEGATIVE"
            ? `Decline observed after "${ev.title}" (${ev.date}): GSC clicks ${clicksMetric.delta} (${clicksMetric.deltaPct ?? 0}%), CTR ${ctrDelta}pp.`
            : verdict === "MIXED"
              ? `Mixed signals after "${ev.title}" (${ev.date}): clicks moved ${clicksMetric.delta >= 0 ? "+" : ""}${clicksMetric.delta} while CTR shifted ${ctrDelta >= 0 ? "+" : ""}${ctrDelta}pp.`
              : `No material shift detected in the ${windowDays}d window around "${ev.title}" (${ev.date}).`;

    evaluations.push({
      event: ev,
      windowDays,
      beforeRange: `${beforeStart}..${beforeEnd}`,
      afterRange: `${afterStart}..${afterEnd}`,
      postDaysAvailable,
      verdict,
      confidence,
      ga4HasKeyEvents,
      summary,
      confounders,
      metrics: {
        gscClicks: clicksMetric,
        gscImpressions: imprMetric,
        gscCtr: { before: b.ctr, after: a.ctr, delta: ctrDelta },
        gscPosition: { before: b.pos, after: a.pos, delta: posDelta },
        ga4Sessions: sessMetric,
        ga4KeyEvents: keMetric,
      },
      topMovers,
      snapshotDiff,
    });
  }

  const hasPos = evaluations.some((e) => e.verdict === "POSITIVE");
  const hasNeg = evaluations.some((e) => e.verdict === "NEGATIVE");
  const overallVerdict: EventImpactVerdict =
    evaluations.length === 0
      ? "NEUTRAL"
      : hasPos && hasNeg
        ? "MIXED"
        : hasPos
          ? "POSITIVE"
          : hasNeg
            ? "NEGATIVE"
            : evaluations[0].verdict;

  return { reportId, overallVerdict, evaluations };
}
