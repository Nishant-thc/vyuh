import { prisma } from "@/lib/db";
import { resolveSiteDateWindow } from "@/lib/semantic/queries";
import { GOOGLE_SEARCH_UPDATES } from "@/lib/mcp/client-rules";
import { normalizeUrlPath } from "@/lib/semantic/unified-intelligence";

export interface ReportScope {
  queries: string[];
  urls: string[];
  urlRegex?: string;
  queryRegex?: string;
  siloId?: string | null;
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
