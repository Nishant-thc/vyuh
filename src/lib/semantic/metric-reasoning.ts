/**
 * Shared Semantic Metric-Change Attribution & Reasoning Engine
 *
 * MCP-First, API-Private single source of truth (`src/lib/semantic/`):
 * Both the O+ Next.js web app and the O+ Remote MCP Server (`/api/mcp`) call
 * `explainMetricChange()` so every dashboard, alert view, in-app AI helper,
 * and Claude MCP response returns identical, mathematically reconciled explanations.
 *
 * Principles (PRD §1, §7, §10.3):
 * - Reconciled factor decomposition (exact Shapley / additive attribution — zero residual)
 * - Ranked drivers across queries, pages, buckets, page types, devices, countries, channels, or clients
 * - Correlated alerts, annotations, seasonal windows, technical checks, and cross-source signals
 * - Explicit confidence scoring & data caveats — never fabricates causes
 */

import { prisma } from "@/lib/db";
import {
  assertPermission,
  assertSiteAccess,
  type AuthContext,
} from "@/lib/auth/rbac";
import {
  aggregateMetrics,
  computeCtr,
  computeDeltaPct,
  computeHiddenQueryGap,
  computeWeightedPosition,
} from "./metrics";
import {
  resolveSiteDateWindow,
  type DateRangeOptions,
  type ProvenanceMeta,
} from "./queries";
import { FESTIVE_SEASONAL_CALENDAR } from "./seasonal-festive";

export type ExplainableMetric =
  | "clicks"
  | "impressions"
  | "ctr"
  | "weightedPosition"
  | "sessions"
  | "keyEvents"
  | "bingClicks";

export type MetricDirection = "increase" | "decrease" | "flat";
export type PerformanceDirection = "improved" | "declined" | "flat";
export type ConfidenceLevel = "HIGH" | "MEDIUM" | "LOW";

export type DriverDimension =
  | "query"
  | "page"
  | "bucket"
  | "page_type"
  | "device"
  | "country"
  | "search_type"
  | "branded_segment"
  | "channel"
  | "source_medium"
  | "client";

export interface FactorContribution {
  factor: string;
  label: string;
  contribution: number;
  share_of_change_pct: number | null;
  baseline_driver_value?: number;
  current_driver_value?: number;
  driver_pct_change?: number;
  interpretation: string;
}

export interface MetricDriver {
  dimension: DriverDimension;
  entity: string;
  baseline: number;
  current: number;
  delta: number;
  pct_change: number;
  share_of_change_pct: number | null;
  direction: MetricDirection;
  context?: string;
}

export interface CorrelatedEvent {
  type:
    | "ALERT"
    | "ANNOTATION"
    | "SEASONAL_WINDOW"
    | "TECHNICAL_SEO"
    | "CROSS_SOURCE"
    | "HISTORICAL_TREND";
  title: string;
  date?: string;
  severity?: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";
  detail: string;
  correlation_note: string;
}

export interface HistoricalTrendSummary {
  pattern:
    | "STEP_CHANGE"
    | "GRADUAL_TREND"
    | "VOLATILE"
    | "STEADY"
    | "INSUFFICIENT_DATA";
  days_analyzed: number;
  expected_days: number;
  days_above_baseline: number;
  days_below_baseline: number;
  first_half_avg: number;
  second_half_avg: number;
  peak_day: { date: string; value: number } | null;
  trough_day: { date: string; value: number } | null;
  summary: string;
}

export interface ReasoningReconciliation {
  factor_sum: number;
  actual_delta: number;
  residual: number;
  reconciled: boolean;
  visible_query_coverage_pct: number | null;
  hidden_query_delta: number | null;
}

export interface MetricChangeExplanation {
  metric: ExplainableMetric;
  metric_label: string;
  scope: "site" | "portfolio";
  target: {
    siteId?: string;
    clientId?: string;
    clientName?: string;
    hostname?: string;
    siteCount?: number;
  };
  summary: string;
  narrative: string;
  direction: MetricDirection;
  performance_direction: PerformanceDirection;
  baseline_value: number;
  current_value: number;
  delta: number;
  pct_change: number;
  confidence: ConfidenceLevel;
  confidence_score: number;
  confidence_reasons: string[];
  factor_breakdown: FactorContribution[];
  reconciliation: ReasoningReconciliation;
  primary_drivers: MetricDriver[];
  offsetting_drivers: MetricDriver[];
  dimension_breakdowns: Partial<Record<string, MetricDriver[]>>;
  correlated_events: CorrelatedEvent[];
  historical_trend: HistoricalTrendSummary;
  caveats: string[];
  next_steps: string[];
  provenance: ProvenanceMeta;
}

export interface ExplainMetricChangeOptions extends DateRangeOptions {
  siteId?: string;
  metric?: string;
  includeProvisional?: boolean;
  topN?: number;
}

const METRIC_LABELS: Record<ExplainableMetric, string> = {
  clicks: "GSC Clicks",
  impressions: "GSC Impressions",
  ctr: "GSC Average CTR",
  weightedPosition: "GSC Weighted Avg Position",
  sessions: "GA4 Sessions",
  keyEvents: "GA4 Key Events",
  bingClicks: "Bing Webmaster Clicks",
};

export function normalizeExplainableMetric(raw?: string): {
  metric: ExplainableMetric;
  mappedFrom?: string;
} {
  if (!raw) return { metric: "clicks" };
  const clean = raw.trim().toLowerCase();
  if (clean === "clicks" || clean === "gsc_clicks") return { metric: "clicks" };
  if (clean === "impressions" || clean === "gsc_impressions") {
    return { metric: "impressions" };
  }
  if (clean === "ctr" || clean === "avg_ctr" || clean === "average_ctr") {
    return { metric: "ctr" };
  }
  if (
    clean === "weightedposition" ||
    clean === "weighted_position" ||
    clean === "position" ||
    clean === "avg_position" ||
    clean === "avgposition"
  ) {
    return { metric: "weightedPosition" };
  }
  if (clean === "sessions" || clean === "ga4_sessions") {
    return { metric: "sessions" };
  }
  if (
    clean === "keyevents" ||
    clean === "key_events" ||
    clean === "conversions" ||
    clean === "ga4_key_events"
  ) {
    return { metric: "keyEvents" };
  }
  if (clean === "bingclicks" || clean === "bing_clicks") {
    return { metric: "bingClicks" };
  }
  return { metric: "clicks", mappedFrom: raw };
}

function roundTo(n: number, decimals = 2): number {
  const f = Math.pow(10, decimals);
  return Math.round(n * f) / f;
}

function formatMetricVal(metric: ExplainableMetric, value: number): string {
  if (metric === "ctr") return `${(value * 100).toFixed(2)}%`;
  if (metric === "weightedPosition") return `#${value.toFixed(2)}`;
  return Math.round(value).toLocaleString("en-US");
}

function formatSignedDelta(metric: ExplainableMetric, delta: number): string {
  const sign = delta > 0 ? "+" : "";
  if (metric === "ctr") return `${sign}${(delta * 100).toFixed(2)} pp`;
  if (metric === "weightedPosition") return `${sign}${delta.toFixed(2)} pos`;
  return `${sign}${Math.round(delta).toLocaleString("en-US")}`;
}

export function classifyMetricDirection(
  metric: ExplainableMetric,
  delta: number,
  pctChange: number
): { direction: MetricDirection; performance_direction: PerformanceDirection } {
  const isFlat =
    metric === "weightedPosition"
      ? Math.abs(delta) < 0.15
      : metric === "ctr"
        ? Math.abs(delta) < 0.0005 && Math.abs(pctChange) < 2
        : Math.abs(pctChange) < 2 && Math.abs(delta) < 10;

  if (isFlat) {
    return { direction: "flat", performance_direction: "flat" };
  }

  const direction: MetricDirection = delta > 0 ? "increase" : "decrease";
  const performance_direction: PerformanceDirection =
    metric === "weightedPosition"
      ? delta < 0
        ? "improved"
        : "declined"
      : delta > 0
        ? "improved"
        : "declined";

  return { direction, performance_direction };
}

/**
 * Exact symmetric Shapley decomposition for multiplicative identities Y = A × B:
 *   ΔA_effect = (A1 - A0) × (B0 + B1) / 2
 *   ΔB_effect = (B1 - B0) × (A0 + A1) / 2
 * Guarantee: ΔA_effect + ΔB_effect === (A1×B1 - A0×B0) === Y1 - Y0 (zero residual).
 */
export function decomposeMultiplicativeChange(params: {
  baselineA: number;
  currentA: number;
  baselineB: number;
  currentB: number;
}): {
  actualDelta: number;
  effectA: number;
  effectB: number;
  residual: number;
} {
  const { baselineA, currentA, baselineB, currentB } = params;
  const y0 = baselineA * baselineB;
  const y1 = currentA * currentB;
  const actualDelta = y1 - y0;
  const effectA = (currentA - baselineA) * ((baselineB + currentB) / 2);
  const effectB = (currentB - baselineB) * ((baselineA + currentA) / 2);
  const residual = actualDelta - (effectA + effectB);
  return { actualDelta, effectA, effectB, residual };
}

/**
 * Pure helper: decomposes GSC Clicks (= Impressions × CTR) into reconciled
 * Demand/Impressions effect and CTR/Ranking effect.
 */
export function decomposeClicksChange(
  baseline: {
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  },
  current: {
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  }
): {
  factors: FactorContribution[];
  reconciliation: Pick<ReasoningReconciliation, "factor_sum" | "actual_delta" | "residual" | "reconciled">;
} {
  const baseCtr =
    baseline.impressions > 0 ? baseline.clicks / baseline.impressions : baseline.ctr;
  const currCtr =
    current.impressions > 0 ? current.clicks / current.impressions : current.ctr;

  const { actualDelta, effectA: demandEffect, effectB: ctrEffect } =
    decomposeMultiplicativeChange({
      baselineA: baseline.impressions,
      currentA: current.impressions,
      baselineB: baseCtr,
      currentB: currCtr,
    });

  const imprDeltaPct = computeDeltaPct(current.impressions, baseline.impressions);
  const ctrDeltaPct = computeDeltaPct(currCtr, baseCtr);
  const posDelta = current.weightedPosition - baseline.weightedPosition; // positive = worse rank

  const demandShare =
    actualDelta !== 0 ? roundTo((demandEffect / actualDelta) * 100, 1) : null;
  const ctrShare =
    actualDelta !== 0 ? roundTo((ctrEffect / actualDelta) * 100, 1) : null;

  const rankingAlignedWithCtr =
    (posDelta >= 0.4 && ctrEffect < 0) || (posDelta <= -0.4 && ctrEffect > 0);

  const ctrFactorLabel = rankingAlignedWithCtr
    ? "Ranking & CTR Efficiency Effect"
    : "CTR / SERP Click-Share Effect";

  const demandInterpretation =
    demandEffect > 0
      ? `Search visibility / impressions rose ${imprDeltaPct >= 0 ? "+" : ""}${imprDeltaPct.toFixed(1)}% (${baseline.impressions.toLocaleString()} → ${current.impressions.toLocaleString()}), adding ~${Math.round(demandEffect).toLocaleString()} clicks at average CTR.`
      : demandEffect < 0
        ? `Search visibility / impressions fell ${imprDeltaPct.toFixed(1)}% (${baseline.impressions.toLocaleString()} → ${current.impressions.toLocaleString()}), accounting for ~${Math.round(demandEffect).toLocaleString()} clicks at average CTR.`
        : `Impressions were unchanged (${current.impressions.toLocaleString()}), contributing 0 clicks.`;

  const ctrInterpretation = rankingAlignedWithCtr
    ? `CTR moved from ${(baseCtr * 100).toFixed(2)}% to ${(currCtr * 100).toFixed(2)}% (${ctrDeltaPct >= 0 ? "+" : ""}${ctrDeltaPct.toFixed(1)}%) alongside a weighted position shift from #${baseline.weightedPosition.toFixed(1)} to #${current.weightedPosition.toFixed(1)} (${posDelta > 0 ? "+" : ""}${posDelta.toFixed(1)} pos), contributing ~${Math.round(ctrEffect).toLocaleString()} clicks.`
    : `CTR shifted from ${(baseCtr * 100).toFixed(2)}% to ${(currCtr * 100).toFixed(2)}% (${ctrDeltaPct >= 0 ? "+" : ""}${ctrDeltaPct.toFixed(1)}%) while weighted position stayed relatively steady (#${baseline.weightedPosition.toFixed(1)} → #${current.weightedPosition.toFixed(1)}), contributing ~${Math.round(ctrEffect).toLocaleString()} clicks (consistent with SERP feature/snippet/ad click-share shifts).`;

  const roundedDemand = roundTo(demandEffect, 2);
  const roundedCtr = roundTo(ctrEffect, 2);
  const factorSum = roundTo(roundedDemand + roundedCtr, 2);
  const actualRounded = roundTo(actualDelta, 2);
  const residual = roundTo(actualRounded - factorSum, 2);

  return {
    factors: [
      {
        factor: "demand_impressions_effect",
        label: "Search Demand & Impressions Effect",
        contribution: roundedDemand,
        share_of_change_pct: demandShare,
        baseline_driver_value: baseline.impressions,
        current_driver_value: current.impressions,
        driver_pct_change: roundTo(imprDeltaPct, 1),
        interpretation: demandInterpretation,
      },
      {
        factor: rankingAlignedWithCtr ? "ranking_ctr_effect" : "serp_ctr_effect",
        label: ctrFactorLabel,
        contribution: roundedCtr,
        share_of_change_pct: ctrShare,
        baseline_driver_value: roundTo(baseCtr * 100, 2),
        current_driver_value: roundTo(currCtr * 100, 2),
        driver_pct_change: roundTo(ctrDeltaPct, 1),
        interpretation: ctrInterpretation,
      },
    ].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)),
    reconciliation: {
      factor_sum: factorSum,
      actual_delta: actualRounded,
      residual,
      reconciled: Math.abs(residual) <= 0.5,
    },
  };
}

/**
 * Pure helper: decomposes an additive total (e.g., Branded + Non-Branded + Hidden Queries,
 * or GA4 Channels, or Portfolio Clients) into reconciled factor contributions.
 */
export function decomposeAdditiveSegments(
  totalDelta: number,
  segments: Array<{
    factor: string;
    label: string;
    baseline: number;
    current: number;
    interpretation?: string;
  }>
): {
  factors: FactorContribution[];
  reconciliation: Pick<ReasoningReconciliation, "factor_sum" | "actual_delta" | "residual" | "reconciled">;
} {
  const factors: FactorContribution[] = segments
    .map((s) => {
      const delta = roundTo(s.current - s.baseline, 4);
      const pct = roundTo(computeDeltaPct(s.current, s.baseline), 1);
      const share = totalDelta !== 0 ? roundTo((delta / totalDelta) * 100, 1) : null;
      return {
        factor: s.factor,
        label: s.label,
        contribution: delta,
        share_of_change_pct: share,
        baseline_driver_value: roundTo(s.baseline, 4),
        current_driver_value: roundTo(s.current, 4),
        driver_pct_change: pct,
        interpretation:
          s.interpretation ??
          `${s.label} moved from ${Math.round(s.baseline).toLocaleString()} to ${Math.round(s.current).toLocaleString()} (${delta >= 0 ? "+" : ""}${Math.round(delta).toLocaleString()}, ${pct >= 0 ? "+" : ""}${pct}%).`,
      };
    })
    .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));

  const factorSum = roundTo(
    factors.reduce((sum, f) => sum + f.contribution, 0),
    2
  );
  const actualRounded = roundTo(totalDelta, 2);
  const residual = roundTo(actualRounded - factorSum, 2);

  return {
    factors,
    reconciliation: {
      factor_sum: factorSum,
      actual_delta: actualRounded,
      residual,
      reconciled: Math.abs(residual) <= 0.5,
    },
  };
}

/**
 * Pure helper: ranks dimension items (queries, pages, devices, countries, buckets, channels, clients)
 * by contribution toward the total change, separating primary (aligned) vs offsetting drivers.
 */
export function rankDimensionDrivers(
  dimension: DriverDimension,
  items: Array<{
    entity: string;
    baseline: number;
    current: number;
    context?: string;
  }>,
  totalDelta: number,
  options: { limit?: number; decimals?: number } = {}
): {
  allRanked: MetricDriver[];
  primary: MetricDriver[];
  offsetting: MetricDriver[];
} {
  const limit = options.limit ?? 5;
  const decimals = options.decimals ?? 2;

  const enriched: MetricDriver[] = items
    .map((item) => {
      const delta = roundTo(item.current - item.baseline, decimals);
      const pct = roundTo(computeDeltaPct(item.current, item.baseline), 1);
      const share =
        totalDelta !== 0 ? roundTo((delta / totalDelta) * 100, 1) : null;
      const direction: MetricDirection =
        Math.abs(delta) < 1e-6 ? "flat" : delta > 0 ? "increase" : "decrease";
      return {
        dimension,
        entity: item.entity,
        baseline: roundTo(item.baseline, decimals),
        current: roundTo(item.current, decimals),
        delta,
        pct_change: pct,
        share_of_change_pct: share,
        direction,
        ...(item.context ? { context: item.context } : {}),
      };
    })
    .filter((d) => Math.abs(d.delta) > 0);

  if (totalDelta === 0) {
    const sorted = [...enriched].sort(
      (a, b) => Math.abs(b.delta) - Math.abs(a.delta)
    );
    return {
      allRanked: sorted.slice(0, limit),
      primary: sorted.slice(0, limit),
      offsetting: [],
    };
  }

  const sameSign = enriched
    .filter((d) => (totalDelta > 0 ? d.delta > 0 : d.delta < 0))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  const oppositeSign = enriched
    .filter((d) => (totalDelta > 0 ? d.delta < 0 : d.delta > 0))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  const allRanked = [...sameSign, ...oppositeSign].slice(0, limit);

  return {
    allRanked,
    primary: sameSign.slice(0, limit),
    offsetting: oppositeSign.slice(0, Math.min(3, limit)),
  };
}

/**
 * Pure helper: inspects historical daily snapshot values vs baseline daily values
 * to identify whether a shift was a sudden step-change, gradual drift, or volatile noise.
 */
export function analyzeHistoricalTrend(
  currentSeries: Array<{ date: string; value: number }>,
  previousSeries: Array<{ date: string; value: number }>,
  expectedDays: number
): HistoricalTrendSummary {
  const daysAnalyzed = currentSeries.length;
  if (daysAnalyzed < 4) {
    return {
      pattern: "INSUFFICIENT_DATA",
      days_analyzed: daysAnalyzed,
      expected_days: expectedDays,
      days_above_baseline: 0,
      days_below_baseline: 0,
      first_half_avg: 0,
      second_half_avg: 0,
      peak_day: currentSeries[0] ?? null,
      trough_day: currentSeries[0] ?? null,
      summary: `Only ${daysAnalyzed} daily snapshot(s) available (expected ${expectedDays}); insufficient history for intra-window trend classification.`,
    };
  }

  let daysAbove = 0;
  let daysBelow = 0;
  let peak = currentSeries[0];
  let trough = currentSeries[0];

  for (let i = 0; i < currentSeries.length; i++) {
    const cur = currentSeries[i];
    const prev = previousSeries[i];
    if (cur.value > peak.value) peak = cur;
    if (cur.value < trough.value) trough = cur;
    if (prev !== undefined) {
      if (cur.value > prev.value) daysAbove += 1;
      else if (cur.value < prev.value) daysBelow += 1;
    }
  }

  const mid = Math.floor(currentSeries.length / 2);
  const firstHalf = currentSeries.slice(0, mid);
  const secondHalf = currentSeries.slice(mid);
  const firstHalfAvg =
    firstHalf.reduce((s, d) => s + d.value, 0) / Math.max(1, firstHalf.length);
  const secondHalfAvg =
    secondHalf.reduce((s, d) => s + d.value, 0) / Math.max(1, secondHalf.length);
  const halfShiftPct = computeDeltaPct(secondHalfAvg, firstHalfAvg);

  const mean =
    currentSeries.reduce((s, d) => s + d.value, 0) / currentSeries.length;
  const variance =
    currentSeries.reduce((s, d) => s + Math.pow(d.value - mean, 2), 0) /
    currentSeries.length;
  const cv = mean > 0 ? Math.sqrt(variance) / mean : 0;

  // Check if there was an abrupt step change vs gradual drift
  let pattern: HistoricalTrendSummary["pattern"] = "STEADY";
  if (Math.abs(halfShiftPct) >= 18) {
    pattern = "STEP_CHANGE";
  } else if (Math.abs(halfShiftPct) >= 7) {
    pattern = "GRADUAL_TREND";
  } else if (cv >= 0.3) {
    pattern = "VOLATILE";
  }

  const summary =
    pattern === "STEP_CHANGE"
      ? `Sharp intra-period shift detected: second-half daily average (${roundTo(secondHalfAvg, 1)}) moved ${halfShiftPct >= 0 ? "+" : ""}${halfShiftPct.toFixed(1)}% vs first-half average (${roundTo(firstHalfAvg, 1)}). Outperformed baseline on ${daysAbove}/${daysAnalyzed} days.`
      : pattern === "GRADUAL_TREND"
        ? `Gradual directional progression across the window: first-half average ${roundTo(firstHalfAvg, 1)} → second-half average ${roundTo(secondHalfAvg, 1)} (${halfShiftPct >= 0 ? "+" : ""}${halfShiftPct.toFixed(1)}%). Outperformed baseline on ${daysAbove}/${daysAnalyzed} days.`
        : pattern === "VOLATILE"
          ? `High day-to-day volatility (peak ${roundTo(peak.value, 1)} on ${peak.date}, trough ${roundTo(trough.value, 1)} on ${trough.date}); ${daysAbove} days above and ${daysBelow} days below baseline.`
          : `Consistent daily pacing across ${daysAnalyzed} days (${daysAbove} above baseline, ${daysBelow} below baseline; peak ${roundTo(peak.value, 1)} on ${peak.date}).`;

  return {
    pattern,
    days_analyzed: daysAnalyzed,
    expected_days: expectedDays,
    days_above_baseline: daysAbove,
    days_below_baseline: daysBelow,
    first_half_avg: roundTo(firstHalfAvg, 2),
    second_half_avg: roundTo(secondHalfAvg, 2),
    peak_day: { date: peak.date, value: roundTo(peak.value, 2) },
    trough_day: { date: trough.date, value: roundTo(trough.value, 2) },
    summary,
  };
}

/**
 * Pure helper: evaluates confidence level & generates transparent data caveats
 * so the AI assistant never fabricates causes or hides data limitations.
 */
export function evaluateConfidenceAndCaveats(params: {
  metric: ExplainableMetric;
  baselineValue: number;
  currentValue: number;
  daysAnalyzed: number;
  expectedDays: number;
  syncStatus?: string;
  syncError?: string | null;
  includeProvisional: boolean;
  hiddenQueryShare?: number | null;
  hasCrossSourceCorroboration?: boolean;
  mappedFromMetric?: string;
}): {
  confidence: ConfidenceLevel;
  confidence_score: number;
  confidence_reasons: string[];
  caveats: string[];
} {
  let score = 92;
  const reasons: string[] = [];
  const caveats: string[] = [];

  if (params.mappedFromMetric) {
    caveats.push(
      `Metric "${params.mappedFromMetric}" is not a direct daily time-series metric; attributed using canonical GSC Clicks as the closest impact indicator.`
    );
    score -= 10;
  }

  // 1. Sync health & completeness
  if (params.syncStatus && params.syncStatus !== "HEALTHY") {
    score -= 35;
    reasons.push(`Sync status is ${params.syncStatus}`);
    caveats.push(
      `Source sync status is "${params.syncStatus}"${params.syncError ? ` (${params.syncError})` : ""}. Metric changes may reflect ingestion gaps rather than true search performance.`
    );
  } else {
    reasons.push("Data source sync status is healthy");
  }

  // 2. Partial sync / missing days in window
  if (params.expectedDays > 0 && params.daysAnalyzed < params.expectedDays * 0.85) {
    score -= 25;
    reasons.push(
      `Partial window coverage (${params.daysAnalyzed}/${params.expectedDays} days)`
    );
    caveats.push(
      `Partial sync coverage: only ${params.daysAnalyzed} of ${params.expectedDays} expected days have stored snapshots in the current window, which can skew period-over-period deltas.`
    );
  } else if (params.daysAnalyzed > 0) {
    reasons.push(
      `Full period coverage (${params.daysAnalyzed}/${params.expectedDays} days finalized)`
    );
  }

  // 3. Provisional days caveat
  if (params.includeProvisional) {
    score -= 10;
    caveats.push(
      "Includes the latest 3 provisional GSC days, which Google may still revise retroactively."
    );
  } else {
    caveats.push(
      "Latest 3 provisional GSC days are excluded from headline totals to prevent premature anomaly attribution."
    );
  }

  // 4. Small sample size check
  const sampleBase = Math.max(params.baselineValue, params.currentValue);
  const isSmallSample =
    (params.metric === "clicks" ||
      params.metric === "sessions" ||
      params.metric === "bingClicks") &&
    sampleBase < 100
      ? true
      : params.metric === "impressions" && sampleBase < 1000
        ? true
        : params.metric === "keyEvents" && sampleBase < 20;

  if (isSmallSample) {
    score -= 20;
    reasons.push("Low baseline volume increases percentage variance");
    caveats.push(
      `Small sample size (baseline ${formatMetricVal(params.metric, params.baselineValue)}, current ${formatMetricVal(params.metric, params.currentValue)}): percentage swings are sensitive to small absolute fluctuations.`
    );
  }

  // 5. Hidden / anonymised query gap
  if (typeof params.hiddenQueryShare === "number" && params.hiddenQueryShare > 0.1) {
    const pct = (params.hiddenQueryShare * 100).toFixed(1);
    if (params.hiddenQueryShare > 0.35) {
      score -= 12;
      reasons.push(`${pct}% of authoritative traffic is in anonymised/hidden queries`);
    }
    caveats.push(
      `GSC anonymised/hidden query gap is ${pct}% of authoritative totals; query-level drivers explain only the visible query subset while totals remain authoritative.`
    );
  }

  // 6. Cross-source corroboration bonus/note
  if (params.hasCrossSourceCorroboration) {
    reasons.push("Cross-checked against GA4/Bing and site alerts/annotations");
  }

  // 7. Always state external context boundary so AI never fabricates causation
  caveats.push(
    "Attribution reflects stored O+ telemetry (GSC, GA4, Bing, URL inspections, alerts, and annotations). Unlogged external factors (live SERP AI Overviews, competitor ad spend, offline campaigns, or unannotated releases) are inferred as hypotheses and should be verified directly."
  );

  const clamped = Math.max(15, Math.min(98, score));
  const confidence: ConfidenceLevel =
    clamped >= 75 ? "HIGH" : clamped >= 45 ? "MEDIUM" : "LOW";

  return {
    confidence,
    confidence_score: clamped,
    confidence_reasons: reasons,
    caveats,
  };
}

/**
 * Pure helper: renders the human-readable narrative in the exact standard structure:
 *   What changed → Why it changed (quantified drivers) → Evidence & caveats → Recommended next checks
 */
export function buildMetricReasoningNarrative(
  e: Omit<MetricChangeExplanation, "narrative">
): string {
  const targetLabel =
    e.scope === "portfolio"
      ? `Authorized Portfolio (${e.target.siteCount ?? 0} sites)`
      : `${e.target.clientName ?? "Site"} (${e.target.hostname ?? e.target.siteId ?? ""})`;

  const lines: string[] = [];

  // 1. What changed
  lines.push(`### What changed`);
  lines.push(
    `- **${e.metric_label}** for **${targetLabel}** ${
      e.direction === "flat"
        ? "remained broadly flat"
        : e.direction === "increase"
          ? `increased by **${formatSignedDelta(e.metric, e.delta)}** (**${e.pct_change >= 0 ? "+" : ""}${e.pct_change.toFixed(1)}%**)`
          : `decreased by **${formatSignedDelta(e.metric, e.delta)}** (**${e.pct_change.toFixed(1)}%**)`
    } from **${formatMetricVal(e.metric, e.baseline_value)}** to **${formatMetricVal(e.metric, e.current_value)}** (${e.provenance.dateRange} vs ${e.provenance.comparisonRange}).`
  );
  if (e.metric === "weightedPosition" && e.direction !== "flat") {
    lines.push(
      `- Because lower GSC position numbers indicate higher rankings, this reflects a **${e.performance_direction === "improved" ? "ranking improvement" : "ranking decline"}**.`
    );
  }

  // 2. Why it changed (quantified drivers)
  lines.push(``);
  lines.push(`### Why it changed (quantified drivers)`);
  if (e.factor_breakdown.length > 0) {
    for (const f of e.factor_breakdown) {
      const shareText =
        f.share_of_change_pct !== null
          ? ` (${f.share_of_change_pct >= 0 ? "" : ""}${f.share_of_change_pct.toFixed(1)}% of net change)`
          : "";
      lines.push(
        `- **${f.label}**${shareText}: ${f.interpretation}`
      );
    }
  }

  if (e.primary_drivers.length > 0) {
    lines.push(``);
    lines.push(`**Top contributing drivers:**`);
    for (const d of e.primary_drivers.slice(0, 6)) {
      const shareStr =
        d.share_of_change_pct !== null
          ? ` · ${d.share_of_change_pct.toFixed(1)}% share of net change`
          : "";
      const ctxStr = d.context ? ` (${d.context})` : "";
      lines.push(
        `- **[${d.dimension}] ${d.entity}**: ${formatMetricVal(e.metric, d.baseline)} → ${formatMetricVal(e.metric, d.current)} (${formatSignedDelta(e.metric, d.delta)}, ${d.pct_change >= 0 ? "+" : ""}${d.pct_change.toFixed(1)}%${shareStr})${ctxStr}`
      );
    }
  }

  if (e.offsetting_drivers.length > 0) {
    lines.push(``);
    lines.push(`**Offsetting movements (partially cushioned or masked the net change):**`);
    for (const d of e.offsetting_drivers.slice(0, 3)) {
      lines.push(
        `- **[${d.dimension}] ${d.entity}**: ${formatMetricVal(e.metric, d.baseline)} → ${formatMetricVal(e.metric, d.current)} (${formatSignedDelta(e.metric, d.delta)}, ${d.pct_change >= 0 ? "+" : ""}${d.pct_change.toFixed(1)}%)`
      );
    }
  }

  // 3. Evidence & caveats
  lines.push(``);
  lines.push(`### Evidence & caveats`);
  lines.push(
    `- **Confidence:** ${e.confidence} (${e.confidence_score}/100) — ${e.confidence_reasons.join("; ")}.`
  );
  lines.push(`- **Historical pacing:** ${e.historical_trend.summary}`);
  for (const ev of e.correlated_events.slice(0, 5)) {
    lines.push(
      `- **[${ev.type}${ev.date ? ` · ${ev.date}` : ""}] ${ev.title}:** ${ev.detail} *(${ev.correlation_note})*`
    );
  }
  for (const c of e.caveats) {
    lines.push(`- **Caveat:** ${c}`);
  }

  // 4. Recommended next checks
  lines.push(``);
  lines.push(`### Recommended next checks`);
  for (const step of e.next_steps) {
    lines.push(`- ${step}`);
  }

  return lines.join("\n");
}

function buildNextSteps(params: {
  metric: ExplainableMetric;
  direction: MetricDirection;
  performanceDirection: PerformanceDirection;
  factors: FactorContribution[];
  primaryDrivers: MetricDriver[];
  correlatedEvents: CorrelatedEvent[];
  syncStatus?: string;
}): string[] {
  const steps: string[] = [];

  if (params.syncStatus && params.syncStatus !== "HEALTHY") {
    steps.push(
      `Resolve the ${params.syncStatus} connector sync issue in Connect Sources before acting on SEO changes.`
    );
  }

  const topFactor = params.factors[0];
  const topPage = params.primaryDrivers.find((d) => d.dimension === "page");
  const topQuery = params.primaryDrivers.find((d) => d.dimension === "query");
  const hasTechEvent = params.correlatedEvents.some(
    (e) => e.type === "TECHNICAL_SEO"
  );
  const hasSeasonalEvent = params.correlatedEvents.some(
    (e) => e.type === "SEASONAL_WINDOW"
  );

  if (params.performanceDirection === "declined") {
    if (topFactor?.factor === "serp_ctr_effect") {
      steps.push(
        `Inspect live SERPs for ${topQuery ? `"${topQuery.entity}"` : "top affected queries"} to check for AI Overviews, expanded paid ads, or competitor rich snippets compressing CTR.`
      );
      steps.push(
        `Test sharper title tags and meta descriptions on ${topPage ? topPage.entity : "top declining URLs"} to recover click-through rate.`
      );
    } else if (topFactor?.factor === "ranking_ctr_effect") {
      steps.push(
        `Audit ${topPage ? topPage.entity : "top declining landing pages"} against current top-3 competitors for content freshness, E-E-A-T depth, and internal links.`
      );
    } else if (topFactor?.factor === "demand_impressions_effect") {
      steps.push(
        hasSeasonalEvent
          ? "Verify year-over-year seasonality in the Seasonal & Festive report before attributing the demand dip to SEO loss."
          : "Separate brand-demand shifts from non-branded visibility loss and check Google Trends / campaign pacing."
      );
    }

    if (hasTechEvent) {
      steps.push(
        "Resolve flagged canonical mismatches, unindexed URLs, or active GA4 404 landing pages in Indexing & GA4 reports."
      );
    }
    if (topPage) {
      steps.push(
        `Run a URL-level decay & query drilldown on ${topPage.entity} (${formatSignedDelta(params.metric, topPage.delta)}) to prioritize refresh briefs.`
      );
    }
  } else if (params.performanceDirection === "improved") {
    if (topPage || topQuery) {
      steps.push(
        `Document what drove gains on ${topPage ? topPage.entity : topQuery?.entity} (content updates, new links, or ranking jumps) as a repeatable playbook.`
      );
    }
    steps.push(
      "Expand internal linking and supporting content around top gaining queries/buckets to lock in position gains."
    );
    if (hasSeasonalEvent) {
      steps.push(
        "Note the overlapping seasonal/festive window in client reporting so expectations are calibrated for post-event normalization."
      );
    }
  } else {
    steps.push(
      "Monitor offsetting page/query rotations beneath the flat headline total and prioritize striking-distance keywords (positions 4–12)."
    );
  }

  if (steps.length === 0) {
    steps.push(
      "Re-verify finalized metrics after 14 and 28 days to confirm whether the movement persists."
    );
  }

  return steps.slice(0, 5);
}

/**
 * Finds overlapping India & Global seasonal/festive calendar windows for a date range.
 */
function findOverlappingFestiveWindows(
  currentStart: string,
  currentEnd: string,
  previousStart: string,
  previousEnd: string
): CorrelatedEvent[] {
  const events: CorrelatedEvent[] = [];
  for (const f of FESTIVE_SEASONAL_CALENDAR) {
    const overlapsCurrent = f.startDate <= currentEnd && f.endDate >= currentStart;
    const overlapsPrevious =
      f.startDate <= previousEnd && f.endDate >= previousStart;
    if (overlapsCurrent) {
      events.push({
        type: "SEASONAL_WINDOW",
        title: `${f.name} (${f.region} ${f.category})`,
        date: `${f.startDate} to ${f.endDate}`,
        severity: "INFO",
        detail: `Current window overlaps with ${f.name} (${f.startDate} – ${f.endDate}), which can temporarily lift or shift search demand.`,
        correlation_note:
          "Calendar overlap (correlated — confirm with YoY seasonality before attributing solely to seasonality).",
      });
    } else if (overlapsPrevious) {
      events.push({
        type: "SEASONAL_WINDOW",
        title: `Post-${f.name} Baseline Normalization`,
        date: `${f.startDate} to ${f.endDate}`,
        severity: "INFO",
        detail: `Baseline comparison period included ${f.name} (${f.startDate} – ${f.endDate}); current period decline may partially reflect post-event demand normalization.`,
        correlation_note:
          "Baseline calendar overlap (correlated — not proof of pure seasonality).",
      });
    }
  }
  return events;
}

/**
 * Main RBAC-enforced shared semantic service function.
 * Explains WHY a metric increased, decreased, or stayed flat with reconciled factor
 * decomposition, ranked multi-dimension drivers, correlated events, confidence, and caveats.
 */
export async function explainMetricChange(
  user: AuthContext,
  options: ExplainMetricChangeOptions = {}
): Promise<MetricChangeExplanation> {
  const { metric, mappedFrom } = normalizeExplainableMetric(options.metric);
  const days = Math.min(480, Math.max(1, options.days ?? 28));
  const includeProvisional = options.includeProvisional ?? false;
  const topN = Math.min(15, Math.max(3, options.topN ?? 5));

  // Portfolio-level attribution when no siteId is provided
  if (!options.siteId) {
    return explainPortfolioMetricChange(user, {
      ...options,
      metric,
      mappedFrom,
      days,
      includeProvisional,
      topN,
    });
  }

  const siteId = options.siteId;
  await assertSiteAccess(user, siteId, "view_analytics");

  const site = await prisma.site.findUniqueOrThrow({
    where: { id: siteId },
    include: {
      client: true,
    },
  });

  const win = await resolveSiteDateWindow(siteId, {
    days,
    start: options.start,
    end: options.end,
    compare: options.compare,
    compareStart: options.compareStart,
    compareEnd: options.compareEnd,
  });

  const minDate =
    win.previousStart < win.currentStart ? win.previousStart : win.currentStart;
  const maxDate =
    win.previousEnd > win.currentEnd ? win.previousEnd : win.currentEnd;

  // Fetch all authoritative facts & correlated signals in parallel
  const [
    dailyTotals,
    queryFacts,
    pageFacts,
    dimensionFacts,
    alerts,
    annotations,
    inspections,
    ga4Daily,
    ga4Channels,
    ga4LandingPages,
    bingDaily,
    bingIssues,
  ] = await Promise.all([
    prisma.gscDailyTotal.findMany({
      where: {
        siteId,
        searchType: "WEB",
        date: { gte: minDate, lte: maxDate },
      },
      orderBy: { date: "asc" },
    }),
    prisma.gscQueryFact.findMany({
      where: {
        siteId,
        searchType: "WEB",
        date: { gte: minDate, lte: maxDate },
        ...(includeProvisional ? {} : { isProvisional: false }),
      },
    }),
    prisma.gscPageFact.findMany({
      where: {
        siteId,
        date: { gte: minDate, lte: maxDate },
        ...(includeProvisional ? {} : { isProvisional: false }),
      },
    }),
    prisma.gscDimensionFact.findMany({
      where: {
        siteId,
        date: { gte: minDate, lte: maxDate },
        ...(includeProvisional ? {} : { isProvisional: false }),
      },
    }),
    prisma.alert.findMany({
      where: { siteId },
      orderBy: [{ status: "asc" }, { detectedAt: "desc" }],
      take: 10,
    }),
    prisma.annotation.findMany({
      where: {
        siteId,
        date: { gte: minDate, lte: maxDate },
      },
      orderBy: { date: "desc" },
      take: 10,
    }),
    prisma.urlInspection.findMany({
      where: { siteId },
    }),
    prisma.ga4DailyFact.findMany({
      where: { siteId, date: { gte: minDate, lte: maxDate } },
      orderBy: { date: "asc" },
    }),
    prisma.ga4ChannelFact.findMany({
      where: { siteId, date: { gte: minDate, lte: maxDate } },
    }),
    prisma.ga4LandingPageFact.findMany({
      where: { siteId },
      orderBy: { sessions: "desc" },
    }),
    prisma.bingDailyFact.findMany({
      where: { siteId, date: { gte: minDate, lte: maxDate } },
      orderBy: { date: "asc" },
    }),
    prisma.bingIssueFact.findMany({
      where: { siteId },
    }),
  ]);

  // Split GSC daily totals
  const currDaily = dailyTotals.filter(
    (r) =>
      r.date >= win.currentStart &&
      r.date <= win.currentEnd &&
      (includeProvisional || !r.isProvisional)
  );
  const prevDaily = dailyTotals.filter(
    (r) => r.date >= win.previousStart && r.date <= win.previousEnd
  );

  const currGsc = aggregateMetrics(currDaily, { includeProvisional: true });
  const prevGsc = aggregateMetrics(prevDaily, { includeProvisional: true });

  // Split GA4 daily
  const currGa4Daily = ga4Daily.filter(
    (r) => r.date >= win.currentStart && r.date <= win.currentEnd
  );
  const prevGa4Daily = ga4Daily.filter(
    (r) => r.date >= win.previousStart && r.date <= win.previousEnd
  );
  const currGa4Sessions = currGa4Daily.reduce((s, r) => s + r.sessions, 0);
  const prevGa4Sessions = prevGa4Daily.reduce((s, r) => s + r.sessions, 0);
  const currGa4KeyEvents = currGa4Daily.reduce((s, r) => s + r.keyEvents, 0);
  const prevGa4KeyEvents = prevGa4Daily.reduce((s, r) => s + r.keyEvents, 0);

  // Split Bing daily
  const currBingDaily = bingDaily.filter(
    (r) => r.date >= win.currentStart && r.date <= win.currentEnd
  );
  const prevBingDaily = bingDaily.filter(
    (r) => r.date >= win.previousStart && r.date <= win.previousEnd
  );
  const currBingClicks = currBingDaily.reduce((s, r) => s + r.clicks, 0);
  const prevBingClicks = prevBingDaily.reduce((s, r) => s + r.clicks, 0);
  const currBingImpr = currBingDaily.reduce((s, r) => s + r.impressions, 0);
  const prevBingImpr = prevBingDaily.reduce((s, r) => s + r.impressions, 0);
  const currBingPos = computeWeightedPosition(
    currBingDaily.reduce((s, r) => s + r.positionSum, 0),
    currBingImpr
  );
  const prevBingPos = computeWeightedPosition(
    prevBingDaily.reduce((s, r) => s + r.positionSum, 0),
    prevBingImpr
  );

  // Shared correlated events across alerts, annotations, seasonal windows, technical SEO & cross-source
  const correlatedEvents: CorrelatedEvent[] = [];

  // Open or recent alerts
  for (const a of alerts.filter((x) => x.status === "OPEN").slice(0, 4)) {
    correlatedEvents.push({
      type: "ALERT",
      title: a.title,
      date: a.detectedAt.toISOString().slice(0, 10),
      severity: a.severity as CorrelatedEvent["severity"],
      detail: a.summary,
      correlation_note:
        "Active O+ alert detected on finalized data during this monitoring window.",
    });
  }

  // Timeline annotations
  for (const ann of annotations.slice(0, 4)) {
    correlatedEvents.push({
      type: "ANNOTATION",
      title: `${ann.title} (${ann.category})`,
      date: ann.date,
      severity: ann.category === "GOOGLE_UPDATE" ? "HIGH" : "INFO",
      detail: ann.description ?? `Logged ${ann.category} event on ${ann.date}.`,
      correlation_note:
        "Recorded timeline annotation overlapping comparison window (correlated, verify timing against daily chart).",
    });
  }

  // Seasonal/festive overlaps
  correlatedEvents.push(
    ...findOverlappingFestiveWindows(
      win.currentStart,
      win.currentEnd,
      win.previousStart,
      win.previousEnd
    ).slice(0, 2)
  );

  // Technical SEO signals
  const notIndexed = inspections.filter((i) => i.verdict !== "PASS").length;
  const canonicalMismatches = inspections.filter(
    (i) =>
      i.declaredCanonical &&
      i.googleCanonical &&
      i.declaredCanonical !== i.googleCanonical
  ).length;
  const notFound404s = ga4LandingPages.filter((p) => p.is404);

  if (canonicalMismatches > 0 || notIndexed > 0 || notFound404s.length > 0) {
    correlatedEvents.push({
      type: "TECHNICAL_SEO",
      title: "Technical Indexing & Crawl Friction Observed",
      severity: canonicalMismatches > 0 || notFound404s.length > 0 ? "HIGH" : "MEDIUM",
      detail: `${notIndexed}/${inspections.length} inspected URL(s) not indexed, ${canonicalMismatches} canonical mismatch(es), and ${notFound404s.length} active GA4 404 landing page(s).`,
      correlation_note:
        "Point-in-time inspection & GA4 404 observation — check if impacted URLs match top declining pages.",
    });
  }

  // Cross-source corroboration
  const hasGa4 = currGa4Daily.length > 0 || prevGa4Daily.length > 0;
  const hasBing = currBingDaily.length > 0 || prevBingDaily.length > 0;
  if (hasGa4 && metric !== "sessions" && metric !== "keyEvents") {
    const ga4Pct = computeDeltaPct(currGa4Sessions, prevGa4Sessions);
    correlatedEvents.push({
      type: "CROSS_SOURCE",
      title: "GA4 Sessions Cross-Source Check",
      severity: "INFO",
      detail: `GA4 sessions moved ${ga4Pct >= 0 ? "+" : ""}${ga4Pct.toFixed(1)}% (${prevGa4Sessions.toLocaleString()} → ${currGa4Sessions.toLocaleString()}) over the same period.`,
      correlation_note:
        "Corroborating analytics source (GA4 includes all channels, not just Google Search).",
    });
  }
  if (hasBing && metric !== "bingClicks") {
    const bingPct = computeDeltaPct(currBingClicks, prevBingClicks);
    correlatedEvents.push({
      type: "CROSS_SOURCE",
      title: "Bing Webmaster Cross-Source Check",
      severity: "INFO",
      detail: `Bing clicks moved ${bingPct >= 0 ? "+" : ""}${bingPct.toFixed(1)}% (${prevBingClicks.toLocaleString()} → ${currBingClicks.toLocaleString()})${bingIssues.length > 0 ? ` with ${bingIssues.length} crawl issue(s)` : ""}.`,
      correlation_note:
        "Divergence between Google and Bing suggests a Google-specific SERP shift; parallel movement points to site-wide or demand factors.",
    });
  }

  // Compute metric-specific attribution, factors, drivers, and historical trend
  let baselineValue = 0;
  let currentValue = 0;
  let factorBreakdown: FactorContribution[] = [];
  let reconciliation: ReasoningReconciliation = {
    factor_sum: 0,
    actual_delta: 0,
    residual: 0,
    reconciled: true,
    visible_query_coverage_pct: null,
    hidden_query_delta: null,
  };
  let primaryDrivers: MetricDriver[] = [];
  let offsettingDrivers: MetricDriver[] = [];
  const dimensionBreakdowns: Partial<Record<string, MetricDriver[]>> = {};
  let historicalTrend: HistoricalTrendSummary;
  let hiddenQueryShare: number | null = null;
  let provenanceSource = "Google Search Console (WEB)";

  if (metric === "sessions" || metric === "keyEvents") {
    provenanceSource = "Google Analytics 4";
    baselineValue = metric === "sessions" ? prevGa4Sessions : prevGa4KeyEvents;
    currentValue = metric === "sessions" ? currGa4Sessions : currGa4KeyEvents;
    const totalDelta = currentValue - baselineValue;

    // Aggregate GA4 channels & source/mediums
    const chMap = new Map<string, { cur: number; prev: number }>();
    const smMap = new Map<
      string,
      { cur: number; prev: number; channel: string; isAi: boolean }
    >();
    for (const row of ga4Channels) {
      const val = metric === "sessions" ? row.sessions : row.keyEvents;
      const isCur = row.date >= win.currentStart && row.date <= win.currentEnd;
      const isPrev = row.date >= win.previousStart && row.date <= win.previousEnd;
      if (!isCur && !isPrev) continue;

      const c = chMap.get(row.channel) ?? { cur: 0, prev: 0 };
      if (isCur) c.cur += val;
      else c.prev += val;
      chMap.set(row.channel, c);

      const sm = smMap.get(row.sourceMedium) ?? {
        cur: 0,
        prev: 0,
        channel: row.channel,
        isAi: row.isAiReferral,
      };
      if (isCur) sm.cur += val;
      else sm.prev += val;
      smMap.set(row.sourceMedium, sm);
    }

    const channelItems = Array.from(chMap.entries()).map(([entity, v]) => ({
      entity,
      baseline: v.prev,
      current: v.cur,
    }));
    const smItems = Array.from(smMap.entries()).map(([entity, v]) => ({
      entity,
      baseline: v.prev,
      current: v.cur,
      context: v.isAi ? `${v.channel} · AI Referral` : v.channel,
    }));

    const chRanked = rankDimensionDrivers("channel", channelItems, totalDelta, {
      limit: topN,
    });
    const smRanked = rankDimensionDrivers("source_medium", smItems, totalDelta, {
      limit: topN,
    });

    dimensionBreakdowns.channels = chRanked.allRanked;
    dimensionBreakdowns.source_mediums = smRanked.allRanked;
    primaryDrivers = [...chRanked.primary.slice(0, 4), ...smRanked.primary.slice(0, 3)];
    offsettingDrivers = chRanked.offsetting;

    if (metric === "keyEvents") {
      const prevRate = prevGa4Sessions > 0 ? prevGa4KeyEvents / prevGa4Sessions : 0;
      const currRate = currGa4Sessions > 0 ? currGa4KeyEvents / currGa4Sessions : 0;
      const decomp = decomposeMultiplicativeChange({
        baselineA: prevGa4Sessions,
        currentA: currGa4Sessions,
        baselineB: prevRate,
        currentB: currRate,
      });
      const sessShare =
        totalDelta !== 0 ? roundTo((decomp.effectA / totalDelta) * 100, 1) : null;
      const rateShare =
        totalDelta !== 0 ? roundTo((decomp.effectB / totalDelta) * 100, 1) : null;
      const rA = roundTo(decomp.effectA, 2);
      const rB = roundTo(decomp.effectB, 2);
      const sum = roundTo(rA + rB, 2);
      factorBreakdown = [
        {
          factor: "sessions_volume_effect",
          label: "Traffic Volume (Sessions) Effect",
          contribution: rA,
          share_of_change_pct: sessShare,
          baseline_driver_value: prevGa4Sessions,
          current_driver_value: currGa4Sessions,
          driver_pct_change: roundTo(computeDeltaPct(currGa4Sessions, prevGa4Sessions), 1),
          interpretation: `GA4 sessions moved ${prevGa4Sessions.toLocaleString()} → ${currGa4Sessions.toLocaleString()}, contributing ~${Math.round(rA).toLocaleString()} key events at average conversion rate.`,
        },
        {
          factor: "conversion_rate_effect",
          label: "Conversion Rate Efficiency Effect",
          contribution: rB,
          share_of_change_pct: rateShare,
          baseline_driver_value: roundTo(prevRate * 100, 2),
          current_driver_value: roundTo(currRate * 100, 2),
          driver_pct_change: roundTo(computeDeltaPct(currRate, prevRate), 1),
          interpretation: `Key-event rate shifted ${(prevRate * 100).toFixed(2)}% → ${(currRate * 100).toFixed(2)}%, contributing ~${Math.round(rB).toLocaleString()} key events.`,
        },
      ].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
      reconciliation = {
        factor_sum: sum,
        actual_delta: roundTo(totalDelta, 2),
        residual: roundTo(totalDelta - sum, 2),
        reconciled: Math.abs(totalDelta - sum) <= 0.5,
        visible_query_coverage_pct: null,
        hidden_query_delta: null,
      };
    } else {
      const chSumDelta = channelItems.reduce(
        (s, c) => s + (c.current - c.baseline),
        0
      );
      const unattributed = totalDelta - chSumDelta;
      const segs = channelItems.map((c) => ({
        factor: `channel_${c.entity.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        label: c.entity,
        baseline: c.baseline,
        current: c.current,
      }));
      if (Math.abs(unattributed) >= 1) {
        segs.push({
          factor: "channel_unattributed",
          label: "Unattributed / Other Channels",
          baseline: 0,
          current: unattributed,
        });
      }
      const addDecomp = decomposeAdditiveSegments(totalDelta, segs);
      factorBreakdown = addDecomp.factors.slice(0, 6);
      reconciliation = {
        ...addDecomp.reconciliation,
        visible_query_coverage_pct: null,
        hidden_query_delta: null,
      };
    }

    historicalTrend = analyzeHistoricalTrend(
      currGa4Daily.map((d) => ({
        date: d.date,
        value: metric === "sessions" ? d.sessions : d.keyEvents,
      })),
      prevGa4Daily.map((d) => ({
        date: d.date,
        value: metric === "sessions" ? d.sessions : d.keyEvents,
      })),
      win.days
    );
  } else if (metric === "bingClicks") {
    provenanceSource = "Bing Webmaster Tools";
    baselineValue = prevBingClicks;
    currentValue = currBingClicks;
    const bingDecomp = decomposeClicksChange(
      {
        clicks: prevBingClicks,
        impressions: prevBingImpr,
        ctr: computeCtr(prevBingClicks, prevBingImpr),
        weightedPosition: prevBingPos,
      },
      {
        clicks: currBingClicks,
        impressions: currBingImpr,
        ctr: computeCtr(currBingClicks, currBingImpr),
        weightedPosition: currBingPos,
      }
    );
    factorBreakdown = bingDecomp.factors;
    reconciliation = {
      ...bingDecomp.reconciliation,
      visible_query_coverage_pct: null,
      hidden_query_delta: null,
    };
    historicalTrend = analyzeHistoricalTrend(
      currBingDaily.map((d) => ({ date: d.date, value: d.clicks })),
      prevBingDaily.map((d) => ({ date: d.date, value: d.clicks })),
      win.days
    );
  } else {
    // GSC Metrics: clicks, impressions, ctr, weightedPosition
    const currQueries = queryFacts.filter(
      (q) => q.date >= win.currentStart && q.date <= win.currentEnd
    );
    const prevQueries = queryFacts.filter(
      (q) => q.date >= win.previousStart && q.date <= win.previousEnd
    );
    const currPages = pageFacts.filter(
      (p) => p.date >= win.currentStart && p.date <= win.currentEnd
    );
    const prevPages = pageFacts.filter(
      (p) => p.date >= win.previousStart && p.date <= win.previousEnd
    );

    // Branded vs Non-Branded + Hidden Query Gap (both periods for exact reconciliation!)
    const currBranded = aggregateMetrics(currQueries.filter((q) => q.isBranded));
    const prevBranded = aggregateMetrics(prevQueries.filter((q) => q.isBranded));
    const currNonBranded = aggregateMetrics(currQueries.filter((q) => !q.isBranded));
    const prevNonBranded = aggregateMetrics(prevQueries.filter((q) => !q.isBranded));
    const currVisibleQ = aggregateMetrics(currQueries);
    const prevVisibleQ = aggregateMetrics(prevQueries);
    const currHidden = computeHiddenQueryGap(currGsc, currVisibleQ);
    const prevHidden = computeHiddenQueryGap(prevGsc, prevVisibleQ);

    hiddenQueryShare =
      metric === "impressions"
        ? currHidden.hiddenImpressionsShare
        : currHidden.hiddenClicksShare;

    // Build Query, Page, Bucket, PageType, Device, Country, SearchType aggregations
    type AggBucket = {
      clicks: number;
      impressions: number;
      positionSum: number;
      meta?: string;
    };

    const aggByKey = <T extends { date: string; clicks: number; impressions: number; positionSum: number }>(
      rows: T[],
      keyFn: (r: T) => string,
      metaFn?: (r: T) => string
    ) => {
      const cur = new Map<string, AggBucket>();
      const prev = new Map<string, AggBucket>();
      for (const r of rows) {
        const key = keyFn(r);
        const isCur = r.date >= win.currentStart && r.date <= win.currentEnd;
        const target = isCur ? cur : prev;
        const entry = target.get(key) ?? {
          clicks: 0,
          impressions: 0,
          positionSum: 0,
          meta: metaFn ? metaFn(r) : undefined,
        };
        entry.clicks += r.clicks;
        entry.impressions += r.impressions;
        entry.positionSum += r.positionSum;
        target.set(key, entry);
      }
      const allKeys = new Set([...cur.keys(), ...prev.keys()]);
      return Array.from(allKeys).map((entity) => {
        const c = cur.get(entity) ?? { clicks: 0, impressions: 0, positionSum: 0 };
        const p = prev.get(entity) ?? { clicks: 0, impressions: 0, positionSum: 0 };
        const cPos = computeWeightedPosition(c.positionSum, c.impressions);
        const pPos = computeWeightedPosition(p.positionSum, p.impressions);
        const cCtr = computeCtr(c.clicks, c.impressions);
        const pCtr = computeCtr(p.clicks, p.impressions);
        const extract = (b: AggBucket, pos: number, ctrVal: number) =>
          metric === "clicks"
            ? b.clicks
            : metric === "impressions"
              ? b.impressions
              : metric === "ctr"
                ? ctrVal
                : pos;
        const posCtx =
          pPos > 0 && cPos > 0
            ? `Pos #${pPos.toFixed(1)} → #${cPos.toFixed(1)}`
            : cPos > 0
              ? `Pos #${cPos.toFixed(1)}`
              : "";
        const metaPart = c.meta ?? p.meta;
        return {
          entity,
          baseline: extract(p, pPos, pCtr),
          current: extract(c, cPos, cCtr),
          context: [posCtx, metaPart].filter(Boolean).join(" · ") || undefined,
          weightImpr: c.impressions + p.impressions,
        };
      });
    };

    const queryItems = aggByKey(
      queryFacts,
      (q) => q.query,
      (q) => `${q.isBranded ? "Branded" : "Non-Branded"}${q.bucketName ? ` · ${q.bucketName}` : ""}`
    );
    const pageItems = aggByKey(
      pageFacts,
      (p) => p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
      (p) => p.pageType
    );
    const bucketItems = aggByKey(
      queryFacts,
      (q) => q.bucketName ?? "Unclassified"
    );
    const pageTypeItems = aggByKey(pageFacts, (p) => p.pageType);
    const deviceItems = aggByKey(
      dimensionFacts.filter((d) => d.dimensionType === "DEVICE"),
      (d) => d.dimensionValue
    );
    const countryItems = aggByKey(
      dimensionFacts.filter((d) => d.dimensionType === "COUNTRY"),
      (d) => d.dimensionValue
    );
    const searchTypeItems = aggByKey(
      dimensionFacts.filter((d) => d.dimensionType === "SEARCH_TYPE"),
      (d) => d.dimensionValue
    );

    const decimals = metric === "ctr" ? 4 : metric === "weightedPosition" ? 2 : 0;

    if (metric === "clicks") {
      baselineValue = prevGsc.clicks;
      currentValue = currGsc.clicks;
      const totalDelta = currentValue - baselineValue;

      const clickDecomp = decomposeClicksChange(prevGsc, currGsc);
      factorBreakdown = clickDecomp.factors;
      reconciliation = {
        ...clickDecomp.reconciliation,
        visible_query_coverage_pct:
          currGsc.clicks > 0
            ? roundTo((currVisibleQ.clicks / currGsc.clicks) * 100, 1)
            : null,
        hidden_query_delta: currHidden.hiddenClicks - prevHidden.hiddenClicks,
      };

      const brandedSegs = rankDimensionDrivers(
        "branded_segment",
        [
          {
            entity: "Branded Queries",
            baseline: prevBranded.clicks,
            current: currBranded.clicks,
          },
          {
            entity: "Non-Branded Queries",
            baseline: prevNonBranded.clicks,
            current: currNonBranded.clicks,
          },
          {
            entity: "Hidden / Anonymised Queries",
            baseline: prevHidden.hiddenClicks,
            current: currHidden.hiddenClicks,
          },
        ],
        totalDelta,
        { limit: 3, decimals: 0 }
      );
      dimensionBreakdowns.branded_segments = brandedSegs.allRanked;
    } else if (metric === "impressions") {
      baselineValue = prevGsc.impressions;
      currentValue = currGsc.impressions;
      const totalDelta = currentValue - baselineValue;

      const addDecomp = decomposeAdditiveSegments(totalDelta, [
        {
          factor: "non_branded_impressions",
          label: "Non-Branded Query Visibility",
          baseline: prevNonBranded.impressions,
          current: currNonBranded.impressions,
        },
        {
          factor: "branded_impressions",
          label: "Branded Search Demand",
          baseline: prevBranded.impressions,
          current: currBranded.impressions,
        },
        {
          factor: "hidden_anonymised_impressions",
          label: "Hidden / Anonymised Long-Tail Impressions",
          baseline: prevHidden.hiddenImpressions,
          current: currHidden.hiddenImpressions,
        },
      ]);
      factorBreakdown = addDecomp.factors;
      reconciliation = {
        ...addDecomp.reconciliation,
        visible_query_coverage_pct:
          currGsc.impressions > 0
            ? roundTo((currVisibleQ.impressions / currGsc.impressions) * 100, 1)
            : null,
        hidden_query_delta:
          currHidden.hiddenImpressions - prevHidden.hiddenImpressions,
      };
    } else if (metric === "ctr") {
      baselineValue = roundTo(prevGsc.ctr, 4);
      currentValue = roundTo(currGsc.ctr, 4);
      const totalDelta = roundTo(currentValue - baselineValue, 4);

      // Decompose CTR change across Branded, Non-Branded, and Hidden segments (exact weighted contribution!)
      const segContribution = (
        prevC: number,
        prevI: number,
        curC: number,
        curI: number
      ) => {
        const curShare = currGsc.impressions > 0 ? curI / currGsc.impressions : 0;
        const prevShare = prevGsc.impressions > 0 ? prevI / prevGsc.impressions : 0;
        const curRate = curI > 0 ? curC / curI : 0;
        const prevRate = prevI > 0 ? prevC / prevI : 0;
        return curShare * curRate - prevShare * prevRate;
      };

      const brandedCtrContrib = segContribution(
        prevBranded.clicks,
        prevBranded.impressions,
        currBranded.clicks,
        currBranded.impressions
      );
      const nonBrandedCtrContrib = segContribution(
        prevNonBranded.clicks,
        prevNonBranded.impressions,
        currNonBranded.clicks,
        currNonBranded.impressions
      );
      const hiddenCtrContrib = segContribution(
        prevHidden.hiddenClicks,
        prevHidden.hiddenImpressions,
        currHidden.hiddenClicks,
        currHidden.hiddenImpressions
      );

      const sumCtr = roundTo(
        brandedCtrContrib + nonBrandedCtrContrib + hiddenCtrContrib,
        4
      );
      const posShift = currGsc.weightedPosition - prevGsc.weightedPosition;

      factorBreakdown = [
        {
          factor: "non_branded_ctr_contribution",
          label: "Non-Branded CTR & Mix Effect",
          contribution: roundTo(nonBrandedCtrContrib, 4),
          share_of_change_pct:
            totalDelta !== 0
              ? roundTo((nonBrandedCtrContrib / totalDelta) * 100, 1)
              : null,
          baseline_driver_value: roundTo(prevNonBranded.ctr * 100, 2),
          current_driver_value: roundTo(currNonBranded.ctr * 100, 2),
          driver_pct_change: roundTo(
            computeDeltaPct(currNonBranded.ctr, prevNonBranded.ctr),
            1
          ),
          interpretation: `Non-branded CTR shifted ${(prevNonBranded.ctr * 100).toFixed(2)}% → ${(currNonBranded.ctr * 100).toFixed(2)}% (weighted site position ${posShift >= 0 ? "+" : ""}${posShift.toFixed(1)} pos).`,
        },
        {
          factor: "branded_ctr_contribution",
          label: "Branded CTR & Mix Effect",
          contribution: roundTo(brandedCtrContrib, 4),
          share_of_change_pct:
            totalDelta !== 0
              ? roundTo((brandedCtrContrib / totalDelta) * 100, 1)
              : null,
          baseline_driver_value: roundTo(prevBranded.ctr * 100, 2),
          current_driver_value: roundTo(currBranded.ctr * 100, 2),
          driver_pct_change: roundTo(
            computeDeltaPct(currBranded.ctr, prevBranded.ctr),
            1
          ),
          interpretation: `Branded CTR shifted ${(prevBranded.ctr * 100).toFixed(2)}% → ${(currBranded.ctr * 100).toFixed(2)}%.`,
        },
        {
          factor: "hidden_query_ctr_contribution",
          label: "Hidden / Anonymised Query CTR Mix",
          contribution: roundTo(hiddenCtrContrib, 4),
          share_of_change_pct:
            totalDelta !== 0
              ? roundTo((hiddenCtrContrib / totalDelta) * 100, 1)
              : null,
          interpretation: `Long-tail anonymised queries contributed ${(hiddenCtrContrib * 100).toFixed(2)} pp to overall CTR movement.`,
        },
      ].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));

      reconciliation = {
        factor_sum: sumCtr,
        actual_delta: totalDelta,
        residual: roundTo(totalDelta - sumCtr, 4),
        reconciled: Math.abs(totalDelta - sumCtr) <= 0.002,
        visible_query_coverage_pct:
          currGsc.impressions > 0
            ? roundTo((currVisibleQ.impressions / currGsc.impressions) * 100, 1)
            : null,
        hidden_query_delta: null,
      };
    } else {
      // weightedPosition
      baselineValue = roundTo(prevGsc.weightedPosition, 2);
      currentValue = roundTo(currGsc.weightedPosition, 2);
      const totalDelta = roundTo(currentValue - baselineValue, 2);

      // Exact impression-weighted position contribution by segment:
      // SitePos = sum(share_i * pos_i)
      const prevHiddenPosSum = Math.max(
        0,
        prevGsc.positionSum - prevVisibleQ.positionSum
      );
      const currHiddenPosSum = Math.max(
        0,
        currGsc.positionSum - currVisibleQ.positionSum
      );
      const posContrib = (
        prevPosSum: number,
        curPosSum: number
      ) => {
        const curTerm =
          currGsc.impressions > 0 ? curPosSum / currGsc.impressions : 0;
        const prevTerm =
          prevGsc.impressions > 0 ? prevPosSum / prevGsc.impressions : 0;
        return curTerm - prevTerm;
      };

      const nonBrandedPosC = posContrib(
        prevNonBranded.positionSum,
        currNonBranded.positionSum
      );
      const brandedPosC = posContrib(
        prevBranded.positionSum,
        currBranded.positionSum
      );
      const hiddenPosC = posContrib(prevHiddenPosSum, currHiddenPosSum);
      const sumPos = roundTo(nonBrandedPosC + brandedPosC + hiddenPosC, 2);

      factorBreakdown = [
        {
          factor: "non_branded_position_contribution",
          label: "Non-Branded Ranking & Impression Mix",
          contribution: roundTo(nonBrandedPosC, 2),
          share_of_change_pct:
            totalDelta !== 0
              ? roundTo((nonBrandedPosC / totalDelta) * 100, 1)
              : null,
          baseline_driver_value: roundTo(prevNonBranded.weightedPosition, 2),
          current_driver_value: roundTo(currNonBranded.weightedPosition, 2),
          interpretation: `Non-branded weighted position moved #${prevNonBranded.weightedPosition.toFixed(1)} → #${currNonBranded.weightedPosition.toFixed(1)}.`,
        },
        {
          factor: "branded_position_contribution",
          label: "Branded Ranking & Impression Mix",
          contribution: roundTo(brandedPosC, 2),
          share_of_change_pct:
            totalDelta !== 0
              ? roundTo((brandedPosC / totalDelta) * 100, 1)
              : null,
          baseline_driver_value: roundTo(prevBranded.weightedPosition, 2),
          current_driver_value: roundTo(currBranded.weightedPosition, 2),
          interpretation: `Branded weighted position moved #${prevBranded.weightedPosition.toFixed(1)} → #${currBranded.weightedPosition.toFixed(1)}.`,
        },
        {
          factor: "hidden_position_contribution",
          label: "Hidden / Long-Tail Position Mix",
          contribution: roundTo(hiddenPosC, 2),
          share_of_change_pct:
            totalDelta !== 0
              ? roundTo((hiddenPosC / totalDelta) * 100, 1)
              : null,
          interpretation: `Anonymised long-tail queries accounted for ${hiddenPosC >= 0 ? "+" : ""}${hiddenPosC.toFixed(2)} pos of weighted average movement.`,
        },
      ].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));

      reconciliation = {
        factor_sum: sumPos,
        actual_delta: totalDelta,
        residual: roundTo(totalDelta - sumPos, 2),
        reconciled: Math.abs(totalDelta - sumPos) <= 0.15,
        visible_query_coverage_pct:
          currGsc.impressions > 0
            ? roundTo((currVisibleQ.impressions / currGsc.impressions) * 100, 1)
            : null,
        hidden_query_delta: null,
      };
    }

    const totalDelta = currentValue - baselineValue;
    // For rate/average metrics (ctr, weightedPosition), filter out tiny-impression noise before ranking drivers
    const minImprForRate = metric === "ctr" || metric === "weightedPosition" ? 100 : 0;
    const filteredQueries = queryItems.filter((q) => q.weightImpr >= minImprForRate);
    const filteredPages = pageItems.filter((p) => p.weightImpr >= minImprForRate);

    const qRanked = rankDimensionDrivers("query", filteredQueries, totalDelta, {
      limit: topN,
      decimals,
    });
    const pRanked = rankDimensionDrivers("page", filteredPages, totalDelta, {
      limit: topN,
      decimals,
    });
    const bRanked = rankDimensionDrivers("bucket", bucketItems, totalDelta, {
      limit: topN,
      decimals,
    });
    const ptRanked = rankDimensionDrivers("page_type", pageTypeItems, totalDelta, {
      limit: topN,
      decimals,
    });
    const devRanked = rankDimensionDrivers("device", deviceItems, totalDelta, {
      limit: 3,
      decimals,
    });
    const ctryRanked = rankDimensionDrivers("country", countryItems, totalDelta, {
      limit: 5,
      decimals,
    });
    const stRanked = rankDimensionDrivers("search_type", searchTypeItems, totalDelta, {
      limit: 3,
      decimals,
    });

    dimensionBreakdowns.queries = qRanked.allRanked;
    dimensionBreakdowns.pages = pRanked.allRanked;
    dimensionBreakdowns.buckets = bRanked.allRanked;
    dimensionBreakdowns.page_types = ptRanked.allRanked;
    dimensionBreakdowns.devices = devRanked.allRanked;
    dimensionBreakdowns.countries = ctryRanked.allRanked;
    dimensionBreakdowns.search_types = stRanked.allRanked;

    // Synthesize top primary drivers across pages, queries, buckets, and devices
    primaryDrivers = [
      ...pRanked.primary.slice(0, 3),
      ...qRanked.primary.slice(0, 3),
      ...bRanked.primary.slice(0, 2),
      ...devRanked.primary.slice(0, 1),
      ...ctryRanked.primary.slice(0, 1),
    ];
    offsettingDrivers = [
      ...pRanked.offsetting.slice(0, 2),
      ...qRanked.offsetting.slice(0, 2),
    ];

    const extractDaily = (d: (typeof currDaily)[number]) =>
      metric === "clicks"
        ? d.clicks
        : metric === "impressions"
          ? d.impressions
          : metric === "ctr"
            ? computeCtr(d.clicks, d.impressions)
            : computeWeightedPosition(d.positionSum, d.impressions);

    historicalTrend = analyzeHistoricalTrend(
      currDaily.map((d) => ({ date: d.date, value: extractDaily(d) })),
      prevDaily.map((d) => ({ date: d.date, value: extractDaily(d) })),
      win.days
    );
  }

  const delta = roundTo(currentValue - baselineValue, metric === "ctr" ? 4 : 2);
  const pctChange = roundTo(computeDeltaPct(currentValue, baselineValue), 1);
  const { direction, performance_direction } = classifyMetricDirection(
    metric,
    delta,
    pctChange
  );

  const { confidence, confidence_score, confidence_reasons, caveats } =
    evaluateConfidenceAndCaveats({
      metric,
      baselineValue,
      currentValue,
      daysAnalyzed: historicalTrend.days_analyzed,
      expectedDays: win.days,
      syncStatus: site.syncStatus,
      syncError: site.syncError,
      includeProvisional,
      hiddenQueryShare,
      hasCrossSourceCorroboration: hasGa4 || hasBing,
      mappedFromMetric: mappedFrom,
    });

  const nextSteps = buildNextSteps({
    metric,
    direction,
    performanceDirection: performance_direction,
    factors: factorBreakdown,
    primaryDrivers,
    correlatedEvents,
    syncStatus: site.syncStatus,
  });

  // Concise executive summary
  const topFactor = factorBreakdown[0];
  const topDriver = primaryDrivers[0];
  const summary =
    direction === "flat"
      ? `${METRIC_LABELS[metric]} for ${site.client.name} remained broadly flat (${formatMetricVal(metric, baselineValue)} → ${formatMetricVal(metric, currentValue)}, ${pctChange >= 0 ? "+" : ""}${pctChange.toFixed(1)}%)${topDriver ? `, with minor rotation led by ${topDriver.dimension} "${topDriver.entity}"` : ""}.`
      : `${METRIC_LABELS[metric]} for ${site.client.name} ${direction === "increase" ? "increased" : "decreased"} by ${formatSignedDelta(metric, delta)} (${pctChange >= 0 ? "+" : ""}${pctChange.toFixed(1)}%) from ${formatMetricVal(metric, baselineValue)} to ${formatMetricVal(metric, currentValue)}, primarily driven by ${topFactor ? `${topFactor.label}${topFactor.share_of_change_pct !== null ? ` (${topFactor.share_of_change_pct.toFixed(0)}% of net change)` : ""}` : "period shifts"}${topDriver ? ` and concentrated in ${topDriver.dimension} "${topDriver.entity}" (${formatSignedDelta(metric, topDriver.delta)})` : ""}.`;

  const provenance: ProvenanceMeta = {
    source: provenanceSource,
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    comparisonRange: `${win.previousStart} to ${win.previousEnd}`,
    includeProvisional,
    provisionalDaysExcludedNote: includeProvisional
      ? "Includes latest 3 provisional GSC days (subject to revision)."
      : "Latest 3 provisional GSC days excluded from headline totals and attribution.",
    lastSyncAt: site.lastSyncAt ? site.lastSyncAt.toISOString() : null,
    isDemo: site.client.isDemo,
  };

  const baseExplanation: Omit<MetricChangeExplanation, "narrative"> = {
    metric,
    metric_label: METRIC_LABELS[metric],
    scope: "site",
    target: {
      siteId: site.id,
      clientId: site.clientId,
      clientName: site.client.name,
      hostname: site.hostname,
    },
    summary,
    direction,
    performance_direction,
    baseline_value: baselineValue,
    current_value: currentValue,
    delta,
    pct_change: pctChange,
    confidence,
    confidence_score,
    confidence_reasons,
    factor_breakdown: factorBreakdown,
    reconciliation,
    primary_drivers: primaryDrivers,
    offsetting_drivers: offsettingDrivers,
    dimension_breakdowns: dimensionBreakdowns,
    correlated_events: correlatedEvents,
    historical_trend: historicalTrend,
    caveats,
    next_steps: nextSteps,
    provenance,
  };

  return {
    ...baseExplanation,
    narrative: buildMetricReasoningNarrative(baseExplanation),
  };
}

/**
 * Portfolio-level attribution across all clients/sites authorized for the current user.
 * Enforces strict RBAC (`user.authorizedClientIds`) so Priya sees only Nayara,
 * Rohan sees Aurelia & Veda, and Aarav sees all 4 agency clients.
 */
async function explainPortfolioMetricChange(
  user: AuthContext,
  options: ExplainMetricChangeOptions & {
    metric: ExplainableMetric;
    mappedFrom?: string;
    days: number;
    includeProvisional: boolean;
    topN: number;
  }
): Promise<MetricChangeExplanation> {
  assertPermission(user, "view_analytics");
  const metric: ExplainableMetric =
    options.metric === "impressions" ||
    options.metric === "ctr" ||
    options.metric === "weightedPosition"
      ? options.metric
      : "clicks";

  const sites = await prisma.site.findMany({
    where: { clientId: { in: user.authorizedClientIds } },
    include: {
      client: true,
      alerts: { where: { status: "OPEN" }, take: 3 },
    },
    orderBy: { hostname: "asc" },
  });

  let currTotalClicks = 0;
  let prevTotalClicks = 0;
  let currTotalImpr = 0;
  let prevTotalImpr = 0;
  let currTotalPosSum = 0;
  let prevTotalPosSum = 0;
  let anyDemo = false;
  let latestSync: Date | null = null;
  let unhealthySites = 0;
  let sampleWindow: {
    currentStart: string;
    currentEnd: string;
    previousStart: string;
    previousEnd: string;
    days: number;
  } | null = null;

  const clientItems: Array<{
    entity: string;
    baseline: number;
    current: number;
    context?: string;
  }> = [];
  const correlatedEvents: CorrelatedEvent[] = [];
  const curDateAgg = new Map<string, number>();
  const prevDateAgg = new Map<string, number>();

  for (const site of sites) {
    if (site.client.isDemo) anyDemo = true;
    if (site.syncStatus !== "HEALTHY") unhealthySites += 1;
    if (site.lastSyncAt && (!latestSync || site.lastSyncAt > latestSync)) {
      latestSync = site.lastSyncAt;
    }

    const win = await resolveSiteDateWindow(site.id, options);
    if (!sampleWindow) sampleWindow = win;

    const minDate =
      win.previousStart < win.currentStart ? win.previousStart : win.currentStart;
    const maxDate =
      win.previousEnd > win.currentEnd ? win.previousEnd : win.currentEnd;

    const rows = await prisma.gscDailyTotal.findMany({
      where: {
        siteId: site.id,
        searchType: "WEB",
        date: { gte: minDate, lte: maxDate },
      },
      orderBy: { date: "asc" },
    });

    const curRows = rows.filter(
      (r) =>
        r.date >= win.currentStart &&
        r.date <= win.currentEnd &&
        (options.includeProvisional || !r.isProvisional)
    );
    const prevRows = rows.filter(
      (r) => r.date >= win.previousStart && r.date <= win.previousEnd
    );

    const cAgg = aggregateMetrics(curRows, { includeProvisional: true });
    const pAgg = aggregateMetrics(prevRows, { includeProvisional: true });

    currTotalClicks += cAgg.clicks;
    prevTotalClicks += pAgg.clicks;
    currTotalImpr += cAgg.impressions;
    prevTotalImpr += pAgg.impressions;
    currTotalPosSum += cAgg.positionSum;
    prevTotalPosSum += pAgg.positionSum;

    for (const r of curRows) {
      const val = metric === "impressions" ? r.impressions : r.clicks;
      curDateAgg.set(r.date, (curDateAgg.get(r.date) ?? 0) + val);
    }
    for (const r of prevRows) {
      const val = metric === "impressions" ? r.impressions : r.clicks;
      prevDateAgg.set(r.date, (prevDateAgg.get(r.date) ?? 0) + val);
    }

    clientItems.push({
      entity: `${site.client.name} (${site.hostname})`,
      baseline:
        metric === "impressions"
          ? pAgg.impressions
          : metric === "ctr"
            ? pAgg.ctr
            : metric === "weightedPosition"
              ? pAgg.weightedPosition
              : pAgg.clicks,
      current:
        metric === "impressions"
          ? cAgg.impressions
          : metric === "ctr"
            ? cAgg.ctr
            : metric === "weightedPosition"
              ? cAgg.weightedPosition
              : cAgg.clicks,
      context: `Pos #${pAgg.weightedPosition.toFixed(1)} → #${cAgg.weightedPosition.toFixed(1)} · Sync ${site.syncStatus}`,
    });

    for (const a of site.alerts.slice(0, 1)) {
      correlatedEvents.push({
        type: "ALERT",
        title: `${site.client.name}: ${a.title}`,
        date: a.detectedAt.toISOString().slice(0, 10),
        severity: a.severity as CorrelatedEvent["severity"],
        detail: a.summary,
        correlation_note: "Active open alert on authorized client site.",
      });
    }
  }

  const currGsc = {
    clicks: currTotalClicks,
    impressions: currTotalImpr,
    ctr: computeCtr(currTotalClicks, currTotalImpr),
    weightedPosition: computeWeightedPosition(currTotalPosSum, currTotalImpr),
  };
  const prevGsc = {
    clicks: prevTotalClicks,
    impressions: prevTotalImpr,
    ctr: computeCtr(prevTotalClicks, prevTotalImpr),
    weightedPosition: computeWeightedPosition(prevTotalPosSum, prevTotalImpr),
  };

  const baselineValue =
    metric === "impressions"
      ? prevGsc.impressions
      : metric === "ctr"
        ? roundTo(prevGsc.ctr, 4)
        : metric === "weightedPosition"
          ? roundTo(prevGsc.weightedPosition, 2)
          : prevGsc.clicks;
  const currentValue =
    metric === "impressions"
      ? currGsc.impressions
      : metric === "ctr"
        ? roundTo(currGsc.ctr, 4)
        : metric === "weightedPosition"
          ? roundTo(currGsc.weightedPosition, 2)
          : currGsc.clicks;
  const totalDelta = roundTo(
    currentValue - baselineValue,
    metric === "ctr" ? 4 : 2
  );
  const pctChange = roundTo(computeDeltaPct(currentValue, baselineValue), 1);
  const { direction, performance_direction } = classifyMetricDirection(
    metric,
    totalDelta,
    pctChange
  );

  const decomp =
    metric === "clicks"
      ? decomposeClicksChange(prevGsc, currGsc)
      : decomposeAdditiveSegments(
          totalDelta,
          clientItems.map((c) => ({
            factor: `client_${c.entity.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
            label: c.entity,
            baseline: c.baseline,
            current: c.current,
          }))
        );

  const clientRanked = rankDimensionDrivers("client", clientItems, totalDelta, {
    limit: options.topN,
    decimals: metric === "ctr" ? 4 : metric === "weightedPosition" ? 2 : 0,
  });

  const curSeries = Array.from(curDateAgg.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value }));
  const prevSeries = Array.from(prevDateAgg.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, value]) => ({ date, value }));

  const historicalTrend = analyzeHistoricalTrend(
    curSeries,
    prevSeries,
    sampleWindow?.days ?? options.days
  );

  const { confidence, confidence_score, confidence_reasons, caveats } =
    evaluateConfidenceAndCaveats({
      metric,
      baselineValue,
      currentValue,
      daysAnalyzed: historicalTrend.days_analyzed,
      expectedDays: sampleWindow?.days ?? options.days,
      syncStatus: unhealthySites > 0 ? "STALE" : "HEALTHY",
      syncError:
        unhealthySites > 0
          ? `${unhealthySites} authorized site(s) not in HEALTHY sync state`
          : null,
      includeProvisional: options.includeProvisional,
      mappedFromMetric: options.mappedFrom,
    });

  const nextSteps = buildNextSteps({
    metric,
    direction,
    performanceDirection: performance_direction,
    factors: decomp.factors,
    primaryDrivers: clientRanked.primary,
    correlatedEvents,
    syncStatus: unhealthySites > 0 ? "STALE" : "HEALTHY",
  });

  const topClient = clientRanked.primary[0];
  const summary =
    direction === "flat"
      ? `Authorized portfolio ${METRIC_LABELS[metric]} across ${sites.length} site(s) stayed flat (${formatMetricVal(metric, baselineValue)} → ${formatMetricVal(metric, currentValue)}, ${pctChange >= 0 ? "+" : ""}${pctChange.toFixed(1)}%).`
      : `Authorized portfolio ${METRIC_LABELS[metric]} across ${sites.length} site(s) ${direction === "increase" ? "increased" : "decreased"} by ${formatSignedDelta(metric, totalDelta)} (${pctChange >= 0 ? "+" : ""}${pctChange.toFixed(1)}%)${topClient ? `, led by ${topClient.entity} (${formatSignedDelta(metric, topClient.delta)})` : ""}.`;

  const provenance: ProvenanceMeta = {
    source: "Google Search Console (Authorized Portfolio)",
    dateRange: sampleWindow
      ? `${sampleWindow.currentStart} to ${sampleWindow.currentEnd}`
      : `Last ${options.days} days`,
    comparisonRange: sampleWindow
      ? `${sampleWindow.previousStart} to ${sampleWindow.previousEnd}`
      : `Previous ${options.days} days`,
    includeProvisional: options.includeProvisional,
    provisionalDaysExcludedNote: options.includeProvisional
      ? "Includes latest 3 provisional GSC days."
      : "Latest 3 provisional GSC days excluded from headline totals.",
    lastSyncAt: latestSync ? latestSync.toISOString() : null,
    isDemo: anyDemo,
  };

  const baseExplanation: Omit<MetricChangeExplanation, "narrative"> = {
    metric,
    metric_label: METRIC_LABELS[metric],
    scope: "portfolio",
    target: { siteCount: sites.length },
    summary,
    direction,
    performance_direction,
    baseline_value: baselineValue,
    current_value: currentValue,
    delta: totalDelta,
    pct_change: pctChange,
    confidence,
    confidence_score,
    confidence_reasons,
    factor_breakdown: decomp.factors,
    reconciliation: {
      ...decomp.reconciliation,
      visible_query_coverage_pct: null,
      hidden_query_delta: null,
    },
    primary_drivers: clientRanked.primary,
    offsetting_drivers: clientRanked.offsetting,
    dimension_breakdowns: { clients: clientRanked.allRanked },
    correlated_events: correlatedEvents,
    historical_trend: historicalTrend,
    caveats,
    next_steps: nextSteps,
    provenance,
  };

  return {
    ...baseExplanation,
    narrative: buildMetricReasoningNarrative(baseExplanation),
  };
}
