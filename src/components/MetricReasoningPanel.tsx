"use client";

import { useState, useTransition } from "react";
import { explainMetricChangeAction } from "@/app/actions";
import type {
  ExplainableMetric,
  MetricChangeExplanation,
  MetricDriver,
} from "@/lib/semantic/metric-reasoning";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  Minus,
  ShieldAlert,
  Sparkles,
} from "lucide-react";

function formatMetricDisplay(metric: ExplainableMetric, value: number): string {
  if (metric === "ctr") return formatPercent(value, 2);
  if (metric === "weightedPosition") return formatPosition(value);
  return formatNumber(Math.round(value));
}

function formatMetricDelta(metric: ExplainableMetric, delta: number): string {
  const sign = delta > 0 ? "+" : "";
  if (metric === "ctr") return `${sign}${(delta * 100).toFixed(2)} pp`;
  if (metric === "weightedPosition") return `${sign}${delta.toFixed(2)} pos`;
  return `${sign}${formatNumber(Math.round(delta))}`;
}

function confidenceBadgeClass(confidence: MetricChangeExplanation["confidence"]) {
  if (confidence === "HIGH") return "bg-emerald-50 text-emerald-800 border-emerald-200";
  if (confidence === "MEDIUM") return "bg-amber-50 text-amber-800 border-amber-200";
  return "bg-rose-50 text-rose-800 border-rose-200";
}

function directionPillClass(perf: MetricChangeExplanation["performance_direction"]) {
  if (perf === "improved") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (perf === "declined") return "bg-rose-50 text-rose-700 border-rose-200";
  return "bg-slate-100 text-slate-700 border-slate-200";
}

export function MetricReasoningView({
  explanation,
  compact = false,
}: {
  explanation: MetricChangeExplanation;
  compact?: boolean;
}) {
  const availableDims = Object.entries(explanation.dimension_breakdowns).filter(
    ([, rows]) => Array.isArray(rows) && rows.length > 0
  );
  const [activeDim, setActiveDim] = useState<string>("primary");

  const displayedDrivers: MetricDriver[] =
    activeDim === "primary"
      ? explanation.primary_drivers
      : explanation.dimension_breakdowns[activeDim] ?? [];

  const maxFactorAbs = Math.max(
    1e-6,
    ...explanation.factor_breakdown.map((f) => Math.abs(f.contribution))
  );

  return (
    <div className="space-y-4 text-xs">
      {/* Header: What changed + Confidence */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="space-y-1 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-800 border border-teal-200">
              <Sparkles className="h-3 w-3" />
              AI Metric Reasoning · {explanation.metric_label}
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${directionPillClass(
                explanation.performance_direction
              )}`}
            >
              {explanation.direction === "increase" ? (
                <ArrowUpRight className="h-3 w-3" />
              ) : explanation.direction === "decrease" ? (
                <ArrowDownRight className="h-3 w-3" />
              ) : (
                <Minus className="h-3 w-3" />
              )}
              {formatMetricDelta(explanation.metric, explanation.delta)} (
              {formatDeltaPercent(explanation.pct_change)})
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${confidenceBadgeClass(
                explanation.confidence
              )}`}
              title={explanation.confidence_reasons.join(" · ")}
            >
              {explanation.confidence} confidence ({explanation.confidence_score}/100)
            </span>
          </div>
          <p className="text-slate-800 font-medium leading-relaxed">
            {explanation.summary}
          </p>
          <div className="text-[11px] text-slate-500">
            Baseline ({explanation.provenance.comparisonRange}):{" "}
            <strong className="text-slate-700">
              {formatMetricDisplay(explanation.metric, explanation.baseline_value)}
            </strong>{" "}
            → Current ({explanation.provenance.dateRange}):{" "}
            <strong className="text-slate-900">
              {formatMetricDisplay(explanation.metric, explanation.current_value)}
            </strong>
            {explanation.reconciliation.reconciled && (
              <span className="ml-2 text-emerald-700 font-medium">
                ✓ Factors reconciled
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Factor Breakdown + Drivers Grid */}
      <div className={`grid grid-cols-1 ${compact ? "" : "lg:grid-cols-2"} gap-4`}>
        {/* Factor Breakdown */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Factor Breakdown (Why it moved)
            </span>
            <span className="text-[10px] text-slate-400">
              {explanation.reconciliation.reconciled ? "Exact reconciliation" : "Approximate"}
            </span>
          </div>
          <div className="space-y-2.5">
            {explanation.factor_breakdown.map((f) => {
              const barWidth = Math.max(
                5,
                Math.min(100, (Math.abs(f.contribution) / maxFactorAbs) * 100)
              );
              const isPos = f.contribution >= 0;
              return (
                <div key={f.factor} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">{f.label}</span>
                    <span className="tabular-nums shrink-0 font-semibold">
                      <span className={isPos ? "text-emerald-700" : "text-rose-700"}>
                        {formatMetricDelta(explanation.metric, f.contribution)}
                      </span>
                      {f.share_of_change_pct !== null && (
                        <span className="text-slate-500 font-normal ml-1.5">
                          ({f.share_of_change_pct.toFixed(0)}% of net change)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-200/80 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        isPos ? "bg-emerald-500" : "bg-rose-500"
                      }`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    {f.interpretation}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Ranked Drivers */}
        <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Top Contributing Drivers
            </span>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveDim("primary")}
                className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                  activeDim === "primary"
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                Top Mix
              </button>
              {availableDims.map(([dim]) => (
                <button
                  key={dim}
                  type="button"
                  onClick={() => setActiveDim(dim)}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold capitalize cursor-pointer ${
                    activeDim === dim
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {dim.replace(/_/g, " ")}
                </button>
              ))}
            </div>
          </div>

          {displayedDrivers.length === 0 ? (
            <p className="text-[11px] text-slate-400 py-2">
              No individual drivers recorded for this dimension in the selected window.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {displayedDrivers.slice(0, compact ? 4 : 6).map((d, idx) => (
                <div
                  key={`${d.dimension}-${d.entity}-${idx}`}
                  className="py-1.5 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] uppercase font-semibold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 shrink-0">
                        {d.dimension.replace(/_/g, " ")}
                      </span>
                      <span className="font-medium text-slate-900 truncate" title={d.entity}>
                        {d.entity}
                      </span>
                    </div>
                    {d.context && (
                      <div className="text-[10px] text-slate-400 mt-0.5 truncate">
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
                      {formatMetricDelta(explanation.metric, d.delta)}{" "}
                      <span className="text-[10px] font-normal">
                        ({formatDeltaPercent(d.pct_change)})
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {formatMetricDisplay(explanation.metric, d.baseline)} →{" "}
                      {formatMetricDisplay(explanation.metric, d.current)}
                      {d.share_of_change_pct !== null && (
                        <span> · {d.share_of_change_pct.toFixed(0)}% share</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {explanation.offsetting_drivers.length > 0 && activeDim === "primary" && (
            <div className="pt-2 border-t border-slate-100">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 mb-1">
                Offsetting Movements
              </div>
              <div className="flex flex-wrap gap-1.5">
                {explanation.offsetting_drivers.slice(0, 3).map((d, idx) => (
                  <span
                    key={`off-${idx}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-[10px] text-slate-700"
                  >
                    <strong className="truncate max-w-[140px]">{d.entity}</strong>
                    <span
                      className={
                        d.delta >= 0
                          ? "text-emerald-700 font-semibold"
                          : "text-rose-700 font-semibold"
                      }
                    >
                      {formatMetricDelta(explanation.metric, d.delta)}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Correlated Events + Historical Pacing + Caveats + Next Steps */}
      <div className={`grid grid-cols-1 ${compact ? "" : "lg:grid-cols-3"} gap-3`}>
        {/* Correlated Events & Trend */}
        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Correlated Signals &amp; Trend
          </div>
          <p className="text-[11px] text-slate-600 leading-snug">
            <strong className="text-slate-800">
              {explanation.historical_trend.pattern.replace(/_/g, " ")}:
            </strong>{" "}
            {explanation.historical_trend.summary}
          </p>
          {explanation.correlated_events.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {explanation.correlated_events.slice(0, 3).map((ev, idx) => (
                <div
                  key={idx}
                  className="p-2 rounded bg-slate-50 border border-slate-100 text-[11px]"
                >
                  <div className="font-semibold text-slate-800">
                    [{ev.type.replace(/_/g, " ")}] {ev.title}
                  </div>
                  <div className="text-slate-600 mt-0.5">{ev.detail}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Data Caveats */}
        <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 space-y-1.5">
          <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-amber-800">
            <Info className="h-3.5 w-3.5" /> Evidence &amp; Data Caveats
          </div>
          <ul className="space-y-1 text-[11px] text-amber-950/90 list-disc pl-4">
            {explanation.caveats.map((c, idx) => (
              <li key={idx} className="leading-snug">
                {c}
              </li>
            ))}
          </ul>
        </div>

        {/* Recommended Next Checks */}
        <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-3 space-y-1.5">
          <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-teal-800">
            <CheckCircle2 className="h-3.5 w-3.5" /> Recommended Next Checks
          </div>
          <ul className="space-y-1.5 text-[11px] text-slate-800 list-disc pl-4">
            {explanation.next_steps.map((s, idx) => (
              <li key={idx} className="leading-snug">
                {s}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/**
 * Headline KPI Grid + Interactive "Explain why" Reasoning Drawer for /sites/[siteId].
 * Pre-renders Clicks reasoning from the server component and fetches other metrics
 * via the shared semantic Server Action (`explainMetricChangeAction`).
 */
export function SiteKpiReasoningBoard({
  siteId,
  days,
  current,
  previous,
  deltas,
  initialExplanation,
}: {
  siteId: string;
  days: number;
  current: { clicks: number; impressions: number; ctr: number; weightedPosition: number };
  previous: { clicks: number; impressions: number; ctr: number; weightedPosition: number };
  deltas: { clicksPct: number; impressionsPct: number; ctrDelta: number; positionDelta: number };
  initialExplanation: MetricChangeExplanation;
}) {
  const [selectedMetric, setSelectedMetric] = useState<ExplainableMetric>("clicks");
  const [expanded, setExpanded] = useState(true);
  const [cache, setCache] = useState<Partial<Record<ExplainableMetric, MetricChangeExplanation>>>({
    clicks: initialExplanation,
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function selectMetric(metric: ExplainableMetric) {
    setSelectedMetric(metric);
    setExpanded(true);
    setErrorMsg(null);
    if (cache[metric]) return;

    startTransition(async () => {
      const res = await explainMetricChangeAction({ siteId, metric, days });
      if (res.ok) {
        setCache((prev) => ({ ...prev, [metric]: res.data }));
      } else {
        setErrorMsg(res.error);
      }
    });
  }

  const activeExplanation = cache[selectedMetric];
  const ctrDeltaPct =
    previous.ctr > 0 ? ((current.ctr - previous.ctr) / previous.ctr) * 100 : 0;

  const cards: Array<{
    metric: ExplainableMetric;
    label: string;
    value: string;
    prevLabel: string;
    badgeText: string;
    positive: boolean;
  }> = [
    {
      metric: "clicks",
      label: "Clicks (Finalised)",
      value: formatNumber(current.clicks),
      prevLabel: `vs ${formatNumber(previous.clicks)} prev`,
      badgeText: formatDeltaPercent(deltas.clicksPct),
      positive: deltas.clicksPct >= 0,
    },
    {
      metric: "impressions",
      label: "Impressions",
      value: formatNumber(current.impressions),
      prevLabel: `vs ${formatNumber(previous.impressions)} prev`,
      badgeText: formatDeltaPercent(deltas.impressionsPct),
      positive: deltas.impressionsPct >= 0,
    },
    {
      metric: "ctr",
      label: "Average CTR",
      value: formatPercent(current.ctr, 2),
      prevLabel: `prev ${formatPercent(previous.ctr, 2)}`,
      badgeText: formatDeltaPercent(ctrDeltaPct),
      positive: deltas.ctrDelta >= 0,
    },
    {
      metric: "weightedPosition",
      label: "Weighted Avg Position (GSC)",
      value: formatPosition(current.weightedPosition),
      prevLabel: `prev ${formatPosition(previous.weightedPosition)} · Impression-weighted`,
      badgeText: `${deltas.positionDelta >= 0 ? "+" : ""}${deltas.positionDelta.toFixed(1)} pos`,
      positive: deltas.positionDelta >= 0,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Headline KPIs with "Explain why" buttons */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => {
          const isSelected = expanded && selectedMetric === c.metric;
          return (
            <div
              key={c.metric}
              className={`bg-white border rounded-xl p-4 flex flex-col justify-between gap-2 transition-all ${
                isSelected
                  ? "border-teal-500 ring-2 ring-teal-500/15 shadow-xs"
                  : "border-slate-200 hover:border-slate-300"
              }`}
            >
              <div>
                <div className="text-xs font-medium text-slate-500">{c.label}</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tabular-nums text-slate-900">
                    {c.value}
                  </span>
                  <span
                    className={`text-xs font-semibold tabular-nums ${
                      c.positive ? "text-emerald-700" : "text-rose-700"
                    }`}
                  >
                    {c.badgeText}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                  {c.prevLabel}
                </div>
              </div>

              <button
                type="button"
                onClick={() => selectMetric(c.metric)}
                className={`inline-flex items-center justify-center gap-1.5 w-full py-1.5 px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-teal-600 text-white"
                    : "bg-teal-50/70 text-teal-800 border border-teal-200/80 hover:bg-teal-100"
                }`}
              >
                <Sparkles className="h-3 w-3" />
                {isSelected ? "Explaining why" : "Explain why"}
              </button>
            </div>
          );
        })}
      </div>

      {/* Expandable Reconciled AI Reasoning Panel */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
        <div className="px-5 py-3 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Sparkles className="h-4 w-4 text-teal-600" />
            Why Did Performance Change?
            <span className="text-[11px] font-normal text-slate-500">
              Shared semantic engine (identical to Claude Remote MCP `explain_metric_change`)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            {expanded ? (
              <>
                Hide reasoning <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Show reasoning <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>

        {expanded && (
          <div className="p-5">
            {isPending && !activeExplanation ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 py-6 justify-center">
                <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
                Decomposing drivers and correlated evidence...
              </div>
            ) : errorMsg ? (
              <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                {errorMsg}
              </div>
            ) : activeExplanation ? (
              <MetricReasoningView explanation={activeExplanation} />
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Inline "Explain why" toggle button for Alert cards (/alerts and /sites/[siteId]/alerts).
 * Respects Active Identity RBAC switcher via `explainMetricChangeAction`.
 */
export function AlertExplainWhyButton({
  siteId,
  metricKey,
  days = 28,
}: {
  siteId: string;
  metricKey: string;
  days?: number;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<MetricChangeExplanation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleToggle() {
    const next = !open;
    setOpen(next);
    if (next && !data && !error) {
      startTransition(async () => {
        const res = await explainMetricChangeAction({
          siteId,
          metric: metricKey,
          days,
        });
        if (res.ok) setData(res.data);
        else setError(res.error);
      });
    }
  }

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={handleToggle}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100 transition-colors cursor-pointer"
      >
        <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
        {open ? "Hide why it changed" : "Explain why"}
        {open ? (
          <ChevronUp className="h-3.5 w-3.5" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" />
        )}
      </button>

      {open && (
        <div className="mt-3 p-4 rounded-xl border border-indigo-100 bg-slate-50/70">
          {isPending ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 py-3">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              Computing reconciled metric attribution...
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 text-xs text-rose-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          ) : data ? (
            <MetricReasoningView explanation={data} compact />
          ) : null}
        </div>
      )}
    </div>
  );
}
