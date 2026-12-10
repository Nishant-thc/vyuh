import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { computeDeltaPct } from "./metrics";

export interface FestiveEventDef {
  id: string;
  name: string;
  region: "India" | "Global";
  category: "Festive" | "Seasonal" | "Shopping";
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  prepLeadDays: number;
}

/**
 * Curated India + Global Festive & Seasonal Calendar (2025–2027).
 * Used to separate genuine SEO drops/gains from recurring festive/seasonal demand swings.
 */
export const FESTIVE_SEASONAL_CALENDAR: FestiveEventDef[] = [
  // 2025
  { id: "ny-2025", name: "New Year & Winter Sale", region: "Global", category: "Festive", startDate: "2025-01-01", endDate: "2025-01-07", prepLeadDays: 21 },
  { id: "rep-2025", name: "Republic Day Week", region: "India", category: "Festive", startDate: "2025-01-22", endDate: "2025-01-28", prepLeadDays: 14 },
  { id: "holi-2025", name: "Holi Festival", region: "India", category: "Festive", startDate: "2025-03-10", endDate: "2025-03-17", prepLeadDays: 21 },
  { id: "fy-2025", name: "FY-End & Tax Season", region: "India", category: "Seasonal", startDate: "2025-03-20", endDate: "2025-03-31", prepLeadDays: 21 },
  { id: "ind-2025", name: "Independence Day & Freedom Sale", region: "India", category: "Festive", startDate: "2025-08-10", endDate: "2025-08-17", prepLeadDays: 21 },
  { id: "nav-2025", name: "Navratri & Dussehra", region: "India", category: "Festive", startDate: "2025-09-22", endDate: "2025-10-03", prepLeadDays: 28 },
  { id: "diwali-2025", name: "Diwali & Dhanteras Peak", region: "India", category: "Festive", startDate: "2025-10-15", endDate: "2025-10-25", prepLeadDays: 35 },
  { id: "bfcm-2025", name: "Black Friday & Cyber Monday", region: "Global", category: "Shopping", startDate: "2025-11-24", endDate: "2025-12-02", prepLeadDays: 30 },
  { id: "xmas-2025", name: "Christmas & Year-End", region: "Global", category: "Festive", startDate: "2025-12-20", endDate: "2025-12-31", prepLeadDays: 28 },
  // 2026
  { id: "ny-2026", name: "New Year & Winter Sale", region: "Global", category: "Festive", startDate: "2026-01-01", endDate: "2026-01-07", prepLeadDays: 21 },
  { id: "rep-2026", name: "Republic Day Week", region: "India", category: "Festive", startDate: "2026-01-22", endDate: "2026-01-28", prepLeadDays: 14 },
  { id: "holi-2026", name: "Holi Festival", region: "India", category: "Festive", startDate: "2026-03-01", endDate: "2026-03-07", prepLeadDays: 21 },
  { id: "fy-2026", name: "FY-End & Tax Season", region: "India", category: "Seasonal", startDate: "2026-03-20", endDate: "2026-03-31", prepLeadDays: 21 },
  { id: "summer-2026", name: "Summer Travel & Peak Demand", region: "India", category: "Seasonal", startDate: "2026-05-01", endDate: "2026-05-31", prepLeadDays: 30 },
  { id: "ind-2026", name: "Independence Day & Freedom Sale", region: "India", category: "Festive", startDate: "2026-08-10", endDate: "2026-08-17", prepLeadDays: 21 },
  { id: "nav-2026", name: "Navratri & Dussehra", region: "India", category: "Festive", startDate: "2026-10-11", endDate: "2026-10-21", prepLeadDays: 28 },
  { id: "diwali-2026", name: "Diwali & Dhanteras Peak", region: "India", category: "Festive", startDate: "2026-11-04", endDate: "2026-11-14", prepLeadDays: 35 },
  { id: "bfcm-2026", name: "Black Friday & Cyber Monday", region: "Global", category: "Shopping", startDate: "2026-11-23", endDate: "2026-12-01", prepLeadDays: 30 },
  { id: "xmas-2026", name: "Christmas & Year-End", region: "Global", category: "Festive", startDate: "2026-12-20", endDate: "2026-12-31", prepLeadDays: 28 },
  // 2027
  { id: "ny-2027", name: "New Year & Winter Sale", region: "Global", category: "Festive", startDate: "2027-01-01", endDate: "2027-01-07", prepLeadDays: 21 },
  { id: "rep-2027", name: "Republic Day Week", region: "India", category: "Festive", startDate: "2027-01-22", endDate: "2027-01-28", prepLeadDays: 14 },
  { id: "holi-2027", name: "Holi Festival", region: "India", category: "Festive", startDate: "2027-03-19", endDate: "2027-03-25", prepLeadDays: 21 },
];

function addDays(dateStr: string, delta: number): string {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function diffDays(a: string, b: string): number {
  const da = new Date(a + "T00:00:00Z").getTime();
  const db = new Date(b + "T00:00:00Z").getTime();
  return Math.round((da - db) / (1000 * 60 * 60 * 24));
}

export interface FestiveEventImpact {
  id: string;
  name: string;
  region: "India" | "Global";
  category: "Festive" | "Seasonal" | "Shopping";
  startDate: string;
  endDate: string;
  daysCovered: number;
  preBaselineAvgClicks: number;
  festiveAvgClicks: number;
  postAvgClicks: number;
  festiveTotalClicks: number;
  liftPct: number;
  postNormalizationPct: number;
  verdict: "FESTIVE_SURGE" | "FESTIVE_DIP" | "NEUTRAL";
  aiInterpretation: string;
}

export interface MonthlySeasonalityRow {
  month: string; // YYYY-MM
  days: number;
  totalClicks: number;
  totalImpressions: number;
  avgDailyClicks: number;
  seasonalityIndex: number; // 100 = site average
  vsSiteAvgPct: number;
  classification: "PEAK_SEASON" | "LOW_SEASON" | "BASELINE";
}

export interface UpcomingFestiveAlert {
  id: string;
  name: string;
  region: "India" | "Global";
  startDate: string;
  daysAway: number;
  historicalLiftPct: number | null;
  recommendation: string;
}

/**
 * Pure helper: analyzes historical daily GSC totals to identify monthly seasonality
 * and festive/seasonal window lift or normalization dips.
 */
export function analyzeSeasonalAndFestive(
  dailyTotals: Array<{ date: string; clicks: number; impressions: number }>,
  referenceDate?: string
) {
  const sorted = [...dailyTotals].sort((a, b) => a.date.localeCompare(b.date));
  const latestDate = referenceDate ?? sorted[sorted.length - 1]?.date ?? new Date().toISOString().slice(0, 10);
  const overallAvgDailyClicks =
    sorted.length > 0
      ? sorted.reduce((s, d) => s + d.clicks, 0) / sorted.length
      : 0;

  // 1. Month-by-month seasonality index
  const monthMap = new Map<string, { days: number; clicks: number; impressions: number }>();
  for (const d of sorted) {
    const m = d.date.slice(0, 7);
    const cur = monthMap.get(m) ?? { days: 0, clicks: 0, impressions: 0 };
    cur.days += 1;
    cur.clicks += d.clicks;
    cur.impressions += d.impressions;
    monthMap.set(m, cur);
  }

  const monthlySeasonality: MonthlySeasonalityRow[] = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, stats]) => {
      const avgDailyClicks = stats.days > 0 ? stats.clicks / stats.days : 0;
      const seasonalityIndex =
        overallAvgDailyClicks > 0
          ? Math.round((avgDailyClicks / overallAvgDailyClicks) * 100)
          : 100;
      const vsSiteAvgPct = seasonalityIndex - 100;
      const classification: MonthlySeasonalityRow["classification"] =
        seasonalityIndex >= 112
          ? "PEAK_SEASON"
          : seasonalityIndex <= 88
            ? "LOW_SEASON"
            : "BASELINE";
      return {
        month,
        days: stats.days,
        totalClicks: stats.clicks,
        totalImpressions: stats.impressions,
        avgDailyClicks: Math.round(avgDailyClicks),
        seasonalityIndex,
        vsSiteAvgPct,
        classification,
      };
    });

  // 2. Observed festive / seasonal window impacts
  const observedEvents: FestiveEventImpact[] = [];
  for (const ev of FESTIVE_SEASONAL_CALENDAR) {
    const inWindow = sorted.filter(
      (d) => d.date >= ev.startDate && d.date <= ev.endDate
    );
    if (inWindow.length < 3) continue; // Only report events actually covered in stored history

    const preStart = addDays(ev.startDate, -14);
    const preEnd = addDays(ev.startDate, -1);
    const postStart = addDays(ev.endDate, 1);
    const postEnd = addDays(ev.endDate, 14);

    const preDays = sorted.filter((d) => d.date >= preStart && d.date <= preEnd);
    const postDays = sorted.filter((d) => d.date >= postStart && d.date <= postEnd);

    const festiveTotalClicks = inWindow.reduce((s, d) => s + d.clicks, 0);
    const festiveAvg = festiveTotalClicks / inWindow.length;
    const preAvg =
      preDays.length > 0
        ? preDays.reduce((s, d) => s + d.clicks, 0) / preDays.length
        : overallAvgDailyClicks;
    const postAvg =
      postDays.length > 0
        ? postDays.reduce((s, d) => s + d.clicks, 0) / postDays.length
        : 0;

    const liftPct = computeDeltaPct(festiveAvg, preAvg);
    const postNormalizationPct = postDays.length > 0 ? computeDeltaPct(postAvg, festiveAvg) : 0;

    const verdict: FestiveEventImpact["verdict"] =
      liftPct >= 10 ? "FESTIVE_SURGE" : liftPct <= -10 ? "FESTIVE_DIP" : "NEUTRAL";

    const aiInterpretation =
      verdict === "FESTIVE_SURGE"
        ? `Strong seasonal surge (+${liftPct.toFixed(1)}% daily clicks vs 14d pre-baseline).${
            postNormalizationPct <= -10
              ? ` Subsequent ${postNormalizationPct.toFixed(1)}% cool-down is expected post-festive normalization — not an SEO penalty.`
              : " Momentum held well after the event."
          }`
        : verdict === "FESTIVE_DIP"
          ? `Holiday slowdown (${liftPct.toFixed(1)}% vs prior 14d baseline), typical for B2B or weekday-heavy search demand during ${ev.name}.`
          : `Demand remained steady (${liftPct >= 0 ? "+" : ""}${liftPct.toFixed(1)}%) through ${ev.name} relative to the 14d baseline.`;

    observedEvents.push({
      id: ev.id,
      name: ev.name,
      region: ev.region,
      category: ev.category,
      startDate: ev.startDate,
      endDate: ev.endDate,
      daysCovered: inWindow.length,
      preBaselineAvgClicks: Math.round(preAvg),
      festiveAvgClicks: Math.round(festiveAvg),
      postAvgClicks: Math.round(postAvg),
      festiveTotalClicks,
      liftPct,
      postNormalizationPct,
      verdict,
      aiInterpretation,
    });
  }

  // Sort most recent first
  observedEvents.sort((a, b) => b.startDate.localeCompare(a.startDate));

  // 3. Upcoming festive windows (next 60 days from latestDate)
  const upcomingEvents: UpcomingFestiveAlert[] = FESTIVE_SEASONAL_CALENDAR.filter((ev) => {
    const away = diffDays(ev.startDate, latestDate);
    return away >= 0 && away <= 60;
  })
    .map((ev) => {
      const away = diffDays(ev.startDate, latestDate);
      const priorMatch = observedEvents.find((o) => o.name === ev.name);
      const historicalLiftPct = priorMatch ? priorMatch.liftPct : null;
      const recommendation =
        historicalLiftPct !== null && historicalLiftPct >= 10
          ? `Historically drove +${historicalLiftPct.toFixed(1)}% daily clicks. Refresh landing pages, offers, and internal links at least ${Math.min(away, 14)} days before ${ev.startDate}.`
          : historicalLiftPct !== null && historicalLiftPct <= -10
            ? `Historically saw a ${historicalLiftPct.toFixed(1)}% holiday dip. Brief the client proactively so stakeholders expect the seasonal lull.`
            : `Upcoming ${ev.region} ${ev.category.toLowerCase()} window starting ${ev.startDate}. Monitor branded and commercial queries for early seasonal ramp.`;

      return {
        id: ev.id,
        name: ev.name,
        region: ev.region,
        startDate: ev.startDate,
        daysAway: away,
        historicalLiftPct,
        recommendation,
      };
    })
    .sort((a, b) => a.daysAway - b.daysAway);

  const peakMonth = [...monthlySeasonality].sort(
    (a, b) => b.seasonalityIndex - a.seasonalityIndex
  )[0];
  const troughMonth = [...monthlySeasonality].sort(
    (a, b) => a.seasonalityIndex - b.seasonalityIndex
  )[0];

  return {
    dateRange:
      sorted.length > 0
        ? `${sorted[0].date} to ${sorted[sorted.length - 1].date}`
        : "No historical data",
    daysAnalyzed: sorted.length,
    overallAvgDailyClicks: Math.round(overallAvgDailyClicks),
    peakMonth: peakMonth ?? null,
    troughMonth: troughMonth ?? null,
    monthlySeasonality,
    observedEvents,
    upcomingEvents,
    surgeCount: observedEvents.filter((e) => e.verdict === "FESTIVE_SURGE").length,
    dipCount: observedEvents.filter((e) => e.verdict === "FESTIVE_DIP").length,
  };
}

export async function getSeasonalFestiveIntelligence(
  user: AuthContext,
  siteId: string
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const dailyTotals = await prisma.gscDailyTotal.findMany({
    where: { siteId, searchType: "WEB", isProvisional: false },
    orderBy: { date: "asc" },
    select: { date: true, clicks: true, impressions: true },
  });

  return analyzeSeasonalAndFestive(dailyTotals);
}
