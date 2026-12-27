import { prisma } from "@/lib/db";
import { getGscHistory, getGscRows, matcherFor, type GscRow, type GscScope } from "@/lib/connectors/gsc-history";
import { getClientMcpRules } from "@/lib/mcp/client-rules";
import {
  buildCards,
  DEFAULT_CARDS,
  LEGACY_DEFAULT_CARDS,
  type AiWindow,
  type CardInsight,
  type Ga4Window,
} from "@/lib/semantic/card-insights";
import { googleUpdatesBetween, type GoogleSearchUpdate } from "@/lib/semantic/google-updates";
import {
  addDays,
  evaluateImpact,
  sumWindow,
  toWeeks,
  type DayPoint,
  type ImpactResult,
  type WeekPoint,
  type WindowTotals,
} from "@/lib/semantic/impact-model";
import {
  buildDemandView,
  demandByMonth,
  demandMonths,
  monthBounds,
  normalizeKeyword,
  previousMonth,
  type DemandKeywordView,
  type DemandSource,
  type DemandSummary,
} from "@/lib/semantic/keyword-demand";
import { getDemandSet } from "@/lib/semantic/keyword-demand-store";
import { classifyBrandedQuery } from "@/lib/semantic/metrics";
import { normalizeUrlPath } from "@/lib/semantic/unified-intelligence";
import { laneFor, type WorkLane } from "@/lib/semantic/work-lanes";

export interface WorkItem {
  id: string;
  /** Change-log entries are written for the team, so they never reach a client link. */
  origin: "event" | "log";
  date: string;
  title: string;
  category: string;
  lane: WorkLane;
  note: string;
  urls: string[];
  queries: string[];
  scopeLabel: string;
  /** Null when hidden from this audience, or when the entry is context rather than work. */
  impact: ImpactResult | null;
  /** Weekly clicks for this item's own pages/queries, aligned to ProjectReport.weeks. */
  weekly: number[] | null;
  pageChange: { url: string; titleBefore: string | null; titleAfter: string | null; metaBefore: string | null; metaAfter: string | null; wordDelta: number } | null;
}

export interface KpiValue {
  value: number;
  prev: number | null;
  lastYear: number | null;
}

export interface ProjectReport {
  coverage: { start: string; end: string; source: "live" | "stored" };
  period: { start: string; end: string; prevStart: string; prevEnd: string; days: number };
  projectStart: string | null;
  headline: string;
  subline: string;
  kpis: { clicks: KpiValue; impressions: KpiValue; ctr: KpiValue; position: KpiValue };
  sinceStart: { clicksPct: number | null; siteClicksPct: number | null } | null;
  weeks: WeekPoint[];
  work: WorkItem[];
  tally: { positive: number; negative: number; neutral: number; fresh: number; early: number; unmeasured: number };
  updates: GoogleSearchUpdate[];
  cards: CardInsight[];
  activeCardIds: string[];
  demand: DemandBlock;
  impactVisible: boolean;
}

export interface CompetitorDemandEntry {
  name: string;
  isOwnBrand: boolean;
  terms: string[];
  latestSearches: number | null;
  prevSearches: number | null;
  momPct: number | null;
  avgMonthly: number;
  sharePct: number | null;
  matchedKeywords: number;
}

export interface DemandBlock {
  hasData: boolean;
  source: DemandSource | null;
  updatedAt: string | null;
  geo: string;
  bucketed: boolean;
  summary: DemandSummary | null;
  keywords: DemandKeywordView[];
  months: Array<{ month: string; searches: number; clicks: number | null }>;
  keywordsUsed: number;
  brandTerms?: string[];
  competitors?: Array<{ name: string; terms: string[] }>;
  competitorDemand?: CompetitorDemandEntry[];
  adsCustomerId?: string | null;
}

export interface ProjectReportInput {
  siteId: string;
  reportId?: string | null;
  scope: GscScope;
  activeCards?: string[];
  projectStart?: string | null;
  audience: "team" | "client";
  /** Only read for client links. Off unless the team turns it on for this report. */
  showImpactToClient?: boolean;
  /** Cap on the before/after window, in days. Default 28. */
  maxWindowDays?: number;
}

const COUNTRY3: Record<string, string> = { IN: "ind", US: "usa", GB: "gbr", AE: "are", CA: "can", AU: "aus" };
const PERIOD_DAYS = 28;
const MAX_WORK = 60;

function jsonList(raw: string): string[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

const pctOf = (a: number, b: number | null) => (b && b > 0 ? Number(((a / b - 1) * 100).toFixed(1)) : null);
/** Loads all recorded work for a site or report and scores each item. */
export async function loadWork(input: ProjectReportInput, scopePoints: DayPoint[], weeks: WeekPoint[]): Promise<WorkItem[]> {
  const { siteId, scope } = input;
  const site = await getGscHistory(siteId, { kind: "site" });
  const [events, logs] = await Promise.all([
    prisma.reportEvent.findMany({
      where: { siteId, ...(input.reportId ? { OR: [{ reportId: input.reportId }, { reportId: null }] } : {}) },
      orderBy: { date: "desc" },
      take: MAX_WORK,
    }),
    input.audience === "team"
      ? prisma.pageChangeLog.findMany({ where: { siteId }, orderBy: { date: "desc" }, take: MAX_WORK })
      : Promise.resolve([]),
  ]);

  const matches = matcherFor(scope);
  const inScope = (urls: string[]) => scope.kind !== "pages" || urls.length === 0 || urls.some((u) => matches(u.startsWith("/") ? `https://x${u}` : u));

  const raw = [
    ...events.map((e) => ({
      id: e.id,
      origin: "event" as const,
      date: e.date,
      title: e.title,
      category: e.category,
      note: e.note,
      urls: jsonList(e.affectedUrlsJson),
      queries: jsonList(e.affectedQueriesJson),
    })),
    ...logs
      .filter((l) => inScope(jsonList(l.urlsJson)))
      .map((l) => ({
        id: l.id,
        origin: "log" as const,
        date: l.date,
        title: l.note.split(/[.\n]/)[0].slice(0, 90) || l.category,
        category: l.category,
        note: l.note,
        urls: jsonList(l.urlsJson),
        queries: [] as string[],
      })),
  ];
  // The same change is often logged once and plotted once.
  const seen = new Set<string>();
  const items = raw
    .filter((r) => {
      const k = `${r.date}|${r.title.toLowerCase()}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_WORK);

  const ownScope = (r: (typeof items)[number]): GscScope | null =>
    r.urls.length ? { kind: "pages", items: r.urls } : r.queries.length ? { kind: "queries", items: r.queries } : null;
  const touches = (a: (typeof items)[number], b: (typeof items)[number]) => {
    if (!ownScope(a) || !ownScope(b)) return true; // one of them covers the whole report
    const au = new Set(a.urls.map(normalizeUrlPath));
    const aq = new Set(a.queries.map((q) => q.toLowerCase()));
    return b.urls.some((u) => au.has(normalizeUrlPath(u))) || b.queries.some((q) => aq.has(q.toLowerCase()));
  };

  const snapshotUrls = Array.from(new Set(items.flatMap((i) => i.urls.slice(0, 1))));
  const snaps = snapshotUrls.length
    ? await prisma.pageSnapshot.findMany({
        where: { siteId, url: { in: snapshotUrls } },
        orderBy: { capturedAt: "asc" },
        select: { url: true, capturedAt: true, title: true, metaDescription: true, wordCount: true },
      })
    : [];

  const workedUrls = Array.from(new Set(items.flatMap((i) => i.urls.map(normalizeUrlPath))));
  const worked = workedUrls.length ? await getGscHistory(siteId, { kind: "pages", items: workedUrls }) : null;

  return mapLimit(items, 4, async (it) => {
    const own = ownScope(it);
    const history = own ? await getGscHistory(siteId, own) : null;
    const points = history ? history.points : scopePoints;
    const isContext = it.category === "ALGORITHM_UPDATE";
    const impact = isContext
      ? null
      : evaluateImpact({
          date: it.date,
          scope: points,
          site: !own && scope.kind === "site" ? null : site.points,
          worked: it.urls.length && worked?.source === site.source ? worked.points : null,
          coverageStart: history?.coverageStart ?? points[0]?.date ?? site.coverageStart,
          coverageEnd: history?.coverageEnd ?? site.coverageEnd,
          maxWindowDays: input.maxWindowDays,
          isNewContent: it.category === "NEW_CONTENT",
          otherWork: items.filter((o) => o.id !== it.id && o.category !== "ALGORITHM_UPDATE" && touches(it, o)).map((o) => ({ date: o.date, title: o.title })),
        });

    // The version just before the change, and the first one after it.
    const mine = snaps.filter((s) => s.url === it.urls[0]);
    const prior = mine.filter((s) => s.capturedAt.toISOString().slice(0, 10) < it.date).pop();
    const later = mine.find((s) => s.capturedAt.toISOString().slice(0, 10) >= it.date);
    const changed = prior && later && (prior.title !== later.title || prior.metaDescription !== later.metaDescription || prior.wordCount !== later.wordCount);

    return {
      ...it,
      lane: laneFor(it.category),
      scopeLabel: it.urls.length
        ? `${it.urls.length} page${it.urls.length === 1 ? "" : "s"}`
        : it.queries.length
          ? `${it.queries.length} quer${it.queries.length === 1 ? "y" : "ies"}`
          : scope.kind === "site"
            ? "Whole site"
            : "Everything in this report",
      impact,
      weekly: history ? weeks.map((w) => (w.start < history.coverageStart ? 0 : sumWindow(points, w.start, w.end).clicks)) : null,
      pageChange: changed
        ? {
            url: it.urls[0],
            titleBefore: prior.title,
            titleAfter: later.title,
            metaBefore: prior.metaDescription,
            metaAfter: later.metaDescription,
            wordDelta: later.wordCount - prior.wordCount,
          }
        : null,
    };
  });
}

async function loadGa4(siteId: string, scope: GscScope, start: string, end: string): Promise<Ga4Window> {
  const match = matcherFor(scope);
  const rows = await prisma.ga4LandingPageChannelFact.findMany({
    where: { siteId, date: { gte: start, lte: end }, channel: "Organic Search" },
    select: { landingPage: true, sessions: true, engagedSessions: true, keyEvents: true },
  });
  const w: Ga4Window = { sessions: 0, engaged: 0, keyEvents: 0, byPath: new Map() };
  for (const r of rows) {
    // GA4 stores paths, a report's regex may expect a full URL.
    if (!match(r.landingPage) && !match(`https://x${r.landingPage}`)) continue;
    const path = normalizeUrlPath(r.landingPage);
    w.sessions += r.sessions;
    w.engaged += r.engagedSessions;
    w.keyEvents += r.keyEvents;
    const cur = w.byPath.get(path) ?? { sessions: 0, keyEvents: 0 };
    cur.sessions += r.sessions;
    cur.keyEvents += r.keyEvents;
    w.byPath.set(path, cur);
  }
  return w;
}

async function loadAi(siteId: string, start: string, end: string): Promise<AiWindow> {
  const date = { gte: start, lte: end };
  const [bots, cites, visits] = await Promise.all([
    prisma.crawlerLogSummary.aggregate({ where: { siteId, date, botCategory: { in: ["AI_ASSISTANT", "AI_TRAINING"] } }, _sum: { requests: true } }),
    prisma.bingAiCitationDailyFact.aggregate({ where: { siteId, date }, _sum: { citationCount: true } }),
    prisma.ga4ChannelFact.aggregate({ where: { siteId, date, isAiReferral: true }, _sum: { sessions: true } }),
  ]);
  return { botReads: bots._sum.requests ?? 0, citations: cites._sum.citationCount ?? 0, visits: visits._sum.sessions ?? 0 };
}

function mergeByPath(rows: GscRow[]): GscRow[] {
  const map = new Map<string, GscRow>();
  for (const r of rows) {
    const key = normalizeUrlPath(r.key);
    const c = map.get(key) ?? { key, clicks: 0, impressions: 0, positionSum: 0 };
    c.clicks += r.clicks;
    c.impressions += r.impressions;
    c.positionSum += r.positionSum;
    map.set(key, c);
  }
  return Array.from(map.values());
}

function buildCompetitorDemandList(
  allRows: Array<{ keyword: string; avgMonthly: number | null; monthly: Record<string, number>; closeVariants?: string[] }>,
  month: string | undefined,
  prevMonth: string | undefined,
  clientName: string,
  brandTerms: string[],
  competitors: Array<{ name: string; terms: string[] }>
): CompetitorDemandEntry[] {
  const entities: Array<{ name: string; isOwnBrand: boolean; terms: string[] }> = [];
  if (brandTerms.length > 0) {
    entities.push({ name: clientName, isOwnBrand: true, terms: brandTerms });
  }
  for (const comp of competitors) {
    if (comp.name.trim()) {
      entities.push({
        name: comp.name.trim(),
        isOwnBrand: false,
        terms: comp.terms.length > 0 ? comp.terms : [comp.name.trim()],
      });
    }
  }
  if (entities.length === 0) return [];

  const raw = entities.map((ent) => {
    const normTerms = new Set(ent.terms.map(normalizeKeyword).filter(Boolean));
    const matched = allRows.filter((r) => {
      const k = normalizeKeyword(r.keyword);
      if (normTerms.has(k)) return true;
      for (const v of r.closeVariants ?? []) {
        if (normTerms.has(normalizeKeyword(v))) return true;
      }
      return Array.from(normTerms).some((t) => t.length >= 3 && k.includes(t));
    });
    const avgMonthly = matched.reduce((s, r) => s + (r.avgMonthly ?? 0), 0);
    const latestSearches =
      month && matched.some((r) => r.monthly[month] !== undefined)
        ? matched.reduce((s, r) => s + (r.monthly[month] ?? 0), 0)
        : null;
    const prevSearches =
      prevMonth && matched.some((r) => r.monthly[prevMonth] !== undefined)
        ? matched.reduce((s, r) => s + (r.monthly[prevMonth] ?? 0), 0)
        : null;
    const momPct =
      latestSearches !== null && prevSearches !== null && prevSearches > 0
        ? Math.round(((latestSearches - prevSearches) / prevSearches) * 1000) / 10
        : null;
    return {
      name: ent.name,
      isOwnBrand: ent.isOwnBrand,
      terms: ent.terms,
      latestSearches,
      prevSearches,
      momPct,
      avgMonthly,
      matchedKeywords: matched.length,
    };
  });

  const totalLatest = raw.reduce((s, r) => s + (r.latestSearches ?? r.avgMonthly), 0);
  return raw.map((r) => {
    const val = r.latestSearches ?? r.avgMonthly;
    return {
      ...r,
      sharePct: totalLatest > 0 ? Math.round((val / totalLatest) * 1000) / 10 : null,
    };
  });
}

/** Demand is a keyword-level question, so clicks here are for those keywords across the whole site. */
export async function buildDemandBlock(
  siteId: string,
  scope: GscScope,
  scopeQueries: GscRow[],
  brandContext?: {
    clientName: string;
    brandTerms: string[];
    competitors: Array<{ name: string; terms: string[] }>;
    adsCustomerId?: string | null;
  }
): Promise<DemandBlock> {
  const set = await getDemandSet(siteId);
  const brandMeta = {
    brandTerms: brandContext?.brandTerms ?? [],
    competitors: brandContext?.competitors ?? [],
    adsCustomerId: brandContext?.adsCustomerId ?? null,
  };
  const empty: DemandBlock = {
    hasData: false,
    source: null,
    updatedAt: null,
    geo: set?.geo ?? "IN",
    bucketed: false,
    summary: null,
    keywords: [],
    months: [],
    keywordsUsed: 0,
    ...brandMeta,
    competitorDemand: [],
  };
  if (!set || set.rows.length === 0) return empty;

  let rows = set.rows;
  if (scope.kind !== "site") {
    const relevant = new Set([...scopeQueries.map((r) => normalizeKeyword(r.key)), ...(scope.kind === "queries" ? scope.items.map(normalizeKeyword) : [])]);
    rows = rows.filter((r) => relevant.has(normalizeKeyword(r.keyword)) || r.closeVariants?.some((v) => relevant.has(normalizeKeyword(v))));
  }
  const allMonths = demandMonths(set.rows);
  const latestAllMonth = allMonths[allMonths.length - 1];
  const compDemand = brandContext
    ? buildCompetitorDemandList(
        set.rows,
        latestAllMonth,
        latestAllMonth ? previousMonth(latestAllMonth) : undefined,
        brandContext.clientName,
        brandContext.brandTerms,
        brandContext.competitors
      )
    : [];
  if (rows.length === 0) return { ...empty, competitorDemand: compDemand };

  // Google reports a group of close variants as one volume, so count the group's clicks together too.
  const nameOf = new Map<string, string>();
  for (const r of rows) for (const v of r.closeVariants ?? []) nameOf.set(normalizeKeyword(v), normalizeKeyword(r.keyword));
  for (const r of rows) nameOf.set(normalizeKeyword(r.keyword), normalizeKeyword(r.keyword));
  const kwScope: GscScope = { kind: "queries", items: Array.from(nameOf.keys()), country: COUNTRY3[set.geo] };

  const history = await getGscHistory(siteId, kwScope);
  const all = demandMonths(rows);
  // Only compare months Search Console covers completely.
  const complete = all.filter((m) => monthBounds(m).start >= history.coverageStart && monthBounds(m).end <= history.coverageEnd);
  const month = complete[complete.length - 1] ?? all[all.length - 1];
  const base = { hasData: true, source: set.source, updatedAt: set.updatedAt, geo: set.geo, bucketed: set.bucketed };
  if (!month) {
    const view = buildDemandView(rows, "0000-00", new Map(), new Map());
    return {
      ...base,
      summary: null,
      keywords: view.keywords.slice(0, 200),
      months: [],
      keywordsUsed: 0,
      ...brandMeta,
      competitorDemand: compDemand,
    };
  }

  const stats = async (m: string) => {
    const b = monthBounds(m);
    if (b.start < history.coverageStart || b.end > history.coverageEnd) return new Map();
    const out = new Map<string, { clicks: number; impressions: number; positionSum: number }>();
    for (const r of await getGscRows(siteId, kwScope, "query", b.start, b.end)) {
      const k = nameOf.get(normalizeKeyword(r.key));
      if (!k) continue;
      const c = out.get(k) ?? { clicks: 0, impressions: 0, positionSum: 0 };
      c.clicks += r.clicks;
      c.impressions += r.impressions;
      c.positionSum += r.positionSum;
      out.set(k, c);
    }
    return out;
  };
  const [cur, prev] = await Promise.all([stats(month), stats(previousMonth(month))]);
  const view = buildDemandView(rows, month, cur, prev);
  const shown = all.filter((m) => m <= month).slice(-24);
  const series = demandByMonth(rows, shown);
  return {
    ...base,
    summary: view.summary,
    keywords: view.keywords.slice(0, 200),
    keywordsUsed: series.keywordsUsed,
    ...brandMeta,
    competitorDemand: brandContext
      ? buildCompetitorDemandList(
          set.rows,
          month,
          previousMonth(month),
          brandContext.clientName,
          brandContext.brandTerms,
          brandContext.competitors
        )
      : compDemand,
    months: series.months.map((m) => {
      const b = monthBounds(m.month);
      return {
        ...m,
        clicks: b.start >= history.coverageStart && b.end <= history.coverageEnd ? Math.round(sumWindow(history.points, b.start, b.end).clicks) : null,
      };
    }),
  };
}

export async function buildProjectReport(input: ProjectReportInput): Promise<ProjectReport> {
  const { siteId, scope, audience } = input;
  const siteRow = await prisma.site.findUniqueOrThrow({ where: { id: siteId }, include: { client: true } });
  const [history, siteHistory, rules] = await Promise.all([
    getGscHistory(siteId, scope),
    getGscHistory(siteId, { kind: "site" }),
    getClientMcpRules(siteId),
  ]);
  const { points, coverageStart, coverageEnd } = history;

  // Stored fallback may hold less than two full periods: shorten both rather than compare with a gap.
  const have = points.length;
  const days = have >= PERIOD_DAYS * 2 ? PERIOD_DAYS : Math.max(7, Math.floor(have / 14) * 7);
  const end = coverageEnd;
  const start = addDays(end, -(days - 1));
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -(days - 1));
  const cur = sumWindow(points, start, end);
  const prev = prevStart >= coverageStart ? sumWindow(points, prevStart, prevEnd) : null;
  // 364 days keeps the same weekdays.
  const lyStart = addDays(start, -364);
  const ly = lyStart >= coverageStart ? sumWindow(points, lyStart, addDays(end, -364)) : null;
  const kpi = (k: keyof WindowTotals): KpiValue => ({ value: cur[k], prev: prev ? prev[k] : null, lastYear: ly ? ly[k] : null });

  const weeks = toWeeks(points, coverageStart, coverageEnd);
  const work = await loadWork(input, points, weeks);
  const impactVisible = audience === "team" || Boolean(input.showImpactToClient);

  const measured = work.filter((w) => w.impact);
  const count = (v: string) => measured.filter((w) => w.impact!.verdict === v).length;
  const tally = {
    positive: count("POSITIVE"),
    negative: count("NEGATIVE"),
    neutral: count("NEUTRAL"),
    fresh: count("NEW"),
    early: count("TOO_EARLY"),
    unmeasured: count("NO_BASELINE"),
  };

  // Prefer plotted work over change-log entries, so the team and client views share a start date.
  const oldest = [...work].reverse().find((w) => w.origin === "event") ?? work[work.length - 1];
  const projectStart = input.projectStart ?? oldest?.date ?? null;
  let sinceStart: ProjectReport["sinceStart"] = null;
  if (projectStart && addDays(projectStart, -28) >= coverageStart && addDays(projectStart, 28) <= end) {
    const b = sumWindow(points, addDays(projectStart, -28), addDays(projectStart, -1));
    const now = sumWindow(points, addDays(end, -27), end);
    const sb = sumWindow(siteHistory.points, addDays(projectStart, -28), addDays(projectStart, -1));
    const sn = sumWindow(siteHistory.points, addDays(end, -27), end);
    sinceStart = {
      clicksPct: b.clicks >= 10 ? pctOf(now.clicks, b.clicks) : null,
      siteClicksPct: scope.kind === "site" ? null : pctOf(sn.clicks, sb.clicks),
    };
  }

  // Cards
  const saved = input.activeCards ?? [];
  const untouched = saved.length === 0 || (saved.length === LEGACY_DEFAULT_CARDS.length && LEGACY_DEFAULT_CARDS.every((c) => saved.includes(c)));
  const activeCardIds = untouched ? DEFAULT_CARDS : saved;
  const [queries, prevQueries, pages, prevPages, intents, ga4, prevGa4, keyEvents, ai, prevAi] = await Promise.all([
    getGscRows(siteId, scope, "query", start, end),
    getGscRows(siteId, scope, "query", prevStart, prevEnd),
    getGscRows(siteId, scope, "page", start, end).then(mergeByPath),
    getGscRows(siteId, scope, "page", prevStart, prevEnd).then(mergeByPath),
    prisma.queryClassification.findMany({ where: { siteId, primaryIntent: { not: "Unclassified" } }, select: { query: true, primaryIntent: true } }),
    scope.kind === "queries" ? null : loadGa4(siteId, scope, start, end),
    scope.kind === "queries" ? null : loadGa4(siteId, scope, prevStart, prevEnd),
    prisma.ga4DailyFact.aggregate({ where: { siteId }, _sum: { keyEvents: true } }),
    loadAi(siteId, start, end),
    loadAi(siteId, prevStart, prevEnd),
  ]);

  const terms = jsonList(siteRow.client.brandedTermsJson);
  let brandRe: RegExp | null = null;
  try {
    brandRe = rules.brandedRegex ? new RegExp(rules.brandedRegex, "iu") : null;
  } catch {
    brandRe = null;
  }
  const intentBy = new Map(intents.map((i) => [i.query.toLowerCase(), i.primaryIntent]));
  const cards = buildCards(activeCardIds, {
    queries,
    prevQueries,
    pages,
    prevPages,
    ga4,
    prevGa4,
    siteHasKeyEvents: (keyEvents._sum.keyEvents ?? 0) > 0,
    ai,
    prevAi,
    isBranded: (q) => (brandRe ? brandRe.test(q) : classifyBrandedQuery(q, terms)),
    intentOf: (q) => intentBy.get(q.toLowerCase()) ?? null,
  })
    // Someone who picked a card should see why it's empty. In the default set it's just clutter.
    .filter((c) => !c.empty || (!untouched && audience === "team"))
    .map((c) => (audience === "client" ? { ...c, action: undefined } : c));

  const competitorDefs = (rules.competitors ?? []).map((name) => ({
    name,
    terms: rules.competitorBrandTerms?.[name] ?? [name],
  }));
  const demand = await buildDemandBlock(siteId, scope, queries, {
    clientName: siteRow.client.name,
    brandTerms: terms,
    competitors: competitorDefs,
    adsCustomerId: rules.adsCustomerId ?? null,
  });

  const cp = pctOf(cur.clicks, prev?.clicks ?? null);
  const yp = pctOf(cur.clicks, ly?.clicks ?? null);
  const move = (v: number) => (Math.abs(v) < 2 ? "steady" : `${v > 0 ? "up" : "down"} ${Math.abs(v) >= 10 ? Math.round(Math.abs(v)) : Math.abs(v)}%`);
  const headline =
    sinceStart?.clicksPct !== null && sinceStart
      ? `Google clicks are ${move(sinceStart.clicksPct!)} since work began.`
      : cp !== null
        ? `Google clicks are ${move(cp)} on the previous ${days} days.`
        : "Collecting the first full period of data.";
  const parts: string[] = [];
  if (sinceStart?.siteClicksPct !== null && sinceStart) parts.push(`The whole site is ${move(sinceStart.siteClicksPct!)} over the same time.`);
  else if (yp !== null) parts.push(`Against the same weeks last year, they are ${move(yp)}.`);
  const scored = tally.positive + tally.negative + tally.neutral;
  if (impactVisible && scored > 0) {
    parts.push(
      `${tally.positive} of ${scored} measured change${scored === 1 ? "" : "s"} did better than expected${tally.negative ? `, ${tally.negative} did worse` : ""}.`
    );
  }

  return {
    coverage: { start: coverageStart, end: coverageEnd, source: history.source },
    period: { start, end, prevStart, prevEnd, days },
    projectStart,
    headline,
    subline: parts.join(" "),
    kpis: { clicks: kpi("clicks"), impressions: kpi("impressions"), ctr: kpi("ctr"), position: kpi("position") },
    sinceStart,
    weeks,
    work: impactVisible ? work : work.map((w) => ({ ...w, impact: null })),
    tally: impactVisible ? tally : { positive: 0, negative: 0, neutral: 0, fresh: 0, early: 0, unmeasured: 0 },
    updates: googleUpdatesBetween(coverageStart, coverageEnd),
    cards,
    activeCardIds,
    demand,
    impactVisible,
  };
}

/** Keywords worth looking up in Keyword Planner for this scope: what it targets, then what it already shows for. */
export async function demandKeywordCandidates(siteId: string, scope: GscScope): Promise<string[]> {
  const { coverageEnd } = await getGscHistory(siteId, { kind: "site" });
  const [rows, groups, siteRow, rules] = await Promise.all([
    getGscRows(siteId, scope, "query", addDays(coverageEnd, -27), coverageEnd),
    prisma.trackedGroup.findMany({ where: { siteId, deletedAt: null }, select: { groupType: true, itemsJson: true, itemsMetaJson: true } }),
    prisma.site.findUnique({ where: { id: siteId }, include: { client: { select: { brandedTermsJson: true } } } }),
    getClientMcpRules(siteId),
  ]);
  const brandTerms = siteRow?.client ? jsonList(siteRow.client.brandedTermsJson) : [];
  const competitorTerms = (rules.competitors ?? []).flatMap(
    (name) => rules.competitorBrandTerms?.[name] ?? [name]
  );
  const targets = groups.flatMap((g) => {
    if (g.groupType === "KEYWORD_GROUP") return jsonList(g.itemsJson);
    try {
      return Object.values(JSON.parse(g.itemsMetaJson) as Record<string, { targetKeywords?: Array<{ keyword: string }> }>).flatMap((m) => (m.targetKeywords ?? []).map((k) => k.keyword));
    } catch {
      return [];
    }
  });
  return Array.from(
    new Set(
      [
        ...brandTerms,
        ...competitorTerms,
        ...(scope.kind === "queries" ? scope.items : []),
        ...(scope.kind === "site" ? targets : []),
        ...[...rows].sort((a, b) => b.impressions - a.impressions).slice(0, 400).map((r) => r.key),
      ].map(normalizeKeyword)
    )
  ).slice(0, 700);
}
