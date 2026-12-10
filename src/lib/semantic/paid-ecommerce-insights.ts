import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import {
  computeCtr,
  computeDeltaPct,
  computeWeightedPosition,
} from "./metrics";
import { resolveSiteDateWindow } from "./queries";
import type { CatalogInsightDef } from "./insight-catalog";

/**
 * Pure helper: evaluates Paid Search vs Organic Branded cannibalization risk.
 */
export function evaluatePaidCannibalization(params: {
  paidSessionsCurrent: number;
  paidSessionsPrevious: number;
  brandedClicksCurrent: number;
  brandedClicksPrevious: number;
  brandedCtrCurrent: number;
  brandedCtrPrevious: number;
  brandedImpressionsCurrent: number;
}) {
  const paidDeltaPct = computeDeltaPct(
    params.paidSessionsCurrent,
    params.paidSessionsPrevious
  );
  const brandedClicksDeltaPct = computeDeltaPct(
    params.brandedClicksCurrent,
    params.brandedClicksPrevious
  );
  const brandedCtrDeltaPts =
    (params.brandedCtrCurrent - params.brandedCtrPrevious) * 100;

  // Estimate displaced organic branded clicks if CTR dropped while paid search ran
  const expectedBrandedClicksAtPriorCtr = Math.round(
    params.brandedImpressionsCurrent * params.brandedCtrPrevious
  );
  const estimatedDisplacedClicks =
    params.paidSessionsCurrent > 0 && brandedCtrDeltaPts < -0.5
      ? Math.max(0, expectedBrandedClicksAtPriorCtr - params.brandedClicksCurrent)
      : 0;

  let riskLevel: "HIGH" | "MEDIUM" | "LOW" | "NO_PAID_DATA" = "LOW";
  let diagnosis =
    "Paid Search and Organic Branded traffic are co-existing without clear CTR erosion.";

  if (params.paidSessionsCurrent === 0 && params.paidSessionsPrevious === 0) {
    riskLevel = "NO_PAID_DATA";
    diagnosis =
      "No GA4 Paid Search sessions detected in this window. Connect GA4 with Paid Search data to monitor branded ad cannibalization.";
  } else if (
    (paidDeltaPct >= 15 && brandedClicksDeltaPct <= -5) ||
    (params.paidSessionsCurrent >= 50 && brandedCtrDeltaPts <= -2)
  ) {
    riskLevel = "HIGH";
    diagnosis = `Paid Search grew ${paidDeltaPct >= 0 ? "+" : ""}${paidDeltaPct.toFixed(1)}% while Organic Branded clicks changed ${brandedClicksDeltaPct.toFixed(1)}% (CTR ${brandedCtrDeltaPts.toFixed(2)} pts). Strong signal that branded PPC ads are absorbing organic branded clicks (~${estimatedDisplacedClicks} clicks).`;
  } else if (params.paidSessionsCurrent > 0 && brandedCtrDeltaPts < -0.5) {
    riskLevel = "MEDIUM";
    diagnosis = `Paid Search is active (${params.paidSessionsCurrent} sessions) and Organic Branded CTR softened by ${brandedCtrDeltaPts.toFixed(2)} pts. Review branded exact-match ad spend vs incremental lift.`;
  }

  return {
    paidDeltaPct,
    brandedClicksDeltaPct,
    brandedCtrDeltaPts,
    estimatedDisplacedClicks,
    riskLevel,
    diagnosis,
  };
}

/**
 * 1. Paid vs Organic Branded Cannibalization Intelligence
 */
export async function getPaidCannibalizationDetail(
  user: AuthContext,
  siteId: string,
  days = 28
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const safeDays = [7, 28, 60, 90].includes(days) ? days : 28;
  const win = await resolveSiteDateWindow(siteId, safeDays);

  const [ga4Channels, brandedQueries] = await Promise.all([
    prisma.ga4ChannelFact.findMany({
      where: {
        siteId,
        date: { gte: win.previousStart, lte: win.currentEnd },
      },
    }),
    prisma.gscQueryFact.findMany({
      where: {
        siteId,
        searchType: "WEB",
        isBranded: true,
        date: { gte: win.previousStart, lte: win.currentEnd },
        isProvisional: false,
      },
    }),
  ]);

  let paidCur = 0;
  let paidPrev = 0;
  let organicGa4Cur = 0;
  let paidKeyEventsCur = 0;
  let organicKeyEventsCur = 0;

  for (const c of ga4Channels) {
    const isPaid = /paid|cpc|ppc/i.test(c.channel) || /cpc|ppc|paid/i.test(c.sourceMedium);
    const isOrganic = /organic search/i.test(c.channel) || /google \/ organic/i.test(c.sourceMedium);
    if (c.date >= win.currentStart) {
      if (isPaid) {
        paidCur += c.sessions;
        paidKeyEventsCur += c.keyEvents;
      }
      if (isOrganic) {
        organicGa4Cur += c.sessions;
        organicKeyEventsCur += c.keyEvents;
      }
    } else {
      if (isPaid) paidPrev += c.sessions;
    }
  }

  let brandedClicksCur = 0;
  let brandedClicksPrev = 0;
  let brandedImprCur = 0;
  let brandedImprPrev = 0;

  const qMap = new Map<
    string,
    {
      query: string;
      curClicks: number;
      prevClicks: number;
      curImpr: number;
      prevImpr: number;
      curPosSum: number;
    }
  >();

  for (const q of brandedQueries) {
    const cur = qMap.get(q.query) ?? {
      query: q.query,
      curClicks: 0,
      prevClicks: 0,
      curImpr: 0,
      prevImpr: 0,
      curPosSum: 0,
    };
    if (q.date >= win.currentStart) {
      brandedClicksCur += q.clicks;
      brandedImprCur += q.impressions;
      cur.curClicks += q.clicks;
      cur.curImpr += q.impressions;
      cur.curPosSum += q.positionSum;
    } else {
      brandedClicksPrev += q.clicks;
      brandedImprPrev += q.impressions;
      cur.prevClicks += q.clicks;
      cur.prevImpr += q.impressions;
    }
    qMap.set(q.query, cur);
  }

  const brandedCtrCur = computeCtr(brandedClicksCur, brandedImprCur);
  const brandedCtrPrev = computeCtr(brandedClicksPrev, brandedImprPrev);

  const evalRes = evaluatePaidCannibalization({
    paidSessionsCurrent: paidCur,
    paidSessionsPrevious: paidPrev,
    brandedClicksCurrent: brandedClicksCur,
    brandedClicksPrevious: brandedClicksPrev,
    brandedCtrCurrent: brandedCtrCur,
    brandedCtrPrevious: brandedCtrPrev,
    brandedImpressionsCurrent: brandedImprCur,
  });

  const affectedBrandedQueries = Array.from(qMap.values())
    .map((q) => {
      const curCtr = computeCtr(q.curClicks, q.curImpr);
      const prevCtr = computeCtr(q.prevClicks, q.prevImpr);
      return {
        query: q.query,
        clicks: q.curClicks,
        previousClicks: q.prevClicks,
        clicksDeltaPct: computeDeltaPct(q.curClicks, q.prevClicks),
        impressions: q.curImpr,
        curCtr,
        prevCtr,
        ctrDeltaPts: (curCtr - prevCtr) * 100,
        weightedPosition: computeWeightedPosition(q.curPosSum, q.curImpr),
      };
    })
    .sort((a, b) => a.ctrDeltaPts - b.ctrDeltaPts || b.impressions - a.impressions)
    .slice(0, 50);

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    days: safeDays,
    kpis: {
      paidSessionsCurrent: paidCur,
      paidSessionsPrevious: paidPrev,
      paidDeltaPct: evalRes.paidDeltaPct,
      organicGa4Sessions: organicGa4Cur,
      paidKeyEvents: paidKeyEventsCur,
      organicKeyEvents: organicKeyEventsCur,
      brandedClicksCurrent: brandedClicksCur,
      brandedClicksDeltaPct: evalRes.brandedClicksDeltaPct,
      brandedCtrCurrent: brandedCtrCur,
      brandedCtrPrevious: brandedCtrPrev,
      brandedCtrDeltaPts: evalRes.brandedCtrDeltaPts,
      estimatedDisplacedClicks: evalRes.estimatedDisplacedClicks,
      riskLevel: evalRes.riskLevel,
    },
    diagnosis: evalRes.diagnosis,
    affectedBrandedQueries,
  };
}

/**
 * 2. GA4 Key Events, Conversions & Paid Campaigns Impact
 */
export async function getGa4EventsImpactDetail(
  user: AuthContext,
  siteId: string,
  days = 28
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const safeDays = [7, 28, 60, 90].includes(days) ? days : 28;
  const win = await resolveSiteDateWindow(siteId, safeDays);

  const [dailyFacts, channels, landingPages] = await Promise.all([
    prisma.ga4DailyFact.findMany({
      where: { siteId, date: { gte: win.previousStart, lte: win.currentEnd } },
      orderBy: { date: "asc" },
    }),
    prisma.ga4ChannelFact.findMany({
      where: { siteId, date: { gte: win.currentStart, lte: win.currentEnd } },
    }),
    prisma.ga4LandingPageFact.findMany({
      where: { siteId, date: { gte: win.currentStart, lte: win.currentEnd } },
    }),
  ]);

  let curSessions = 0;
  let curEvents = 0;
  let curRevenue = 0;
  let prevEvents = 0;

  for (const d of dailyFacts) {
    if (d.date >= win.currentStart) {
      curSessions += d.sessions;
      curEvents += d.keyEvents;
      curRevenue += d.revenue;
    } else {
      prevEvents += d.keyEvents;
    }
  }

  const channelMap = new Map<
    string,
    { channel: string; sessions: number; keyEvents: number; revenue: number; isAi: boolean }
  >();
  for (const c of channels) {
    const cur = channelMap.get(c.channel) ?? {
      channel: c.channel,
      sessions: 0,
      keyEvents: 0,
      revenue: 0,
      isAi: c.isAiReferral,
    };
    cur.sessions += c.sessions;
    cur.keyEvents += c.keyEvents;
    cur.revenue += c.revenue;
    channelMap.set(c.channel, cur);
  }

  const pageMap = new Map<
    string,
    { pagePath: string; pageTitle: string; sessions: number; keyEvents: number }
  >();
  for (const p of landingPages) {
    const cur = pageMap.get(p.pagePath) ?? {
      pagePath: p.pagePath,
      pageTitle: p.pageTitle,
      sessions: 0,
      keyEvents: 0,
    };
    cur.sessions += p.sessions;
    cur.keyEvents += p.keyEvents;
    pageMap.set(p.pagePath, cur);
  }

  const channelRows = Array.from(channelMap.values())
    .map((c) => ({
      ...c,
      conversionRate: c.sessions > 0 ? c.keyEvents / c.sessions : 0,
    }))
    .sort((a, b) => b.keyEvents - a.keyEvents || b.sessions - a.sessions);

  const pageRows = Array.from(pageMap.values())
    .map((p) => ({
      ...p,
      conversionRate: p.sessions > 0 ? p.keyEvents / p.sessions : 0,
    }))
    .sort((a, b) => b.keyEvents - a.keyEvents || b.sessions - a.sessions)
    .slice(0, 60);

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    days: safeDays,
    hasGa4Data: dailyFacts.length > 0 || channels.length > 0 || landingPages.length > 0,
    kpis: {
      totalKeyEvents: curEvents,
      eventsDeltaPct: computeDeltaPct(curEvents, prevEvents),
      totalSessions: curSessions,
      conversionRate: curSessions > 0 ? curEvents / curSessions : 0,
      totalRevenue: curRevenue,
    },
    channelRows,
    pageRows,
  };
}

/**
 * 3. E-Commerce Curated Diagnostics (Products/Pricing, Collections, Faceted/Color Bloat)
 */
export async function getEcommerceInsightDetail(
  user: AuthContext,
  siteId: string,
  mode: "ecom-products" | "ecom-collections" | "ecom-faceted",
  days = 28
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const safeDays = [7, 28, 60, 90].includes(days) ? days : 28;
  const win = await resolveSiteDateWindow(siteId, safeDays);

  const [pageFacts, inspections] = await Promise.all([
    prisma.gscPageFact.findMany({
      where: {
        siteId,
        date: { gte: win.previousStart, lte: win.currentEnd },
        isProvisional: false,
      },
    }),
    mode === "ecom-faceted"
      ? prisma.urlInspection.findMany({ where: { siteId } })
      : Promise.resolve([]),
  ]);

  const regex =
    mode === "ecom-products"
      ? /\/(product|products|p|item|shop|pricing|plans|buy|sku)\b/i
      : mode === "ecom-collections"
        ? /\/(collection|collections|category|categories|c|catalog|department|brand)\b/i
        : /(\?|&)(color|colour|size|sort|filter|price|page|order|variant|utm_)=|\/(tag|cart|checkout|search)\b/i;

  const pageMap = new Map<
    string,
    {
      pageUrl: string;
      pageType: string;
      curClicks: number;
      prevClicks: number;
      curImpr: number;
      curPosSum: number;
    }
  >();

  for (const f of pageFacts) {
    if (!regex.test(f.pageUrl)) continue;
    const cur = pageMap.get(f.pageUrl) ?? {
      pageUrl: f.pageUrl,
      pageType: f.pageType,
      curClicks: 0,
      prevClicks: 0,
      curImpr: 0,
      curPosSum: 0,
    };
    if (f.date >= win.currentStart) {
      cur.curClicks += f.clicks;
      cur.curImpr += f.impressions;
      cur.curPosSum += f.positionSum;
    } else {
      cur.prevClicks += f.clicks;
    }
    pageMap.set(f.pageUrl, cur);
  }

  // For faceted bloat, also include matching URL inspections
  for (const insp of inspections) {
    if (regex.test(insp.url) && !pageMap.has(insp.url)) {
      pageMap.set(insp.url, {
        pageUrl: insp.url,
        pageType: insp.coverageState,
        curClicks: 0,
        prevClicks: 0,
        curImpr: 0,
        curPosSum: 0,
      });
    }
  }

  const rows = Array.from(pageMap.values())
    .map((p) => ({
      pageUrl: p.pageUrl,
      pageType: p.pageType,
      clicks: p.curClicks,
      previousClicks: p.prevClicks,
      deltaPct: computeDeltaPct(p.curClicks, p.prevClicks),
      impressions: p.curImpr,
      ctr: computeCtr(p.curClicks, p.curImpr),
      weightedPosition: computeWeightedPosition(p.curPosSum, p.curImpr),
    }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
    .slice(0, 150);

  const totalClicks = rows.reduce((s, r) => s + r.clicks, 0);
  const prevClicks = rows.reduce((s, r) => s + r.previousClicks, 0);
  const totalImpressions = rows.reduce((s, r) => s + r.impressions, 0);

  return {
    mode,
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    days: safeDays,
    kpis: {
      matchedUrlsCount: rows.length,
      totalClicks,
      clicksDeltaPct: computeDeltaPct(totalClicks, prevClicks),
      totalImpressions,
      avgCtr: computeCtr(totalClicks, totalImpressions),
    },
    rows,
  };
}

/**
 * 4. Unified Data-Backed Engine for all remaining Catalog Insights (54-card library)
 */
export async function getCatalogInsightDetail(
  user: AuthContext,
  siteId: string,
  def: CatalogInsightDef,
  days = 28
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const safeDays = [7, 28, 60, 90].includes(days) ? days : 28;
  const win = await resolveSiteDateWindow(siteId, safeDays);

  if (def.engine === "catalog-query") {
    const facts = await prisma.gscQueryFact.findMany({
      where: {
        siteId,
        searchType: "WEB",
        date: { gte: win.currentStart, lte: win.currentEnd },
        isProvisional: false,
      },
    });
    const map = new Map<
      string,
      { query: string; isBranded: boolean; clicks: number; impressions: number; positionSum: number }
    >();
    for (const f of facts) {
      const cur = map.get(f.query) ?? {
        query: f.query,
        isBranded: f.isBranded,
        clicks: 0,
        impressions: 0,
        positionSum: 0,
      };
      cur.clicks += f.clicks;
      cur.impressions += f.impressions;
      cur.positionSum += f.positionSum;
      map.set(f.query, cur);
    }

    const pattern = def.filterPattern ?? "";
    const regex =
      pattern && !pattern.startsWith("__") ? new RegExp(pattern, "i") : null;

    const rows = Array.from(map.values())
      .map((q) => ({
        label: q.query,
        meta: q.isBranded ? "Branded" : "Non-Branded",
        clicks: q.clicks,
        impressions: q.impressions,
        ctr: computeCtr(q.clicks, q.impressions),
        position: computeWeightedPosition(q.positionSum, q.impressions),
      }))
      .filter((r) => {
        if (pattern === "__ZERO_CLICK__") return r.clicks === 0 && r.impressions >= 25;
        if (pattern === "__PAGE_2__") return r.position >= 11 && r.position <= 20;
        if (pattern === "__TOP_3__") return r.position > 0 && r.position <= 3.5;
        if (pattern === "__LONG_TAIL__") return r.label.trim().split(/\s+/).length >= 5;
        if (pattern === "__NON_BRANDED__") return r.meta === "Non-Branded";
        if (pattern === "__BRANDED__") return r.meta === "Branded";
        if (regex) return regex.test(r.label);
        return true;
      })
      .sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks)
      .slice(0, 120);

    return {
      dateRange: `${win.currentStart} to ${win.currentEnd}`,
      entityLabel: "Keyword",
      totalMatched: rows.length,
      totalClicks: rows.reduce((s, r) => s + r.clicks, 0),
      totalImpressions: rows.reduce((s, r) => s + r.impressions, 0),
      rows,
    };
  }

  if (def.engine === "catalog-page") {
    const facts = await prisma.gscPageFact.findMany({
      where: {
        siteId,
        date: { gte: win.currentStart, lte: win.currentEnd },
        isProvisional: false,
      },
    });
    const map = new Map<
      string,
      { pageUrl: string; pageType: string; clicks: number; impressions: number; positionSum: number }
    >();
    for (const f of facts) {
      const cur = map.get(f.pageUrl) ?? {
        pageUrl: f.pageUrl,
        pageType: f.pageType,
        clicks: 0,
        impressions: 0,
        positionSum: 0,
      };
      cur.clicks += f.clicks;
      cur.impressions += f.impressions;
      cur.positionSum += f.positionSum;
      map.set(f.pageUrl, cur);
    }
    const regex = def.filterPattern ? new RegExp(def.filterPattern, "i") : null;
    const rows = Array.from(map.values())
      .filter((p) => {
        if (!regex) return true;
        const path = p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/";
        return regex.test(path) || regex.test(p.pageUrl);
      })
      .map((p) => ({
        label: p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
        meta: p.pageType,
        clicks: p.clicks,
        impressions: p.impressions,
        ctr: computeCtr(p.clicks, p.impressions),
        position: computeWeightedPosition(p.positionSum, p.impressions),
      }))
      .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
      .slice(0, 120);

    return {
      dateRange: `${win.currentStart} to ${win.currentEnd}`,
      entityLabel: "Page URL",
      totalMatched: rows.length,
      totalClicks: rows.reduce((s, r) => s + r.clicks, 0),
      totalImpressions: rows.reduce((s, r) => s + r.impressions, 0),
      rows,
    };
  }

  if (def.engine === "catalog-tech") {
    const inspections = await prisma.urlInspection.findMany({ where: { siteId } });
    const p = (def.filterPattern ?? "").toLowerCase();
    const filtered = inspections.filter((i) => {
      if (p === "canonical") {
        return Boolean(
          i.declaredCanonical && i.googleCanonical && i.declaredCanonical !== i.googleCanonical
        );
      }
      if (p) {
        return (
          i.coverageState.toLowerCase().includes(p) ||
          i.url.toLowerCase().includes(p) ||
          i.verdict === "FAIL"
        );
      }
      return i.verdict !== "PASS";
    });
    return {
      dateRange: "Latest URL Inspection snapshot",
      entityLabel: "Inspected URL",
      totalMatched: filtered.length,
      totalClicks: 0,
      totalImpressions: 0,
      rows: filtered.map((i) => ({
        label: i.url,
        meta: `${i.verdict} · ${i.coverageState}`,
        clicks: 0,
        impressions: 0,
        ctr: 0,
        position: 0,
      })),
    };
  }

  if (def.engine === "catalog-crawler") {
    const logs = await prisma.crawlerLogSummary.findMany({
      where: { siteId, date: { gte: win.currentStart, lte: win.currentEnd } },
    });
    const botMap = new Map<string, { bot: string; cat: string; reqs: number; err: number }>();
    for (const l of logs) {
      const cur = botMap.get(l.botFamily) ?? {
        bot: l.botFamily,
        cat: l.botCategory,
        reqs: 0,
        err: 0,
      };
      cur.reqs += l.requests;
      cur.err += def.filterPattern === "3xx" ? l.status3xx : l.status5xx;
      botMap.set(l.botFamily, cur);
    }
    const rows = Array.from(botMap.values())
      .map((b) => ({
        label: b.bot,
        meta: b.cat,
        clicks: b.reqs,
        impressions: b.err,
        ctr: b.reqs > 0 ? b.err / b.reqs : 0,
        position: 0,
      }))
      .sort((a, b) => b.clicks - a.clicks);

    return {
      dateRange: `${win.currentStart} to ${win.currentEnd}`,
      entityLabel: "Crawler Bot",
      totalMatched: rows.length,
      totalClicks: rows.reduce((s, r) => s + r.clicks, 0),
      totalImpressions: rows.reduce((s, r) => s + r.impressions, 0),
      rows,
    };
  }

  // catalog-ga4
  const channels = await prisma.ga4ChannelFact.findMany({
    where: { siteId, date: { gte: win.currentStart, lte: win.currentEnd } },
  });
  const filtered = def.filterPattern === "ai" ? channels.filter((c) => c.isAiReferral) : channels;
  const chMap = new Map<string, { label: string; meta: string; sessions: number; events: number }>();
  for (const c of filtered) {
    const cur = chMap.get(c.sourceMedium) ?? {
      label: c.sourceMedium,
      meta: c.channel,
      sessions: 0,
      events: 0,
    };
    cur.sessions += c.sessions;
    cur.events += c.keyEvents;
    chMap.set(c.sourceMedium, cur);
  }
  const rows = Array.from(chMap.values())
    .map((c) => ({
      label: c.label,
      meta: c.meta,
      clicks: c.sessions,
      impressions: c.events,
      ctr: c.sessions > 0 ? c.events / c.sessions : 0,
      position: 0,
    }))
    .sort((a, b) => b.clicks - a.clicks);

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    entityLabel: "GA4 Source / Medium",
    totalMatched: rows.length,
    totalClicks: rows.reduce((s, r) => s + r.clicks, 0),
    totalImpressions: rows.reduce((s, r) => s + r.impressions, 0),
    rows,
  };
}
