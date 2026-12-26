import { describe, expect, it } from "vitest";
import { addDays, evaluateImpact, toWeeks, type DayPoint } from "@/lib/semantic/impact-model";
import { googleUpdatesBetween } from "@/lib/semantic/google-updates";
import { buildCards, buildMovers, explainMove, type MetricRow } from "@/lib/semantic/card-insights";
import { buildDemandView, classifyDemand, demandByMonth, parseKeywordPlannerExport } from "@/lib/semantic/keyword-demand";
import { scopeExpressions, toUrlRegex } from "@/lib/connectors/gsc-history";
import { explainAdsError, mapAdsResults } from "@/lib/connectors/google-ads";

const START = "2026-06-29";
/** Daily series from START with a small repeating weekday pattern. */
function series(days: number, clicks: (i: number) => number): DayPoint[] {
  return Array.from({ length: days }, (_, i) => {
    const c = Math.round(clicks(i));
    return { date: addDays(START, i), clicks: c, impressions: c * 20, positionSum: c * 20 * 5 };
  });
}
const cover = (s: DayPoint[]) => ({ coverageStart: s[0].date, coverageEnd: s[s.length - 1].date });

describe("impact model", () => {
  const change = addDays(START, 56);

  it("does not blame the work when the whole site fell by the same amount", () => {
    const drop = (base: number) => (i: number) => (i < 56 ? base : base * 0.75);
    const scope = series(84, drop(100));
    const site = series(84, drop(1000));
    const r = evaluateImpact({ date: change, scope, site, ...cover(site) });
    expect(r.verdict).toBe("NEUTRAL");
    expect(r.restOfSitePct).toBeCloseTo(-25, 0);
    expect(Math.abs(r.liftPct!)).toBeLessThan(1);
  });

  it("credits pages that held steady while the site fell", () => {
    const scope = series(84, () => 100);
    const site = series(84, (i) => 100 + (i < 56 ? 900 : 675));
    const r = evaluateImpact({ date: change, scope, site, ...cover(site) });
    expect(r.verdict).toBe("POSITIVE");
    expect(r.expectedClicks).toBe(2100);
    expect(r.extraClicks).toBe(700);
  });

  it("compares with untouched pages, so one good change can't make another look bad", () => {
    const steady = series(84, () => 100); // the change being scored
    const winner = (i: number) => (i < 56 ? 300 : 900); // another page we improved
    const site = series(84, (i) => 100 + winner(i) + 600);
    const worked = series(84, (i) => 100 + winner(i));
    const naive = evaluateImpact({ date: change, scope: steady, site, ...cover(site) });
    const fair = evaluateImpact({ date: change, scope: steady, site, worked, ...cover(site) });
    expect(naive.verdict).toBe("NEGATIVE");
    expect(fair.verdict).toBe("NEUTRAL");
    expect(fair.comparedWith).toBe("untouched pages");
  });

  it("uses equal whole-week windows and shrinks them to the days available", () => {
    const s = series(56 + 17, () => 100);
    const r = evaluateImpact({ date: change, scope: s, site: null, ...cover(s) });
    expect(r.windowDays).toBe(14);
    expect(r.before.start).toBe(addDays(change, -14));
    expect(r.after.end).toBe(addDays(change, 13));
  });

  it("waits for a full week before giving a result", () => {
    const s = series(56 + 4, () => 100);
    expect(evaluateImpact({ date: change, scope: s, site: null, ...cover(s) }).verdict).toBe("TOO_EARLY");
  });

  it("never reads days before the data starts as zero", () => {
    const s = series(40, () => 100);
    const r = evaluateImpact({ date: addDays(START, 3), scope: s, site: null, ...cover(s) });
    expect(r.verdict).toBe("NO_BASELINE");
  });

  it("treats a page that had no traffic as new, not as an infinite gain", () => {
    const scope = series(84, (i) => (i < 56 ? 0 : 10));
    const site = series(84, () => 1000);
    const r = evaluateImpact({ date: change, scope, site, isNewContent: true, ...cover(site) });
    expect(r.verdict).toBe("NEW");
    expect(r.extraClicks).toBe(280);
  });

  it("drops to a plain before/after when the work covers most of the site", () => {
    const scope = series(84, (i) => (i < 56 ? 900 : 1100));
    const site = series(84, (i) => (i < 56 ? 1000 : 1200));
    const r = evaluateImpact({ date: change, scope, site, ...cover(site) });
    expect(r.expectedClicks).toBeNull();
    expect(r.confidence).not.toBe("HIGH");
    expect(r.caveats.join(" ")).toContain("plain before/after");
  });

  it("flags Google updates and other work in the same weeks", () => {
    const from = "2026-09-01";
    const s = Array.from({ length: 110 }, (_, i) => ({ date: addDays(from, i), clicks: 100, impressions: 2000, positionSum: 10000 }));
    const site = s.map((p) => ({ ...p, clicks: 1000 }));
    const r = evaluateImpact({ date: "2026-11-15", scope: s, site, ...cover(s), otherWork: [{ date: "2026-11-20", title: "Schema" }] });
    expect(r.overlappingUpdates).toContain("November 2026 core update");
    expect(r.overlappingWork).toEqual(["Schema"]);
    expect(r.confidence).toBe("MEDIUM");
  });

  it("drops a partial first week instead of drawing it as a dip", () => {
    const s = series(17, () => 10);
    const w = toWeeks(s, s[0].date, s[16].date);
    expect(w.map((x) => x.clicks)).toEqual([70, 70]);
  });
});

describe("Google updates", () => {
  it("uses rollout dates and matches updates already running", () => {
    expect(googleUpdatesBetween("2026-11-25", "2026-12-01")).toHaveLength(0); // December was announced 24 Nov, began 2 Dec
    expect(googleUpdatesBetween("2026-12-10", "2026-12-12").map((u) => u.name)).toEqual(["December 2026 core update"]);
  });
});

describe("tracked cards", () => {
  const row = (key: string, clicks: number, impressions: number, position: number): MetricRow => ({ key, clicks, impressions, positionSum: position * impressions });

  it("names the reason a query moved", () => {
    expect(explainMove(row("a", 50, 1000, 8), row("a", 100, 2000, 4))).toBe("ranking");
    expect(explainMove(row("a", 50, 1000, 4), row("a", 100, 2000, 4))).toBe("demand");
    expect(explainMove(row("a", 50, 2000, 4), row("a", 100, 2000, 4))).toBe("click rate");
    expect(explainMove(undefined, row("a", 100, 2000, 4))).toBe("lost");
    expect(explainMove(row("a", 1, 10, 4), undefined)).toBe("new");
  });

  it("sorts by size of change and never invents a percentage", () => {
    const m = buildMovers([row("a", 10, 100, 3), row("b", 90, 900, 3)], [row("a", 60, 600, 3), row("b", 80, 800, 3)]);
    expect(m.map((x) => [x.key, x.delta])).toEqual([["a", -50], ["b", 10]]);
  });

  it("leaves Analytics cards out of query-only reports", () => {
    const base = { queries: [row("a", 10, 100, 3)], prevQueries: [], pages: [], prevPages: [], siteHasKeyEvents: true, ai: { botReads: 0, citations: 0, visits: 0 }, prevAi: { botReads: 0, citations: 0, visits: 0 }, isBranded: () => false, intentOf: () => null };
    expect(buildCards(["conversion_events", "user_flow", "top_queries"], { ...base, ga4: null, prevGa4: null }).map((c) => c.id)).toEqual(["top_queries"]);
  });
});

describe("keyword demand", () => {
  const tsv = ["Historical metrics 26 Dec 2026", "1 November 2025 - 30 November 2026", "Keyword\tCurrency\tAvg. monthly searches\tCompetition\tCompetition (indexed value)\tSearches: Oct 2026\tSearches: Nov 2026", 'mg hector\tINR\t"201,000"\tLow\t12\t246,000\t201,000', "ev range\tINR\t880\tMedium\t40\t720\t880"].join("\n");

  it("reads a Keyword Planner export", () => {
    const { rows, currency } = parseKeywordPlannerExport(tsv);
    expect(currency).toBe("INR");
    expect(rows[0]).toMatchObject({ keyword: "mg hector", avgMonthly: 201000, competition: "LOW", monthly: { "2026-10": 246000, "2026-11": 201000 } });
  });

  it("reads quoted CSV, warns on ranges and buckets, rejects other files", () => {
    const { rows, warnings } = parseKeywordPlannerExport('Keyword,Avg. monthly searches\n"a, b","1,300"\nc,1K – 10K');
    expect(rows.map((r) => r.avgMonthly)).toEqual([1300, null]);
    expect(warnings.join(" ")).toContain("range");
    expect(parseKeywordPlannerExport("Keyword,Volume\na,50\nb,500\nc,5000\nd,50\ne,500").warnings.join(" ")).toContain("rounded");
    expect(() => parseKeywordPlannerExport("Name,Age\nx,1")).toThrow(/Keyword/);
  });

  it("separates a market drop from a lost position", () => {
    expect(classifyDemand(-20, -22, 500, 10000)).toBe("MARKET_DIP");
    expect(classifyDemand(2, -25, 500, 10000)).toBe("LOSING_SHARE");
    expect(classifyDemand(-20, 5, 500, 10000)).toBe("WINNING_SHARE");
    expect(classifyDemand(0, null, 3, 10000)).toBe("NOT_RANKING");
  });

  it("builds the summary over keywords with both months", () => {
    const { rows } = parseKeywordPlannerExport(tsv);
    const m = (c: number) => new Map([["mg hector", { clicks: c, impressions: c * 10, positionSum: c * 20 }]]);
    const v = buildDemandView(rows, "2026-11", m(8000), m(10000));
    expect(v.summary.story).toBe("MARKET_DIP");
    expect(v.summary.demandPct).toBeCloseTo(-18.2, 1);
    expect(v.summary.clicksPct).toBe(-20);
  });

  it("ignores keywords missing a month so gaps don't look like demand swings", () => {
    const r = demandByMonth([{ keyword: "a", avgMonthly: 1, monthly: { "2026-10": 10, "2026-11": 10 } }, { keyword: "b", avgMonthly: 1, monthly: { "2026-11": 900 } }], ["2026-10", "2026-11"]);
    expect(r).toEqual({ keywordsUsed: 1, months: [{ month: "2026-10", searches: 10 }, { month: "2026-11", searches: 10 }] });
  });

  it("counts a merged close-variant group once", () => {
    const rows = mapAdsResults([{ text: "mg car", closeVariants: ["mg cars"], keywordMetrics: { avgMonthlySearches: "100", monthlySearchVolumes: [{ year: "2026", month: "NOVEMBER", monthlySearches: "90" }] } }], ["MG Cars", "mg car"]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ keyword: "mg car", closeVariants: ["mg cars"], monthly: { "2026-11": 90 } });
  });

  it("turns Google's approval error into an instruction", () => {
    expect(explainAdsError(403, '{"error":"DEVELOPER_TOKEN_NOT_APPROVED"}')).toContain("Basic access");
  });
});

describe("Search Console scoping", () => {
  const js = (e: string) => new RegExp(e.replace(/^\(\?i\)/, ""), "i");
  it("matches exact pages, not pages that start the same", () => {
    const [e] = scopeExpressions({ kind: "pages", items: ["https://www.a.com/blogs/ev/"] });
    expect(js(e).test("https://www.a.com/blogs/ev")).toBe(true);
    expect(js(e).test("https://www.a.com/blogs/ev?x=1")).toBe(true);
    expect(js(e).test("https://www.a.com/blogs/ev-range")).toBe(false);
  });
  it("handles the home page and path-style patterns", () => {
    const [e] = scopeExpressions({ kind: "pages", items: ["https://www.a.com/"] });
    expect(js(e).test("https://www.a.com/")).toBe(true);
    expect(js(e).test("https://www.a.com/blogs")).toBe(false);
    expect(new RegExp(toUrlRegex("^/blogs/")).test("https://www.a.com/blogs/x")).toBe(true);
  });
  it("splits long lists under the API limit without counting a page twice", () => {
    const items = Array.from({ length: 400 }, (_, i) => `https://www.a.com/blogs/a-fairly-long-slug-number-${i}`);
    const es = scopeExpressions({ kind: "pages", items });
    expect(es.length).toBeGreaterThan(1);
    expect(es.every((e) => e.length < 4096)).toBe(true);
    expect(items.every((u) => es.filter((e) => js(e).test(u)).length === 1)).toBe(true);
    expect(scopeExpressions({ kind: "pages", items, regex: "^/blogs/" })).toHaveLength(1);
  });
});
