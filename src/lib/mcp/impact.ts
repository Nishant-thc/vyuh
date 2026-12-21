import { prisma } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/rbac";
import {
  GOOGLE_SEARCH_UPDATES,
  getLatestFinalGscDate,
  resolveAuthorizedSite,
} from "@/lib/mcp/client-rules";
import { executeGscLiveQuery, executeGa4LiveReport } from "@/lib/mcp/live-tools";
import { normalizeSiloUrl } from "@/lib/mcp/silos";
import { mcpStructuredError } from "@/lib/mcp/undo";

function addDaysStr(dateStr: string, delta: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export async function getImpactReport(
  user: AuthContext,
  args: {
    siteId: string;
    siloId?: string;
    urls?: string[];
    changeLogId?: string;
    mode: "since_live" | "before_after" | "period";
    windowDays?: number;
    startDate?: string;
    endDate?: string;
    compareStartDate?: string;
    compareEndDate?: string;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const windowDays = Math.min(180, Math.max(7, Number(args.windowDays ?? 28)));
  const latestFinal = getLatestFinalGscDate().date;

  let targetUrls: string[] = args.urls ?? [];
  let pivotDate: string | null = null;
  let siloName: string | null = null;

  if (args.siloId) {
    const silo = await prisma.trackedGroup.findFirst({
      where: { id: args.siloId, siteId: site.id, deletedAt: null },
    });
    if (!silo) {
      return mcpStructuredError("SILO_NOT_FOUND", `Silo "${args.siloId}" not found on ${site.hostname}.`);
    }
    siloName = silo.name;
    targetUrls = JSON.parse(silo.itemsJson) as string[];
    pivotDate = silo.launchDate;
  } else if (args.changeLogId) {
    const cl = await prisma.pageChangeLog.findFirst({
      where: { id: args.changeLogId, siteId: site.id },
    });
    if (!cl) {
      return mcpStructuredError("CHANGELOG_NOT_FOUND", `Change log "${args.changeLogId}" not found.`);
    }
    targetUrls = JSON.parse(cl.urlsJson) as string[];
    pivotDate = cl.date;
  }

  if (targetUrls.length === 0) {
    return mcpStructuredError("NO_TARGET_URLS", "Provide siloId, changeLogId, or urls[] for get_impact.");
  }

  let curStart: string;
  let curEnd: string;
  let prevStart: string | undefined;
  let prevEnd: string | undefined;

  if (args.mode === "period") {
    curStart = args.startDate ?? addDaysStr(latestFinal, -windowDays + 1);
    curEnd = args.endDate ?? latestFinal;
    prevStart = args.compareStartDate ?? addDaysStr(curStart, -windowDays);
    prevEnd = args.compareEndDate ?? addDaysStr(curStart, -1);
  } else if (args.mode === "before_after") {
    const anchor = pivotDate ?? addDaysStr(latestFinal, -windowDays);
    curStart = anchor;
    curEnd = addDaysStr(anchor, windowDays - 1) > latestFinal ? latestFinal : addDaysStr(anchor, windowDays - 1);
    prevStart = addDaysStr(anchor, -windowDays);
    prevEnd = addDaysStr(anchor, -1);
  } else {
    // since_live
    curStart = pivotDate ?? addDaysStr(latestFinal, -windowDays + 1);
    curEnd = latestFinal;
  }

  const escaped = targetUrls.slice(0, 100).map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const gscLive = (await executeGscLiveQuery(user, {
    siteId: site.id,
    startDate: curStart,
    endDate: curEnd,
    ...(prevStart && prevEnd ? { compareStartDate: prevStart, compareEndDate: prevEnd } : {}),
    dimensions: ["page"],
    dimensionFilterGroups: [
      { filters: [{ dimension: "page", operator: "includingRegex", expression: escaped.join("|") }] },
    ],
    rowLimit: 500,
    includeTotals: true,
    compact: false,
  })) as {
    current?: { rows?: Array<{ keys?: string[]; clicks?: number; impressions?: number; position?: number }> };
    previous?: { rows?: Array<{ keys?: string[]; clicks?: number; impressions?: number; position?: number }> };
  };

  const curMap = new Map<string, { clicks: number; impressions: number; position: number }>();
  for (const r of gscLive.current?.rows ?? []) {
    if (!r.keys?.[0]) continue;
    curMap.set(normalizeSiloUrl(r.keys[0]), {
      clicks: Number(r.clicks ?? 0),
      impressions: Number(r.impressions ?? 0),
      position: Number(r.position ?? 0),
    });
  }

  const prevMap = new Map<string, { clicks: number; impressions: number; position: number }>();
  for (const r of gscLive.previous?.rows ?? []) {
    if (!r.keys?.[0]) continue;
    prevMap.set(normalizeSiloUrl(r.keys[0]), {
      clicks: Number(r.clicks ?? 0),
      impressions: Number(r.impressions ?? 0),
      position: Number(r.position ?? 0),
    });
  }

  // GA4 organic & AI sessions if connected
  const ga4Map = new Map<string, { sessions: number; keyEvents: number }>();
  if (site.ga4Property) {
    try {
      const ga4Res = (await executeGa4LiveReport(user, {
        siteId: site.id,
        startDate: curStart,
        endDate: curEnd,
        dimensions: ["landingPagePlusQueryString"],
        metrics: ["sessions", "keyEvents"],
        limit: 500,
        compact: false,
      })) as { rows?: Array<Record<string, unknown>> };
      for (const r of ga4Res.rows ?? []) {
        const p = normalizeSiloUrl(String(r.landingPagePlusQueryString ?? ""));
        const cur = ga4Map.get(p) ?? { sessions: 0, keyEvents: 0 };
        cur.sessions += Number(r.sessions ?? 0);
        cur.keyEvents += Number(r.keyEvents ?? 0);
        ga4Map.set(p, cur);
      }
    } catch {
      // ignore if GA4 unavailable
    }
  }

  // GenAI facts + Change logs + Annotations inside window
  const [genAiRows, changeLogs, annotations] = await Promise.all([
    prisma.gscGenerativeAiDailyFact.groupBy({
      by: ["pageUrl"],
      where: { siteId: site.id, pageUrl: { in: targetUrls }, date: { gte: curStart, lte: curEnd } },
      _sum: { clicks: true, impressions: true },
    }),
    prisma.pageChangeLog.findMany({
      where: { siteId: site.id, date: { gte: prevStart ?? curStart, lte: curEnd } },
      orderBy: { date: "desc" },
      take: 25,
    }),
    prisma.annotation.findMany({
      where: { siteId: site.id, date: { gte: prevStart ?? curStart, lte: curEnd } },
    }),
  ]);

  const genAiMap = new Map(
    genAiRows.map((g) => [normalizeSiloUrl(g.pageUrl), { clicks: g._sum.clicks ?? 0, impressions: g._sum.impressions ?? 0 }])
  );

  const googleUpdatesInWindow = GOOGLE_SEARCH_UPDATES.filter(
    (u) => u.date >= (prevStart ?? curStart) && u.date <= curEnd
  );

  let totalCurClicks = 0;
  let totalPrevClicks = 0;
  let totalCurImpr = 0;
  let totalPrevImpr = 0;
  let totalGa4Sessions = 0;
  let totalGa4KeyEvents = 0;

  const perItem = targetUrls.map((url) => {
    const norm = normalizeSiloUrl(url);
    const pathOnly = norm.replace(/^https?:\/\/[^/]+/, "") || "/";
    const cur = curMap.get(norm) ?? { clicks: 0, impressions: 0, position: 0 };
    const prev = prevMap.get(norm);
    const ga4 = ga4Map.get(pathOnly) ?? ga4Map.get(norm);
    const genAi = genAiMap.get(norm);

    totalCurClicks += cur.clicks;
    totalCurImpr += cur.impressions;
    if (prev) {
      totalPrevClicks += prev.clicks;
      totalPrevImpr += prev.impressions;
    }
    if (ga4) {
      totalGa4Sessions += ga4.sessions;
      totalGa4KeyEvents += ga4.keyEvents;
    }

    return {
      url,
      current: cur,
      ...(prev ? { previous: prev, clickDelta: cur.clicks - prev.clicks } : {}),
      ...(ga4 ? { ga4 } : {}),
      ...(genAi ? { genAi } : {}),
    };
  });

  return {
    meta: {
      source: "live",
      mode: args.mode,
      currentWindow: `${curStart} to ${curEnd}`,
      ...(prevStart && prevEnd ? { comparisonWindow: `${prevStart} to ${prevEnd}` } : {}),
      siloName,
      itemCount: targetUrls.length,
    },
    totals: {
      gscClicks: totalCurClicks,
      gscImpressions: totalCurImpr,
      ...(prevStart ? { prevGscClicks: totalPrevClicks, clickDelta: totalCurClicks - totalPrevClicks } : {}),
      ...(site.ga4Property ? { ga4Sessions: totalGa4Sessions, ga4KeyEvents: totalGa4KeyEvents } : {}),
    },
    confidenceNotes: [
      ...googleUpdatesInWindow.map((u) => `Google ${u.category} Update (${u.date}): ${u.name}`),
      ...annotations.map((a) => `Site Annotation (${a.date}): ${a.title}`),
    ],
    changeLogsInWindow: changeLogs.map((c) => ({ date: c.date, category: c.category, note: c.note })),
    items: perItem,
  };
}

export async function getSiloTrend(
  user: AuthContext,
  args: {
    siteId: string;
    siloId: string;
    grain?: "daily" | "weekly";
    startDate?: string;
    endDate?: string;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const silo = await prisma.trackedGroup.findFirst({
    where: { id: args.siloId, siteId: site.id, deletedAt: null },
  });
  if (!silo) {
    return mcpStructuredError("SILO_NOT_FOUND", `Silo "${args.siloId}" not found.`);
  }
  const items = JSON.parse(silo.itemsJson) as string[];
  const end = args.endDate ?? getLatestFinalGscDate().date;
  const start = args.startDate ?? addDaysStr(end, -27);
  const escaped = items.slice(0, 100).map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const dim = silo.groupType === "KEYWORD_GROUP" ? "query" : "page";

  const live = (await executeGscLiveQuery(user, {
    siteId: site.id,
    startDate: start,
    endDate: end,
    dimensions: ["date"],
    ...(escaped.length > 0
      ? {
          dimensionFilterGroups: [
            { filters: [{ dimension: dim, operator: "includingRegex", expression: escaped.join("|") }] },
          ],
        }
      : {}),
    rowLimit: 500,
    includeTotals: true,
    compact: false,
  })) as { current?: { rows?: Array<{ keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }> } };

  const daily = (live.current?.rows ?? [])
    .map((r) => ({
      date: r.keys?.[0] ?? "",
      clicks: Number(r.clicks ?? 0),
      impressions: Number(r.impressions ?? 0),
      position: Number(r.position ?? 0),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (args.grain === "weekly") {
    const weeks: Array<{ weekStart: string; clicks: number; impressions: number }> = [];
    for (let i = 0; i < daily.length; i += 7) {
      const slice = daily.slice(i, i + 7);
      weeks.push({
        weekStart: slice[0].date,
        clicks: slice.reduce((s, d) => s + d.clicks, 0),
        impressions: slice.reduce((s, d) => s + d.impressions, 0),
      });
    }
    return { siloId: silo.id, siloName: silo.name, grain: "weekly", dateRange: `${start} to ${end}`, series: weeks };
  }

  return { siloId: silo.id, siloName: silo.name, grain: "daily", dateRange: `${start} to ${end}`, series: daily };
}
