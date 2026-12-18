import { prisma } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/rbac";
import {
  getKeywordIntelligence,
  getPageIntelligence,
  getSiteOverview,
  resolveSiteDateWindow,
} from "@/lib/semantic/queries";
import { getFourToolSiteOverview } from "@/lib/semantic/four-tools";
import { getSiteAiVisibilityReport } from "@/lib/semantic/ai-visibility";
import { verifyFindingE33, type E33VerificationResult } from "@/lib/semantic/e33-verifier";
import type { ClientTopBarSourceChip } from "@/components/v4/ClientTopBar";
import type { V4CardDetailProps, V4DetailRow } from "@/components/v4/V4CardDetail";

export function parseBotBreakdown(jsonStr: string): Record<string, number> {
  try {
    const parsed = JSON.parse(jsonStr) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "number") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export async function getV4ClientBundle(
  user: AuthContext,
  siteId: string,
  days = 28
) {
  const [site, overview, pages, keywords, fourTool, aiVis, win] = await Promise.all([
    prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      include: { client: true },
    }),
    getSiteOverview(user, siteId, { days, includeProvisional: true }),
    getPageIntelligence(user, siteId, { days, limit: 100 }),
    getKeywordIntelligence(user, siteId, { days, limit: 150 }),
    getFourToolSiteOverview(user, siteId, { days, topLimit: 50 }),
    getSiteAiVisibilityReport(user, siteId, { days }),
    resolveSiteDateWindow(siteId, days),
  ]);

  const gscConnected = Boolean(site.gscProperty) || overview.current.impressions > 0;
  const ga4Connected = Boolean(site.ga4Property) || fourTool.ga4.metrics.totalSessions > 0;
  const bingConnected = Boolean(site.bingProperty) || fourTool.bing.metrics.impressions > 0;
  const cfConnected =
    Boolean(site.logServerType) ||
    fourTool.cloudflare.metrics.totalRequests > 0 ||
    fourTool.cloudflare.metrics.aiBotRequests > 0;

  const sources: ClientTopBarSourceChip[] = [
    {
      key: "gsc",
      label: "GSC",
      connected: gscConnected,
      lastUpdate: site.lastSyncAt ? site.lastSyncAt.toISOString().slice(0, 10) : null,
      dotColor: "#3B6FD8",
    },
    {
      key: "ga4",
      label: "GA4",
      connected: ga4Connected,
      lastUpdate: site.lastSyncAt ? site.lastSyncAt.toISOString().slice(0, 10) : null,
      dotColor: "#E07B2C",
    },
    {
      key: "bing",
      label: "Bing",
      connected: bingConnected,
      lastUpdate: site.lastSyncAt ? site.lastSyncAt.toISOString().slice(0, 10) : null,
      dotColor: "#128C84",
    },
    {
      key: "cloudflare",
      label: "Cloudflare",
      connected: cfConnected,
      lastUpdate: site.lastSyncAt ? site.lastSyncAt.toISOString().slice(0, 10) : null,
      dotColor: "#C98A12",
    },
  ];

  const hasCritAlert = overview.openAlerts.some((a) => a.severity === "CRITICAL");
  const hasProvisional = overview.dailySeries.some((d) => d.isProvisional);
  const health: "green" | "amber" | "red" = hasCritAlert
    ? "red"
    : hasProvisional
      ? "amber"
      : "green";

  const [classifications, deviceRows, countryRows, cfUrlStats, authorizedSites] = await Promise.all([
    prisma.queryClassification.findMany({
      where: { siteId },
      take: 500,
    }),
    prisma.gscDimensionFact.findMany({
      where: {
        siteId,
        dimensionType: "DEVICE",
        date: { gte: win.currentStart, lte: win.currentEnd },
      },
    }),
    prisma.gscDimensionFact.findMany({
      where: {
        siteId,
        dimensionType: "COUNTRY",
        date: { gte: win.currentStart, lte: win.currentEnd },
      },
    }),
    prisma.crawlerUrlStat.findMany({
      where: { siteId },
      orderBy: { requests: "desc" },
      take: 100,
    }),
    prisma.site.findMany({
      where: { clientId: { in: user.authorizedClientIds } },
      select: { id: true, hostname: true, client: { select: { name: true } } },
      orderBy: { client: { name: "asc" } },
      take: 25,
    }),
  ]);

  const classMap = new Map(classifications.map((c) => [c.query.toLowerCase(), c]));

  const rankBuckets = { top3: 0, p4_10: 0, p11_20: 0, p21Plus: 0 };
  for (const q of keywords.rows) {
    const pos = q.weightedPosition;
    if (pos <= 3) rankBuckets.top3 += 1;
    else if (pos <= 10) rankBuckets.p4_10 += 1;
    else if (pos <= 20) rankBuckets.p11_20 += 1;
    else rankBuckets.p21Plus += 1;
  }

  const intentCounts: Record<string, number> = {
    Learn: 0,
    Compare: 0,
    Buy: 0,
    Brand: 0,
  };
  for (const q of keywords.rows) {
    const cls = classMap.get(q.query.toLowerCase());
    if (q.isBranded || cls?.brandClassification === "BRANDED") {
      intentCounts.Brand += q.clicks || 1;
    } else if (
      cls?.primaryIntent === "TRANSACTIONAL" ||
      /\b(buy|price|cost|pricing|signup|sign up|demo|quote|plan)\b/i.test(q.query)
    ) {
      intentCounts.Buy += q.clicks || 1;
    } else if (
      cls?.primaryIntent === "COMMERCIAL_INVESTIGATION" ||
      /\b(best|top|vs|versus|compare|comparison|review|alternative)\b/i.test(q.query)
    ) {
      intentCounts.Compare += q.clicks || 1;
    } else {
      intentCounts.Learn += q.clicks || 1;
    }
  }

  const topicAgg = new Map<string, { clicks: number; prevClicks: number; pages: Set<string> }>();
  for (const p of pages.topPages) {
    let seg = "Root";
    try {
      const path = new URL(p.pageUrl).pathname.split("/").filter(Boolean)[0];
      if (path) seg = path.replace(/[-_]/g, " ");
    } catch {
      const path = p.pageUrl.split("/").filter(Boolean)[0];
      if (path) seg = path.replace(/[-_]/g, " ");
    }
    const label = seg.charAt(0).toUpperCase() + seg.slice(1);
    const cur = topicAgg.get(label) ?? { clicks: 0, prevClicks: 0, pages: new Set() };
    cur.clicks += p.clicks;
    cur.prevClicks += p.previousClicks;
    cur.pages.add(p.pageUrl);
    topicAgg.set(label, cur);
  }
  const topics = Array.from(topicAgg.entries())
    .map(([label, v]) => ({
      label,
      clicks: v.clicks,
      prevClicks: v.prevClicks,
      pageCount: v.pages.size,
      deltaPct: v.prevClicks > 0 ? ((v.clicks - v.prevClicks) / v.prevClicks) * 100 : null,
    }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 10);

  const deviceAgg = new Map<string, { clicks: number; impressions: number }>();
  for (const d of deviceRows) {
    const cur = deviceAgg.get(d.dimensionValue) ?? { clicks: 0, impressions: 0 };
    cur.clicks += d.clicks;
    cur.impressions += d.impressions;
    deviceAgg.set(d.dimensionValue, cur);
  }

  const countryAgg = new Map<string, { clicks: number; impressions: number }>();
  for (const c of countryRows) {
    const cur = countryAgg.get(c.dimensionValue) ?? { clicks: 0, impressions: 0 };
    cur.clicks += c.clicks;
    cur.impressions += c.impressions;
    countryAgg.set(c.dimensionValue, cur);
  }

  const aiAssistants = aiVis.aiReferrers.map((s) => ({
    assistant: s.sourceMedium,
    sessions: s.sessions,
    keyEvents: s.keyEvents,
  }));
  const aiVisitorsTotal = aiVis.funnel.aiReferralSessions;

  const takeaways: Array<{ type: "good" | "problem" | "decline"; text: string }> = [];
  if (overview.deltas.clicksPct !== null) {
    if (overview.deltas.clicksPct >= 5) {
      takeaways.push({
        type: "good",
        text: `Google clicks rose ${overview.deltas.clicksPct.toFixed(0)}% to ${overview.current.clicks.toLocaleString("en-US")}.`,
      });
    } else if (overview.deltas.clicksPct <= -5) {
      takeaways.push({
        type: "decline",
        text: `Google clicks fell ${Math.abs(overview.deltas.clicksPct).toFixed(0)}% (${overview.previous.clicks.toLocaleString("en-US")} → ${overview.current.clicks.toLocaleString("en-US")}).`,
      });
    }
  }
  const topDecliningPage = pages.topPages
    .filter((p) => p.previousClicks > 0 && p.clicks < p.previousClicks)
    .sort((a, b) => a.clicks - a.previousClicks - (b.clicks - b.previousClicks))[0];
  if (topDecliningPage) {
    takeaways.push({
      type: "problem",
      text: `${topDecliningPage.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"} lost ${topDecliningPage.previousClicks - topDecliningPage.clicks} clicks this period.`,
    });
  }
  if (rankBuckets.p4_10 > 0) {
    takeaways.push({
      type: "good",
      text: `${rankBuckets.p4_10} searches sit in positions 4–10 ready for quick CTR & link wins.`,
    });
  }
  if (takeaways.length === 0) {
    takeaways.push({
      type: "good",
      text: "Syncing baseline metrics — check Search or Analytics tabs for row-level data.",
    });
  }

  const gscVerification = verifyFindingE33({
    source: "gsc",
    isConnected: gscConnected,
    daysAvailable: overview.dailySeries.length,
    expectedDays: days,
    hasProvisionalTail: hasProvisional,
    impressions: overview.current.impressions,
    clicks: overview.current.clicks,
  });

  const ga4Verification = verifyFindingE33({
    source: "ga4",
    isConnected: ga4Connected,
    daysAvailable: fourTool.ga4.metrics.totalSessions > 0 ? days : 0,
    expectedDays: days,
    sessions: fourTool.ga4.metrics.totalSessions,
    keyEvents: fourTool.ga4.metrics.keyEvents,
  });

  const bingVerification = verifyFindingE33({
    source: "bing",
    isConnected: bingConnected,
    daysAvailable: fourTool.bing.metrics.impressions > 0 ? days : 0,
    expectedDays: days,
    impressions: fourTool.bing.metrics.impressions,
    clicks: fourTool.bing.metrics.clicks,
  });

  const cfVerification = verifyFindingE33({
    source: "cloudflare",
    isConnected: cfConnected,
    daysAvailable: fourTool.cloudflare.metrics.totalRequests > 0 ? days : 0,
    expectedDays: days,
    crawlerRequests: fourTool.cloudflare.metrics.totalRequests,
  });

  const botRows = ["Googlebot", "Bingbot", "GPTBot", "ClaudeBot", "PerplexityBot"];
  const sectionCols = topics.slice(0, 4).map((t) => t.label);
  const botMatrixCells = botRows.flatMap((bot) =>
    sectionCols.map((col) => {
      const matching = cfUrlStats.filter((u) => {
        let path = u.url;
        try {
          path = new URL(u.url, "https://example.com").pathname;
        } catch {
          path = u.url.replace(/^https?:\/\/[^/]+/, "");
        }
        if (col === "Root") return path === "/" || path === "";
        return path.toLowerCase().includes(col.toLowerCase());
      });
      let hits = 0;
      let errHits = 0;
      for (const m of matching) {
        const bMap = parseBotBreakdown(m.botBreakdownJson);
        const matchedEntries = Object.entries(bMap).filter(([k]) =>
          k.toLowerCase().includes(bot.toLowerCase().replace("bot", ""))
        );
        const botCount = matchedEntries.reduce((s, [, v]) => s + v, 0);
        hits += botCount;
        if (m.statusCode >= 400) errHits += botCount;
      }
      const status: "ok" | "warn" | "blocked" | "none" =
        hits === 0
          ? "none"
          : errHits / hits > 0.25
            ? "blocked"
            : errHits > 0
              ? "warn"
              : "ok";
      return { row: bot, col, status, count: hits };
    })
  );

  const lastSyncIso = site.lastSyncAt ? site.lastSyncAt.toISOString().slice(0, 10) : null;
  const isStaleSync =
    !site.lastSyncAt || Date.now() - new Date(site.lastSyncAt).getTime() > 48 * 3600_000;
  const lateSyncSources = isStaleSync
    ? sources.filter((s) => s.connected).map((s) => ({ label: s.label, lastSync: s.lastUpdate }))
    : [];

  const periodLine = `${win.currentStart} to ${win.currentEnd} vs ${win.previousStart} to ${win.previousEnd} · GSC final to ${overview.provenance.dateRange.split(" to ")[1] ?? win.currentEnd}${ga4Connected ? ` · GA4 to ${lastSyncIso ?? win.currentEnd}` : ""}${bingConnected ? ` · Bing to ${lastSyncIso ?? win.currentEnd}` : ""}${cfConnected ? ` · Cloudflare to ${lastSyncIso ?? win.currentEnd}` : ""}`;

  // Composite Visibility Scores (SEO / AEO / GEO out of 100)
  const top10Share =
    keywords.rows.length > 0
      ? keywords.rows.filter((q) => q.weightedPosition <= 10).length / keywords.rows.length
      : 0;
  const seoScore = Math.min(
    100,
    Math.max(15, Math.round(top10Share * 55 + (gscConnected ? 30 : 0) + (overview.current.ctr > 0.02 ? 15 : 8)))
  );
  const questionShare =
    keywords.rows.length > 0
      ? keywords.rows.filter((q) => /^(what|how|why|when|where|who|which)\b/i.test(q.query)).length /
        keywords.rows.length
      : 0;
  const aeoScore = Math.min(
    100,
    Math.max(12, Math.round(questionShare * 45 + (aiVisitorsTotal > 0 ? 30 : 10) + (cfConnected ? 20 : 0)))
  );
  const geoScore = Math.min(
    100,
    Math.max(10, Math.round((bingConnected ? 35 : 5) + (fourTool.cloudflare.metrics.aiBotRequests > 0 ? 35 : 10) + (aiVisitorsTotal > 0 ? 25 : 5)))
  );

  return {
    site,
    win,
    topBar: {
      siteId: site.id,
      clientName: site.client.name,
      hostname: site.hostname,
      gscProperty: site.gscProperty,
      industry: site.client.industry,
      market: null,
      sources,
      health,
      healthSummary: overview.provenance.provisionalDaysExcludedNote,
      days,
      periodLine,
      lateSyncSources,
      authorizedClients: authorizedSites.map((s) => ({
        siteId: s.id,
        clientName: s.client.name,
        hostname: s.hostname,
      })),
    },
    visibilityScores: { seo: seoScore, aeo: aeoScore, geo: geoScore },
    connections: {
      gscConnected,
      ga4Connected,
      bingConnected,
      cfConnected,
    },
    verifications: {
      gsc: gscVerification,
      ga4: ga4Verification,
      bing: bingVerification,
      cloudflare: cfVerification,
    },
    overview,
    pages,
    keywords,
    fourTool,
    aiVis,
    rankBuckets,
    intentCounts,
    topics,
    deviceBreakdown: Array.from(deviceAgg.entries()).map(([device, v]) => ({
      device,
      ...v,
    })),
    countryBreakdown: Array.from(countryAgg.entries())
      .map(([country, v]) => ({ country, ...v }))
      .sort((a, b) => b.clicks - a.clicks),
    aiAssistants,
    aiVisitorsTotal,
    takeaways,
    cfUrlStats,
    botMatrix: { rows: botRows, columns: sectionCols, cells: botMatrixCells },
  };
}

export async function getV4CardDetail(
  user: AuthContext,
  siteId: string,
  cardId: string,
  days = 28
): Promise<{
  bundle: Awaited<ReturnType<typeof getV4ClientBundle>>;
  detail: V4CardDetailProps;
}> {
  const bundle = await getV4ClientBundle(user, siteId, days);
  const { site, overview, pages, keywords, fourTool, aiVis, topics, cfUrlStats, verifications } =
    bundle;
  const dateRange = `${bundle.win.currentStart} to ${bundle.win.currentEnd}`;

  let verification: E33VerificationResult = verifications.gsc;
  let detail: V4CardDetailProps;

  switch (cardId) {
    case "search-clicks": {
      const rows: V4DetailRow[] = overview.dailySeries.map((d) => ({
        id: d.date,
        label: d.date,
        kind: "date",
        before: d.previousClicks ?? 0,
        now: d.clicks,
        extraMetrics: {
          impressions: d.impressions,
          ctr: `${(d.ctr * 100).toFixed(2)}%`,
          position: d.weightedPosition.toFixed(1),
        },
        reasonTag: d.isProvisional ? "Provisional" : undefined,
      }));
      detail = {
        siteId,
        clientName: site.client.name,
        backHref: `/sites/${siteId}`,
        backLabel: `${site.client.name} · Overview`,
        source: "gsc",
        title: "Search clicks over time",
        subtitle: `Daily Google Search clicks compared to the prior ${days}-day period.`,
        chartMode: "trend",
        trendSeries: overview.dailySeries.map((d) => ({
          date: d.date,
          primary: d.clicks,
          eventLabel: overview.annotations.find((a) => a.date === d.date)?.title,
        })),
        rows,
        extraColumns: [
          { key: "impressions", label: "Impressions" },
          { key: "ctr", label: "Click rate" },
          { key: "position", label: "Position" },
        ],
        sourceCheck: {
          reportName: "Search Console · Performance (Dates)",
          dateRange,
          filtersApplied: "Search type: Web",
          rowsRead: rows.length,
          externalUrl: "https://search.google.com/search-console",
          externalLabel: "Open in Search Console",
        },
        nextSteps: [
          {
            title: "Inspect top declining days",
            detail: "Compare days with sharp drops against Google Search updates or site deploys.",
          },
          {
            title: "Review provisional tail",
            detail: "The last 2–3 days in GSC are provisional and settle after 72 hours.",
          },
        ],
        verification,
      };
      break;
    }

    case "top-pages":
    case "pages-losing-clicks": {
      const onlyLosing = cardId === "pages-losing-clicks";
      const list = onlyLosing
        ? pages.topPages.filter((p) => p.previousClicks > 0 && p.clicks < p.previousClicks)
        : pages.topPages;
      const rows: V4DetailRow[] = list.map((p) => ({
        id: p.pageUrl,
        label: p.pageUrl,
        kind: "page",
        segment: (() => {
          try {
            const seg = new URL(p.pageUrl).pathname.split("/").filter(Boolean)[0] || "Root";
            return seg.charAt(0).toUpperCase() + seg.slice(1);
          } catch {
            return "Root";
          }
        })(),
        before: p.previousClicks,
        now: p.clicks,
        extraMetrics: {
          impressions: p.impressions,
          ctr: `${(p.ctr * 100).toFixed(2)}%`,
          position: p.weightedPosition.toFixed(1),
        },
        reasonTag:
          p.clicks < p.previousClicks * 0.8
            ? "Down 20%+"
            : p.clicks > p.previousClicks * 1.2
              ? "Growing"
              : undefined,
      }));

      detail = {
        siteId,
        clientName: site.client.name,
        backHref: `/sites/${siteId}/gsc`,
        backLabel: `${site.client.name} · Search`,
        source: "gsc",
        title: onlyLosing ? "Pages losing Google clicks" : "Top pages by Google clicks",
        subtitle: `${rows.length} pages compared across ${dateRange}.`,
        chartMode: "paired",
        rows,
        extraColumns: [
          { key: "impressions", label: "Impressions" },
          { key: "ctr", label: "Click rate" },
          { key: "position", label: "Position" },
        ],
        sourceCheck: {
          reportName: "Search Console · Pages",
          dateRange,
          filtersApplied: onlyLosing ? "Declining pages only" : "All pages",
          rowsRead: rows.length,
          externalUrl: "https://search.google.com/search-console",
          externalLabel: "Open same view in Search Console",
        },
        nextSteps: [
          {
            title: "Refresh top declining URLs",
            detail: "Open Page 360 for the largest drops to inspect lost queries and title CTR.",
          },
          {
            title: "Check bot access on affected paths",
            detail: "Verify Cloudflare crawler logs show 200 OK for these URLs.",
          },
        ],
        verification,
      };
      break;
    }

    case "where-visitors-come-from":
    case "channel-mix": {
      verification = verifications.ga4;
      const rows: V4DetailRow[] = fourTool.ga4.channels.map((ch) => ({
        id: ch.name,
        label: ch.name,
        kind: "channel",
        before: 0,
        now: ch.sessions,
        extraMetrics: {
          share: `${ch.share.toFixed(1)}%`,
          keyEvents: ch.keyEvents,
          rate:
            ch.sessions > 0
              ? `${((ch.keyEvents / ch.sessions) * 100).toFixed(1)}%`
              : "0%",
        },
      }));
      detail = {
        siteId,
        clientName: site.client.name,
        backHref: `/sites/${siteId}/ga4`,
        backLabel: `${site.client.name} · Analytics`,
        source: "ga4",
        title: "Where visitors come from",
        subtitle: `GA4 session acquisition by channel group (${dateRange}).`,
        chartMode: "paired",
        rows,
        extraColumns: [
          { key: "share", label: "Share" },
          { key: "keyEvents", label: "Sign-ups" },
          { key: "rate", label: "Sign-up rate" },
        ],
        sourceCheck: {
          reportName: "GA4 · Traffic acquisition",
          dateRange,
          filtersApplied: "All channels",
          rowsRead: rows.length,
          externalUrl: "https://analytics.google.com",
          externalLabel: "Open in Google Analytics",
        },
        nextSteps: [
          {
            title: "Compare Organic vs AI referral conversion rate",
            detail: "Check whether AI visitors convert higher per visit than traditional search.",
          },
        ],
        verification,
      };
      break;
    }

    case "ranking-spread":
    case "almost-on-top":
    case "query-types":
    case "brand-vs-non-brand": {
      const onlyStriking = cardId === "almost-on-top";
      const list = onlyStriking
        ? keywords.rows.filter((q) => q.weightedPosition >= 4 && q.weightedPosition <= 10)
        : keywords.rows;
      const rows: V4DetailRow[] = list.map((q) => ({
        id: q.query,
        label: q.query,
        kind: "query",
        segment: q.isBranded ? "Brand" : "Non-brand",
        before: q.previousClicks,
        now: q.clicks,
        extraMetrics: {
          impressions: q.impressions,
          ctr: `${(q.ctr * 100).toFixed(2)}%`,
          position: q.weightedPosition.toFixed(1),
        },
        reasonTag:
          q.weightedPosition >= 4 && q.weightedPosition <= 10
            ? "Pos 4–10"
            : q.isBranded
              ? "Brand"
              : undefined,
      }));
      detail = {
        siteId,
        clientName: site.client.name,
        backHref: `/sites/${siteId}/gsc`,
        backLabel: `${site.client.name} · Search`,
        source: "gsc",
        title: onlyStriking ? "Searches almost on top (4–10)" : "Search query breakdown",
        subtitle: `${rows.length} searches in ${dateRange}.`,
        chartMode: "paired",
        rows,
        extraColumns: [
          { key: "impressions", label: "Impressions" },
          { key: "ctr", label: "Click rate" },
          { key: "position", label: "Position" },
        ],
        sourceCheck: {
          reportName: "Search Console · Queries",
          dateRange,
          filtersApplied: onlyStriking ? "Position 4–10" : "All queries",
          rowsRead: rows.length,
          externalUrl: "https://search.google.com/search-console",
          externalLabel: "Open in Search Console",
        },
        nextSteps: [
          {
            title: "Optimize titles and internal links for pos 4–10",
            detail: "Moving a query from position 6 into the top 3 typically lifts CTR 2–3x.",
          },
        ],
        verification,
      };
      break;
    }

    case "topics": {
      const rows: V4DetailRow[] = topics.map((t) => ({
        id: t.label,
        label: t.label,
        kind: "topic",
        before: t.prevClicks,
        now: t.clicks,
        extraMetrics: {
          pages: t.pageCount,
        },
      }));
      detail = {
        siteId,
        clientName: site.client.name,
        backHref: `/sites/${siteId}`,
        backLabel: `${site.client.name} · Overview`,
        source: "gsc",
        title: "Topics & content silos",
        subtitle: "Grouped by URL folder and search topic clusters.",
        chartMode: "paired",
        rows,
        extraColumns: [{ key: "pages", label: "Pages" }],
        sourceCheck: {
          reportName: "Search Console · Pages grouped by topic",
          dateRange,
          filtersApplied: "All topics",
          rowsRead: rows.length,
        },
        nextSteps: [
          {
            title: "Expand under-covered commercial topics",
            detail: "Topics with high impressions and few pages are strong candidates for new hubs.",
          },
        ],
        verification,
      };
      break;
    }

    case "google-vs-bing": {
      verification = verifications.bing;
      const gscMap = new Map(keywords.rows.map((q) => [q.query.toLowerCase(), q]));
      const rows: V4DetailRow[] = fourTool.bing.topQueries.map((bq) => {
        const gq = gscMap.get(bq.query.toLowerCase());
        return {
          id: bq.query,
          label: bq.query,
          kind: "query",
          before: gq?.clicks ?? 0,
          now: bq.clicks,
          extraMetrics: {
            googlePos: gq ? gq.weightedPosition.toFixed(1) : "—",
            bingPos: bq.weightedPosition.toFixed(1),
            bingImpr: bq.impressions,
          },
          reasonTag: !gq ? "Bing-only" : undefined,
        };
      });
      detail = {
        siteId,
        clientName: site.client.name,
        backHref: `/sites/${siteId}/bing`,
        backLabel: `${site.client.name} · Bing`,
        source: "bing",
        title: "Google vs Bing search comparison",
        subtitle: "Comparing Bing query clicks (Now) against Google clicks (Before).",
        chartMode: "paired",
        rows,
        extraColumns: [
          { key: "googlePos", label: "Google pos" },
          { key: "bingPos", label: "Bing pos" },
          { key: "bingImpr", label: "Bing impr" },
        ],
        sourceCheck: {
          reportName: "Bing Webmaster · Query Stats vs GSC",
          dateRange,
          filtersApplied: "Matched queries",
          rowsRead: rows.length,
          externalUrl: "https://www.bing.com/webmasters",
          externalLabel: "Open in Bing Webmaster",
        },
        nextSteps: [
          {
            title: "Check pages winning on Bing but weak on Google",
            detail: "Use Bing-only wins to spot formatting or indexing opportunities for Google.",
          },
        ],
        verification,
      };
      break;
    }

    case "ai-assistants": {
      verification = verifications.ga4;
      const rows: V4DetailRow[] = aiVis.aiReferrers.map((s) => ({
        id: s.sourceMedium,
        label: s.sourceMedium,
        kind: "assistant",
        before: 0,
        now: s.sessions,
        extraMetrics: {
          keyEvents: s.keyEvents,
          rate:
            s.sessions > 0
              ? `${((s.keyEvents / s.sessions) * 100).toFixed(1)}%`
              : "0%",
        },
      }));
      detail = {
        siteId,
        clientName: site.client.name,
        backHref: `/sites/${siteId}/ai`,
        backLabel: `${site.client.name} · AI`,
        source: "ai",
        title: "AI assistant referral visitors",
        subtitle: "Visitors arriving from ChatGPT, Perplexity, Claude, Copilot, and Gemini.",
        chartMode: "paired",
        rows,
        extraColumns: [
          { key: "keyEvents", label: "Sign-ups" },
          { key: "rate", label: "Sign-up rate" },
        ],
        sourceCheck: {
          reportName: "GA4 · AI referral sources",
          dateRange,
          filtersApplied: "AI assistants only",
          rowsRead: rows.length,
        },
        nextSteps: [
          {
            title: "Verify top AI landing pages allow AI bots",
            detail: "Ensure GPTBot, ClaudeBot, and PerplexityBot receive 200 OK on these URLs.",
          },
        ],
        verification,
      };
      break;
    }

    case "can-bots-open":
    default: {
      verification = verifications.cloudflare;
      const rows: V4DetailRow[] = cfUrlStats.map((u) => {
        const bMap = parseBotBreakdown(u.botBreakdownJson);
        const topBot = Object.entries(bMap).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Bot";
        return {
          id: u.id,
          label: u.url,
          kind: "page",
          segment: topBot,
          before: 0,
          now: u.requests,
          extraMetrics: {
            status: u.statusCode,
            bot: topBot,
          },
          reasonTag: u.statusCode >= 400 ? `HTTP ${u.statusCode}` : "200 OK",
        };
      });
      detail = {
        siteId,
        clientName: site.client.name,
        backHref: `/sites/${siteId}/crawlers`,
        backLabel: `${site.client.name} · Crawlers`,
        source: "cloudflare",
        title: "Bot access & crawler health",
        subtitle: "Cloudflare edge requests by verified search and AI bots.",
        chartMode: "paired",
        rows,
        extraColumns: [
          { key: "bot", label: "Top bot" },
          { key: "status", label: "Status" },
        ],
        sourceCheck: {
          reportName: "Cloudflare · Bot request logs",
          dateRange,
          filtersApplied: "All verified bots",
          rowsRead: rows.length,
        },
        nextSteps: [
          {
            title: "Fix 4xx/5xx responses on bot-crawled URLs",
            detail: "Restore 200 OK responses on commercial pages returning errors to bots.",
          },
        ],
        verification,
      };
      break;
    }
  }

  return { bundle, detail };
}
