/**
 * Fair before/after scoring for a single piece of SEO work.
 *
 * A raw before/after comparison blames (or credits) the work for everything else that happened
 * in those weeks: seasonality, demand, Google updates, tracking gaps. This model asks a narrower
 * question: did the pages we changed do better than the pages we LEFT ALONE over the same weeks?
 *
 *   expected after = before x (comparison after / comparison before)
 *   lift           = actual after / expected after - 1
 *
 * It is a comparison, not proof of cause, and the wording here stays inside that.
 *
 * Pure functions only (no DB, no network) so every rule is unit-tested.
 */
import { googleUpdatesBetween } from "@/lib/semantic/google-updates";

export interface DayPoint {
  date: string; // YYYY-MM-DD
  clicks: number;
  impressions: number;
  positionSum: number; // sum(position * impressions)
}

export type ImpactVerdict =
  | "POSITIVE"
  | "NEGATIVE"
  | "NEUTRAL"
  | "NEW"
  | "TOO_EARLY"
  | "NO_BASELINE";

export type ImpactConfidence = "HIGH" | "MEDIUM" | "LOW";

export interface WindowTotals {
  clicks: number;
  impressions: number;
  ctr: number; // percent
  position: number; // 0 when there were no impressions
}

export interface ImpactResult {
  verdict: ImpactVerdict;
  confidence: ImpactConfidence;
  /** Days in each window; always whole weeks so weekdays match. */
  windowDays: number;
  before: { start: string; end: string } & WindowTotals;
  after: { start: string; end: string } & WindowTotals;
  /** Clicks we would expect had these pages moved like the rest of the site. Null = no fair control. */
  expectedClicks: number | null;
  /** after.clicks - expectedClicks (or - before.clicks without a control). */
  extraClicks: number | null;
  /** Percent change vs expected (or vs before without a control). */
  liftPct: number | null;
  /** Percent change of the comparison group over the same weeks. */
  restOfSitePct: number | null;
  /** What the change was compared with. */
  comparedWith: "untouched pages" | "the rest of the site" | null;
  /** Normal week-to-week wobble (percent). A lift inside it is reported as no clear change. */
  noisePct: number;
  postDays: number;
  overlappingUpdates: string[];
  overlappingWork: string[];
  headline: string;
  caveats: string[];
}

export const MIN_POST_DAYS = 7;
export const MAX_WINDOW_DAYS = 28;
const MIN_CONTROL_CLICKS = 100;
const MIN_NOISE_PCT = 5;

export function addDays(date: string, delta: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function sumWindow(points: DayPoint[], start: string, end: string): WindowTotals {
  let clicks = 0;
  let impressions = 0;
  let posSum = 0;
  for (const p of points) {
    if (p.date < start || p.date > end) continue;
    clicks += p.clicks;
    impressions += p.impressions;
    posSum += p.positionSum;
  }
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? (clicks / impressions) * 100 : 0,
    position: impressions > 0 ? posSum / impressions : 0,
  };
}

/** site minus scope, day by day. Never below zero: GSC page and property totals count differently. */
export function restOfSite(site: DayPoint[], scope: DayPoint[]): DayPoint[] {
  const s = new Map(scope.map((p) => [p.date, p]));
  return site.map((p) => {
    const q = s.get(p.date);
    return q
      ? {
          date: p.date,
          clicks: Math.max(0, p.clicks - q.clicks),
          impressions: Math.max(0, p.impressions - q.impressions),
          positionSum: Math.max(0, p.positionSum - q.positionSum),
        }
      : p;
  });
}

/** Typical week-to-week movement of the scope relative to its control, from up to 8 prior weeks. */
export function weeklyNoisePct(scope: DayPoint[], control: DayPoint[] | null, before: string, coverageStart: string): number {
  const ratios: number[] = [];
  for (let w = 1; w <= 8; w++) {
    const start = addDays(before, -7 * w);
    const end = addDays(start, 6);
    if (start < coverageStart) break;
    const s = sumWindow(scope, start, end).clicks;
    const c = control ? sumWindow(control, start, end).clicks : 1;
    if (c > 0) ratios.push(s / c);
  }
  if (ratios.length < 3) return MIN_NOISE_PCT * 2;
  const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
  if (mean <= 0) return MIN_NOISE_PCT * 2;
  const sd = Math.sqrt(ratios.reduce((a, b) => a + (b - mean) ** 2, 0) / (ratios.length - 1));
  return (sd / mean) * 100;
}

const pct = (a: number, b: number) => (b > 0 ? (a / b - 1) * 100 : null);
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
const absPct = (n: number) => `${Math.abs(n) >= 10 ? Math.round(Math.abs(n)) : Number(Math.abs(n).toFixed(1))}%`;

export function evaluateImpact(input: {
  date: string;
  scope: DayPoint[];
  /** Whole-site series. Omit when the work covers the whole site. */
  site?: DayPoint[] | null;
  /**
   * Clicks on every page this project worked on, including this change's own pages. Taking them out
   * of the comparison stops one good change from making another look bad.
   */
  worked?: DayPoint[] | null;
  /** First and last day we hold data for. Days inside with no row are true zeros. */
  coverageStart: string;
  coverageEnd: string;
  maxWindowDays?: number;
  otherWork?: Array<{ date: string; title: string }>;
  isNewContent?: boolean;
}): ImpactResult {
  const { date, scope, coverageStart, coverageEnd } = input;
  const postDays = Math.max(0, daysBetween(date, coverageEnd) + 1);
  const preDays = Math.max(0, daysBetween(coverageStart, date));
  const cap = Math.max(7, Math.floor((input.maxWindowDays ?? MAX_WINDOW_DAYS) / 7) * 7);
  const wantDays = Math.min(cap, Math.max(7, Math.floor(postDays / 7) * 7));
  // Shrink to the history we have before the change instead of comparing against missing days.
  const windowDays = Math.min(wantDays, Math.max(7, Math.floor(preDays / 7) * 7));

  const bStart = addDays(date, -windowDays);
  const bEnd = addDays(date, -1);
  const aEnd = addDays(date, windowDays - 1);
  const before = { start: bStart, end: bEnd, ...sumWindow(scope, bStart, bEnd) };
  const after = { start: date, end: aEnd, ...sumWindow(scope, date, aEnd) };

  const overlappingUpdates = googleUpdatesBetween(bStart, aEnd < coverageEnd ? aEnd : coverageEnd).map((u) => u.name);
  const overlappingWork = (input.otherWork ?? [])
    .filter((w) => w.date >= bStart && w.date <= aEnd)
    .map((w) => w.title);

  const base = {
    windowDays,
    before,
    after,
    postDays,
    overlappingUpdates,
    overlappingWork,
    expectedClicks: null,
    extraClicks: null,
    liftPct: null,
    restOfSitePct: null,
    comparedWith: null as ImpactResult["comparedWith"],
    noisePct: 0,
  };

  if (postDays < MIN_POST_DAYS) {
    const left = MIN_POST_DAYS - postDays;
    return {
      ...base,
      verdict: "TOO_EARLY",
      confidence: "LOW",
      headline: `Too early to read. First result in ${left} more day${left === 1 ? "" : "s"} of data.`,
      caveats: [],
    };
  }

  const wasEmpty = before.clicks < 5 && before.impressions < 50;
  if (preDays >= 7 && wasEmpty && (input.isNewContent || after.impressions >= 50)) {
    const since = sumWindow(scope, date, coverageEnd);
    return {
      ...base,
      verdict: "NEW",
      confidence: since.clicks >= 100 ? "HIGH" : "MEDIUM",
      extraClicks: since.clicks,
      headline:
        since.clicks > 0
          ? `${since.clicks.toLocaleString("en-IN")} clicks earned since launch, from a standing start.`
          : `Live and showing in search (${since.impressions.toLocaleString("en-IN")} impressions), no clicks yet.`,
      caveats: [],
    };
  }

  if (preDays < 7) {
    return {
      ...base,
      verdict: "NO_BASELINE",
      confidence: "LOW",
      headline: "No earlier data to compare against, so impact can't be measured.",
      caveats: [],
    };
  }

  // Compare with untouched pages first, then with the rest of the site, else not at all.
  let control: DayPoint[] | null = null;
  let controlBefore = 0;
  let controlAfter = 0;
  let comparedWith: ImpactResult["comparedWith"] = null;
  if (input.site) {
    const siteBefore = sumWindow(input.site, bStart, bEnd).clicks;
    const scopeShare = siteBefore > 0 ? before.clicks / siteBefore : 1;
    const groups: Array<[NonNullable<ImpactResult["comparedWith"]>, DayPoint[]]> = [
      ...(input.worked ? ([["untouched pages", restOfSite(input.site, input.worked)]] as Array<["untouched pages", DayPoint[]]>) : []),
      ["the rest of the site", restOfSite(input.site, scope)],
    ];
    for (const [name, points] of groups) {
      const b = sumWindow(points, bStart, bEnd).clicks;
      // A sliver of the site isn't a fair yardstick.
      if (scopeShare > 0.7 || b < MIN_CONTROL_CLICKS || b < siteBefore * 0.1) continue;
      control = points;
      controlBefore = b;
      controlAfter = sumWindow(points, date, aEnd).clicks;
      comparedWith = name;
      break;
    }
  }

  const restOfSitePct = control ? pct(controlAfter, controlBefore) : null;
  const expectedClicks = control ? before.clicks * (controlAfter / controlBefore) : null;
  const reference = expectedClicks ?? before.clicks;
  const liftPct = pct(after.clicks, reference);
  const extraClicks = after.clicks - reference;
  const noisePct = Math.max(MIN_NOISE_PCT, weeklyNoisePct(scope, control, date, coverageStart));

  const totalClicks = before.clicks + after.clicks;
  const caveats: string[] = [];
  if (!control) {
    caveats.push(
      input.site
        ? "This work covers most of the site's clicks, so there is no untouched part to compare with. This is a plain before/after."
        : "Site-wide work: there is no untouched part to compare with. This is a plain before/after."
    );
  }
  if (overlappingUpdates.length > 0) {
    caveats.push(`Overlaps ${overlappingUpdates.join(", ").replace(/, ([^,]*)$/, " and $1")}, which may explain part of the movement.`);
  }
  if (overlappingWork.length > 0) {
    caveats.push(
      `${overlappingWork.length === 1 ? `"${overlappingWork[0]}"` : `${overlappingWork.length} other changes`} landed in the same weeks on the same pages or queries, so the effect is shared.`
    );
  }
  if (totalClicks < 50) caveats.push("Very few clicks, so small moves look large.");

  let verdict: ImpactVerdict = "NEUTRAL";
  if (liftPct !== null && totalClicks >= 20) {
    if (liftPct >= noisePct) verdict = "POSITIVE";
    else if (liftPct <= -noisePct) verdict = "NEGATIVE";
  }

  const confidence: ImpactConfidence =
    totalClicks < 50 || (!control && overlappingUpdates.length > 0)
      ? "LOW"
      : control && windowDays >= 14 && totalClicks >= 200 && overlappingUpdates.length === 0 && overlappingWork.length === 0
        ? "HIGH"
        : "MEDIUM";

  const vs = comparedWith === "untouched pages" ? "than untouched pages suggest" : control ? "than the rest of the site suggests" : "than the weeks before";
  let headline: string;
  if (liftPct === null) {
    headline = "No clicks before this change, so there is no percentage to show.";
  } else if (verdict === "POSITIVE") {
    headline = `${absPct(liftPct)} more clicks ${vs} (${signed(extraClicks)}).`;
  } else if (verdict === "NEGATIVE") {
    headline = `${absPct(liftPct)} fewer clicks ${vs} (${signed(extraClicks)}).`;
  } else {
    headline = `No clear change. ${liftPct >= 0 ? "Up" : "Down"} ${absPct(liftPct)}, within the usual ±${absPct(noisePct)} weekly wobble.`;
  }

  return {
    ...base,
    verdict,
    confidence,
    expectedClicks: expectedClicks === null ? null : Math.round(expectedClicks),
    extraClicks: Math.round(extraClicks),
    liftPct: liftPct === null ? null : Number(liftPct.toFixed(1)),
    comparedWith,
    restOfSitePct: restOfSitePct === null ? null : Number(restOfSitePct.toFixed(1)),
    noisePct: Number(noisePct.toFixed(1)),
    headline,
    caveats,
  };
}

export interface WeekPoint extends WindowTotals {
  start: string;
  end: string;
}

/** Whole weeks counted back from the last day of data. A partial first week is dropped, not shown as a dip. */
export function toWeeks(points: DayPoint[], coverageStart: string, coverageEnd: string): WeekPoint[] {
  const out: WeekPoint[] = [];
  for (let end = coverageEnd; ; end = addDays(end, -7)) {
    const start = addDays(end, -6);
    if (start < coverageStart) break;
    out.unshift({ start, end, ...sumWindow(points, start, end) });
  }
  return out;
}
