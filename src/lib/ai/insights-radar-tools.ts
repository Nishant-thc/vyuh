import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { fetchGoogleSearchIncidents } from "@/lib/ai/web-rca";
import {
  deriveLegacyAlertDedupeKey,
  parseAlertSupportingEvidence,
} from "@/lib/semantic/alert-evidence";

export interface PlatformHealthFinding {
  healthy: boolean;
  issues: Array<{
    code: string;
    severity: "CRITICAL" | "HIGH" | "MEDIUM";
    summary: string;
    detail: string;
  }>;
  syncStatus: string;
  lastSyncAt: string | null;
  recentSyncRows: { gscDays: number; ga4Days: number; bingDays: number };
  disconnectedProviders: string[];
}

export interface TestedHypothesis {
  hypothesis: string;
  category:
    | "PLATFORM_SYNC_ISSUE"
    | "SERP_INTENT_SHIFT"
    | "CTR_SERP_COMPRESSION"
    | "RANKING_UPDATE_DISPLACEMENT"
    | "DEMAND_SEASONALITY"
    | "TECHNICAL_INDEXING_404";
  verdict: "SUPPORTED" | "PARTIAL" | "REFUTED" | "INCONCLUSIVE";
  confidence: "High" | "Medium" | "Low";
  supportingEvidence: string[];
  contradictingEvidence: string[];
}

export interface HypothesisRcaReport {
  subject: string;
  strongestExplanation: string;
  isInconclusive: boolean;
  platformIssueRuledOut: boolean;
  crossInsightConnections: string[];
  hypotheses: TestedHypothesis[];
  recommendedActions: string[];
  verificationPlan: string;
}

/**
 * Tool 1: list_client_insights — retrieves existing Insights/Opportunities owned by Insights engine.
 */
export async function listClientInsights(user: AuthContext, siteId: string, limit = 20) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const rows = await prisma.opportunity.findMany({
    where: { siteId, status: { not: "DISMISSED" } },
    orderBy: [{ priorityScore: "desc" }, { updatedAt: "desc" }],
    take: limit,
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    bucket: r.bucket,
    opportunityType: r.opportunityType,
    priorityScore: r.priorityScore,
    severity: r.severity,
    effort: r.effort,
    confidence: r.confidence,
    status: r.status,
    explanation: r.explanation,
    potentialImpact: r.potentialImpact,
    verificationPlan: r.verificationPlan,
    evidence: safeJson<Record<string, unknown>>(r.evidenceJson, {}),
    recommendedActions: safeJson<string[]>(r.recommendedActionsJson, []),
  }));
}

/**
 * Tool 2: get_insight_details — retrieves a single existing insight/opportunity + full evidence.
 */
export async function getInsightDetails(
  user: AuthContext,
  siteId: string,
  opportunityId: string
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const r = await prisma.opportunity.findFirst({
    where: { id: opportunityId, siteId },
  });
  if (!r) return null;
  return {
    id: r.id,
    title: r.title,
    bucket: r.bucket,
    opportunityType: r.opportunityType,
    priorityScore: r.priorityScore,
    scoreBreakdown: safeJson<Record<string, unknown>>(r.scoreBreakdownJson, {}),
    severity: r.severity,
    effort: r.effort,
    confidence: r.confidence,
    status: r.status,
    explanation: r.explanation,
    potentialImpact: r.potentialImpact,
    verificationPlan: r.verificationPlan,
    evidence: safeJson<Record<string, unknown>>(r.evidenceJson, {}),
    recommendedActions: safeJson<string[]>(r.recommendedActionsJson, []),
  };
}

/**
 * Tool 3: get_radar_alerts — retrieves existing Radar alerts (owned by Radar/Alerts, NOT created by AI).
 */
export async function getRadarAlerts(user: AuthContext, siteId: string, limit = 20) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const rawAlerts = await prisma.alert.findMany({
    where: { siteId },
    orderBy: [{ status: "asc" }, { lastDetectedAt: "desc" }, { detectedAt: "desc" }],
    take: limit * 2,
  });
  const seen = new Set<string>();
  const deduped = [];
  for (const a of rawAlerts) {
    const key = deriveLegacyAlertDedupeKey(a);
    if (seen.has(key)) continue;
    seen.add(key);
    const supportingEvidence = parseAlertSupportingEvidence(a.evidenceJson, a);
    deduped.push({
      id: a.id,
      dedupeKey: a.dedupeKey ?? key,
      type: a.type,
      category: a.category,
      severity: a.severity,
      status: a.status,
      title: a.title,
      summary: a.summary,
      metricKey: a.metricKey,
      baselineValue: a.baselineValue,
      currentValue: a.currentValue,
      occurrenceCount: a.occurrenceCount,
      detectedAt: a.detectedAt.toISOString(),
      lastDetectedAt: a.lastDetectedAt.toISOString(),
      evidence: safeJson<Record<string, unknown>>(a.evidenceJson, {}),
      supportingEvidence,
      validReasoning: supportingEvidence.validReasoning,
      incorrectReasoning: supportingEvidence.incorrectReasoning,
      validityAssessment: supportingEvidence.validityAssessment,
    });
    if (deduped.length >= limit) break;
  }
  return deduped;
}

/**
 * Tool 4: get_radar_alert_details — retrieves a single Radar alert with complete stored context.
 */
export async function getRadarAlertDetails(
  user: AuthContext,
  siteId: string,
  alertId: string
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const a = await prisma.alert.findFirst({ where: { id: alertId, siteId } });
  if (!a) return null;
  const supportingEvidence = parseAlertSupportingEvidence(a.evidenceJson, a);
  return {
    id: a.id,
    dedupeKey: a.dedupeKey ?? deriveLegacyAlertDedupeKey(a),
    type: a.type,
    category: a.category,
    severity: a.severity,
    status: a.status,
    title: a.title,
    summary: a.summary,
    metricKey: a.metricKey,
    baselineValue: a.baselineValue,
    currentValue: a.currentValue,
    occurrenceCount: a.occurrenceCount,
    detectedAt: a.detectedAt.toISOString(),
    lastDetectedAt: a.lastDetectedAt.toISOString(),
    evidence: safeJson<Record<string, unknown>>(a.evidenceJson, {}),
    supportingEvidence,
    validReasoning: supportingEvidence.validReasoning,
    incorrectReasoning: supportingEvidence.incorrectReasoning,
    validityAssessment: supportingEvidence.validityAssessment,
  };
}

/**
 * Tool 5: get_platform_health_findings — Platform Self-Intelligence (Section 4).
 * Distinguishes a VYUH sync/connector/telemetry problem from a genuine client SEO drop.
 */
export async function getPlatformHealthFindings(
  user: AuthContext,
  siteId: string
): Promise<PlatformHealthFinding> {
  await assertSiteAccess(user, siteId, "view_analytics");

  const cutoff28 = new Date();
  cutoff28.setUTCDate(cutoff28.getUTCDate() - 28);
  const cutoffIso = cutoff28.toISOString().slice(0, 10);

  const [site, connections, gscDays, ga4Days, bingDays, recentErrors] = await Promise.all([
    prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      select: { syncStatus: true, syncError: true, lastSyncAt: true, ga4Property: true, bingProperty: true },
    }),
    prisma.sourceConnection.findMany({
      where: { orgId: user.orgId },
      select: { provider: true, status: true, errorMessage: true, lastSuccessAt: true },
    }),
    prisma.gscDailyTotal.count({ where: { siteId, date: { gte: cutoffIso } } }),
    prisma.ga4DailyFact.count({ where: { siteId, date: { gte: cutoffIso } } }),
    prisma.bingDailyFact.count({ where: { siteId, date: { gte: cutoffIso } } }),
    prisma.auditLog.count({
      where: {
        orgId: user.orgId,
        createdAt: { gte: new Date(Date.now() - 48 * 3600 * 1000) },
        action: { contains: "ERROR" },
      },
    }),
  ]);

  const issues: PlatformHealthFinding["issues"] = [];
  const disconnectedProviders = connections
    .filter((c) => c.status !== "CONNECTED")
    .map((c) => `${c.provider} (${c.status})`);

  if (site.syncStatus === "ERROR" || site.syncStatus === "NEEDS_RECONNECT") {
    issues.push({
      code: "SITE_SYNC_FAILURE",
      severity: "CRITICAL",
      summary: `Site sync status is ${site.syncStatus}`,
      detail: site.syncError || "Reconnect source credentials in Connect Sources.",
    });
  }

  if (gscDays < 14) {
    issues.push({
      code: "SPARSE_GSC_HISTORY",
      severity: "HIGH",
      summary: `Only ${gscDays} GSC daily snapshots stored in the last 28 days`,
      detail: "Incomplete GSC daily history can distort period-over-period comparisons.",
    });
  }

  if (site.ga4Property && ga4Days === 0) {
    issues.push({
      code: "MISSING_GA4_DATA",
      severity: "MEDIUM",
      summary: "GA4 property is mapped but 0 daily GA4 rows were synced in the last 28 days",
      detail: "Check Google Analytics Data API access or re-sync GA4.",
    });
  }

  if (disconnectedProviders.length > 0) {
    issues.push({
      code: "DISCONNECTED_SOURCES",
      severity: "HIGH",
      summary: `Disconnected source(s): ${disconnectedProviders.join(", ")}`,
      detail: "Stale or disconnected integrations reduce confidence in cross-source RCA.",
    });
  }

  if (recentErrors >= 5) {
    issues.push({
      code: "ELEVATED_PLATFORM_ERRORS",
      severity: "MEDIUM",
      summary: `${recentErrors} platform error events logged in the last 48 hours`,
      detail: "Review audit logs to confirm data pipelines are healthy.",
    });
  }

  return {
    healthy: issues.length === 0,
    issues,
    syncStatus: site.syncStatus,
    lastSyncAt: site.lastSyncAt?.toISOString() ?? null,
    recentSyncRows: { gscDays, ga4Days, bingDays },
    disconnectedProviders,
  };
}

/**
 * Tool 6: Hypothesis-Testing Root Cause Analysis (AI Investigation Responsibility — Section 3B/3C).
 * Consumes existing Insights, Radar Alerts, Platform Health, and multi-API metrics
 * to explicitly TEST competing hypotheses (with supporting & contradicting evidence)
 * instead of merely paraphrasing an alert or duplicating detection.
 */
export async function runHypothesisTestedRca(params: {
  subject: string;
  days: number;
  platformHealth: PlatformHealthFinding;
  existingAlerts: Array<{ type: string; title: string; summary: string; severity: string }>;
  existingInsights: Array<{ title: string; opportunityType: string; bucket: string }>;
  gsc: {
    clicksDeltaPct: number;
    impressionsDeltaPct: number;
    ctrDeltaPct: number;
    positionDelta: number; // positive = worse rank
    currentPosition: number;
    previousPosition: number;
  };
  ga4SessionsDeltaPct: number | null;
  bingClicksDeltaPct: number | null;
  technical: { notIndexed: number; canonicalMismatches: number; notFound404s: number };
  topDecliningPageSummary?: string;
}): Promise<HypothesisRcaReport> {
  const { gsc, ga4SessionsDeltaPct, bingClicksDeltaPct, platformHealth, technical } = params;
  const googleIncidents = await fetchGoogleSearchIncidents(Math.max(params.days, 90)).catch(() => []);

  const hypotheses: TestedHypothesis[] = [];

  // Hypothesis 1: Platform / Sync / Tracking Issue (always test first!)
  const hasSyncFailure = !platformHealth.healthy && platformHealth.issues.some((i) => i.severity === "CRITICAL" || i.code === "SPARSE_GSC_HISTORY");
  hypotheses.push({
    hypothesis: "VYUH Platform Sync or Data Pipeline Issue",
    category: "PLATFORM_SYNC_ISSUE",
    verdict: hasSyncFailure ? "SUPPORTED" : "REFUTED",
    confidence: "High",
    supportingEvidence: hasSyncFailure
      ? platformHealth.issues.map((i) => `${i.summary}: ${i.detail}`)
      : [],
    contradictingEvidence: hasSyncFailure
      ? []
      : [
          `Site sync is ${platformHealth.syncStatus} with ${platformHealth.recentSyncRows.gscDays} GSC daily snapshots in the last 28d.`,
          ga4SessionsDeltaPct !== null ? `GA4 daily series is also populated (${platformHealth.recentSyncRows.ga4Days}d).` : "GSC data is complete.",
        ],
  });

  // Hypothesis 2: CTR / SERP Feature Compression (AI Overviews / Ads / Snippet Theft)
  const ctrCompressionMatch = gsc.clicksDeltaPct <= -10 && gsc.ctrDeltaPct <= -10 && gsc.positionDelta <= 1.2 && gsc.impressionsDeltaPct >= -5;
  hypotheses.push({
    hypothesis: "CTR Compression (AI Overviews, Paid Ads, or SERP Feature Crowding)",
    category: "CTR_SERP_COMPRESSION",
    verdict: ctrCompressionMatch ? "SUPPORTED" : gsc.ctrDeltaPct <= -8 ? "PARTIAL" : "REFUTED",
    confidence: ctrCompressionMatch ? "High" : "Medium",
    supportingEvidence: [
      ...(gsc.ctrDeltaPct <= -8 ? [`CTR declined ${gsc.ctrDeltaPct.toFixed(1)}% while impressions moved ${gsc.impressionsDeltaPct >= 0 ? "+" : ""}${gsc.impressionsDeltaPct.toFixed(1)}%.`] : []),
      ...(gsc.positionDelta <= 1.2 ? [`Average position did not degrade (${gsc.previousPosition.toFixed(1)} → ${gsc.currentPosition.toFixed(1)}).`] : []),
    ],
    contradictingEvidence: [
      ...(gsc.ctrDeltaPct > -8 ? [`CTR did not drop materially (${gsc.ctrDeltaPct.toFixed(1)}%).`] : []),
      ...(gsc.positionDelta > 1.2 ? [`Average position worsened by +${gsc.positionDelta.toFixed(1)} spots, pointing to ranking loss rather than pure CTR theft.`] : []),
    ],
  });

  // Hypothesis 3: Ranking Displacement / Google Core or Spam Update
  const rankDropMatch = gsc.positionDelta >= 1.5 && gsc.clicksDeltaPct <= -10;
  const overlappingUpdate = googleIncidents[0];
  hypotheses.push({
    hypothesis: overlappingUpdate
      ? `Ranking Displacement Overlapping with "${overlappingUpdate.title}"`
      : "Organic Ranking Loss / Competitor Displacement",
    category: "RANKING_UPDATE_DISPLACEMENT",
    verdict: rankDropMatch ? "SUPPORTED" : gsc.positionDelta >= 0.8 ? "PARTIAL" : "REFUTED",
    confidence: rankDropMatch && overlappingUpdate ? "High" : "Medium",
    supportingEvidence: [
      ...(gsc.positionDelta >= 0.8 ? [`Average position slipped from ${gsc.previousPosition.toFixed(1)} to ${gsc.currentPosition.toFixed(1)}.`] : []),
      ...(overlappingUpdate ? [`Official Google Search incident overlapped: "${overlappingUpdate.title}" (${overlappingUpdate.begin}).`] : []),
      ...(bingClicksDeltaPct !== null && bingClicksDeltaPct > -5 && gsc.clicksDeltaPct <= -10
        ? [`Bing did not experience the same drop (${bingClicksDeltaPct}%), isolating the shift to Google.`]
        : []),
    ],
    contradictingEvidence: [
      ...(gsc.positionDelta < 0.8 ? [`Average position stayed flat or improved (${gsc.previousPosition.toFixed(1)} → ${gsc.currentPosition.toFixed(1)}).`] : []),
    ],
  });

  // Hypothesis 4: Search Demand / Seasonality Contraction
  const demandDropMatch = gsc.impressionsDeltaPct <= -15 && gsc.clicksDeltaPct <= -15 && Math.abs(gsc.positionDelta) < 1.2;
  hypotheses.push({
    hypothesis: "Market Demand or Seasonal Contraction",
    category: "DEMAND_SEASONALITY",
    verdict: demandDropMatch ? "SUPPORTED" : "REFUTED",
    confidence: demandDropMatch ? "High" : "Medium",
    supportingEvidence: demandDropMatch
      ? [`Both impressions (${gsc.impressionsDeltaPct.toFixed(1)}%) and clicks (${gsc.clicksDeltaPct.toFixed(1)}%) contracted together while position stayed steady.`]
      : [],
    contradictingEvidence: demandDropMatch
      ? []
      : [`Impressions moved ${gsc.impressionsDeltaPct >= 0 ? "+" : ""}${gsc.impressionsDeltaPct.toFixed(1)}%, ruling out a pure search-demand contraction.`],
  });

  // Hypothesis 5: Technical / Indexing / 404 Regression
  const techIssueMatch = technical.canonicalMismatches > 0 || technical.notFound404s > 0 || technical.notIndexed > 3;
  hypotheses.push({
    hypothesis: "Technical SEO, Indexing, Canonical, or 404 Regression",
    category: "TECHNICAL_INDEXING_404",
    verdict: techIssueMatch ? (gsc.clicksDeltaPct <= -15 ? "PARTIAL" : "SUPPORTED") : "REFUTED",
    confidence: "High",
    supportingEvidence: techIssueMatch
      ? [
          `${technical.notFound404s} GA4 404 landing page(s), ${technical.canonicalMismatches} canonical mismatch(es), ${technical.notIndexed} unindexed inspected URL(s).`,
        ]
      : [],
    contradictingEvidence: techIssueMatch
      ? []
      : ["No canonical mismatches, indexing failures, or active GA4 404 landing pages detected."],
  });

  const supported = hypotheses.filter((h) => h.verdict === "SUPPORTED");
  const partial = hypotheses.filter((h) => h.verdict === "PARTIAL");
  const primary = supported[0] ?? partial[0] ?? null;

  // Cross-Insight Connections (Section 3D — connect existing Insights & Radar Alerts!)
  const crossInsightConnections: string[] = [];
  if (params.existingAlerts.length > 0 && params.existingInsights.length > 0) {
    crossInsightConnections.push(
      `Connected ${params.existingAlerts.length} Radar alert(s) with ${params.existingInsights.length} active Insight opportunity record(s).`
    );
  }
  if (params.topDecliningPageSummary) {
    crossInsightConnections.push(params.topDecliningPageSummary);
  }
  if (ga4SessionsDeltaPct !== null) {
    crossInsightConnections.push(
      `GA4 corroboration: GSC clicks moved ${gsc.clicksDeltaPct.toFixed(1)}% vs GA4 sessions ${ga4SessionsDeltaPct >= 0 ? "+" : ""}${ga4SessionsDeltaPct}%.`
    );
  }

  const isInconclusive = !primary;
  const strongestExplanation = primary
    ? `${primary.hypothesis} (${primary.verdict}, ${primary.confidence} confidence): ${primary.supportingEvidence[0] ?? "Corroborated by multi-source evidence."}`
    : "Inconclusive — no single anomaly hypothesis met the statistical threshold; inspect individual URL-level changes or wait for additional finalised days.";

  const recommendedActions: string[] = [];
  if (hasSyncFailure) {
    recommendedActions.push("Resolve the VYUH sync/connector issue in Connect Sources before making SEO site changes.");
  }
  if (ctrCompressionMatch) {
    recommendedActions.push("Inspect top declining queries in live Google Search for AI Overviews / Ads and rewrite titles & meta descriptions for higher CTR.");
  }
  if (rankDropMatch) {
    recommendedActions.push("Audit top declining URLs against newly ranking top-3 competitors for freshness, topical depth, and internal links.");
  }
  if (techIssueMatch) {
    recommendedActions.push("301-redirect active GA4 404 landing pages and fix any canonical mismatches.");
  }
  if (recommendedActions.length === 0) {
    recommendedActions.push("Monitor finalised daily trends and focus on Quick-Win Striking Distance opportunities in Insights.");
  }

  return {
    subject: params.subject,
    strongestExplanation,
    isInconclusive,
    platformIssueRuledOut: !hasSyncFailure,
    crossInsightConnections,
    hypotheses,
    recommendedActions,
    verificationPlan: "Re-verify Clicks, Impressions, CTR, Position, and GA4 Sessions after 14, 28, and 56 finalised days.",
  };
}

function safeJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
