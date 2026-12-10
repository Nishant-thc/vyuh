import { prisma } from "@/lib/db";
import { assertPermission, type AuthContext } from "@/lib/auth/rbac";
import { computeDeltaPct, computeWeightedPosition } from "./metrics";

export interface IndustryCohortSummary {
  industry: string;
  siteCount: number;
  currentClicks: number;
  previousClicks: number;
  clicksDeltaPct: number;
  weightedPosition: number;
  status: "Expanding" | "Stable" | "Contracting";
}

export interface SynchronizedCrossClientEvent {
  date: string;
  direction: "DROP" | "SPIKE";
  affectedSiteCount: number;
  affectedIndustries: string[];
  avgShiftPct: number;
  headline: string;
}

export function detectSynchronizedEvents(
  dailyBySite: Map<
    string,
    {
      industry: string;
      rows: Array<{ date: string; clicks: number }>;
    }
  >,
  thresholdPct = 8
): SynchronizedCrossClientEvent[] {
  const dateSignals = new Map<
    string,
    Array<{ siteId: string; industry: string; shiftPct: number }>
  >();

  for (const [siteId, info] of dailyBySite.entries()) {
    const sorted = [...info.rows].sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 7; i < sorted.length; i++) {
      const baseline =
        sorted.slice(i - 7, i).reduce((s, r) => s + r.clicks, 0) / 7;
      if (baseline <= 0) continue;
      const shiftPct = ((sorted[i].clicks - baseline) / baseline) * 100;
      if (Math.abs(shiftPct) >= thresholdPct) {
        const list = dateSignals.get(sorted[i].date) ?? [];
        list.push({ siteId, industry: info.industry, shiftPct });
        dateSignals.set(sorted[i].date, list);
      }
    }
  }

  const events: SynchronizedCrossClientEvent[] = [];
  for (const [date, signals] of dateSignals.entries()) {
    const drops = signals.filter((s) => s.shiftPct <= -thresholdPct);
    const spikes = signals.filter((s) => s.shiftPct >= thresholdPct);

    if (drops.length >= 2) {
      const avg = drops.reduce((s, x) => s + x.shiftPct, 0) / drops.length;
      const industries = Array.from(new Set(drops.map((d) => d.industry)));
      events.push({
        date,
        direction: "DROP",
        affectedSiteCount: drops.length,
        affectedIndustries: industries,
        avgShiftPct: Number(avg.toFixed(1)),
        headline: `${drops.length} sites dropped simultaneously (${avg.toFixed(1)}% vs 7d baseline) — potential algorithm or SERP shift`,
      });
    } else if (spikes.length >= 2) {
      const avg = spikes.reduce((s, x) => s + x.shiftPct, 0) / spikes.length;
      const industries = Array.from(new Set(spikes.map((d) => d.industry)));
      events.push({
        date,
        direction: "SPIKE",
        affectedSiteCount: spikes.length,
        affectedIndustries: industries,
        avgShiftPct: Number(avg.toFixed(1)),
        headline: `${spikes.length} sites surged simultaneously (+${avg.toFixed(1)}% vs 7d baseline) — cross-client demand or SERP lift`,
      });
    }
  }

  return events.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
}

/**
 * Queries the common platform database (Supabase PostgreSQL in prod) across all
 * authorized projects to compute Industry Cohorts, Synchronized Multi-Client Events,
 * and the Per-Project Connected Accounts Alignment Matrix.
 */
export async function getIndustryAndCrossClientPulse(user: AuthContext) {
  assertPermission(user, "view_analytics");

  const sites = await prisma.site.findMany({
    where: { clientId: { in: user.authorizedClientIds } },
    include: {
      client: true,
      dailyTotals: {
        where: { searchType: "WEB", isProvisional: false },
        orderBy: { date: "asc" },
      },
      ga4Daily: { take: 1, select: { id: true } },
      bingDaily: { take: 1, select: { id: true } },
      cruxFacts: { take: 1, select: { id: true } },
      crawlerLogs: { take: 1, select: { id: true } },
    },
  });

  const industryMap = new Map<
    string,
    {
      siteCount: number;
      currentClicks: number;
      previousClicks: number;
      positionSum: number;
      impressions: number;
    }
  >();

  const dailyBySite = new Map<
    string,
    { industry: string; rows: Array<{ date: string; clicks: number }> }
  >();

  for (const site of sites) {
    const industry = site.client.industry || "General";
    const rows = site.dailyTotals;
    const recent28 = rows.slice(-28);
    const prev28 = rows.slice(-56, -28);

    const curClicks = recent28.reduce((s, r) => s + r.clicks, 0);
    const prevClicks = prev28.reduce((s, r) => s + r.clicks, 0);
    const posSum = recent28.reduce((s, r) => s + r.positionSum, 0);
    const imps = recent28.reduce((s, r) => s + r.impressions, 0);

    const ind = industryMap.get(industry) ?? {
      siteCount: 0,
      currentClicks: 0,
      previousClicks: 0,
      positionSum: 0,
      impressions: 0,
    };
    ind.siteCount += 1;
    ind.currentClicks += curClicks;
    ind.previousClicks += prevClicks;
    ind.positionSum += posSum;
    ind.impressions += imps;
    industryMap.set(industry, ind);

    dailyBySite.set(site.id, {
      industry,
      rows: rows.map((r) => ({ date: r.date, clicks: r.clicks })),
    });
  }

  const cohorts: IndustryCohortSummary[] = Array.from(industryMap.entries())
    .map(([industry, v]) => {
      const delta = computeDeltaPct(v.currentClicks, v.previousClicks);
      const status: IndustryCohortSummary["status"] =
        delta >= 5 ? "Expanding" : delta <= -5 ? "Contracting" : "Stable";
      return {
        industry,
        siteCount: v.siteCount,
        currentClicks: v.currentClicks,
        previousClicks: v.previousClicks,
        clicksDeltaPct: delta,
        weightedPosition: computeWeightedPosition(v.positionSum, v.impressions),
        status,
      };
    })
    .sort((a, b) => b.currentClicks - a.currentClicks);

  const synchronizedEvents = detectSynchronizedEvents(dailyBySite, 8);

  const projectAccountMatrix = sites.map((s) => ({
    siteId: s.id,
    clientName: s.client.name,
    industry: s.client.industry || "General",
    hostname: s.hostname,
    gscConnected: s.dailyTotals.length > 0,
    gscProperty: s.gscProperty,
    ga4Connected: Boolean(s.ga4Property) || s.ga4Daily.length > 0,
    bingConnected: Boolean(s.bingProperty) && s.bingDaily.length > 0,
    cruxConnected: s.cruxFacts.length > 0,
    serverLogsConnected: s.crawlerLogs.length > 0,
    logServerType: s.logServerType ?? (s.crawlerLogs.length > 0 ? "CLOUDFLARE" : null),
  }));

  return {
    cohorts,
    synchronizedEvents,
    projectAccountMatrix,
  };
}
