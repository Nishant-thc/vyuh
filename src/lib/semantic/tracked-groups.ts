import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import {
  computeCtr,
  computeDeltaPct,
  computeWeightedPosition,
} from "./metrics";
import { resolveSiteDateWindow } from "./queries";

export type TrackedGroupType = "KEYWORD_GROUP" | "PAGE_GROUP";
export type TrackedMatchMode = "EXACT" | "CONTAINS";

export interface SiloEarlyAlert {
  severity: "HIGH" | "MEDIUM" | "GOOD_NEWS";
  title: string;
  detail: string;
}

export interface TrackedGroupSummary {
  id: string;
  siteId: string;
  name: string;
  groupType: TrackedGroupType;
  description: string | null;
  matchMode: TrackedMatchMode;
  tags: string[];
  launchDate: string | null;
  alertDropPct: number;
  primaryMetric: string;
  targetCountry: string;
  targetDevice: string;
  configuredCount: number;
  matchedCount: number;
  coveragePct: number;
  current: {
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  };
  previous: {
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  };
  deltas: {
    clicksPct: number;
    impressionsPct: number;
    positionDelta: number; // negative = improved
  };
  quickWinsCount: number;
  earlyAlerts: SiloEarlyAlert[];
  sparkline: number[];
}

function safeParseArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((x) => String(x).trim()).filter(Boolean);
    }
  } catch {
    // ignore
  }
  return [];
}

function normalizeUrlForMatch(input: string): string {
  let s = input.trim().toLowerCase();
  try {
    if (s.startsWith("http://") || s.startsWith("https://")) {
      s = new URL(s).pathname.toLowerCase();
    }
  } catch {
    // ignore
  }
  if (!s.startsWith("/")) s = `/${s}`;
  if (s.length > 1 && s.endsWith("/")) s = s.slice(0, -1);
  return s;
}

/**
 * Pure helper: checks whether a GSC query matches any configured keyword in a silo.
 */
export function matchKeywordToSilo(
  query: string,
  configuredItems: string[],
  matchMode: TrackedMatchMode
): string | null {
  const qLower = query.trim().toLowerCase();
  for (const item of configuredItems) {
    const target = item.trim().toLowerCase();
    if (!target) continue;
    if (matchMode === "EXACT") {
      if (qLower === target) return item;
    } else {
      if (qLower === target || qLower.includes(target)) return item;
    }
  }
  return null;
}

/**
 * Pure helper: checks whether a GSC pageUrl matches any configured page/path in a silo.
 */
export function matchPageToSilo(
  pageUrl: string,
  configuredItems: string[],
  matchMode: TrackedMatchMode
): string | null {
  const normPage = normalizeUrlForMatch(pageUrl);
  for (const item of configuredItems) {
    const normTarget = normalizeUrlForMatch(item);
    if (!normTarget) continue;
    if (matchMode === "EXACT") {
      if (normPage === normTarget) return item;
    } else {
      if (normPage === normTarget || normPage.includes(normTarget)) return item;
    }
  }
  return null;
}

function computeSiloEarlyAlerts(params: {
  name: string;
  currentClicks: number;
  previousClicks: number;
  clicksPct: number;
  positionDelta: number;
  alertDropPct: number;
  configuredCount: number;
  matchedCount: number;
}): SiloEarlyAlert[] {
  const alerts: SiloEarlyAlert[] = [];

  if (params.previousClicks >= 15 && params.clicksPct <= -params.alertDropPct) {
    alerts.push({
      severity: "HIGH",
      title: `Clicks down ${Math.abs(params.clicksPct).toFixed(1)}% in "${params.name}"`,
      detail: `Dropped from ${params.previousClicks} to ${params.currentClicks} clicks vs prior window (alert threshold: -${params.alertDropPct}%).`,
    });
  } else if (params.currentClicks >= 15 && params.clicksPct >= 20) {
    alerts.push({
      severity: "GOOD_NEWS",
      title: `Impact win: +${params.clicksPct.toFixed(1)}% clicks in "${params.name}"`,
      detail: `Gained +${params.currentClicks - params.previousClicks} clicks vs prior period.`,
    });
  }

  if (params.positionDelta >= 1.5 && params.currentClicks >= 5) {
    alerts.push({
      severity: "MEDIUM",
      title: `Average position slipped by +${params.positionDelta.toFixed(1)} spots`,
      detail: `Early ranking drift detected inside this silo before major traffic loss.`,
    });
  }

  if (params.configuredCount >= 5 && params.matchedCount < params.configuredCount * 0.5) {
    alerts.push({
      severity: "MEDIUM",
      title: `${params.configuredCount - params.matchedCount} of ${params.configuredCount} items have 0 impressions`,
      detail: `Check indexing status or content relevance for unranked targets in this group.`,
    });
  }

  return alerts;
}

/**
 * Lists all custom Keyword Groups & Page Groups for a site with live silo metrics,
 * quick-win counts, early alerts, and inline sparklines.
 */
export async function listSiteTrackedGroups(
  user: AuthContext,
  siteId: string,
  days = 28
): Promise<{
  dateRange: string;
  comparisonRange: string;
  days: number;
  groups: TrackedGroupSummary[];
}> {
  await assertSiteAccess(user, siteId, "view_analytics");
  const safeDays = [7, 28, 60, 90].includes(days) ? days : 28;
  const win = await resolveSiteDateWindow(siteId, safeDays);

  const groups = await prisma.trackedGroup.findMany({
    where: { siteId, groupType: { in: ["KEYWORD_GROUP", "PAGE_GROUP"] } },
    orderBy: { createdAt: "desc" },
  });

  if (groups.length === 0) {
    return {
      dateRange: `${win.currentStart} to ${win.currentEnd}`,
      comparisonRange: `${win.previousStart} to ${win.previousEnd}`,
      days: safeDays,
      groups: [],
    };
  }

  const hasKeywordGroups = groups.some((g) => g.groupType === "KEYWORD_GROUP");
  const hasPageGroups = groups.some((g) => g.groupType === "PAGE_GROUP");

  const [queryFacts, pageFacts] = await Promise.all([
    hasKeywordGroups
      ? prisma.gscQueryFact.findMany({
          where: {
            siteId,
            searchType: "WEB",
            date: { gte: win.previousStart, lte: win.currentEnd },
            isProvisional: false,
          },
          select: {
            date: true,
            query: true,
            clicks: true,
            impressions: true,
            positionSum: true,
          },
        })
      : Promise.resolve([]),
    hasPageGroups
      ? prisma.gscPageFact.findMany({
          where: {
            siteId,
            date: { gte: win.previousStart, lte: win.currentEnd },
            isProvisional: false,
          },
          select: {
            date: true,
            pageUrl: true,
            clicks: true,
            impressions: true,
            positionSum: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const summaries: TrackedGroupSummary[] = groups.map((g) => {
    const configured = safeParseArray(g.itemsJson);
    const tags = safeParseArray(g.tagsJson);
    const matchMode: TrackedMatchMode =
      g.matchMode === "EXACT" ? "EXACT" : "CONTAINS";
    const groupType: TrackedGroupType =
      g.groupType === "PAGE_GROUP" ? "PAGE_GROUP" : "KEYWORD_GROUP";

    let curClicks = 0;
    let curImpr = 0;
    let curPosSum = 0;
    let prevClicks = 0;
    let prevImpr = 0;
    let prevPosSum = 0;

    const matchedConfigured = new Set<string>();
    const dailyMap = new Map<string, number>();
    const perItemCur = new Map<
      string,
      { clicks: number; impressions: number; positionSum: number }
    >();

    if (groupType === "KEYWORD_GROUP") {
      for (const f of queryFacts) {
        const hit = matchKeywordToSilo(f.query, configured, matchMode);
        if (!hit) continue;
        matchedConfigured.add(hit);
        if (f.date >= win.currentStart) {
          curClicks += f.clicks;
          curImpr += f.impressions;
          curPosSum += f.positionSum;
          dailyMap.set(f.date, (dailyMap.get(f.date) ?? 0) + f.clicks);
          const it = perItemCur.get(f.query) ?? {
            clicks: 0,
            impressions: 0,
            positionSum: 0,
          };
          it.clicks += f.clicks;
          it.impressions += f.impressions;
          it.positionSum += f.positionSum;
          perItemCur.set(f.query, it);
        } else {
          prevClicks += f.clicks;
          prevImpr += f.impressions;
          prevPosSum += f.positionSum;
        }
      }
    } else {
      for (const f of pageFacts) {
        const hit = matchPageToSilo(f.pageUrl, configured, matchMode);
        if (!hit) continue;
        matchedConfigured.add(hit);
        if (f.date >= win.currentStart) {
          curClicks += f.clicks;
          curImpr += f.impressions;
          curPosSum += f.positionSum;
          dailyMap.set(f.date, (dailyMap.get(f.date) ?? 0) + f.clicks);
          const it = perItemCur.get(f.pageUrl) ?? {
            clicks: 0,
            impressions: 0,
            positionSum: 0,
          };
          it.clicks += f.clicks;
          it.impressions += f.impressions;
          it.positionSum += f.positionSum;
          perItemCur.set(f.pageUrl, it);
        } else {
          prevClicks += f.clicks;
          prevImpr += f.impressions;
          prevPosSum += f.positionSum;
        }
      }
    }

    const curPos = computeWeightedPosition(curPosSum, curImpr);
    const prevPos = computeWeightedPosition(prevPosSum, prevImpr);
    const clicksPct = computeDeltaPct(curClicks, prevClicks);
    const impressionsPct = computeDeltaPct(curImpr, prevImpr);
    const positionDelta = prevPos > 0 && curPos > 0 ? curPos - prevPos : 0;

    // Count quick wins (pos 4..20 with >= 50 impressions)
    let quickWinsCount = 0;
    for (const it of perItemCur.values()) {
      const pos = computeWeightedPosition(it.positionSum, it.impressions);
      if (it.impressions >= 50 && pos >= 4 && pos <= 20) {
        quickWinsCount++;
      }
    }

    const earlyAlerts = computeSiloEarlyAlerts({
      name: g.name,
      currentClicks: curClicks,
      previousClicks: prevClicks,
      clicksPct,
      positionDelta,
      alertDropPct: g.alertDropPct,
      configuredCount: configured.length,
      matchedCount: matchedConfigured.size,
    });

    const sparkline = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v)
      .slice(-14);

    return {
      id: g.id,
      siteId: g.siteId,
      name: g.name,
      groupType,
      description: g.description,
      matchMode,
      tags,
      launchDate: g.launchDate,
      alertDropPct: g.alertDropPct,
      primaryMetric: g.primaryMetric,
      targetCountry: g.targetCountry,
      targetDevice: g.targetDevice,
      configuredCount: configured.length,
      matchedCount: matchedConfigured.size,
      coveragePct:
        configured.length > 0
          ? Math.round((matchedConfigured.size / configured.length) * 100)
          : 0,
      current: {
        clicks: curClicks,
        impressions: curImpr,
        ctr: computeCtr(curClicks, curImpr),
        weightedPosition: curPos,
      },
      previous: {
        clicks: prevClicks,
        impressions: prevImpr,
        ctr: computeCtr(prevClicks, prevImpr),
        weightedPosition: prevPos,
      },
      deltas: {
        clicksPct,
        impressionsPct,
        positionDelta,
      },
      quickWinsCount,
      earlyAlerts,
      sparkline,
    };
  });

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    comparisonRange: `${win.previousStart} to ${win.previousEnd}`,
    days: safeDays,
    groups: summaries,
  };
}

/**
 * Full isolated silo drilldown for one custom Keyword Group or Page Group.
 */
export async function getTrackedGroupDetail(
  user: AuthContext,
  siteId: string,
  groupId: string,
  days = 28
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const safeDays = [7, 28, 60, 90].includes(days) ? days : 28;
  const win = await resolveSiteDateWindow(siteId, safeDays);

  const group = await prisma.trackedGroup.findFirstOrThrow({
    where: { id: groupId, siteId },
  });

  const configured = safeParseArray(group.itemsJson);
  const tags = safeParseArray(group.tagsJson);
  const matchMode: TrackedMatchMode =
    group.matchMode === "EXACT" ? "EXACT" : "CONTAINS";
  const groupType: TrackedGroupType =
    group.groupType === "PAGE_GROUP" ? "PAGE_GROUP" : "KEYWORD_GROUP";

  // Pull full non-provisional history if launchDate is configured so we can measure Before-vs-After ROI
  const earliestNeeded = group.launchDate
    ? group.launchDate < win.previousStart
      ? "2020-01-01"
      : win.previousStart
    : win.previousStart;

  const itemMap = new Map<
    string,
    {
      label: string;
      matchedRule: string;
      curClicks: number;
      curImpr: number;
      curPosSum: number;
      prevClicks: number;
      prevImpr: number;
      prevPosSum: number;
    }
  >();

  const dailySeriesMap = new Map<
    string,
    { date: string; clicks: number; impressions: number }
  >();

  let preLaunchClicks = 0;
  let postLaunchClicks = 0;
  const matchedConfigured = new Set<string>();

  if (groupType === "KEYWORD_GROUP") {
    const facts = await prisma.gscQueryFact.findMany({
      where: {
        siteId,
        searchType: "WEB",
        date: { gte: earliestNeeded, lte: win.currentEnd },
        isProvisional: false,
      },
      select: {
        date: true,
        query: true,
        clicks: true,
        impressions: true,
        positionSum: true,
      },
    });

    for (const f of facts) {
      const hit = matchKeywordToSilo(f.query, configured, matchMode);
      if (!hit) continue;
      if (group.launchDate) {
        if (f.date < group.launchDate) preLaunchClicks += f.clicks;
        else postLaunchClicks += f.clicks;
      }
      if (f.date < win.previousStart) continue;
      matchedConfigured.add(hit);

      const entry = itemMap.get(f.query) ?? {
        label: f.query,
        matchedRule: hit,
        curClicks: 0,
        curImpr: 0,
        curPosSum: 0,
        prevClicks: 0,
        prevImpr: 0,
        prevPosSum: 0,
      };
      if (f.date >= win.currentStart) {
        entry.curClicks += f.clicks;
        entry.curImpr += f.impressions;
        entry.curPosSum += f.positionSum;
        const dm = dailySeriesMap.get(f.date) ?? {
          date: f.date,
          clicks: 0,
          impressions: 0,
        };
        dm.clicks += f.clicks;
        dm.impressions += f.impressions;
        dailySeriesMap.set(f.date, dm);
      } else {
        entry.prevClicks += f.clicks;
        entry.prevImpr += f.impressions;
        entry.prevPosSum += f.positionSum;
      }
      itemMap.set(f.query, entry);
    }
  } else {
    const facts = await prisma.gscPageFact.findMany({
      where: {
        siteId,
        date: { gte: earliestNeeded, lte: win.currentEnd },
        isProvisional: false,
      },
      select: {
        date: true,
        pageUrl: true,
        clicks: true,
        impressions: true,
        positionSum: true,
      },
    });

    for (const f of facts) {
      const hit = matchPageToSilo(f.pageUrl, configured, matchMode);
      if (!hit) continue;
      if (group.launchDate) {
        if (f.date < group.launchDate) preLaunchClicks += f.clicks;
        else postLaunchClicks += f.clicks;
      }
      if (f.date < win.previousStart) continue;
      matchedConfigured.add(hit);

      const entry = itemMap.get(f.pageUrl) ?? {
        label: f.pageUrl,
        matchedRule: hit,
        curClicks: 0,
        curImpr: 0,
        curPosSum: 0,
        prevClicks: 0,
        prevImpr: 0,
        prevPosSum: 0,
      };
      if (f.date >= win.currentStart) {
        entry.curClicks += f.clicks;
        entry.curImpr += f.impressions;
        entry.curPosSum += f.positionSum;
        const dm = dailySeriesMap.get(f.date) ?? {
          date: f.date,
          clicks: 0,
          impressions: 0,
        };
        dm.clicks += f.clicks;
        dm.impressions += f.impressions;
        dailySeriesMap.set(f.date, dm);
      } else {
        entry.prevClicks += f.clicks;
        entry.prevImpr += f.impressions;
        entry.prevPosSum += f.positionSum;
      }
      itemMap.set(f.pageUrl, entry);
    }
  }

  const rows = Array.from(itemMap.values())
    .map((r) => {
      const curPos = computeWeightedPosition(r.curPosSum, r.curImpr);
      const prevPos = computeWeightedPosition(r.prevPosSum, r.prevImpr);
      const clicksDeltaPct = computeDeltaPct(r.curClicks, r.prevClicks);
      const status: "WINNING" | "QUICK_WIN" | "NEEDS_ATTENTION" | "STEADY" =
        r.curImpr >= 50 && curPos >= 4 && curPos <= 20
          ? "QUICK_WIN"
          : clicksDeltaPct >= 15 && r.curClicks >= 5
            ? "WINNING"
            : clicksDeltaPct <= -group.alertDropPct && r.prevClicks >= 10
              ? "NEEDS_ATTENTION"
              : "STEADY";

      return {
        label: r.label,
        matchedRule: r.matchedRule,
        clicks: r.curClicks,
        previousClicks: r.prevClicks,
        clicksDeltaPct,
        impressions: r.curImpr,
        ctr: computeCtr(r.curClicks, r.curImpr),
        weightedPosition: curPos,
        previousPosition: prevPos,
        status,
      };
    })
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);

  const unmatchedConfigured = configured.filter(
    (c) => !matchedConfigured.has(c)
  );

  const curClicks = rows.reduce((s, r) => s + r.clicks, 0);
  const curImpr = rows.reduce((s, r) => s + r.impressions, 0);
  const prevClicks = rows.reduce((s, r) => s + r.previousClicks, 0);
  const curPosSum = Array.from(itemMap.values()).reduce((s, r) => s + r.curPosSum, 0);
  const prevPosSum = Array.from(itemMap.values()).reduce((s, r) => s + r.prevPosSum, 0);
  const prevImpr = Array.from(itemMap.values()).reduce((s, r) => s + r.prevImpr, 0);

  const curPos = computeWeightedPosition(curPosSum, curImpr);
  const prevPos = computeWeightedPosition(prevPosSum, prevImpr);
  const clicksPct = computeDeltaPct(curClicks, prevClicks);
  const positionDelta = prevPos > 0 && curPos > 0 ? curPos - prevPos : 0;

  const earlyAlerts = computeSiloEarlyAlerts({
    name: group.name,
    currentClicks: curClicks,
    previousClicks: prevClicks,
    clicksPct,
    positionDelta,
    alertDropPct: group.alertDropPct,
    configuredCount: configured.length,
    matchedCount: matchedConfigured.size,
  });

  const quickWins = rows.filter((r) => r.status === "QUICK_WIN").slice(0, 15);
  const dailySeries = Array.from(dailySeriesMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    comparisonRange: `${win.previousStart} to ${win.previousEnd}`,
    days: safeDays,
    group: {
      id: group.id,
      siteId: group.siteId,
      name: group.name,
      groupType,
      description: group.description,
      matchMode,
      tags,
      launchDate: group.launchDate,
      alertDropPct: group.alertDropPct,
      primaryMetric: group.primaryMetric,
      targetCountry: group.targetCountry,
      targetDevice: group.targetDevice,
      configuredItems: configured,
      matchedCount: matchedConfigured.size,
      unmatchedConfigured,
    },
    kpis: {
      clicks: curClicks,
      previousClicks: prevClicks,
      clicksPct,
      impressions: curImpr,
      ctr: computeCtr(curClicks, curImpr),
      weightedPosition: curPos,
      positionDelta,
      quickWinsCount: quickWins.length,
    },
    launchImpact: group.launchDate
      ? {
          launchDate: group.launchDate,
          preLaunchClicks,
          postLaunchClicks,
          deltaPct: computeDeltaPct(postLaunchClicks, preLaunchClicks),
        }
      : null,
    earlyAlerts,
    quickWins,
    rows,
    dailySeries,
  };
}
