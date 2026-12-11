import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { withReadCache } from "@/lib/cache";
import {
  getKeywordIntelligence,
  getPageIntelligence,
  getSiteOverview,
  getStrikingDistanceReport,
  getTechnicalSeoSummary,
} from "@/lib/semantic/queries";
import { getBingAnalytics, getGa4Analytics } from "@/lib/semantic/analytics";
import {
  runSiteAnomalyDiagnosis,
  type DiagnosedAnomaly,
} from "@/lib/semantic/anomaly-engine";

export interface HorizonSnapshot {
  days: 7 | 28 | 90;
  label: string;
  tag: string;
  dateRange: string;
  direction: "POSITIVE" | "NEGATIVE" | "STEADY";
  gscClicks: number;
  gscClicksDeltaPct: number;
  gscImpressionsDeltaPct: number;
  positionDelta: number;
  ga4SessionsDeltaPct: number | null;
  bingClicksDeltaPct: number | null;
  corroboration: string;
  anomalies: DiagnosedAnomaly[];
  topDecliningPages: Array<{
    pageUrl: string;
    previousClicks: number;
    clicks: number;
    deltaPct: number;
    shareOfDropPct: number;
  }>;
  topGainingPages: Array<{
    pageUrl: string;
    previousClicks: number;
    clicks: number;
    gainedClicks: number;
    deltaPct: number;
  }>;
}

export interface LowHangingOpportunity {
  type: "STRIKING_DISTANCE" | "LOW_CTR" | "RISING_MOMENTUM";
  title: string;
  target: string;
  metricBadge: string;
  whyNow: string;
  href: string;
}

export interface MultiHorizonRadarData {
  siteId: string;
  clientName: string;
  hostname: string;
  generatedAt: string;
  horizons: HorizonSnapshot[];
  earlyWarningsCount: number;
  positiveWinsCount: number;
  lowHangingOpportunities: LowHangingOpportunity[];
}

async function computeHorizon(
  user: AuthContext,
  siteId: string,
  days: 7 | 28 | 90,
  technical: Awaited<ReturnType<typeof getTechnicalSeoSummary>>
): Promise<HorizonSnapshot> {
  const [overview, keywords, pages, ga4, bing] = await Promise.all([
    getSiteOverview(user, siteId, { days, includeProvisional: false }),
    getKeywordIntelligence(user, siteId, { days, limit: 40 }).catch(() => ({ rows: [] })),
    getPageIntelligence(user, siteId, { days, limit: 40 }).catch(() => ({ topPages: [] })),
    getGa4Analytics(user, siteId, { days }).catch(() => null),
    getBingAnalytics(user, siteId, { days }).catch(() => null),
  ]);

  const diag = await runSiteAnomalyDiagnosis({
    user,
    siteId,
    days,
    overview,
    queries: keywords.rows,
    pages: pages.topPages,
    technical,
    ga4,
    bing,
    // Auto-create proactive alerts on the 7d early-warning & 28d windows
    persistAlerts: days === 7 || days === 28,
  });

  const delta = overview.deltas.clicksPct;
  const direction: HorizonSnapshot["direction"] =
    delta <= -8 ? "NEGATIVE" : delta >= 8 ? "POSITIVE" : "STEADY";

  return {
    days,
    label: days === 7 ? "7-Day Early Warning" : days === 28 ? "28-Day Momentum" : "90-Day Structural",
    tag: days === 7 ? "Early Signal" : days === 28 ? "Monthly Pulse" : "Long-Term Trend",
    dateRange: overview.provenance.dateRange,
    direction,
    gscClicks: overview.current.clicks,
    gscClicksDeltaPct: Number(delta.toFixed(1)),
    gscImpressionsDeltaPct: Number(overview.deltas.impressionsPct.toFixed(1)),
    positionDelta: Number(
      (overview.current.weightedPosition - overview.previous.weightedPosition).toFixed(1)
    ),
    ga4SessionsDeltaPct: diag.corroboration.ga4SessionsDeltaPct,
    bingClicksDeltaPct: diag.corroboration.bingClicksDeltaPct,
    corroboration: diag.corroboration.interpretation,
    anomalies: diag.anomalies,
    topDecliningPages: diag.topDecliningPages.slice(0, 4),
    topGainingPages: diag.topGainingPages.slice(0, 4),
  };
}

/**
 * Proactive Multi-Timeframe SERP & SEO Anomaly Radar (7d · 28d · 90d).
 * Automatically scans short-term, mid-term, and long-term windows in parallel across
 * GSC, GA4, Bing, and Indexing to surface negative early warnings, positive momentum wins,
 * and low-hanging opportunities before they impact monthly targets.
 */
export async function getMultiHorizonAnomalyRadar(
  user: AuthContext,
  siteId: string
): Promise<MultiHorizonRadarData> {
  await assertSiteAccess(user, siteId, "view_analytics");

  return withReadCache(`multi_horizon_radar:${user.orgId}:${siteId}`, 60_000, async () => {
    const [technical, striking, overview28] = await Promise.all([
      getTechnicalSeoSummary(user, siteId),
      getStrikingDistanceReport(user, siteId, { days: 28, limit: 6 }),
      getSiteOverview(user, siteId, { days: 28, includeProvisional: false }),
    ]);

    const horizons = await Promise.all([
      computeHorizon(user, siteId, 7, technical),
      computeHorizon(user, siteId, 28, technical),
      computeHorizon(user, siteId, 90, technical),
    ]);

    const earlyWarningsCount = horizons.reduce(
      (sum, h) =>
        sum + h.anomalies.filter((a) => a.severity === "CRITICAL" || a.severity === "HIGH").length,
      0
    );

    const positiveWinsCount = horizons.reduce(
      (sum, h) => sum + h.topGainingPages.length,
      0
    );

    const lowHangingOpportunities: LowHangingOpportunity[] = [];

    for (const s of striking.candidates.slice(0, 4)) {
      lowHangingOpportunities.push({
        type: "STRIKING_DISTANCE",
        title: `Push "${s.query}" into Top 3`,
        target: s.query,
        metricBadge: `Pos ${s.weightedPosition.toFixed(1)} · +${s.estimatedIncrementalClicks} est. clicks`,
        whyNow: `${s.impressions.toLocaleString()} impressions already ranking just outside Top 3.`,
        href: `/sites/${siteId}/insights/striking-distance`,
      });
    }

    const rising7d = horizons[0]?.topGainingPages.slice(0, 2) ?? [];
    for (const r of rising7d) {
      lowHangingOpportunities.push({
        type: "RISING_MOMENTUM",
        title: `Double down on 7-day breakout page`,
        target: r.pageUrl,
        metricBadge: `+${r.gainedClicks} clicks (+${r.deltaPct}%) in 7d`,
        whyNow: `Early positive momentum detected in the 7-day window — add internal links & CTA optimization.`,
        href: `/sites/${siteId}/insights/trending-pages`,
      });
    }

    return {
      siteId,
      clientName: overview28.site.clientName,
      hostname: overview28.site.hostname,
      generatedAt: new Date().toISOString(),
      horizons,
      earlyWarningsCount,
      positiveWinsCount,
      lowHangingOpportunities: lowHangingOpportunities.slice(0, 6),
    };
  });
}
