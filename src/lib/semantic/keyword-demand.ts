/**
 * Search demand (Google Keyword Planner) joined with what the site actually earned (Search Console).
 *
 * The question it answers: when clicks move, did the MARKET move or did WE move?
 *
 * Pure functions only. Storage lives in keyword-demand-store.ts, the API in connectors/google-ads.ts.
 */

export type DemandSource = "GOOGLE_ADS_API" | "CSV" | "MCP";

export interface KeywordDemandRow {
  keyword: string;
  avgMonthly: number | null;
  /** YYYY-MM -> searches */
  monthly: Record<string, number>;
  competition?: "LOW" | "MEDIUM" | "HIGH" | null;
  competitionIndex?: number | null;
  lowBid?: number | null;
  highBid?: number | null;
  closeVariants?: string[];
}

export interface KeywordDemandSet {
  source: DemandSource;
  /** ISO timestamp */
  updatedAt: string;
  geo: string;
  language: string;
  currency?: string | null;
  /** True when Google only gave bucketed volumes (50 / 500 / 5000...), i.e. a low-spend Ads account. */
  bucketed: boolean;
  rows: KeywordDemandRow[];
}

export const normalizeKeyword = (k: string) => k.trim().toLowerCase().replace(/\s+/g, " ");

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function parseNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const s = raw.trim().replace(/[",\s]/g, "");
  if (!s || s === "--" || s === "-" || s === "–") return null;
  const m = s.match(/^([\d.]+)([KkMm]?)$/);
  if (!m) return null;
  const n = Number(m[1]) * (/k/i.test(m[2]) ? 1_000 : /m/i.test(m[2]) ? 1_000_000 : 1);
  return Number.isFinite(n) ? n : null;
}

function splitLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === sep && !quoted) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

/** Google's rounded buckets for accounts without enough spend. */
export function looksBucketed(rows: KeywordDemandRow[]): boolean {
  const vals = rows.map((r) => r.avgMonthly).filter((v): v is number => v !== null && v > 0);
  return vals.length >= 5 && vals.every((v) => /^50*$/.test(String(v)));
}

/**
 * Parses a Keyword Planner "Historical metrics" / "Keyword ideas" export.
 * Handles the tab-separated and comma-separated forms, the preamble lines above the header,
 * and "Searches: Nov 2026" month columns. Also accepts a plain "keyword,volume" sheet.
 */
export function parseKeywordPlannerExport(text: string): { rows: KeywordDemandRow[]; currency: string | null; warnings: string[] } {
  const warnings: string[] = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const headerIdx = lines.findIndex((l) => /(^|[\t,"])\s*(keyword|keywords|query|search term)\s*("|\t|,)/i.test(l));
  if (headerIdx === -1) {
    throw new Error('No "Keyword" column found. In Keyword Planner use Download > Plan historical metrics (.csv).');
  }
  const sep = (lines[headerIdx].match(/\t/g)?.length ?? 0) >= 1 ? "\t" : ",";
  const head = splitLine(lines[headerIdx], sep).map((h) => h.toLowerCase());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const kwCol = col(/^(keyword|keywords|query|search term)$/);
  const avgCol = col(/avg\.? monthly searches|^(search )?volume$|^sv$|^searches$/);
  const compCol = col(/^competition$/);
  const compIdxCol = col(/competition \(indexed/);
  const lowCol = col(/top of page bid \(low/);
  const highCol = col(/top of page bid \(high/);
  const curCol = col(/^currency$/);
  const monthCols = head.flatMap((h, i) => {
    const m = h.match(/^searches:\s*([a-z]{3})[a-z]*\s+(\d{4})$/);
    if (!m) return [];
    const mi = MONTHS.indexOf(m[1]);
    return mi === -1 ? [] : [{ i, key: `${m[2]}-${String(mi + 1).padStart(2, "0")}` }];
  });
  if (avgCol === -1 && monthCols.length === 0) {
    throw new Error("No search volume column found in this file.");
  }

  const seen = new Set<string>();
  const rows: KeywordDemandRow[] = [];
  let ranged = 0;
  let currency: string | null = null;
  for (const line of lines.slice(headerIdx + 1)) {
    const c = splitLine(line, sep);
    const keyword = normalizeKeyword(c[kwCol] ?? "");
    if (!keyword || seen.has(keyword)) continue;
    seen.add(keyword);
    const avg = parseNumber(c[avgCol]);
    if (avg === null && /\d\s*[KkMm]?\s*[–-]\s*\d/.test(c[avgCol] ?? "")) ranged++;
    const monthly: Record<string, number> = {};
    for (const { i, key } of monthCols) {
      const v = parseNumber(c[i]);
      if (v !== null) monthly[key] = v;
    }
    const comp = (c[compCol] ?? "").toUpperCase();
    if (curCol !== -1 && c[curCol]) currency = c[curCol];
    rows.push({
      keyword,
      avgMonthly: avg,
      monthly,
      competition: comp === "LOW" || comp === "MEDIUM" || comp === "HIGH" ? comp : null,
      competitionIndex: parseNumber(c[compIdxCol]),
      lowBid: parseNumber(c[lowCol]),
      highBid: parseNumber(c[highCol]),
    });
  }
  if (rows.length === 0) throw new Error("The file has a header but no keywords under it.");
  if (monthCols.length === 0) {
    warnings.push("This file has average volumes only. Download historical metrics to see demand by month.");
  }
  if (ranged > 0) {
    warnings.push(`${ranged} keyword(s) only have a range such as 1K–10K, so they are left without a volume.`);
  }
  if (looksBucketed(rows)) {
    warnings.push("Volumes are rounded to 50 / 500 / 5,000. Google does this for Ads accounts with little spend.");
  }
  return { rows, currency, warnings };
}

export function mergeDemandRows(existing: KeywordDemandRow[], incoming: KeywordDemandRow[]): KeywordDemandRow[] {
  const map = new Map(existing.map((r) => [normalizeKeyword(r.keyword), r]));
  for (const r of incoming) {
    const key = normalizeKeyword(r.keyword);
    const prev = map.get(key);
    map.set(key, {
      ...prev,
      ...r,
      keyword: key,
      avgMonthly: r.avgMonthly ?? prev?.avgMonthly ?? null,
      monthly: { ...prev?.monthly, ...r.monthly },
    });
  }
  return Array.from(map.values());
}

export function demandMonths(rows: KeywordDemandRow[]): string[] {
  return Array.from(new Set(rows.flatMap((r) => Object.keys(r.monthly)))).sort();
}

export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
}

export function monthBounds(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  return { start: `${month}-01`, end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}

/**
 * Total demand per month, over keywords that have a value in EVERY month shown, so a keyword
 * appearing or dropping out of Google's data can't look like a demand swing.
 */
export function demandByMonth(rows: KeywordDemandRow[], months: string[]): { months: Array<{ month: string; searches: number }>; keywordsUsed: number } {
  const full = rows.filter((r) => months.length > 0 && months.every((m) => r.monthly[m] !== undefined));
  return {
    keywordsUsed: full.length,
    months: months.map((m) => ({ month: m, searches: full.reduce((s, r) => s + r.monthly[m], 0) })),
  };
}

export type DemandStory = "WINNING_SHARE" | "RIDING_DEMAND" | "MARKET_DIP" | "LOSING_SHARE" | "STEADY" | "NOT_RANKING" | "NO_DATA";

export const DEMAND_STORY_LABEL: Record<DemandStory, { label: string; meaning: string }> = {
  WINNING_SHARE: { label: "Winning share", meaning: "Clicks are doing better than demand" },
  RIDING_DEMAND: { label: "Riding demand", meaning: "Clicks and demand are both up" },
  MARKET_DIP: { label: "Market dip", meaning: "Fewer people searched, clicks fell with them" },
  LOSING_SHARE: { label: "Losing share", meaning: "Clicks are doing worse than demand" },
  STEADY: { label: "Steady", meaning: "No real move in either" },
  NOT_RANKING: { label: "Not earning clicks", meaning: "People search it, the site gets almost nothing" },
  NO_DATA: { label: "Not enough data", meaning: "Missing a month of demand or clicks" },
};

/** Percentage-point gap between click change and demand change that counts as a share move. */
const SHARE_GAP = 10;

export function classifyDemand(demandPct: number | null, clicksPct: number | null, clicks: number, volume: number | null): DemandStory {
  if (volume !== null && volume >= 100 && clicks / volume < 0.002) return "NOT_RANKING";
  if (demandPct === null || clicksPct === null) return "NO_DATA";
  const gap = clicksPct - demandPct;
  if (gap >= SHARE_GAP) return "WINNING_SHARE";
  if (gap <= -SHARE_GAP) return "LOSING_SHARE";
  if (demandPct >= 5 && clicksPct > 0) return "RIDING_DEMAND";
  if (demandPct <= -5 && clicksPct < 0) return "MARKET_DIP";
  return "STEADY";
}

export interface DemandKeywordView {
  keyword: string;
  volume: number | null; // latest demand month
  avgMonthly: number | null;
  demandPct: number | null; // vs previous month
  demandYoyPct: number | null;
  clicks: number;
  impressions: number;
  position: number | null;
  clicksPct: number | null;
  story: DemandStory;
  trend: number[];
}

export interface DemandSummary {
  month: string;
  prevMonth: string;
  demandPct: number | null;
  clicksPct: number | null;
  headline: string;
  story: DemandStory;
  keywordsUsed: number;
}

const change = (a: number | null | undefined, b: number | null | undefined) =>
  a === null || a === undefined || !b ? null : Number(((a / b - 1) * 100).toFixed(1));

type MonthStats = Map<string, { clicks: number; impressions: number; positionSum: number }>;

export function buildDemandView(
  rows: KeywordDemandRow[],
  month: string,
  current: MonthStats,
  previous: MonthStats
): { keywords: DemandKeywordView[]; summary: DemandSummary } {
  const prev = previousMonth(month);
  const lastYear = `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;
  const months = demandMonths(rows).slice(-13);

  const keywords = rows
    .map((r): DemandKeywordView => {
      const key = normalizeKeyword(r.keyword);
      const c = current.get(key);
      const p = previous.get(key);
      const volume = r.monthly[month] ?? null;
      const demandPct = change(volume, r.monthly[prev]);
      // Under ~10 clicks a percentage is noise, so don't build a story on it.
      const clicksPct = p && p.clicks >= 10 ? change(c?.clicks ?? 0, p.clicks) : null;
      return {
        keyword: r.keyword,
        volume,
        avgMonthly: r.avgMonthly,
        demandPct,
        demandYoyPct: change(volume, r.monthly[lastYear]),
        clicks: c?.clicks ?? 0,
        impressions: c?.impressions ?? 0,
        position: c && c.impressions > 0 ? Number((c.positionSum / c.impressions).toFixed(1)) : null,
        clicksPct,
        story: classifyDemand(demandPct, clicksPct, c?.clicks ?? 0, volume ?? r.avgMonthly),
        trend: months.map((m) => r.monthly[m] ?? 0),
      };
    })
    .sort((a, b) => (b.volume ?? b.avgMonthly ?? 0) - (a.volume ?? a.avgMonthly ?? 0));

  const both = rows.filter((r) => r.monthly[month] !== undefined && r.monthly[prev] !== undefined);
  const demandPct = change(
    both.reduce((s, r) => s + r.monthly[month], 0),
    both.reduce((s, r) => s + r.monthly[prev], 0)
  );
  const clicksOf = (m: MonthStats) => both.reduce((s, r) => s + (m.get(normalizeKeyword(r.keyword))?.clicks ?? 0), 0);
  const prevClicks = clicksOf(previous);
  const clicksPct = prevClicks >= 10 ? change(clicksOf(current), prevClicks) : null;
  const story = classifyDemand(demandPct, clicksPct, 1, null);

  return {
    keywords,
    summary: { month, prevMonth: prev, demandPct, clicksPct, story, keywordsUsed: both.length, headline: demandHeadline(demandPct, clicksPct, story) },
  };
}

function demandHeadline(demandPct: number | null, clicksPct: number | null, story: DemandStory): string {
  if (demandPct === null) return "Add monthly search volumes to see whether the market or the site moved.";
  const d = `Searches ${demandPct >= 0 ? "rose" : "fell"} ${Math.abs(demandPct)}%`;
  if (clicksPct === null) return `${d} month on month. There aren't enough clicks on these keywords to compare.`;
  const c = `clicks ${clicksPct >= 0 ? "rose" : "fell"} ${Math.abs(clicksPct)}%`;
  const sameWay = demandPct >= 0 === clicksPct >= 0;
  const onlyC = `clicks ${clicksPct >= 0 ? "rose" : "fell"} only ${Math.abs(clicksPct)}%`;
  switch (story) {
    case "WINNING_SHARE":
      return `${d}, but ${sameWay && demandPct < 0 ? onlyC : c}. The site gained share.`;
    case "LOSING_SHARE":
      return `${d}, but ${sameWay && clicksPct >= 0 ? onlyC : c}. The site lost share.`;
    case "MARKET_DIP":
      return `${d} and ${c}. The drop follows the market.`;
    case "RIDING_DEMAND":
      return `${d} and ${c}. Growth follows the market.`;
    default:
      return `${d} and ${c}. No real shift in share.`;
  }
}
