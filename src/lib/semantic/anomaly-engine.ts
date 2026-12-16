import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { searchGoogleNewsForEvent, fetchGoogleSearchIncidents } from "@/lib/ai/web-rca";
import { detectAndAlertSiloIntentShifts } from "@/lib/semantic/intent-shift-detector";
import {
  buildAlertDedupeKey,
  buildAlertSupportingEvidence,
  upsertCanonicalAlert,
} from "@/lib/semantic/alert-evidence";

export type AnomalyPatternCode =
  | "SERP_INTENT_SHIFT"
  | "CTR_SERP_COMPRESSION"
  | "RANKING_DISPLACEMENT"
  | "DEMAND_SEASONALITY_DROP"
  | "TECHNICAL_INDEXING_REGRESSION"
  | "BRANDED_NONBRANDED_DIVERGENCE"
  | "ORGANIC_GROWTH_SURGE";

export interface DiagnosedAnomaly {
  code: AnomalyPatternCode;
  title: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  confidence: "High" | "Medium" | "Low";
  whatChanged: string;
  whyItHappened: string;
  evidencePoints: string[];
  affectedEntities: Array<{
    label: string;
    type: "page" | "query" | "silo";
    current: number;
    previous: number;
    deltaPct: number;
    position?: number;
  }>;
  recommendedActions: string[];
  externalContext?: Array<{ title: string; source: string; url: string }>;
}

export interface SiteAnomalyDiagnosis {
  headlineVerdict: string;
  primaryPattern: AnomalyPatternCode;
  corroboration: {
    gscClicksDeltaPct: number;
    ga4SessionsDeltaPct: number | null;
    bingClicksDeltaPct: number | null;
    interpretation: string;
  };
  topDecliningPages: Array<{
    pageUrl: string;
    clicks: number;
    previousClicks: number;
    lostClicks: number;
    deltaPct: number;
    position: number;
    shareOfDropPct: number;
  }>;
  topDecliningQueries: Array<{
    query: string;
    clicks: number;
    previousClicks: number;
    lostClicks: number;
    deltaPct: number;
    position: number;
    impressions: number;
  }>;
  topGainingPages: Array<{
    pageUrl: string;
    clicks: number;
    previousClicks: number;
    gainedClicks: number;
    deltaPct: number;
  }>;
  anomalies: DiagnosedAnomaly[];
  alertsAutoCreated: number;
}

/**
 * Unified Multi-Pattern SERP & SEO Anomaly Detection + Root Cause Diagnosis Engine.
 * Instead of repeating raw KPIs, this engine compares Clicks, Impressions, CTR, Position,
 * Branded/Non-Branded split, Page/Query attribution, GA4, Bing, Indexing/404s, and
 * live Google Search Status + Google News to explain *WHY* performance changed.
 */
export async function runSiteAnomalyDiagnosis(params: {
  user: AuthContext;
  siteId: string;
  days: number;
  overview: {
    site: { clientName: string; hostname: string };
    provenance: { dateRange: string; comparisonRange: string };
    current: { clicks: number; impressions: number; ctr: number; weightedPosition: number };
    previous: { clicks: number; impressions: number; ctr: number; weightedPosition: number };
    deltas: { clicksPct: number; impressionsPct: number };
    brandedSplit: {
      branded: { clicks: number };
      nonBranded: { clicks: number };
    };
  };
  queries: Array<{
    query: string;
    clicks: number;
    previousClicks: number;
    clicksDeltaPct: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  }>;
  pages: Array<{
    pageUrl: string;
    clicks: number;
    previousClicks: number;
    clicksDeltaPct: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  }>;
  technical: {
    summary: {
      totalChecked: number;
      indexed: number;
      notIndexed: number;
      canonicalMismatches: number;
    };
  };
  ga4: {
    current: { sessions: number; users: number; keyEvents: number };
    deltas: { sessionsPct: number };
    notFoundPages: Array<{ pagePath: string; sessions: number }>;
  } | null;
  bing: {
    current: { clicks: number; impressions: number; crawlErrors: number };
    deltas: { clicksPct: number };
  } | null;
  persistAlerts?: boolean;
}): Promise<SiteAnomalyDiagnosis> {
  await assertSiteAccess(params.user, params.siteId, "view_analytics");

  const { overview, queries, pages, technical, ga4, bing } = params;
  const cur = overview.current;
  const prev = overview.previous;
  const clicksDeltaPct = overview.deltas.clicksPct;
  const imprDeltaPct = overview.deltas.impressionsPct;
  const posChange = cur.weightedPosition - prev.weightedPosition; // positive = worse position
  const ctrDeltaPct =
    prev.ctr > 0 ? ((cur.ctr - prev.ctr) / prev.ctr) * 100 : 0;

  // 1. Exact Page & Query Attribution (WHO caused the change?)
  const decliningPages = pages
    .filter((p) => p.previousClicks > p.clicks)
    .map((p) => ({
      pageUrl: p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
      clicks: p.clicks,
      previousClicks: p.previousClicks,
      lostClicks: p.previousClicks - p.clicks,
      deltaPct: Number(p.clicksDeltaPct.toFixed(1)),
      position: Number(p.weightedPosition.toFixed(1)),
    }))
    .sort((a, b) => b.lostClicks - a.lostClicks);

  const totalLostAcrossPages = Math.max(
    1,
    decliningPages.reduce((s, p) => s + p.lostClicks, 0)
  );
  const topDecliningPages = decliningPages.slice(0, 6).map((p) => ({
    ...p,
    shareOfDropPct: Math.round((p.lostClicks / totalLostAcrossPages) * 100),
  }));

  const topDecliningQueries = queries
    .filter((q) => q.previousClicks > q.clicks)
    .map((q) => ({
      query: q.query,
      clicks: q.clicks,
      previousClicks: q.previousClicks,
      lostClicks: q.previousClicks - q.clicks,
      deltaPct: Number(q.clicksDeltaPct.toFixed(1)),
      position: Number(q.weightedPosition.toFixed(1)),
      impressions: q.impressions,
    }))
    .sort((a, b) => b.lostClicks - a.lostClicks)
    .slice(0, 6);

  const topGainingPages = pages
    .filter((p) => p.clicks > p.previousClicks)
    .map((p) => ({
      pageUrl: p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
      clicks: p.clicks,
      previousClicks: p.previousClicks,
      gainedClicks: p.clicks - p.previousClicks,
      deltaPct: Number(p.clicksDeltaPct.toFixed(1)),
    }))
    .sort((a, b) => b.gainedClicks - a.gainedClicks)
    .slice(0, 5);

  // 2. Cross-Source Corroboration (GSC vs GA4 vs Bing)
  const ga4Delta = ga4 ? Number(ga4.deltas.sessionsPct.toFixed(1)) : null;
  const bingDelta = bing ? Number(bing.deltas.clicksPct.toFixed(1)) : null;
  let corroborationText = "";
  if (clicksDeltaPct <= -10) {
    if (ga4Delta !== null && ga4Delta <= -10 && (bingDelta === null || bingDelta > -5)) {
      corroborationText = `Both GSC Clicks (${clicksDeltaPct.toFixed(1)}%) and GA4 Sessions (${ga4Delta}%) declined together while Bing did not drop — pointing to a Google-specific SERP or ranking shift rather than analytics tracking loss or site downtime.`;
    } else if (ga4Delta !== null && ga4Delta >= 0) {
      corroborationText = `GSC Clicks fell (${clicksDeltaPct.toFixed(1)}%), but overall GA4 Sessions held up (${ga4Delta >= 0 ? "+" : ""}${ga4Delta}%) — meaning non-organic channels (Direct, Social, AI Referrals, or Paid) offset the Google Search loss.`;
    } else if (bingDelta !== null && bingDelta <= -10) {
      corroborationText = `Both Google (${clicksDeltaPct.toFixed(1)}%) and Bing (${bingDelta}%) dropped simultaneously — strongly indicating a site-wide technical, content, or market-demand issue rather than a Google-only algorithm update.`;
    } else {
      corroborationText = `Google Search clicks moved ${clicksDeltaPct.toFixed(1)}% vs the prior period (${overview.provenance.comparisonRange}).`;
    }
  } else if (clicksDeltaPct >= 10) {
    corroborationText = `Google Search clicks grew +${clicksDeltaPct.toFixed(1)}%${
      ga4Delta !== null ? ` with GA4 Sessions at ${ga4Delta >= 0 ? "+" : ""}${ga4Delta}%` : ""
    }, confirming genuine organic visibility expansion.`;
  } else {
    corroborationText = `Overall site traffic is steady (${clicksDeltaPct >= 0 ? "+" : ""}${clicksDeltaPct.toFixed(1)}% GSC clicks), though individual URLs/queries are rotating beneath the surface.`;
  }

  // 3. Parallel External Intelligence (Silo Intent Shifts + Google Search Status + Google News)
  const topAffectedTerm =
    topDecliningQueries[0]?.query || overview.site.clientName;
  const [siloShifts, googleIncidents, newsEvents] = await Promise.all([
    detectAndAlertSiloIntentShifts(params.user, params.siteId).catch(() => []),
    fetchGoogleSearchIncidents(Math.max(params.days, 90)).catch(() => []),
    searchGoogleNewsForEvent(topAffectedTerm, { limit: 3 }).catch(() => []),
  ]);

  const anomalies: DiagnosedAnomaly[] = [];

  // PATTERN A: Silo / Site SERP Intent Shift (Clicks ↓ + Impressions ↑ + Position dip)
  for (const s of siloShifts) {
    anomalies.push({
      code: "SERP_INTENT_SHIFT",
      title: `SERP Intent Shift in "${s.siloName}" (${s.status === "SERP_RESTORED" ? "Recovered" : "Active"})`,
      severity: s.status === "INTENT_SHIFT_ACTIVE" ? "HIGH" : "MEDIUM",
      confidence: "High",
      whatChanged: `On ${s.anomalyDate}, clicks dropped ${s.clicksChangePct}% (${s.baselineClicks} → ${s.anomalyClicks}) while impressions surged +${s.impressionsChangePct}% (${s.baselineImpressions} → ${s.anomalyImpressions}) and average position dipped from ${s.baselinePosition} to ${s.anomalyPosition}.`,
      whyItHappened:
        s.externalEvents.length > 0
          ? `A real-world external event ("${s.externalEvents[0].title}") temporarily shifted Google's SERP intent (likely pushing Top Stories / News / Fresh results above evergreen pages). ${
              s.status === "SERP_RESTORED"
                ? `SERP intent has since normalized and position recovered to ${s.latestPosition}.`
                : `The intent shift is still active (latest position ${s.latestPosition}).`
            }`
          : `Impressions spiked while clicks and rank dipped — the classic signature of a temporary SERP intent shift (breaking news, Top Stories, or fresh-content takeover).`,
      evidencePoints: [
        `Clicks: ${s.baselineClicks} → ${s.anomalyClicks} (${s.clicksChangePct}%)`,
        `Impressions: ${s.baselineImpressions} → ${s.anomalyImpressions} (+${s.impressionsChangePct}%)`,
        `Position: ${s.baselinePosition} → ${s.anomalyPosition} (latest: ${s.latestPosition})`,
      ],
      affectedEntities: [
        {
          label: s.siloName,
          type: "silo",
          current: s.anomalyClicks,
          previous: s.baselineClicks,
          deltaPct: s.clicksChangePct,
          position: s.anomalyPosition,
        },
      ],
      recommendedActions:
        s.status === "SERP_RESTORED"
          ? [
              "Do NOT overhaul evergreen page copy — this was an external intent spike and rankings have already recovered.",
              "Keep the timeline note for client reporting so stakeholders understand the temporary dip.",
            ]
          : [
              "Inspect the live SERP for the top affected queries to confirm if News/Video/AI Overview took above-the-fold space.",
              "Publish a timely update or FAQ section addressing the trending angle if the intent shift persists >7 days.",
            ],
      externalContext: s.externalEvents.map((e) => ({
        title: e.title,
        source: e.source,
        url: e.url,
      })),
    });
  }

  // PATTERN B: CTR / SERP Feature Compression (Position steady, Impressions steady/up, CTR & Clicks down)
  if (clicksDeltaPct <= -10 && ctrDeltaPct <= -12 && posChange <= 1.2 && imprDeltaPct >= -5) {
    anomalies.push({
      code: "CTR_SERP_COMPRESSION",
      title: "CTR Compression (AI Overview / SERP Feature / Ad Crowding)",
      severity: clicksDeltaPct <= -25 ? "CRITICAL" : "HIGH",
      confidence: "High",
      whatChanged: `Clicks dropped ${clicksDeltaPct.toFixed(1)}% and CTR fell ${ctrDeltaPct.toFixed(1)}% even though impressions moved ${imprDeltaPct >= 0 ? "+" : ""}${imprDeltaPct.toFixed(1)}% and average position stayed nearly flat (${prev.weightedPosition.toFixed(1)} → ${cur.weightedPosition.toFixed(1)}).`,
      whyItHappened:
        "You did not lose rankings — users are seeing your result just as often, but clicking far less. This is the hallmark of Google AI Overviews, expanded paid ads, Featured Snippets, or a competitor rewriting a stronger title/rich snippet above the fold.",
      evidencePoints: [
        `CTR dropped from ${(prev.ctr * 100).toFixed(2)}% to ${(cur.ctr * 100).toFixed(2)}% (${ctrDeltaPct.toFixed(1)}%)`,
        `Average Position held steady (${prev.weightedPosition.toFixed(1)} → ${cur.weightedPosition.toFixed(1)})`,
        topDecliningPages[0]
          ? `Top impacted URL: ${topDecliningPages[0].pageUrl} (${topDecliningPages[0].shareOfDropPct}% of total drop)`
          : "Distributed across multiple pages",
      ],
      affectedEntities: topDecliningPages.slice(0, 4).map((p) => ({
        label: p.pageUrl,
        type: "page" as const,
        current: p.clicks,
        previous: p.previousClicks,
        deltaPct: p.deltaPct,
        position: p.position,
      })),
      recommendedActions: [
        "Check the top 5 declining queries in live Google Search for AI Overviews or new Paid Ads crowding position 1–3.",
        "Rewrite title tags and meta descriptions on the top declining pages to earn higher click-through (add year, concrete numbers, clear differentiator).",
        "Add FAQ / Product / Review structured data to reclaim SERP real estate.",
      ],
    });
  }

  // PATTERN C: Ranking Displacement / Algorithm or Competitor Loss
  if (posChange >= 1.5 && clicksDeltaPct <= -10) {
    const overlappingUpdate = googleIncidents[0];
    anomalies.push({
      code: "RANKING_DISPLACEMENT",
      title: overlappingUpdate
        ? `Ranking Drop Overlapping with "${overlappingUpdate.title}"`
        : "Organic Ranking Displacement (Competitor or Algorithm Shift)",
      severity: clicksDeltaPct <= -25 ? "CRITICAL" : "HIGH",
      confidence: overlappingUpdate ? "High" : "Medium",
      whatChanged: `Average position slipped by ${posChange.toFixed(1)} spots (${prev.weightedPosition.toFixed(1)} → ${cur.weightedPosition.toFixed(1)}), driving a ${clicksDeltaPct.toFixed(1)}% drop in clicks.`,
      whyItHappened: overlappingUpdate
        ? `Average position degraded alongside an official Google Search event ("${overlappingUpdate.title}", started ${overlappingUpdate.begin}). Pages with thin E-E-A-T, outdated content, or weaker topical depth typically lose positions during core/ranking rollouts.`
        : `Competitors outranked your pages on core queries (${topDecliningQueries
            .slice(0, 3)
            .map((q) => `"${q.query}"`)
            .join(", ")}), pushing your URLs lower on page 1 or onto page 2.`,
      evidencePoints: [
        `Position worsened: ${prev.weightedPosition.toFixed(1)} → ${cur.weightedPosition.toFixed(1)} (+${posChange.toFixed(1)})`,
        topDecliningPages.length > 0
          ? `Top ${Math.min(3, topDecliningPages.length)} declining pages explain ${topDecliningPages
              .slice(0, 3)
              .reduce((s, p) => s + p.shareOfDropPct, 0)}% of total lost clicks`
          : "Widespread position slippage",
        corroborationText,
      ],
      affectedEntities: topDecliningQueries.slice(0, 4).map((q) => ({
        label: q.query,
        type: "query" as const,
        current: q.clicks,
        previous: q.previousClicks,
        deltaPct: q.deltaPct,
        position: q.position,
      })),
      recommendedActions: [
        `Audit the top declining URLs (${topDecliningPages
          .slice(0, 2)
          .map((p) => p.pageUrl)
          .join(", ")}) against the current top-3 ranking competitors for content freshness, depth, and internal link equity.`,
        "Check for keyword cannibalization where multiple site URLs split impressions for the same declining query.",
      ],
      externalContext: overlappingUpdate
        ? [
            {
              title: `${overlappingUpdate.title} (${overlappingUpdate.begin})`,
              source: "Google Search Status Dashboard",
              url: overlappingUpdate.url,
            },
          ]
        : newsEvents.map((n) => ({ title: n.title, source: n.source, url: n.url })),
    });
  }

  // PATTERN D: Demand / Seasonality Drop (Impressions & Clicks both down, Position & CTR steady)
  if (imprDeltaPct <= -15 && clicksDeltaPct <= -15 && Math.abs(posChange) < 1.2) {
    anomalies.push({
      code: "DEMAND_SEASONALITY_DROP",
      title: "Search Demand / Seasonality Contraction",
      severity: "MEDIUM",
      confidence: "High",
      whatChanged: `Impressions fell ${imprDeltaPct.toFixed(1)}% and clicks fell ${clicksDeltaPct.toFixed(1)}%, while average position remained stable (${prev.weightedPosition.toFixed(1)} → ${cur.weightedPosition.toFixed(1)}).`,
      whyItHappened:
        "Because rankings did not drop, fewer people searched for your target queries overall. This typically reflects post-festive/seasonal demand cooling, reduced brand campaign spend, or broader market slowdown.",
      evidencePoints: [
        `Impressions: ${prev.impressions.toLocaleString()} → ${cur.impressions.toLocaleString()} (${imprDeltaPct.toFixed(1)}%)`,
        `Position remained stable (${prev.weightedPosition.toFixed(1)} → ${cur.weightedPosition.toFixed(1)})`,
      ],
      affectedEntities: topDecliningQueries.slice(0, 3).map((q) => ({
        label: q.query,
        type: "query" as const,
        current: q.clicks,
        previous: q.previousClicks,
        deltaPct: q.deltaPct,
        position: q.position,
      })),
      recommendedActions: [
        "Compare against YoY seasonality in the Seasonal & Festive Insight tab before treating this as an SEO failure.",
        "Shift effort toward evergreen non-branded striking-distance keywords to diversify demand.",
      ],
    });
  }

  // PATTERN E: Technical / Indexing / 404 Regression
  const notFoundCount = ga4?.notFoundPages.length ?? 0;
  if (
    technical.summary.canonicalMismatches > 0 ||
    technical.summary.notIndexed > Math.max(3, technical.summary.totalChecked * 0.25) ||
    notFoundCount > 0 ||
    (bing?.current.crawlErrors ?? 0) > 10
  ) {
    anomalies.push({
      code: "TECHNICAL_INDEXING_REGRESSION",
      title: "Technical Crawl, Indexing, or 404 Friction",
      severity: technical.summary.canonicalMismatches > 0 || notFoundCount > 0 ? "HIGH" : "MEDIUM",
      confidence: "High",
      whatChanged: `${technical.summary.notIndexed} inspected URL(s) not indexed, ${technical.summary.canonicalMismatches} canonical mismatch(es), and ${notFoundCount} GA4 404 landing page(s) receiving active sessions.`,
      whyItHappened:
        "Broken landing URLs (404s) and Google-selected canonical mismatches bleed crawl budget and strip link equity from revenue-generating pages.",
      evidencePoints: [
        `Indexed ratio: ${technical.summary.indexed}/${technical.summary.totalChecked} inspected URLs`,
        `Canonical mismatches: ${technical.summary.canonicalMismatches}`,
        `GA4 404 landing pages: ${notFoundCount}`,
      ],
      affectedEntities: (ga4?.notFoundPages ?? []).slice(0, 4).map((nf) => ({
        label: nf.pagePath,
        type: "page" as const,
        current: nf.sessions,
        previous: 0,
        deltaPct: 0,
      })),
      recommendedActions: [
        "301-redirect active 404 landing URLs to their closest relevant live pages.",
        "Align declared canonical tags with Google-selected canonicals and remove redirect chains from sitemaps.",
      ],
    });
  }

  // PATTERN F: Positive Growth Surge or Page-Level Rotation (when overall site is healthy)
  if (anomalies.length === 0) {
    const isGrowing = clicksDeltaPct >= 8;
    anomalies.push({
      code: isGrowing ? "ORGANIC_GROWTH_SURGE" : "BRANDED_NONBRANDED_DIVERGENCE",
      title: isGrowing
        ? `Healthy Organic Growth (+${clicksDeltaPct.toFixed(1)}% Clicks)`
        : "Steady Site Traffic with Page-Level Rotation",
      severity: "LOW",
      confidence: "High",
      whatChanged: isGrowing
        ? `Clicks grew +${clicksDeltaPct.toFixed(1)}% (${prev.clicks.toLocaleString()} → ${cur.clicks.toLocaleString()}) led by ${topGainingPages
            .slice(0, 2)
            .map((p) => p.pageUrl)
            .join(", ") || "core pages"}.`
        : `Site-wide clicks are within normal variance (${clicksDeltaPct >= 0 ? "+" : ""}${clicksDeltaPct.toFixed(1)}%), but ${topDecliningPages.length} page(s) slipped while ${topGainingPages.length} page(s) gained.`,
      whyItHappened: isGrowing
        ? "Stronger ranking momentum and improved click share on top-performing pages are driving net gains without major SERP volatility."
        : topDecliningPages[0]
          ? `Gains on ${topGainingPages[0]?.pageUrl ?? "rising pages"} masked declines on ${topDecliningPages[0].pageUrl} (${topDecliningPages[0].deltaPct}%).`
          : "No severe site-wide anomaly detected in the finalised window.",
      evidencePoints: [
        corroborationText,
        topDecliningPages[0]
          ? `Biggest individual dip: ${topDecliningPages[0].pageUrl} (${topDecliningPages[0].previousClicks} → ${topDecliningPages[0].clicks} clicks)`
          : "No major declining pages",
        topGainingPages[0]
          ? `Biggest individual gain: ${topGainingPages[0].pageUrl} (+${topGainingPages[0].gainedClicks} clicks)`
          : "Stable page distribution",
      ],
      affectedEntities: (isGrowing ? topGainingPages : topDecliningPages).slice(0, 4).map((p) => ({
        label: p.pageUrl,
        type: "page" as const,
        current: p.clicks,
        previous: p.previousClicks,
        deltaPct: p.deltaPct,
      })),
      recommendedActions: [
        topDecliningPages[0]
          ? `Refresh ${topDecliningPages[0].pageUrl} early before page-level decay compounds.`
          : "Double down on striking-distance keywords (positions 4–12) to capture incremental clicks.",
      ],
    });
  }

  // 4. Proactively upsert deduplicated canonical Alerts with reconciled supporting evidence
  let alertsAutoCreated = 0;
  if (params.persistAlerts) {
    for (const anom of anomalies) {
      if (anom.code === "SERP_INTENT_SHIFT") continue; // already persisted by intent-shift-detector
      if (anom.severity !== "HIGH" && anom.severity !== "CRITICAL") continue;

      const metricKey =
        anom.code === "TECHNICAL_INDEXING_REGRESSION" ? "indexed_urls" : "clicks";
      const dedupeKey = buildAlertDedupeKey({
        type: anom.code,
        metricKey,
        entity: "site",
        windowTag: `${params.days}d`,
      });
      const alertTitle = `${anom.title} (${params.days}d)`;
      const baselineValue =
        metricKey === "indexed_urls" ? technical.summary.totalChecked : prev.clicks;
      const currentValue =
        metricKey === "indexed_urls" ? technical.summary.indexed : cur.clicks;

      const evidence = await buildAlertSupportingEvidence(params.user, {
        siteId: params.siteId,
        alertType: anom.code,
        metricKey,
        baselineValue,
        currentValue,
        ruleName: `${anom.title} (${params.days}d finalized)`,
        thresholdDescription: anom.whatChanged,
        days: params.days,
        extraExplanation: anom.whyItHappened,
      });

      const upsertRes = await upsertCanonicalAlert({
        siteId: params.siteId,
        dedupeKey,
        type: anom.code,
        category: "NEEDS_ATTENTION",
        severity: anom.severity,
        title: alertTitle,
        summary: `${anom.whatChanged} ${anom.whyItHappened}`,
        metricKey,
        baselineValue,
        currentValue,
        evidence,
      });

      if (upsertRes.action === "created") {
        alertsAutoCreated += 1;
      }
    }
  }

  const primary = anomalies[0];
  return {
    headlineVerdict: `${primary.title}: ${primary.whyItHappened}`,
    primaryPattern: primary.code,
    corroboration: {
      gscClicksDeltaPct: Number(clicksDeltaPct.toFixed(1)),
      ga4SessionsDeltaPct: ga4Delta,
      bingClicksDeltaPct: bingDelta,
      interpretation: corroborationText,
    },
    topDecliningPages,
    topDecliningQueries,
    topGainingPages,
    anomalies,
    alertsAutoCreated,
  };
}
