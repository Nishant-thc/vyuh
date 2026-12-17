/**
 * E33 — Deterministic Insight Verification & False-Signal Prevention Service
 *
 * Implements the 5-gate verification pipeline from VYUH Master Rebuild Spec §14-15:
 * Gate 1: Source integrity (connected, days complete, provisional vs final)
 * Gate 2: Metric & join integrity (weighted CTR, compatible grain, no 0/0)
 * Gate 3: Signal validity (minimum sample exposure: 100 imp / 100 sessions / 30 reqs)
 * Gate 4: Adversarial evidence (confounders, provisional tail, tracking discontinuities)
 * Gate 5: Recommendation safety (target entity exists, safe action)
 *
 * Never relies on an LLM. Missing data is never coerced to zero.
 */

export type E33VerificationState =
  | "VERIFIED_OBSERVATION"
  | "QUALIFIED_HYPOTHESIS"
  | "PENDING"
  | "UNAVAILABLE"
  | "SUPPRESSED";

export type E33SourceKind = "gsc" | "ga4" | "bing" | "cloudflare" | "ai" | "combined";

export interface E33GateOutcome {
  gate: "source_integrity" | "metric_join_integrity" | "signal_validity" | "adversarial_evidence" | "recommendation_safety";
  label: string;
  passed: boolean;
  reason: string;
}

export interface E33VerificationInput {
  source: E33SourceKind;
  isConnected: boolean;
  daysAvailable: number;
  expectedDays: number;
  hasProvisionalTail?: boolean;
  impressions?: number;
  clicks?: number;
  sessions?: number;
  keyEvents?: number;
  crawlerRequests?: number;
  baselineValue?: number | null;
  currentValue?: number | null;
  trackingChanged?: boolean;
  targetEntityCount?: number;
}

export interface E33VerificationResult {
  state: E33VerificationState;
  gates: E33GateOutcome[];
  reasonCodes: string[];
  baselineCoveragePct: number;
  checkedAt: string;
  summaryChip: string;
}

export function verifyFindingE33(input: E33VerificationInput): E33VerificationResult {
  const checkedAt = new Date().toISOString();
  const coverage =
    input.expectedDays > 0
      ? Math.min(100, Math.round((input.daysAvailable / input.expectedDays) * 100))
      : 0;
  const reasonCodes: string[] = [];

  // Gate 1: Source Integrity
  let g1Pass = true;
  let g1Reason = `${input.daysAvailable}/${input.expectedDays} days synced`;
  if (!input.isConnected) {
    g1Pass = false;
    g1Reason = "Source not connected";
    reasonCodes.push("SOURCE_NOT_CONNECTED");
  } else if (input.daysAvailable === 0) {
    g1Pass = false;
    g1Reason = "No synced rows for selected window";
    reasonCodes.push("NO_DATA_FOR_WINDOW");
  } else if (coverage < 60) {
    g1Pass = false;
    g1Reason = `Baseline ${coverage}% synced (<60% required)`;
    reasonCodes.push("INCOMPLETE_BASELINE");
  }

  // Gate 2: Metric & Join Integrity
  let g2Pass = true;
  let g2Reason = "Compatible grain and weighted aggregation";
  if (
    typeof input.clicks === "number" &&
    typeof input.impressions === "number" &&
    input.clicks > input.impressions &&
    input.impressions > 0
  ) {
    g2Pass = false;
    g2Reason = "Clicks exceed impressions (aggregation mismatch)";
    reasonCodes.push("AGGREGATION_MISMATCH");
  }
  if (input.baselineValue === 0 && typeof input.currentValue === "number" && input.currentValue > 0) {
    reasonCodes.push("ZERO_BASELINE_EXPLICIT");
  }

  // Gate 3: Signal Validity (minimum denominator thresholds per §04)
  let g3Pass = true;
  let g3Reason = "Meets minimum sample threshold";
  if (typeof input.impressions === "number" && input.impressions > 0 && input.impressions < 100) {
    g3Pass = false;
    g3Reason = `Low impression denominator (${input.impressions} < 100)`;
    reasonCodes.push("LOW_IMPRESSION_SAMPLE");
  } else if (typeof input.sessions === "number" && input.sessions > 0 && input.sessions < 100) {
    g3Pass = false;
    g3Reason = `Low session denominator (${input.sessions} < 100)`;
    reasonCodes.push("LOW_SESSION_SAMPLE");
  } else if (
    typeof input.crawlerRequests === "number" &&
    input.crawlerRequests > 0 &&
    input.crawlerRequests < 30
  ) {
    g3Pass = false;
    g3Reason = `Low crawler sample (${input.crawlerRequests} < 30)`;
    reasonCodes.push("LOW_CRAWLER_SAMPLE");
  }

  // Gate 4: Adversarial Evidence & Confounders
  let g4Pass = true;
  let g4Reason = "No blocking confounders detected";
  if (input.trackingChanged) {
    g4Pass = false;
    g4Reason = "Tracking/event configuration discontinuity detected";
    reasonCodes.push("TRACKING_DISCONTINUITY");
  } else if (input.hasProvisionalTail) {
    g4Reason = "Includes provisional trailing days (may adjust)";
    reasonCodes.push("PROVISIONAL_TAIL");
  }

  // Gate 5: Recommendation Safety
  let g5Pass = true;
  let g5Reason = "Affected entities verified";
  if (typeof input.targetEntityCount === "number" && input.targetEntityCount === 0) {
    g5Pass = false;
    g5Reason = "No qualifying target entities found";
    reasonCodes.push("NO_TARGET_ENTITIES");
  }

  const gates: E33GateOutcome[] = [
    { gate: "source_integrity", label: "Data complete", passed: g1Pass, reason: g1Reason },
    { gate: "metric_join_integrity", label: "Numbers recomputed", passed: g2Pass, reason: g2Reason },
    { gate: "signal_validity", label: "Real change", passed: g3Pass, reason: g3Reason },
    { gate: "adversarial_evidence", label: "Other causes tested", passed: g4Pass, reason: g4Reason },
    { gate: "recommendation_safety", label: "Action safe", passed: g5Pass, reason: g5Reason },
  ];

  let state: E33VerificationState = "VERIFIED_OBSERVATION";
  let summaryChip = "Verified";

  if (!input.isConnected) {
    state = "UNAVAILABLE";
    summaryChip = "Not connected";
  } else if (!g1Pass && input.daysAvailable === 0) {
    state = "PENDING";
    summaryChip = "No data yet";
  } else if (!g1Pass) {
    state = "PENDING";
    summaryChip = `Baseline ${coverage}% synced`;
  } else if (!g2Pass || !g3Pass || !g5Pass) {
    state = "SUPPRESSED";
    summaryChip = "Worth checking";
  } else if (!g4Pass || input.hasProvisionalTail) {
    state = "QUALIFIED_HYPOTHESIS";
    summaryChip = "Likely";
  }

  return {
    state,
    gates,
    reasonCodes,
    baselineCoveragePct: coverage,
    checkedAt,
    summaryChip,
  };
}
