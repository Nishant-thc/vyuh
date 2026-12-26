/**
 * Tracked cards that say something.
 *
 * Every card answers, in order: what happened (headline), compared with what (previous period),
 * why (the driver), and what to do next. Pure functions; the server passes in rows for the
 * current and previous windows.
 */
export type CardTone = "good" | "bad" | "flat" | "info";
export type CardFormat = "number" | "percent" | "position" | "text" | "delta" | "deltaPosition";

export interface CardStat {
  label: string;
  value: number | null;
  prev: number | null;
  format: "number" | "percent" | "position";
}

export interface CardBar {
  label: string;
  current: number;
  previous: number;
}

export interface CardTable {
  columns: Array<{ key: string; label: string; format: CardFormat }>;
  rows: Array<Record<string, string | number | null>>;
}

export interface CardInsight {
  id: string;
  title: string;
  source: "gsc" | "ga4" | "ai" | "combined" | "ads";
  tone: CardTone;
  headline: string;
  detail?: string;
  stats: CardStat[];
  bars?: { unit: string; items: CardBar[] };
  table?: CardTable;
  /** One concrete next step for the team. Not shown to clients. */
  action?: string;
  /** Nothing to report. Left out unless someone chose this card. */
  empty?: boolean;
}

export interface MetricRow {
  key: string;
  clicks: number;
  impressions: number;
  positionSum: number;
}

export type MoveDriver = "ranking" | "demand" | "click rate" | "new" | "lost" | "mixed";

export interface Mover {
  key: string;
  clicks: number;
  prevClicks: number;
  delta: number;
  impressions: number;
  prevImpressions: number;
  position: number | null;
  prevPosition: number | null;
  driver: MoveDriver;
}

const pos = (r?: MetricRow) => (r && r.impressions > 0 ? r.positionSum / r.impressions : null);
const pctChange = (a: number, b: number) => (b > 0 ? (a / b - 1) * 100 : null);
const n = (v: number) => Math.round(v).toLocaleString("en-IN");
const p = (v: number) => `${Math.abs(v) >= 10 ? Math.round(Math.abs(v)) : Number(Math.abs(v).toFixed(1))}%`;
const upDown = (v: number) => (v >= 0 ? "up" : "down");
const tone = (v: number | null, threshold = 3): CardTone => (v === null ? "info" : v >= threshold ? "good" : v <= -threshold ? "bad" : "flat");

/**
 * Splits a click change into its cause:
 *   clicks = impressions x click rate
 * The impressions part is "ranking" when average position moved at least half a place in the same
 * direction, otherwise "demand" (seen more or less often at about the same rank).
 */
export function explainMove(cur?: MetricRow, prev?: MetricRow): MoveDriver {
  if (!prev || prev.impressions === 0) return "new";
  if (!cur || cur.impressions === 0) return "lost";
  const delta = cur.clicks - prev.clicks;
  const ctr0 = prev.clicks / prev.impressions;
  const ctr1 = cur.clicks / cur.impressions;
  const fromImpr = (cur.impressions - prev.impressions) * (ctr0 + ctr1) / 2;
  const fromCtr = (ctr1 - ctr0) * (cur.impressions + prev.impressions) / 2;
  const posDelta = pos(cur)! - pos(prev)!;
  const rankMoved = Math.abs(posDelta) >= 0.5 && Math.sign(posDelta) === -Math.sign(delta);
  if (rankMoved) return "ranking";
  if (Math.abs(fromImpr) >= Math.abs(fromCtr) * 1.5) return "demand";
  if (Math.abs(fromCtr) >= Math.abs(fromImpr) * 1.5) return "click rate";
  return "mixed";
}

export function buildMovers(cur: MetricRow[], prev: MetricRow[]): Mover[] {
  const c = new Map(cur.map((r) => [r.key, r]));
  const q = new Map(prev.map((r) => [r.key, r]));
  return Array.from(new Set([...c.keys(), ...q.keys()]))
    .map((key) => {
      const a = c.get(key);
      const b = q.get(key);
      return {
        key,
        clicks: a?.clicks ?? 0,
        prevClicks: b?.clicks ?? 0,
        delta: (a?.clicks ?? 0) - (b?.clicks ?? 0),
        impressions: a?.impressions ?? 0,
        prevImpressions: b?.impressions ?? 0,
        position: pos(a),
        prevPosition: pos(b),
        driver: explainMove(a, b),
      };
    })
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
}

const DRIVER_TEXT: Record<MoveDriver, { up: string; down: string }> = {
  ranking: { up: "Ranks higher", down: "Ranks lower" },
  demand: { up: "Shown more often", down: "Shown less often" },
  "click rate": { up: "More people click", down: "Fewer people click" },
  new: { up: "New this period", down: "New this period" },
  lost: { up: "Dropped out", down: "Dropped out" },
  mixed: { up: "Several causes", down: "Several causes" },
};
export const driverText = (m: Mover) => DRIVER_TEXT[m.driver][m.delta >= 0 ? "up" : "down"];

const DROP_CAUSE: Record<MoveDriver, string> = {
  ranking: "ranking lower",
  demand: "being shown less often",
  "click rate": "fewer people clicking",
  new: "",
  lost: "dropping out of the results",
  mixed: "a mix of causes",
};
/** A bare "/" means nothing to a client. */
const nameOf = (key: string) => (key === "/" ? "Home page" : key);

const DRIVER_ACTION: Record<MoveDriver, string> = {
  ranking: "Check what overtook these in the results, then refresh the page that ranks.",
  demand: "Position held, so check search demand before changing the page.",
  "click rate": "Position held but fewer people click. Look for new results features, then rewrite the title and description.",
  new: "",
  lost: "Check that the ranking page is still live and indexed.",
  mixed: "Open the list and start with the biggest drop.",
};

function moversCard(kind: "query" | "page", cur: MetricRow[], prev: MetricRow[]): CardInsight {
  const label = kind === "query" ? "queries" : "pages";
  const movers = buildMovers(cur, prev).filter((m) => m.delta !== 0);
  const total = movers.reduce((s, m) => s + m.delta, 0);
  const lead = movers.find((m) => Math.sign(m.delta) === Math.sign(total)) ?? movers[0];
  const downs = movers.filter((m) => m.delta < 0);
  const lostTotal = -downs.reduce((s, m) => s + m.delta, 0);
  const byDriver = new Map<MoveDriver, number>();
  for (const m of downs) byDriver.set(m.driver, (byDriver.get(m.driver) ?? 0) - m.delta);
  const mainDrop = Array.from(byDriver.entries()).sort((a, b) => b[1] - a[1])[0];
  const clicks = cur.reduce((s, r) => s + r.clicks, 0);
  const prevClicks = prev.reduce((s, r) => s + r.clicks, 0);

  return {
    id: kind === "query" ? "top_queries" : "top_pages",
    title: kind === "query" ? "Queries that moved" : "Pages that moved",
    source: "gsc",
    tone: tone(pctChange(clicks, prevClicks)),
    headline: lead
      ? `${nameOf(lead.key)} ${lead.delta > 0 ? "gained" : "lost"} ${n(Math.abs(lead.delta))} clicks, the biggest ${lead.delta > 0 ? "gain" : "drop"}.`
      : `No ${label} moved in this period.`,
    detail:
      mainDrop && lostTotal > 0
        ? `${p((mainDrop[1] / lostTotal) * 100)} of lost clicks came from ${DROP_CAUSE[mainDrop[0]]}.`
        : undefined,
    stats: [],
    table: {
      columns: [
        { key: "label", label: kind === "query" ? "Query" : "Page", format: "text" },
        { key: "delta", label: "Change", format: "delta" },
        { key: "clicks", label: "Clicks", format: "number" },
        { key: "position", label: "Position", format: "position" },
        { key: "why", label: "Why", format: "text" },
      ],
      rows: movers.slice(0, 50).map((m) => ({
        label: nameOf(m.key),
        delta: m.delta,
        clicks: m.clicks,
        position: m.position === null ? null : Number(m.position.toFixed(1)),
        why: driverText(m),
      })),
    },
    action: mainDrop && lostTotal > 0 ? DRIVER_ACTION[mainDrop[0]] || undefined : undefined,
  };
}

function brandCard(cur: MetricRow[], prev: MetricRow[], isBranded: (q: string) => boolean): CardInsight {
  const split = (rows: MetricRow[]) => {
    let b = 0;
    let nb = 0;
    for (const r of rows) isBranded(r.key) ? (b += r.clicks) : (nb += r.clicks);
    return { b, nb };
  };
  const c = split(cur);
  const q = split(prev);
  const nbPct = pctChange(c.nb, q.nb);
  const bPct = pctChange(c.b, q.b);
  const share = c.b + c.nb > 0 ? (c.nb / (c.b + c.nb)) * 100 : null;
  const prevShare = q.b + q.nb > 0 ? (q.nb / (q.b + q.nb)) * 100 : null;
  let headline = "Not enough clicks to split brand from non-brand.";
  if (nbPct !== null && bPct !== null) {
    headline =
      Math.sign(nbPct) !== Math.sign(bPct) && Math.abs(nbPct) >= 3 && Math.abs(bPct) >= 3
        ? `Non-brand is ${upDown(nbPct)} ${p(nbPct)} while brand is ${upDown(bPct)} ${p(bPct)}.`
        : `Non-brand clicks are ${upDown(nbPct)} ${p(nbPct)}, brand ${upDown(bPct)} ${p(bPct)}.`;
  } else if (c.nb + q.nb === 0 && c.b > 0) {
    headline = "Every click here comes from brand searches.";
  }
  return {
    id: "branded_keywords",
    title: "Brand and non-brand",
    source: "gsc",
    tone: tone(nbPct),
    headline,
    detail:
      share !== null && prevShare !== null
        ? `Non-brand is ${share.toFixed(0)}% of named-query clicks, from ${prevShare.toFixed(0)}%. Google hides some queries, so this doesn't add up to the full total.`
        : undefined,
    stats: [],
    bars: { unit: "clicks", items: [{ label: "Non-brand", current: c.nb, previous: q.nb }, { label: "Brand", current: c.b, previous: q.b }] },
    action:
      nbPct !== null && nbPct <= -3
        ? "Non-brand is where SEO work shows. Open Queries that moved and start with the biggest non-brand drop."
        : undefined,
  };
}

function intentCard(cur: MetricRow[], prev: MetricRow[], intentOf: (q: string) => string | null): CardInsight {
  const agg = new Map<string, { c: number; q: number }>();
  let unknown = 0;
  let total = 0;
  const add = (rows: MetricRow[], side: "c" | "q") => {
    for (const r of rows) {
      const intent = intentOf(r.key);
      if (side === "c") total += r.clicks;
      if (!intent) {
        if (side === "c") unknown += r.clicks;
        continue;
      }
      const a = agg.get(intent) ?? { c: 0, q: 0 };
      a[side] += r.clicks;
      agg.set(intent, a);
    }
  };
  add(cur, "c");
  add(prev, "q");
  const items = Array.from(agg.entries())
    .map(([label, v]) => ({ label, current: v.c, previous: v.q }))
    .sort((a, b) => b.current - a.current);
  const big = [...items].sort((a, b) => Math.abs(b.current - b.previous) - Math.abs(a.current - a.previous))[0];
  const bigPct = big ? pctChange(big.current, big.previous) : null;
  return {
    id: "intent_split",
    empty: items.length === 0,
    title: "Why people search",
    source: "gsc",
    tone: tone(bigPct),
    headline: big
      ? `${big.label} searches moved most: ${big.current >= big.previous ? "+" : "−"}${n(Math.abs(big.current - big.previous))} clicks${bigPct === null ? "" : ` (${upDown(bigPct)} ${p(bigPct)})`}.`
      : "These queries haven't been sorted by intent yet.",
    detail: items.length > 0 && total > 0 && unknown / total > 0.05 ? `${p((unknown / total) * 100)} of clicks are from queries not sorted by intent yet.` : undefined,
    stats: [],
    bars: { unit: "clicks", items: items.slice(0, 6) },
  };
}

/** Click rate this site already earns in the top 3, from its own non-brand queries. */
export function ownTopCtr(rows: MetricRow[], isBranded: (q: string) => boolean): { ctr: number; own: boolean } {
  let c = 0;
  let i = 0;
  for (const r of rows) {
    const at = pos(r);
    if (at !== null && at <= 3 && !isBranded(r.key)) {
      c += r.clicks;
      i += r.impressions;
    }
  }
  return i >= 1000 && c > 0 ? { ctr: c / i, own: true } : { ctr: 0.1, own: false };
}

function opportunityCard(cur: MetricRow[], isBranded: (q: string) => boolean): CardInsight {
  const top = ownTopCtr(cur, isBranded);
  const list = cur
    .filter((r) => !isBranded(r.key) && r.impressions >= 100)
    .map((r) => ({ r, at: pos(r)! }))
    .filter(({ at }) => at > 3 && at <= 15)
    .map(({ r, at }) => ({ r, at, extra: Math.round(r.impressions * top.ctr - r.clicks) }))
    .filter((o) => o.extra > 0)
    .sort((a, b) => b.extra - a.extra);
  const sum = list.slice(0, 10).reduce((s, o) => s + o.extra, 0);
  return {
    id: "opportunities",
    title: "Closest wins",
    source: "gsc",
    tone: "info",
    headline: list.length
      ? `${list.length} quer${list.length === 1 ? "y sits" : "ies sit"} just outside the top 3. The best ${Math.min(10, list.length)} could add about ${n(sum)} clicks.`
      : "No non-brand queries sit between positions 4 and 15 with enough searches.",
    detail: list.length
      ? `Estimate over the same number of days, using ${top.own ? "the click rate this site already gets" : "a typical 10% click rate"} in the top 3 (${(top.ctr * 100).toFixed(1)}%).`
      : undefined,
    stats: [],
    table: list.length
      ? {
          columns: [
            { key: "label", label: "Query", format: "text" },
            { key: "position", label: "Position", format: "position" },
            { key: "impressions", label: "Impressions", format: "number" },
            { key: "extra", label: "Possible clicks", format: "delta" },
          ],
          rows: list.slice(0, 50).map((o) => ({
            label: o.r.key,
            position: Number(o.at.toFixed(1)),
            impressions: o.r.impressions,
            extra: o.extra,
          })),
        }
      : undefined,
    action: list.length ? `Start with "${list[0].r.key}" at position ${list[0].at.toFixed(1)}.` : undefined,
  };
}

export interface Ga4Window {
  sessions: number;
  engaged: number;
  keyEvents: number;
  byPath: Map<string, { sessions: number; keyEvents: number }>;
}

function conversionCard(c: Ga4Window, q: Ga4Window, siteHasKeyEvents: boolean): CardInsight {
  const rate = (w: Ga4Window) => (w.sessions > 0 ? (w.keyEvents / w.sessions) * 100 : null);
  const eng = (w: Ga4Window) => (w.sessions > 0 ? (w.engaged / w.sessions) * 100 : null);
  const kePct = pctChange(c.keyEvents, q.keyEvents);
  const sPct = pctChange(c.sessions, q.sessions);
  let headline = "No organic visits recorded in Analytics for this period.";
  if (c.sessions > 0 && !siteHasKeyEvents) headline = `${n(c.sessions)} organic visits${sPct === null ? "" : `, ${upDown(sPct)} ${p(sPct)}`}. Conversions aren't set up in Analytics.`;
  else if (kePct !== null && sPct !== null) {
    headline =
      kePct < sPct - 5
        ? `Conversions are ${upDown(kePct)} ${p(kePct)}, behind visits (${upDown(sPct)} ${p(sPct)}). Visitors convert less often.`
        : kePct > sPct + 5
          ? `Conversions are ${upDown(kePct)} ${p(kePct)}, ahead of visits (${upDown(sPct)} ${p(sPct)}). Visitors convert more often.`
          : `Conversions and visits moved together, ${upDown(kePct)} ${p(kePct)}.`;
  } else if (c.sessions > 0) headline = `${n(c.keyEvents)} conversions from ${n(c.sessions)} organic visits.`;
  return {
    id: "conversion_events",
    empty: c.sessions + q.sessions === 0,
    title: "Organic visits to conversions",
    source: "ga4",
    tone: tone(siteHasKeyEvents ? kePct : sPct),
    headline,
    stats: [
      { label: "Organic visits", value: c.sessions, prev: q.sessions, format: "number" },
      { label: "Engaged", value: eng(c), prev: eng(q), format: "percent" },
      ...(siteHasKeyEvents
        ? ([
            { label: "Conversions", value: c.keyEvents, prev: q.keyEvents, format: "number" },
            { label: "Conversion rate", value: rate(c), prev: rate(q), format: "percent" },
          ] as CardStat[])
        : []),
    ],
    action: !siteHasKeyEvents && c.sessions > 0 ? "Mark the client's main actions as key events in GA4 so reports can show results, not only visits." : undefined,
  };
}

function flowCard(pages: Array<{ path: string; clicks: number }>, ga4: Ga4Window, siteHasKeyEvents: boolean): CardInsight {
  const rows = pages
    .filter((x) => x.clicks > 0)
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 50)
    .map((x) => {
      const g = ga4.byPath.get(x.path);
      return { label: nameOf(x.path), clicks: x.clicks, visits: g?.sessions ?? 0, conversions: g?.keyEvents ?? 0 };
    });
  const totalKe = rows.reduce((s, r) => s + r.conversions, 0);
  const best = [...rows].sort((a, b) => b.conversions - a.conversions)[0];
  const dead = rows.filter((r) => r.clicks >= 100 && r.visits === 0);
  const idle = rows.find((r) => r.visits >= 100 && r.conversions === 0);
  let headline = "No page data for this period.";
  if (dead.length) headline = `${dead.length} page${dead.length === 1 ? " gets" : "s get"} Google clicks but no visits show in Analytics.`;
  else if (totalKe > 0 && best) headline = `${best.label} brings ${p((best.conversions / totalKe) * 100)} of conversions from these pages.`;
  else if (rows[0]) headline = `${rows[0].label} brings the most clicks (${n(rows[0].clicks)}).`;
  return {
    id: "user_flow",
    title: "From search to conversion, by page",
    source: "combined",
    tone: dead.length ? "bad" : "info",
    headline,
    stats: [],
    table: {
      columns: [
        { key: "label", label: "Page", format: "text" },
        { key: "clicks", label: "Clicks", format: "number" },
        { key: "visits", label: "Organic visits", format: "number" },
        ...(siteHasKeyEvents ? [{ key: "conversions", label: "Conversions", format: "number" as const }] : []),
      ],
      rows,
    },
    action: dead.length
      ? "Check the Analytics tag, redirects and consent banner on these pages."
      : siteHasKeyEvents && idle
        ? `${idle.label} gets ${n(idle.visits)} visits and no conversions. Add a clear next step.`
        : undefined,
  };
}

export interface AiWindow {
  botReads: number;
  citations: number;
  visits: number;
}

function aiCard(c: AiWindow, q: AiWindow): CardInsight {
  const v = pctChange(c.visits, q.visits);
  const b = pctChange(c.botReads, q.botReads);
  return {
    id: "ai_visibility",
    empty: c.visits + q.visits + c.botReads + q.botReads + c.citations === 0,
    title: "AI assistants",
    source: "ai",
    tone: tone(v),
    headline:
      c.visits + q.visits + c.botReads + q.botReads + c.citations === 0
        ? "No AI activity recorded yet."
        : v !== null
          ? `Visits from AI assistants are ${upDown(v)} ${p(v)}, to ${n(c.visits)}.`
          : c.visits > 0
            ? `${n(c.visits)} visits came from AI assistants.`
            : b !== null
              ? `AI bots read the site ${b >= 0 ? "more" : "less"} (${upDown(b)} ${p(b)}), with no visits from assistants yet.`
              : "AI bots read the site, with no visits from assistants yet.",
    detail: "Covers the whole site, not only the pages in this report.",
    stats: [
      { label: "Visits from AI", value: c.visits, prev: q.visits, format: "number" },
      { label: "Pages read by AI bots", value: c.botReads, prev: q.botReads, format: "number" },
      { label: "Bing AI citations", value: c.citations, prev: q.citations, format: "number" },
    ],
  };
}

export const CARD_CATALOG: Array<{ id: string; label: string; desc: string }> = [
  { id: "top_queries", label: "Queries that moved", desc: "Gains and drops, with the reason for each" },
  { id: "top_pages", label: "Pages that moved", desc: "Which pages gained or lost, and why" },
  { id: "opportunities", label: "Closest wins", desc: "Queries just outside the top 3, with possible clicks" },
  { id: "branded_keywords", label: "Brand and non-brand", desc: "Whether growth comes from SEO or from the brand" },
  { id: "intent_split", label: "Why people search", desc: "Clicks by intent, against the previous period" },
  { id: "conversion_events", label: "Organic visits to conversions", desc: "Whether visitors take action" },
  { id: "user_flow", label: "From search to conversion", desc: "Clicks, visits and conversions for each page" },
  { id: "ai_visibility", label: "AI assistants", desc: "Visits, bot reads and citations from AI" },
];
export const DEFAULT_CARDS = ["top_queries", "opportunities", "branded_keywords", "top_pages", "conversion_events", "intent_split"];
/** The set every report got before the user chose anything. Treated as "not customised". */
export const LEGACY_DEFAULT_CARDS = ["branded_keywords", "intent_split", "conversion_events", "user_flow"];

export function buildCards(ids: string[], d: {
  queries: MetricRow[];
  prevQueries: MetricRow[];
  pages: MetricRow[];
  prevPages: MetricRow[];
  ga4: Ga4Window | null;
  prevGa4: Ga4Window | null;
  siteHasKeyEvents: boolean;
  ai: AiWindow;
  prevAi: AiWindow;
  isBranded: (q: string) => boolean;
  intentOf: (q: string) => string | null;
}): CardInsight[] {
  const make: Record<string, () => CardInsight | null> = {
    top_queries: () => (d.queries.length + d.prevQueries.length ? moversCard("query", d.queries, d.prevQueries) : null),
    top_pages: () => (d.pages.length + d.prevPages.length ? moversCard("page", d.pages, d.prevPages) : null),
    opportunities: () => (d.queries.length ? opportunityCard(d.queries, d.isBranded) : null),
    branded_keywords: () => (d.queries.length + d.prevQueries.length ? brandCard(d.queries, d.prevQueries, d.isBranded) : null),
    intent_split: () => (d.queries.length + d.prevQueries.length ? intentCard(d.queries, d.prevQueries, d.intentOf) : null),
    // Analytics can't be filtered by search query, so these stay out of query-only reports.
    conversion_events: () => (d.ga4 && d.prevGa4 ? conversionCard(d.ga4, d.prevGa4, d.siteHasKeyEvents) : null),
    user_flow: () => (d.ga4 && d.pages.length ? flowCard(d.pages.map((r) => ({ path: r.key, clicks: r.clicks })), d.ga4, d.siteHasKeyEvents) : null),
    ai_visibility: () => aiCard(d.ai, d.prevAi),
  };
  return ids.flatMap((id) => make[id]?.() ?? []);
}
