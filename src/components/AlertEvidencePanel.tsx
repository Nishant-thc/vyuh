"use client";

import { useState } from "react";
import type {
  AlertReasoningSignal,
  AlertSupportingEvidence,
} from "@/lib/semantic/alert-evidence";
import { formatDeltaPercent, formatNumber } from "@/lib/utils";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Database,
  FileSearch,
  Info,
  Layers,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";

function formatAlertVal(metricKey: string, val: number): string {
  const k = metricKey.toLowerCase();
  if (k === "ctr") return `${(val * 100).toFixed(2)}%`;
  if (k.includes("position")) return `#${val.toFixed(2)}`;
  return formatNumber(Math.round(val));
}

function formatAlertDelta(metricKey: string, delta: number): string {
  const sign = delta > 0 ? "+" : "";
  const k = metricKey.toLowerCase();
  if (k === "ctr") return `${sign}${(delta * 100).toFixed(2)} pp`;
  if (k.includes("position")) return `${sign}${delta.toFixed(2)} pos`;
  return `${sign}${formatNumber(Math.round(delta))}`;
}

function SignalStrengthBadge({
  strength,
  variant,
}: {
  strength: AlertReasoningSignal["strength"];
  variant: "valid" | "false_positive";
}) {
  const cls =
    variant === "valid"
      ? strength === "strong"
        ? "bg-emerald-100 text-emerald-800 border-emerald-200"
        : strength === "moderate"
          ? "bg-teal-50 text-teal-800 border-teal-200"
          : "bg-slate-100 text-slate-600 border-slate-200"
      : strength === "strong"
        ? "bg-rose-100 text-rose-800 border-rose-200"
        : strength === "moderate"
          ? "bg-amber-100 text-amber-900 border-amber-200"
          : "bg-slate-100 text-slate-600 border-slate-200";

  return (
    <span
      className={`text-[9px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded-full border shrink-0 ${cls}`}
    >
      {strength}
    </span>
  );
}

export function AlertEvidencePanel({
  evidence,
  occurrenceCount = 1,
  defaultExpanded = false,
}: {
  evidence: AlertSupportingEvidence;
  occurrenceCount?: number;
  defaultExpanded?: boolean;
}) {
  const [open, setOpen] = useState(defaultExpanded);
  const {
    trigger_condition: tc,
    quantified_comparison: qc,
    top_drivers: drivers,
    factor_breakdown: factors,
    sources_and_caveats: sc,
    explanation_summary: explanation,
    next_steps: nextSteps,
    reconciled_with_semantic_layer: reconciled,
    validReasoning,
    incorrectReasoning,
    validityAssessment,
  } = evidence;

  const confidenceLevel = validityAssessment?.confidence ?? (
    sc.confidence === "HIGH" ? "high" : sc.confidence === "MEDIUM" ? "medium" : "low"
  );
  const confidenceScore = validityAssessment?.confidenceScore ?? sc.confidence_score;

  const confClass =
    confidenceLevel === "high"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : confidenceLevel === "medium"
        ? "bg-amber-50 text-amber-800 border-amber-200"
        : "bg-rose-50 text-rose-700 border-rose-200";

  const confBannerClass =
    confidenceLevel === "high"
      ? "bg-emerald-50/70 border-emerald-200 text-emerald-950"
      : confidenceLevel === "medium"
        ? "bg-amber-50/70 border-amber-200 text-amber-950"
        : "bg-rose-50/70 border-rose-200 text-rose-950";

  const validCount = validReasoning?.signals?.length ?? 0;
  const falsePositiveCount = incorrectReasoning?.signals?.length ?? 0;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 overflow-hidden text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-100/70 transition-colors cursor-pointer"
      >
        <div className="flex flex-wrap items-center gap-2">
          <FileSearch className="h-3.5 w-3.5 text-teal-600 shrink-0" />
          <span className="font-semibold text-slate-800">
            Valid vs. False-Positive Reasoning &amp; Evidence
          </span>
          <span
            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${confClass}`}
          >
            Confidence: {confidenceLevel.toUpperCase()} ({confidenceScore}/100)
          </span>
          <span className="text-[10px] text-emerald-700 font-medium">
            {validCount} valid
          </span>
          <span className="text-[10px] text-slate-300">·</span>
          <span className="text-[10px] text-amber-700 font-medium">
            {falsePositiveCount} counter-check{falsePositiveCount === 1 ? "" : "s"}
          </span>
          {reconciled && (
            <span className="text-[10px] font-medium text-emerald-700">
              ✓ Reconciled
            </span>
          )}
          {occurrenceCount > 1 && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-200/80 text-slate-700 font-medium">
              Merged ×{occurrenceCount}
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700">
          {open ? "Hide reasoning" : "Inspect reasoning"}
          {open ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </span>
      </button>

      {open && (
        <div className="px-4 py-3.5 border-t border-slate-200 bg-white space-y-3.5">
          {/* Two-Sided Reasoning Breakdown */}
          {validReasoning && incorrectReasoning && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Why this alert is valid */}
              <div className="p-3 rounded-lg bg-emerald-50/50 border border-emerald-200/80 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-800">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    Why this alert is valid
                  </div>
                  <span className="text-[10px] font-medium text-emerald-700">
                    {validReasoning.signals.length} signal
                    {validReasoning.signals.length === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="text-[11px] font-medium text-emerald-950 leading-snug">
                  {validReasoning.summary}
                </p>
                <ul className="space-y-1.5 pt-0.5">
                  {validReasoning.signals.map((sig) => (
                    <li
                      key={sig.code}
                      className="p-2 rounded-md bg-white/90 border border-emerald-100 space-y-0.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-slate-900 leading-snug">
                          {sig.title}
                        </span>
                        <SignalStrengthBadge strength={sig.strength} variant="valid" />
                      </div>
                      <p className="text-[11px] text-slate-600 leading-snug">
                        {sig.detail}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Why this alert may be wrong */}
              <div className="p-3 rounded-lg bg-amber-50/50 border border-amber-200/80 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-900">
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                    Why this alert may be wrong
                  </div>
                  <span className="text-[10px] font-medium text-amber-800">
                    {incorrectReasoning.signals.length} risk
                    {incorrectReasoning.signals.length === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="text-[11px] font-medium text-amber-950 leading-snug">
                  {incorrectReasoning.summary}
                </p>
                <ul className="space-y-1.5 pt-0.5">
                  {incorrectReasoning.signals.map((sig) => (
                    <li
                      key={sig.code}
                      className="p-2 rounded-md bg-white/90 border border-amber-100 space-y-0.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-slate-900 leading-snug">
                          {sig.title}
                        </span>
                        <SignalStrengthBadge
                          strength={sig.strength}
                          variant="false_positive"
                        />
                      </div>
                      <p className="text-[11px] text-slate-600 leading-snug">
                        {sig.detail}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* Confidence & Recommended Verification Steps */}
          {validityAssessment && (
            <div className={`p-3 rounded-lg border space-y-2 ${confBannerClass}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider">
                  {confidenceLevel === "low" ? (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
                  )}
                  Confidence &amp; Recommended Verification Steps
                </div>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${confClass}`}
                >
                  {confidenceLevel.toUpperCase()} · {confidenceScore}/100
                </span>
              </div>
              <p className="text-[11px] leading-snug font-medium">
                {validityAssessment.takeaway}
              </p>
              {validityAssessment.verificationSteps.length > 0 && (
                <ol className="text-[11px] space-y-1 list-decimal pl-4 opacity-95">
                  {validityAssessment.verificationSteps.map((step, idx) => (
                    <li key={idx} className="leading-snug">
                      {step}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {/* Trigger Condition + Quantified Comparison */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-100 space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Trigger Condition
              </div>
              <div className="font-semibold text-slate-900">{tc.rule_name}</div>
              <p className="text-[11px] text-slate-600 leading-snug">
                {tc.threshold_description}
              </p>
              <div className="text-[10px] text-slate-500 pt-0.5">
                Window: <strong className="text-slate-700">{tc.window_label}</strong> · vs{" "}
                {tc.comparison_window}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-100 space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Quantified Comparison ({qc.metric_label})
              </div>
              <div className="flex items-baseline gap-2 tabular-nums">
                <span className="text-sm font-semibold text-slate-700">
                  {formatAlertVal(tc.metric_key, qc.baseline_value)}
                </span>
                <span className="text-slate-400">→</span>
                <span className="text-base font-bold text-slate-900">
                  {formatAlertVal(tc.metric_key, qc.current_value)}
                </span>
                <span
                  className={`text-xs font-semibold ${
                    qc.delta >= 0 ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {formatAlertDelta(tc.metric_key, qc.delta)} (
                  {formatDeltaPercent(qc.pct_change)})
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-snug">{explanation}</p>
            </div>
          </div>

          {/* Factor Breakdown (when present) */}
          {factors.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <Layers className="h-3 w-3 text-teal-600" /> Factor Breakdown
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {factors.slice(0, 4).map((f) => (
                  <div
                    key={f.factor}
                    className="p-2.5 rounded-lg border border-slate-100 bg-slate-50/70 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">{f.label}</span>
                      <span
                        className={`tabular-nums font-semibold ${
                          f.contribution >= 0 ? "text-emerald-700" : "text-rose-700"
                        }`}
                      >
                        {formatAlertDelta(tc.metric_key, f.contribution)}
                        {f.share_of_change_pct !== null
                          ? ` (${f.share_of_change_pct.toFixed(0)}%)`
                          : ""}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">
                      {f.interpretation}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Top Contributing Drivers */}
          {drivers.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Top Contributing Drivers ({drivers.length})
              </div>
              <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg overflow-hidden">
                {drivers.slice(0, 5).map((d, idx) => (
                  <div
                    key={`${d.dimension}-${d.entity}-${idx}`}
                    className="px-3 py-2 bg-white flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] uppercase font-semibold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 shrink-0">
                          {d.dimension.replace(/_/g, " ")}
                        </span>
                        <span className="font-medium text-slate-900 truncate">
                          {d.entity}
                        </span>
                      </div>
                      {d.context && (
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {d.context}
                        </div>
                      )}
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <div
                        className={`font-semibold ${
                          d.delta >= 0 ? "text-emerald-700" : "text-rose-700"
                        }`}
                      >
                        {formatAlertDelta(tc.metric_key, d.delta)} (
                        {formatDeltaPercent(d.pct_change)})
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {formatAlertVal(tc.metric_key, d.baseline)} →{" "}
                        {formatAlertVal(tc.metric_key, d.current)}
                        {d.share_of_change_pct !== null
                          ? ` · ${d.share_of_change_pct.toFixed(0)}% share`
                          : ""}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sources, Caveats & Next Steps */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1">
              <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                <Database className="h-3 w-3" /> Sources &amp; Data Caveats
              </div>
              <div className="text-[11px] text-slate-700">
                <strong>Sources:</strong> {sc.sources.join(" · ")}
                {sc.last_sync_at && (
                  <span className="text-slate-500">
                    {" "}
                    · Last sync {new Date(sc.last_sync_at).toLocaleDateString()}
                  </span>
                )}
              </div>
              {sc.caveats.length > 0 && (
                <ul className="text-[11px] text-slate-600 space-y-0.5 list-disc pl-3.5">
                  {sc.caveats.slice(0, 3).map((c, idx) => (
                    <li key={idx} className="leading-snug">
                      {c}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="p-2.5 rounded-lg bg-teal-50/40 border border-teal-200/80 space-y-1">
              <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-teal-800">
                <CheckCircle2 className="h-3 w-3" /> Recommended Next Checks
              </div>
              {nextSteps.length > 0 ? (
                <ul className="text-[11px] text-slate-800 space-y-0.5 list-disc pl-3.5">
                  {nextSteps.slice(0, 3).map((s, idx) => (
                    <li key={idx} className="leading-snug">
                      {s}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex items-center gap-1 text-[11px] text-slate-500">
                  <Info className="h-3 w-3" /> Monitor on next finalised sync.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
