/**
 * Shared Semantic Alert Evidence & Deduplicated Upsert Engine
 *
 * MCP-First, API-Private (`src/lib/semantic/`):
 * - Computes reconciled, structured supporting evidence for every triggered alert
 *   reusing `explainMetricChange()` so alert explanations match dashboards and Claude MCP 100%.
 * - Enforces deterministic alert deduplication (`buildAlertDedupeKey` + `upsertCanonicalAlert`)
 *   so repeated radar/anomaly/sync/seed runs merge/update the canonical alert instead of
 *   creating duplicates.
 * - Enforces strict per-site RBAC so evidence payloads never leak cross-client data.
 */

import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { computeDeltaPct } from "./metrics";
import {
  explainMetricChange,
  type MetricChangeExplanation,
} from "./metric-reasoning";

export interface AlertEvidenceDriver {
  dimension: string;
  entity: string;
  baseline: number;
  current: number;
  delta: number;
  pct_change: number;
  share_of_change_pct: number | null;
  context?: string;
}

export interface AlertEvidenceFactor {
  factor: string;
  label: string;
  contribution: number;
  share_of_change_pct: number | null;
  interpretation: string;
}

export interface AlertReasoningSignal {
  code: string;
  title: string;
  detail: string;
  strength: "strong" | "moderate" | "weak";
}

export interface AlertReasoningSide {
  summary: string;
  signals: AlertReasoningSignal[];
}

export interface AlertValidityAssessment {
  confidence: "high" | "medium" | "low";
  confidenceScore: number;
  takeaway: string;
  verificationSteps: string[];
}

export interface AlertSupportingEvidence {
  version: "v2";
  trigger_condition: {
    rule_name: string;
    alert_type: string;
    metric_key: string;
    direction: "DROP" | "SPIKE" | "REGRESSION" | "GROWTH" | "SYNC";
    threshold_description: string;
    window_label: string;
    comparison_window: string;
  };
  quantified_comparison: {
    metric_label: string;
    baseline_value: number;
    current_value: number;
    delta: number;
    pct_change: number;
  };
  top_drivers: AlertEvidenceDriver[];
  factor_breakdown: AlertEvidenceFactor[];
  sources_and_caveats: {
    sources: string[];
    date_range: string;
    comparison_range: string;
    last_sync_at: string | null;
    provisional_days_excluded: boolean;
    confidence: "HIGH" | "MEDIUM" | "LOW";
    confidence_score: number;
    caveats: string[];
  };
  explanation_summary: string;
  next_steps: string[];
  reconciled_with_semantic_layer: boolean;
  validReasoning: AlertReasoningSide;
  incorrectReasoning: AlertReasoningSide;
  validityAssessment: AlertValidityAssessment;
}

function normalizeKeySegment(raw: string | null | undefined, fallback: string): string {
  const cleaned = (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9/_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return cleaned || fallback;
}

/**
 * Deterministic alert fingerprint per (site, type, metric, entity, window).
 * Ensures repeated runs of anomaly detection, intent-shift scanning, or seeding
 * target the exact same canonical alert row.
 */
export function buildAlertDedupeKey(params: {
  type: string;
  metricKey: string;
  entity?: string | null;
  windowTag?: string | null;
}): string {
  const t = normalizeKeySegment(params.type, "alert");
  const m = normalizeKeySegment(params.metricKey, "metric");
  const e = normalizeKeySegment(params.entity, "site");
  const w = normalizeKeySegment(params.windowTag, "current");
  return `${t}:${m}:${e}:${w}`;
}

/**
 * Derives a stable fallback dedupe key for legacy alerts that were created without one.
 */
export function deriveLegacyAlertDedupeKey(alert: {
  dedupeKey?: string | null;
  type: string;
  metricKey: string;
  title: string;
}): string {
  if (alert.dedupeKey?.trim()) return alert.dedupeKey.trim();
  // Strip trailing rolling date range parenthetical e.g. "(2026-11-01 to 2026-11-28)"
  const normalizedTitle = alert.title
    .replace(/\(\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}\)/gi, "")
    .trim();
  return buildAlertDedupeKey({
    type: alert.type,
    metricKey: alert.metricKey,
    entity: normalizedTitle,
    windowTag: "legacy",
  });
}

function inferDirection(
  alertType: string,
  delta: number
): AlertSupportingEvidence["trigger_condition"]["direction"] {
  if (alertType === "SYNC_FAILURE") return "SYNC";
  if (alertType === "INDEXING_DROP" || alertType === "TECHNICAL_INDEXING_REGRESSION") {
    return "REGRESSION";
  }
  if (alertType === "GROWTH" || alertType === "ORGANIC_GROWTH_SURGE") return "GROWTH";
  return delta >= 0 ? "SPIKE" : "DROP";
}

/**
 * Pure, deterministic evaluator that generates balanced two-sided reasoning for any SEO alert:
 * 1. `validReasoning` — concrete, quantified signals showing why the alert is a real SEO issue/opportunity.
 * 2. `incorrectReasoning` — concrete counter-signals, data caveats, and false-positive risks.
 * 3. `validityAssessment` — overall confidence (`high` | `medium` | `low`), takeaway, and 1–3 verification steps.
 */
export function evaluateTwoSidedAlertReasoning(params: {
  alertType: string;
  metricKey: string;
  baselineValue: number;
  currentValue: number;
  pctChange: number;
  explanation?: MetricChangeExplanation;
  syncStatus?: string;
  syncError?: string | null;
  daysAnalyzed?: number;
  expectedDays?: number;
  includeProvisional?: boolean;
  technicalMeta?: {
    totalChecked: number;
    indexed: number;
    notIndexed: number;
    canonicalMismatches: number;
    affectedUrls?: string[];
  };
  siteHostname?: string;
}): {
  validReasoning: AlertReasoningSide;
  incorrectReasoning: AlertReasoningSide;
  validityAssessment: AlertValidityAssessment;
} {
  const validSignals: AlertReasoningSignal[] = [];
  const falsePositiveSignals: AlertReasoningSignal[] = [];
  const verificationSteps: string[] = [];

  const exp = params.explanation;
  const delta = params.currentValue - params.baselineValue;
  const isDropAlert =
    delta < 0 ||
    params.alertType.includes("DROP") ||
    params.alertType.includes("DECAY") ||
    params.alertType.includes("DISPLACEMENT") ||
    params.alertType.includes("COMPRESSION");
  const isGrowthAlert =
    params.alertType === "GROWTH" || params.alertType === "ORGANIC_GROWTH_SURGE";
  const isIndexingAlert =
    params.alertType === "INDEXING_DROP" ||
    params.alertType === "TECHNICAL_INDEXING_REGRESSION" ||
    params.metricKey.toLowerCase() === "indexed_urls";
  const isSyncAlert =
    params.alertType === "SYNC_FAILURE" ||
    params.metricKey.toLowerCase() === "sync_age_hours";

  const syncStatus = params.syncStatus ?? "HEALTHY";
  const daysAnalyzed = params.daysAnalyzed ?? exp?.historical_trend.days_analyzed ?? 28;
  const expectedDays = params.expectedDays ?? exp?.historical_trend.expected_days ?? 28;
  const includeProvisional =
    params.includeProvisional ?? exp?.provenance.includeProvisional ?? false;
  const sampleBase = Math.max(Math.abs(params.baselineValue), Math.abs(params.currentValue));

  // ---------- 1. VALID REASONING SIGNALS (Why the alert is valid) ----------

  if (isIndexingAlert) {
    const notIndexed = params.technicalMeta?.notIndexed ?? 0;
    const mismatches = params.technicalMeta?.canonicalMismatches ?? 0;
    const total = params.technicalMeta?.totalChecked ?? notIndexed;
    validSignals.push({
      code: "VERIFIED_URL_INSPECTION_FAILURE",
      title: "Verified GSC URL Inspection failure",
      detail:
        total > 0
          ? `${notIndexed} of ${total} inspected priority URL(s) returned a non-PASS indexation verdict${mismatches > 0 ? `, including ${mismatches} Google-selected vs declared canonical mismatch(es)` : ""}.`
          : "0 URL Inspection records available yet (no URL Inspection verdict failures logged).",
      strength: total > 0 ? "strong" : "moderate",
    });
    if (mismatches > 0) {
      validSignals.push({
        code: "CANONICAL_EQUITY_CONFLICT",
        title: "Declared vs Google-selected canonical conflict",
        detail:
          "Google is overriding the declared canonical URL, which directly prevents the intended target URL from ranking and receiving search clicks.",
        strength: "strong",
      });
    }
    verificationSteps.push(
      "Run live URL Inspection in Google Search Console on the flagged URL(s) to confirm whether Google's selected canonical still diverges from the declared canonical."
    );
    verificationSteps.push(
      "Check if organic clicks consolidated onto the Google-selected alternate URL before treating this as net site-wide traffic loss."
    );
  } else if (isSyncAlert) {
    validSignals.push({
      code: "VERIFIED_SYNC_SLA_BREACH",
      title: "Ingestion refresh exceeded 4-hour SLA",
      detail: `Sync age reached ${Math.round(params.currentValue)}h against the ${Math.round(params.baselineValue)}h SLA${params.syncError ? ` (${params.syncError})` : ""}.`,
      strength: "strong",
    });
    validSignals.push({
      code: "DOWNSTREAM_DATA_FRESHNESS_RISK",
      title: "Dashboards and alerts rely on stale snapshots",
      detail:
        "Until ingestion resumes, period-over-period comparisons and daily trends will miss recent search activity.",
      strength: "moderate",
    });
    verificationSteps.push(
      "Check O+ Connectivity Health (/mcp-hub or `npm run check:connectivity`) to confirm whether Google/Bing OAuth credentials or API quotas caused the pause."
    );
    verificationSteps.push(
      "Trigger a manual sync retry in Connect Sources (/connect) and confirm lastSyncAt advances."
    );
  } else {
    // Time-series SEO metric alert (clicks, impressions, CTR, position, sessions, etc.)
    const isSmallSample =
      (params.metricKey === "clicks" ||
        params.metricKey === "sessions" ||
        params.metricKey === "bingClicks") &&
      sampleBase < 100
        ? true
        : params.metricKey === "impressions" && sampleBase < 1000
          ? true
          : params.metricKey === "keyEvents" && sampleBase < 20;

    // A. Sufficient sample size + finalized snapshots
    if (!isSmallSample && !includeProvisional && syncStatus === "HEALTHY" && daysAnalyzed >= expectedDays * 0.85) {
      validSignals.push({
        code: "SUFFICIENT_VOLUME_FINALIZED",
        title: "Statistically meaningful volume on finalized snapshots",
        detail: `Measured across ${daysAnalyzed}/${expectedDays} finalized days (provisional 3d excluded, healthy sync) with baseline volume of ${Math.round(params.baselineValue).toLocaleString()} → ${Math.round(params.currentValue).toLocaleString()} (${params.pctChange >= 0 ? "+" : ""}${params.pctChange.toFixed(1)}%).`,
        strength: "strong",
      });
    } else if (!isSmallSample) {
      validSignals.push({
        code: "MATERIAL_VOLUME_SHIFT",
        title: "Material absolute volume change",
        detail: `Moved by ${delta >= 0 ? "+" : ""}${Math.round(delta).toLocaleString()} (${params.pctChange >= 0 ? "+" : ""}${params.pctChange.toFixed(1)}%) from baseline ${Math.round(params.baselineValue).toLocaleString()}.`,
        strength: "moderate",
      });
    }

    // B. Sustained multi-day trend
    if (exp) {
      const tr = exp.historical_trend;
      const alignedDays = isDropAlert ? tr.days_below_baseline : tr.days_above_baseline;
      const alignedRatio = tr.days_analyzed > 0 ? alignedDays / tr.days_analyzed : 0;
      if (
        tr.days_analyzed >= 7 &&
        (alignedRatio >= 0.6 || tr.pattern === "STEP_CHANGE" || tr.pattern === "GRADUAL_TREND")
      ) {
        validSignals.push({
          code: "SUSTAINED_MULTIDAY_MOVEMENT",
          title: `Sustained multi-day ${isDropAlert ? "decline" : "expansion"} (${tr.pattern.replace(/_/g, " ")})`,
          detail: `${alignedDays} of ${tr.days_analyzed} analyzed days moved ${isDropAlert ? "below" : "above"} baseline (first-half avg ${tr.first_half_avg} → second-half avg ${tr.second_half_avg}), ruling out a single-day outlier.`,
          strength: alignedRatio >= 0.7 || tr.pattern === "STEP_CHANGE" ? "strong" : "moderate",
        });
      }

      // C. Concentrated on priority pages / non-branded queries
      const topPage = exp.primary_drivers.find((d) => d.dimension === "page");
      const topQuery = exp.primary_drivers.find((d) => d.dimension === "query");
      const nonBrandedSeg = exp.dimension_breakdowns?.branded_segments?.find((b) =>
        b.entity.toLowerCase().includes("non-branded")
      );
      if (topPage || topQuery) {
        const lead = topPage ?? topQuery!;
        validSignals.push({
          code: "CONCENTRATED_PRIORITY_DRIVERS",
          title: "Impact concentrated in identifiable priority URLs/queries",
          detail: `Top ${lead.dimension} "${lead.entity}" moved ${lead.baseline.toLocaleString()} → ${lead.current.toLocaleString()} (${lead.delta >= 0 ? "+" : ""}${lead.delta.toLocaleString()}${lead.share_of_change_pct !== null ? `, ${lead.share_of_change_pct.toFixed(0)}% of net change` : ""})${nonBrandedSeg && ((isDropAlert && nonBrandedSeg.delta < 0) || (isGrowthAlert && nonBrandedSeg.delta > 0)) ? `; non-branded queries moved ${nonBrandedSeg.delta >= 0 ? "+" : ""}${nonBrandedSeg.delta.toLocaleString()}` : ""}.`,
          strength:
            lead.share_of_change_pct !== null && Math.abs(lead.share_of_change_pct) >= 20
              ? "strong"
              : "moderate",
        });
      }

      // D. Aligned factor movement (impressions + CTR/ranking moving in lockstep)
      const alignedFactors = exp.factor_breakdown.filter((f) =>
        isDropAlert ? f.contribution < 0 : f.contribution > 0
      );
      if (alignedFactors.length >= 2) {
        validSignals.push({
          code: "ALIGNED_MULTI_FACTOR_SIGNAL",
          title: "Aligned movement across multiple underlying factors",
          detail: alignedFactors
            .map(
              (f) =>
                `${f.label} (${f.contribution >= 0 ? "+" : ""}${Math.round(f.contribution).toLocaleString()})`
            )
            .join(" and ") + " both moved in the same direction.",
          strength: "strong",
        });
      }

      // E. Corroborated by cross-source or annotations
      const crossSourceAligned = exp.correlated_events.find(
        (ev) =>
          ev.type === "CROSS_SOURCE" &&
          ((isDropAlert && /-\d/.test(ev.detail)) || (isGrowthAlert && /\+\d/.test(ev.detail)))
      );
      if (crossSourceAligned) {
        validSignals.push({
          code: "CROSS_SOURCE_CORROBORATION",
          title: `Corroborated by ${crossSourceAligned.title}`,
          detail: crossSourceAligned.detail,
          strength: "moderate",
        });
      }

      const overlappingUpdate = exp.correlated_events.find(
        (ev) => ev.type === "ANNOTATION" || ev.type === "TECHNICAL_SEO"
      );
      if (overlappingUpdate) {
        validSignals.push({
          code: "CORRELATED_SITE_OR_SERP_EVENT",
          title: `Overlaps with ${overlappingUpdate.title}`,
          detail: overlappingUpdate.detail,
          strength: "moderate",
        });
      }
    }
  }

  if (validSignals.length === 0) {
    validSignals.push({
      code: "THRESHOLD_TRIGGERED",
      title: "Configured alert threshold exceeded",
      detail: `${params.metricKey} shifted from ${params.baselineValue} to ${params.currentValue} (${params.pctChange >= 0 ? "+" : ""}${params.pctChange.toFixed(1)}%), crossing alert criteria.`,
      strength: "weak",
    });
  }

  // ---------- 2. INCORRECT / FALSE-POSITIVE REASONING (Why the alert may be wrong) ----------

  // A. Incomplete / stale / error sync
  if (!isSyncAlert && (syncStatus !== "HEALTHY" || (expectedDays > 0 && daysAnalyzed < expectedDays * 0.85))) {
    falsePositiveSignals.push({
      code: "PARTIAL_OR_STALE_SYNC",
      title: "Incomplete or delayed data sync",
      detail:
        syncStatus !== "HEALTHY"
          ? `Site sync status is "${syncStatus}"${params.syncError ? ` (${params.syncError})` : ""} — missing recent snapshots can manufacture a false traffic drop.`
          : `Only ${daysAnalyzed} of ${expectedDays} expected daily snapshots are present in the current window, skewing period-over-period totals.`,
      strength: "strong",
    });
    verificationSteps.push(
      "Verify data completeness and connector sync health in /mcp-hub before escalating as an SEO regression."
    );
  }

  // B. Provisional days included
  if (includeProvisional && !isSyncAlert && !isIndexingAlert) {
    falsePositiveSignals.push({
      code: "PROVISIONAL_DATA_VOLATILITY",
      title: "Includes mutable provisional GSC days",
      detail:
        "The latest 3 days of Google Search Console data are still provisional and frequently revised upward once Google finalizes processing.",
      strength: "strong",
    });
    verificationSteps.push(
      "Re-evaluate this alert with provisional days excluded after 72 hours."
    );
  }

  // C. Small sample size distortion
  const smallSample =
    !isSyncAlert &&
    !isIndexingAlert &&
    ((["clicks", "sessions", "bingClicks"].includes(params.metricKey) && sampleBase < 100) ||
      (params.metricKey === "impressions" && sampleBase < 1000) ||
      (params.metricKey === "keyEvents" && sampleBase < 20) ||
      (params.metricKey === "ctr" && sampleBase === 0));

  if (smallSample) {
    falsePositiveSignals.push({
      code: "SMALL_SAMPLE_SIZE",
      title: "Small sample size exaggerates percentage swings",
      detail: `Low baseline/current volume (${params.baselineValue} → ${params.currentValue}) means a handful of clicks or sessions creates large percentage variance with low statistical reliability.`,
      strength: "strong",
    });
    verificationSteps.push(
      "Expand the lookback window to 60–90 days to check whether the movement persists at higher sample volume."
    );
  }

  // D. Seasonality / festive / volatile baseline distortion
  const seasonalEvent = exp?.correlated_events.find((e) => e.type === "SEASONAL_WINDOW");
  if (seasonalEvent) {
    falsePositiveSignals.push({
      code: "SEASONAL_BASELINE_DISTORTION",
      title: `Seasonality / holiday baseline overlap (${seasonalEvent.title})`,
      detail: `${seasonalEvent.detail} Comparing against a festive peak or trough can trigger a false SEO alarm even when rankings are intact.`,
      strength: "moderate",
    });
    verificationSteps.push(
      "Compare year-over-year (YoY) performance in the Seasonal & Festive report to separate cyclical demand from SEO changes."
    );
  } else if (exp?.historical_trend.pattern === "VOLATILE") {
    falsePositiveSignals.push({
      code: "HIGH_DAILY_VOLATILITY",
      title: "High day-to-day / weekday noise",
      detail:
        "Daily values fluctuated sharply across the window, increasing the chance this alert reflects short-term volatility rather than a structural shift.",
      strength: "moderate",
    });
  }

  // E. Traffic shifting across canonical / redirected / sibling URLs (offsetting gains)
  const hasOffsettingPages = (exp?.offsetting_drivers ?? []).some(
    (d) => d.dimension === "page" && Math.abs(d.delta) > 0
  );
  const hasCanonicalConflict =
    (params.technicalMeta?.canonicalMismatches ?? 0) > 0 ||
    exp?.correlated_events.some(
      (e) => e.type === "TECHNICAL_SEO" && /canonical/i.test(e.detail)
    );

  if (hasOffsettingPages || (isIndexingAlert && hasCanonicalConflict)) {
    const offLead = exp?.offsetting_drivers.find((d) => d.dimension === "page");
    falsePositiveSignals.push({
      code: "CANONICAL_OR_URL_SHIFT",
      title: "Traffic may have shifted to another site URL rather than been lost",
      detail: offLead
        ? `While declining URLs fell, sibling page "${offLead.entity}" moved in the opposite direction (${offLead.delta >= 0 ? "+" : ""}${offLead.delta.toLocaleString()}), suggesting partial URL consolidation or canonical rerouting.`
        : "When Google selects an alternate canonical on the same domain, clicks often consolidate onto the Google-selected URL instead of disappearing from the site.",
      strength: "moderate",
    });
    verificationSteps.push(
      "Check combined clicks across both the declared URL and the Google-selected / sibling URL to measure true net traffic impact."
    );
  }

  // F. Brand-demand dip vs actual ranking loss
  if (exp && !isIndexingAlert && !isSyncAlert) {
    const brandedSeg = exp.dimension_breakdowns?.branded_segments?.find(
      (b) => b.entity.toLowerCase() === "branded queries"
    );
    const demandFactor = exp.factor_breakdown.find(
      (f) => f.factor === "demand_impressions_effect"
    );
    const serpCtrFactor = exp.factor_breakdown.find(
      (f) => f.factor === "serp_ctr_effect"
    );

    if (
      brandedSeg &&
      brandedSeg.share_of_change_pct !== null &&
      brandedSeg.share_of_change_pct >= 35
    ) {
      falsePositiveSignals.push({
        code: "BRAND_DEMAND_VS_SEO_RANKING",
        title: "Branded search demand drove a large share of the shift",
        detail: `Branded queries accounted for ~${brandedSeg.share_of_change_pct.toFixed(0)}% of net change (${brandedSeg.delta >= 0 ? "+" : ""}${brandedSeg.delta.toLocaleString()}), which often reflects paid/PR/offline brand demand shifts rather than an organic SEO ranking issue.`,
        strength: "moderate",
      });
      verificationSteps.push(
        "Check marketing/PR campaign calendars and Google Trends for brand search volume before blaming organic rankings."
      );
    } else if (
      serpCtrFactor &&
      serpCtrFactor.share_of_change_pct !== null &&
      serpCtrFactor.share_of_change_pct >= 45
    ) {
      falsePositiveSignals.push({
        code: "SERP_LAYOUT_OR_AIO_SHIFT",
        title: "SERP layout / AI Overview / ad crowding rather than ranking loss",
        detail: `${serpCtrFactor.interpretation} Rankings themselves may not have degraded — external SERP features or ads may be absorbing clicks.`,
        strength: "moderate",
      });
      verificationSteps.push(
        "Inspect the live Google SERP for the top 3 affected queries to check for AI Overviews, Local Pack shifts, or expanded paid ads."
      );
    } else if (
      demandFactor &&
      demandFactor.share_of_change_pct !== null &&
      demandFactor.share_of_change_pct >= 65
    ) {
      falsePositiveSignals.push({
        code: "MARKET_DEMAND_SHIFT_NOT_RANKING",
        title: "Search demand swing rather than ranking displacement",
        detail: `Impressions/demand explained ~${demandFactor.share_of_change_pct.toFixed(0)}% of the change; fewer or more users searching the topic does not necessarily indicate an SEO regression or win.`,
        strength: "moderate",
      });
    }

    // G. Hidden / anonymised query blind spot
    if (
      exp.reconciliation?.visible_query_coverage_pct !== null &&
      exp.reconciliation?.visible_query_coverage_pct !== undefined &&
      exp.reconciliation.visible_query_coverage_pct < 85
    ) {
      const hiddenPct = (100 - exp.reconciliation.visible_query_coverage_pct).toFixed(1);
      falsePositiveSignals.push({
        code: "ANONYMISED_QUERY_GAP",
        title: `${hiddenPct}% of traffic sits in anonymised GSC queries`,
        detail:
          "Google Search Console hides long-tail/privacy-filtered queries from row-level attribution; the true driver could partially sit inside unattributed long-tail queries.",
        strength: Number(hiddenPct) >= 35 ? "moderate" : "weak",
      });
    }

    // H. Cross-source divergence (e.g., GSC dropped while GA4 held up or Bing rose)
    const divergentCross = exp.correlated_events.find(
      (ev) =>
        ev.type === "CROSS_SOURCE" &&
        ((isDropAlert && /\+\d/.test(ev.detail)) || (isGrowthAlert && /-\d/.test(ev.detail)))
    );
    if (divergentCross) {
      falsePositiveSignals.push({
        code: "CROSS_SOURCE_DIVERGENCE",
        title: `Diverges from ${divergentCross.title}`,
        detail: `${divergentCross.detail} Divergence across data sources can indicate channel shift, tracking differences, or a single-engine fluctuation rather than broad site impact.`,
        strength: "moderate",
      });
    }
  }

  // Indexing / Sync specific false-positive risks
  if (isIndexingAlert) {
    falsePositiveSignals.push({
      code: "POINT_IN_TIME_INSPECTION_LAG",
      title: "Point-in-time inspection snapshot may already be outdated",
      detail:
        "URL Inspection reflects the last crawled timestamp; if a canonical fix was deployed recently, Google may not have recrawled the page yet.",
      strength: "moderate",
    });
  }
  if (isSyncAlert) {
    falsePositiveSignals.push({
      code: "TRANSIENT_QUOTA_BACKOFF",
      title: "Transient API quota backoff — not an actual traffic drop",
      detail:
        "A sync delay means data ingestion paused temporarily; underlying live Google/Bing rankings and user traffic are unaffected and backfill automatically once sync resumes.",
      strength: "strong",
    });
  }

  // Always guarantee at least one honest, grounded counter-caveat
  if (falsePositiveSignals.length === 0) {
    falsePositiveSignals.push({
      code: "UNLOGGED_EXTERNAL_CONTEXT",
      title: "Unlogged external or SERP factors not visible in snapshots",
      detail:
        "Stored GSC/GA4/Bing snapshots cannot directly observe competitor ad spend, offline promotions, or unannotated site deployments.",
      strength: "weak",
    });
  }

  // ---------- 3. OVERALL VALIDITY ASSESSMENT ----------
  let score = 68;
  for (const s of validSignals) {
    score += s.strength === "strong" ? 10 : s.strength === "moderate" ? 5 : 2;
  }
  for (const fp of falsePositiveSignals) {
    if (
      fp.code === "PARTIAL_OR_STALE_SYNC" ||
      fp.code === "SMALL_SAMPLE_SIZE" ||
      fp.code === "PROVISIONAL_DATA_VOLATILITY"
    ) {
      score -= 26;
    } else if (fp.code === "TRANSIENT_QUOTA_BACKOFF") {
      score -= 10;
    } else {
      score -= fp.strength === "strong" ? 14 : fp.strength === "moderate" ? 7 : 3;
    }
  }
  score = Math.max(15, Math.min(96, score));

  const confidence: "high" | "medium" | "low" =
    score >= 75 ? "high" : score >= 45 ? "medium" : "low";

  if (verificationSteps.length === 0) {
    verificationSteps.push(
      "Cross-check the top contributing URLs/queries against recent site changes and live Google SERPs."
    );
    verificationSteps.push(
      "Confirm whether the movement persists across the next 7–14 finalized days before making broad template changes."
    );
  }

  const topValid = validSignals[0];
  const topFp = falsePositiveSignals[0];
  const takeaway =
    confidence === "high"
      ? `High validity (${score}/100): ${topValid.title.toLowerCase()} supports a real signal; double-check ${topFp.title.toLowerCase()} before taking major action.`
      : confidence === "medium"
        ? `Medium validity (${score}/100): ${topValid.title.toLowerCase()} indicates a notable shift, but ${topFp.title.toLowerCase()} could partially explain or distort the alert.`
        : `Low validity (${score}/100): high false-positive risk due to ${topFp.title.toLowerCase()}; verify data completeness and baseline before treating as an SEO issue.`;

  return {
    validReasoning: {
      summary: `${validSignals.length} supporting signal(s): led by ${topValid.title.toLowerCase()}.`,
      signals: validSignals,
    },
    incorrectReasoning: {
      summary: `${falsePositiveSignals.length} false-positive risk(s) / caveat(s): watch for ${topFp.title.toLowerCase()}.`,
      signals: falsePositiveSignals,
    },
    validityAssessment: {
      confidence,
      confidenceScore: score,
      takeaway,
      verificationSteps: verificationSteps.slice(0, 3),
    },
  };
}

/**
 * Pure converter: transforms a reconciled `MetricChangeExplanation` from the shared
 * semantic layer into structured `AlertSupportingEvidence` so alert numbers and
 * drivers reconcile 100% with dashboards & Claude MCP reasoning.
 */
export function buildAlertEvidenceFromMetricExplanation(params: {
  explanation: MetricChangeExplanation;
  alertType: string;
  ruleName: string;
  thresholdDescription: string;
  windowLabel?: string;
  extraSources?: string[];
  extraExplanation?: string;
}): AlertSupportingEvidence {
  const { explanation } = params;
  const delta = Number((explanation.current_value - explanation.baseline_value).toFixed(4));
  const pct = Number(explanation.pct_change.toFixed(1));

  const sources = Array.from(
    new Set([
      explanation.provenance.source,
      ...explanation.correlated_events
        .filter((e) => e.type === "CROSS_SOURCE")
        .map((e) => e.title.replace(/\s+Cross-Source Check$/i, "")),
      ...(params.extraSources ?? []),
    ])
  );

  const twoSided = evaluateTwoSidedAlertReasoning({
    alertType: params.alertType,
    metricKey: explanation.metric,
    baselineValue: explanation.baseline_value,
    currentValue: explanation.current_value,
    pctChange: pct,
    explanation,
    siteHostname: explanation.target.hostname,
  });

  return {
    version: "v2",
    trigger_condition: {
      rule_name: params.ruleName,
      alert_type: params.alertType,
      metric_key: explanation.metric,
      direction: inferDirection(params.alertType, delta),
      threshold_description: params.thresholdDescription,
      window_label: params.windowLabel ?? explanation.provenance.dateRange,
      comparison_window: explanation.provenance.comparisonRange,
    },
    quantified_comparison: {
      metric_label: explanation.metric_label,
      baseline_value: explanation.baseline_value,
      current_value: explanation.current_value,
      delta,
      pct_change: pct,
    },
    top_drivers: explanation.primary_drivers.slice(0, 6).map((d) => ({
      dimension: d.dimension,
      entity: d.entity,
      baseline: d.baseline,
      current: d.current,
      delta: d.delta,
      pct_change: d.pct_change,
      share_of_change_pct: d.share_of_change_pct,
      ...(d.context ? { context: d.context } : {}),
    })),
    factor_breakdown: explanation.factor_breakdown.map((f) => ({
      factor: f.factor,
      label: f.label,
      contribution: f.contribution,
      share_of_change_pct: f.share_of_change_pct,
      interpretation: f.interpretation,
    })),
    sources_and_caveats: {
      sources,
      date_range: explanation.provenance.dateRange,
      comparison_range: explanation.provenance.comparisonRange,
      last_sync_at: explanation.provenance.lastSyncAt,
      provisional_days_excluded: !explanation.provenance.includeProvisional,
      confidence: explanation.confidence,
      confidence_score: explanation.confidence_score,
      caveats: explanation.caveats,
    },
    explanation_summary: params.extraExplanation
      ? `${explanation.summary} ${params.extraExplanation}`
      : explanation.summary,
    next_steps: explanation.next_steps,
    reconciled_with_semantic_layer: explanation.reconciliation.reconciled,
    ...twoSided,
  };
}

const TIME_SERIES_METRIC_KEYS = new Set([
  "clicks",
  "impressions",
  "ctr",
  "weightedposition",
  "position",
  "sessions",
  "keyevents",
  "bingclicks",
]);

/**
 * RBAC-enforced semantic builder for supporting evidence on any triggered alert.
 * Guarantees strict per-site isolation so no cross-client data can enter evidenceJson.
 */
export async function buildAlertSupportingEvidence(
  user: AuthContext,
  params: {
    siteId: string;
    alertType: string;
    metricKey: string;
    baselineValue: number;
    currentValue: number;
    ruleName?: string;
    thresholdDescription?: string;
    days?: number;
    extraExplanation?: string;
  }
): Promise<AlertSupportingEvidence> {
  await assertSiteAccess(user, params.siteId, "view_analytics");
  const days = params.days ?? 28;
  const cleanMetric = params.metricKey.trim().toLowerCase();

  // 1. Time-series metric alert -> reconcile directly with shared explainMetricChange()
  if (TIME_SERIES_METRIC_KEYS.has(cleanMetric)) {
    const explanation = await explainMetricChange(user, {
      siteId: params.siteId,
      metric: params.metricKey,
      days,
      includeProvisional: false,
      topN: 5,
    });
    return buildAlertEvidenceFromMetricExplanation({
      explanation,
      alertType: params.alertType,
      ruleName:
        params.ruleName ??
        `${params.alertType.replace(/_/g, " ")} (${days}d finalized)`,
      thresholdDescription:
        params.thresholdDescription ??
        `${explanation.metric_label} moved ${explanation.pct_change >= 0 ? "+" : ""}${explanation.pct_change.toFixed(1)}% vs prior ${days}d baseline`,
      windowLabel: `${days}d finalized (${explanation.provenance.dateRange})`,
      extraExplanation: params.extraExplanation,
    });
  }

  // 2. Technical / Indexing alert -> query URL inspections strictly for this siteId
  const site = await prisma.site.findUniqueOrThrow({
    where: { id: params.siteId },
    include: { client: true },
  });

  if (
    params.alertType === "INDEXING_DROP" ||
    params.alertType === "TECHNICAL_INDEXING_REGRESSION" ||
    cleanMetric === "indexed_urls"
  ) {
    const inspections = await prisma.urlInspection.findMany({
      where: { siteId: params.siteId },
      orderBy: { lastCheckedAt: "desc" },
    });
    const failed = inspections.filter((i) => i.verdict !== "PASS");
    const mismatches = inspections.filter(
      (i) =>
        i.declaredCanonical &&
        i.googleCanonical &&
        i.declaredCanonical !== i.googleCanonical
    );

    const delta = Number((params.currentValue - params.baselineValue).toFixed(2));
    const pct = Number(computeDeltaPct(params.currentValue, params.baselineValue).toFixed(1));
    const twoSided = evaluateTwoSidedAlertReasoning({
      alertType: params.alertType,
      metricKey: params.metricKey,
      baselineValue: params.baselineValue,
      currentValue: params.currentValue,
      pctChange: pct,
      syncStatus: site.syncStatus,
      syncError: site.syncError,
      technicalMeta: {
        totalChecked: inspections.length,
        indexed: inspections.length - failed.length,
        notIndexed: failed.length,
        canonicalMismatches: mismatches.length,
      },
      siteHostname: site.hostname,
    });

    return {
      version: "v2",
      trigger_condition: {
        rule_name: params.ruleName ?? "URL Indexing & Canonical Regression Guard",
        alert_type: params.alertType,
        metric_key: params.metricKey,
        direction: "REGRESSION",
        threshold_description:
          params.thresholdDescription ??
          "Triggered when priority URLs lose indexation or Google selects a conflicting canonical URL.",
        window_label: "Latest URL Inspection snapshot",
        comparison_window: "Declared canonical / prior PASS verdict",
      },
      quantified_comparison: {
        metric_label: "Indexed / Valid URLs",
        baseline_value: params.baselineValue,
        current_value: params.currentValue,
        delta,
        pct_change: pct,
      },
      top_drivers: (failed.length > 0 ? failed : mismatches).slice(0, 5).map((u) => ({
        dimension: "url_inspection",
        entity: u.url.replace(/^https?:\/\/[^/]+/, "") || "/",
        baseline: 1,
        current: u.verdict === "PASS" ? 1 : 0,
        delta: u.verdict === "PASS" ? 0 : -1,
        pct_change: u.verdict === "PASS" ? 0 : -100,
        share_of_change_pct:
          failed.length > 0 ? Number(((1 / failed.length) * 100).toFixed(1)) : null,
        context:
          u.declaredCanonical &&
          u.googleCanonical &&
          u.declaredCanonical !== u.googleCanonical
            ? `${u.coverageState} · Google selected ${u.googleCanonical.replace(/^https?:\/\/[^/]+/, "")}`
            : u.coverageState,
      })),
      factor_breakdown: [
        {
          factor: "unindexed_urls",
          label: "Not-Indexed Priority URLs",
          contribution: -failed.length,
          share_of_change_pct: null,
          interpretation: `${failed.length} of ${inspections.length} inspected URL(s) returned non-PASS verdict (${mismatches.length} canonical mismatch(es)).`,
        },
      ],
      sources_and_caveats: {
        sources: ["Google Search Console URL Inspection API"],
        date_range: "Latest point-in-time inspection",
        comparison_range: "Expected PASS indexation state",
        last_sync_at: site.lastSyncAt ? site.lastSyncAt.toISOString() : null,
        provisional_days_excluded: true,
        confidence: inspections.length > 0 ? "HIGH" : "LOW",
        confidence_score: inspections.length > 0 ? 90 : 40,
        caveats: [
          "URL Inspection API returns point-in-time snapshots for sampled/priority URLs, not a full-site live crawl.",
        ],
      },
      explanation_summary:
        params.extraExplanation ??
        `Detected ${failed.length} non-indexed URL(s) and ${mismatches.length} canonical mismatch(es) on ${site.hostname}.`,
      next_steps: [
        "Align rel=canonical tags and internal links so declared canonical matches the preferred URL.",
        "Re-inspect affected URLs in Google Search Console after deploying fixes.",
      ],
      reconciled_with_semantic_layer: true,
      ...twoSided,
    };
  }

  // 3. Sync failure or custom alert fallback
  const delta = Number((params.currentValue - params.baselineValue).toFixed(2));
  const pct = Number(computeDeltaPct(params.currentValue, params.baselineValue).toFixed(1));
  const syncTwoSided = evaluateTwoSidedAlertReasoning({
    alertType: params.alertType,
    metricKey: params.metricKey,
    baselineValue: params.baselineValue,
    currentValue: params.currentValue,
    pctChange: pct,
    syncStatus: site.syncStatus,
    syncError: site.syncError,
    siteHostname: site.hostname,
  });

  return {
    version: "v2",
    trigger_condition: {
      rule_name: params.ruleName ?? `${params.alertType.replace(/_/g, " ")} Monitor`,
      alert_type: params.alertType,
      metric_key: params.metricKey,
      direction: inferDirection(params.alertType, delta),
      threshold_description:
        params.thresholdDescription ??
        `Threshold exceeded on ${params.metricKey} (baseline ${params.baselineValue} → current ${params.currentValue}).`,
      window_label: "Latest sync telemetry",
      comparison_window: "Expected SLA threshold",
    },
    quantified_comparison: {
      metric_label: params.metricKey,
      baseline_value: params.baselineValue,
      current_value: params.currentValue,
      delta,
      pct_change: pct,
    },
    top_drivers: [
      {
        dimension: "source_sync",
        entity: site.gscProperty || site.hostname,
        baseline: params.baselineValue,
        current: params.currentValue,
        delta,
        pct_change: pct,
        share_of_change_pct: 100,
        context: `Sync status: ${site.syncStatus}${site.syncError ? ` (${site.syncError})` : ""}`,
      },
    ],
    factor_breakdown: [],
    sources_and_caveats: {
      sources: ["O+ Ingestion & Sync Telemetry"],
      date_range: "Current sync state",
      comparison_range: "4-hour refresh SLA",
      last_sync_at: site.lastSyncAt ? site.lastSyncAt.toISOString() : null,
      provisional_days_excluded: true,
      confidence: "HIGH",
      confidence_score: 92,
      caveats: [
        "Performance alerts are paused until source ingestion returns to HEALTHY status to avoid false-positive traffic drops.",
      ],
    },
    explanation_summary:
      params.extraExplanation ??
      `${site.hostname} reported ${params.alertType} (${params.metricKey}: ${params.baselineValue} → ${params.currentValue}).`,
    next_steps: [
      "Run `npm run check:connectivity` or open /mcp-hub Connectivity Health to inspect source credentials and quota status.",
      "Reconnect or retry sync in Connect Sources (/connect).",
    ],
    reconciled_with_semantic_layer: true,
    ...syncTwoSided,
  };
}

/**
 * Safely parses structured AlertSupportingEvidence from alert.evidenceJson,
 * upgrading legacy evidence objects into a consistent typed structure.
 */
export function parseAlertSupportingEvidence(
  evidenceJson: string,
  alertMeta?: {
    type: string;
    title: string;
    summary: string;
    metricKey: string;
    baselineValue: number;
    currentValue: number;
    detectedAt?: Date | string;
  }
): AlertSupportingEvidence {
  try {
    const parsed = JSON.parse(evidenceJson) as Partial<AlertSupportingEvidence> &
      Record<string, unknown>;
    if (
      parsed &&
      parsed.version === "v2" &&
      parsed.trigger_condition &&
      parsed.quantified_comparison &&
      Array.isArray(parsed.top_drivers)
    ) {
      if (
        parsed.validReasoning &&
        parsed.incorrectReasoning &&
        parsed.validityAssessment
      ) {
        return parsed as AlertSupportingEvidence;
      }
      // Upgrade v2 payloads that predate two-sided reasoning seamlessly
      const twoSided = evaluateTwoSidedAlertReasoning({
        alertType: parsed.trigger_condition.alert_type,
        metricKey: parsed.trigger_condition.metric_key,
        baselineValue: parsed.quantified_comparison.baseline_value,
        currentValue: parsed.quantified_comparison.current_value,
        pctChange: parsed.quantified_comparison.pct_change,
      });
      return {
        ...(parsed as AlertSupportingEvidence),
        ...twoSided,
      };
    }

    // Gracefully normalize legacy evidenceJson payloads
    const baseline = alertMeta?.baselineValue ?? 0;
    const current = alertMeta?.currentValue ?? 0;
    const delta = Number((current - baseline).toFixed(2));
    const pct = Number(computeDeltaPct(current, baseline).toFixed(1));
    const legacyEntities = Array.isArray(parsed?.affectedEntities)
      ? (parsed.affectedEntities as Array<{
          label: string;
          type?: string;
          current?: number;
          previous?: number;
          deltaPct?: number;
        }>)
      : [];

    const drivers: AlertEvidenceDriver[] = legacyEntities.map((e) => {
      const prev = Number(e.previous ?? 0);
      const cur = Number(e.current ?? 0);
      const d = Number((cur - prev).toFixed(2));
      return {
        dimension: e.type ?? "entity",
        entity: e.label,
        baseline: prev,
        current: cur,
        delta: d,
        pct_change: Number(e.deltaPct ?? computeDeltaPct(cur, prev)),
        share_of_change_pct: delta !== 0 ? Number(((d / delta) * 100).toFixed(1)) : null,
      };
    });

    if (drivers.length === 0 && typeof parsed?.topAffectedUrl === "string") {
      drivers.push({
        dimension: "page",
        entity: parsed.topAffectedUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
        baseline,
        current,
        delta,
        pct_change: pct,
        share_of_change_pct: null,
      });
    }

    const legacyActions = Array.isArray(parsed?.recommendedActions)
      ? (parsed.recommendedActions as string[])
      : ["Inspect driver breakdown and verify finalized daily snapshots."];

    const rawConf = String(parsed?.confidence ?? "MEDIUM").toUpperCase();
    const confidence: "HIGH" | "MEDIUM" | "LOW" =
      rawConf === "HIGH" ? "HIGH" : rawConf === "LOW" ? "LOW" : "MEDIUM";

    const twoSidedFallback = evaluateTwoSidedAlertReasoning({
      alertType: alertMeta?.type ?? "ALERT",
      metricKey: alertMeta?.metricKey ?? "clicks",
      baselineValue: baseline,
      currentValue: current,
      pctChange: pct,
      includeProvisional: parsed?.provisionalDaysExcluded === false,
    });

    return {
      version: "v2",
      trigger_condition: {
        rule_name: alertMeta?.title ?? "Automated SEO Alert",
        alert_type: alertMeta?.type ?? "ALERT",
        metric_key: alertMeta?.metricKey ?? "clicks",
        direction: inferDirection(alertMeta?.type ?? "ALERT", delta),
        threshold_description: `Metric ${alertMeta?.metricKey ?? "clicks"} moved from ${baseline} to ${current} (${pct >= 0 ? "+" : ""}${pct}%).`,
        window_label: "Finalised window",
        comparison_window: "Prior baseline period",
      },
      quantified_comparison: {
        metric_label: alertMeta?.metricKey ?? "clicks",
        baseline_value: baseline,
        current_value: current,
        delta,
        pct_change: pct,
      },
      top_drivers: drivers,
      factor_breakdown: [],
      sources_and_caveats: {
        sources: ["Google Search Console (Finalised)"],
        date_range: "Latest finalized period",
        comparison_range: "Prior baseline",
        last_sync_at: null,
        provisional_days_excluded: parsed?.provisionalDaysExcluded !== false,
        confidence,
        confidence_score: confidence === "HIGH" ? 85 : confidence === "LOW" ? 40 : 65,
        caveats: [
          "Latest 3 provisional GSC days are excluded from alert triggers.",
        ],
      },
      explanation_summary: alertMeta?.summary ?? "Metric anomaly detected on finalized snapshots.",
      next_steps: legacyActions,
      reconciled_with_semantic_layer: false,
      ...twoSidedFallback,
    };
  } catch {
    return parseAlertSupportingEvidence("{}", alertMeta);
  }
}

export interface UpsertAlertInput {
  siteId: string;
  dedupeKey: string;
  type: string;
  category: string;
  severity: string;
  title: string;
  summary: string;
  metricKey: string;
  baselineValue: number;
  currentValue: number;
  evidence: AlertSupportingEvidence;
  assignedToUserId?: string | null;
}

/**
 * Idempotent canonical alert upsert (PRD §4.7):
 * - If an alert with the same (siteId, dedupeKey) already exists:
 *   - If DISMISSED: stays suppressed (refreshes lastDetectedAt & evidence without reopening).
 *   - If OPEN/RESOLVED: updates lastDetectedAt, increments occurrenceCount, and refreshes metrics/evidence.
 * - Otherwise creates a new canonical Alert row.
 */
export async function upsertCanonicalAlert(input: UpsertAlertInput): Promise<{
  action: "created" | "updated" | "suppressed_dismissed";
  alertId: string;
  dedupeKey: string;
}> {
  const now = new Date();
  const evidenceJson = JSON.stringify(input.evidence);

  const existing = await prisma.alert.findFirst({
    where: { siteId: input.siteId, dedupeKey: input.dedupeKey },
  });

  if (existing) {
    if (existing.status === "DISMISSED") {
      await prisma.alert.update({
        where: { id: existing.id },
        data: {
          lastDetectedAt: now,
          occurrenceCount: { increment: 1 },
          evidenceJson,
        },
      });
      return {
        action: "suppressed_dismissed",
        alertId: existing.id,
        dedupeKey: input.dedupeKey,
      };
    }

    await prisma.alert.update({
      where: { id: existing.id },
      data: {
        category: input.category,
        severity: input.severity,
        title: input.title,
        summary: input.summary,
        baselineValue: input.baselineValue,
        currentValue: input.currentValue,
        evidenceJson,
        lastDetectedAt: now,
        occurrenceCount: { increment: 1 },
      },
    });
    return {
      action: "updated",
      alertId: existing.id,
      dedupeKey: input.dedupeKey,
    };
  }

  try {
    const created = await prisma.alert.create({
      data: {
        siteId: input.siteId,
        dedupeKey: input.dedupeKey,
        type: input.type,
        category: input.category,
        severity: input.severity,
        status: "OPEN",
        title: input.title,
        summary: input.summary,
        metricKey: input.metricKey,
        baselineValue: input.baselineValue,
        currentValue: input.currentValue,
        evidenceJson,
        assignedToUserId: input.assignedToUserId ?? null,
        occurrenceCount: 1,
        detectedAt: now,
        lastDetectedAt: now,
      },
    });
    return {
      action: "created",
      alertId: created.id,
      dedupeKey: input.dedupeKey,
    };
  } catch (err) {
    // Handle concurrent unique constraint race cleanly (Prisma P2002)
    const code = (err as { code?: string })?.code;
    if (code === "P2002") {
      const raced = await prisma.alert.findFirstOrThrow({
        where: { siteId: input.siteId, dedupeKey: input.dedupeKey },
      });
      await prisma.alert.update({
        where: { id: raced.id },
        data: {
          lastDetectedAt: now,
          occurrenceCount: { increment: 1 },
          evidenceJson,
        },
      });
      return {
        action: raced.status === "DISMISSED" ? "suppressed_dismissed" : "updated",
        alertId: raced.id,
        dedupeKey: input.dedupeKey,
      };
    }
    throw err;
  }
}
