"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Radar,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Zap,
} from "lucide-react";
import type { MultiHorizonRadarData } from "@/lib/semantic/multi-horizon-radar";

function severityBadge(sev: string) {
  if (sev === "CRITICAL") return "bg-rose-50 text-rose-800 border-rose-200";
  if (sev === "HIGH") return "bg-amber-50 text-amber-900 border-amber-200";
  if (sev === "MEDIUM") return "bg-indigo-50 text-indigo-800 border-indigo-200";
  return "bg-emerald-50 text-emerald-800 border-emerald-200";
}

export function MultiHorizonAnomalyRadar({ data }: { data: MultiHorizonRadarData }) {
  const [selectedDays, setSelectedDays] = useState<7 | 28 | 90>(7);
  const [filterMode, setFilterMode] = useState<"all" | "risks" | "wins" | "opportunities">("all");

  const activeHorizon =
    data.horizons.find((h) => h.days === selectedDays) ?? data.horizons[0];

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden space-y-0">
      {/* Top Radar Header */}
      <div className="px-5 py-4 border-b border-slate-200 bg-slate-950 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-teal-400">
            <Radar className="h-4 w-4" />
            Proactive Multi-Timeframe Anomaly &amp; Opportunity Radar (7d · 28d · 90d)
          </div>
          <p className="text-[11px] text-slate-300">
            Internally scans short-term, mid-term &amp; long-term windows across GSC, GA4, Bing,
            Google Updates &amp; News to catch drops early and surface breakout wins.
          </p>
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <span className="px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/30 font-semibold">
            {data.earlyWarningsCount} Early Warning{data.earlyWarningsCount === 1 ? "" : "s"}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-500/30 font-semibold">
            {data.positiveWinsCount} Positive Breakout{data.positiveWinsCount === 1 ? "" : "s"}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-teal-500/20 text-teal-200 border border-teal-500/30 font-semibold">
            {data.lowHangingOpportunities.length} Quick Win{data.lowHangingOpportunities.length === 1 ? "" : "s"}
          </span>
        </div>
      </div>

      {/* 3 Horizon Selector Cards (7d vs 28d vs 90d) */}
      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/50">
        {data.horizons.map((h) => {
          const isSelected = h.days === selectedDays;
          const topAnom = h.anomalies[0];
          return (
            <button
              key={h.days}
              type="button"
              onClick={() => setSelectedDays(h.days)}
              className={`text-left p-4 transition-all cursor-pointer ${
                isSelected
                  ? "bg-white ring-2 ring-inset ring-teal-600/30"
                  : "hover:bg-white/80"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">{h.label}</span>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                    h.direction === "NEGATIVE"
                      ? "bg-rose-50 text-rose-700 border-rose-200"
                      : h.direction === "POSITIVE"
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-slate-100 text-slate-600 border-slate-200"
                  }`}
                >
                  {h.tag}
                </span>
              </div>

              <div className="mt-2 flex items-baseline gap-3 text-xs tabular-nums">
                <span
                  className={`text-lg font-bold inline-flex items-center gap-1 ${
                    h.gscClicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {h.gscClicksDeltaPct >= 0 ? (
                    <TrendingUp className="h-4 w-4" />
                  ) : (
                    <TrendingDown className="h-4 w-4" />
                  )}
                  {h.gscClicksDeltaPct >= 0 ? "+" : ""}
                  {h.gscClicksDeltaPct}%
                </span>
                <span className="text-slate-500">
                  Impr {h.gscImpressionsDeltaPct >= 0 ? "+" : ""}
                  {h.gscImpressionsDeltaPct}%
                </span>
                {h.ga4SessionsDeltaPct !== null && (
                  <span className="text-slate-500">
                    GA4 {h.ga4SessionsDeltaPct >= 0 ? "+" : ""}
                    {h.ga4SessionsDeltaPct}%
                  </span>
                )}
              </div>

              <p className="mt-1.5 text-[11px] text-slate-600 line-clamp-2">
                <strong className="text-slate-800">{topAnom?.title}:</strong>{" "}
                {topAnom?.whyItHappened}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filter Bar for Active Horizon */}
      <div className="px-5 py-2.5 border-b border-slate-100 bg-slate-50/40 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
          {(
            [
              { id: "all", label: "All Signals" },
              { id: "risks", label: "Anomalies & Risks" },
              { id: "wins", label: "Positive Momentum" },
              { id: "opportunities", label: "Low-Hanging Opportunities" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterMode(t.id)}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                filterMode === t.id
                  ? "bg-teal-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="text-[11px] text-slate-500">
          Window: <strong className="text-slate-800">{activeHorizon.dateRange}</strong> ·{" "}
          {activeHorizon.corroboration}
        </div>
      </div>

      {/* Active Horizon Deep Diagnosis Grid */}
      <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 7 cols: Root Cause Anomalies (Negative + Positive Patterns) */}
        {(filterMode === "all" || filterMode === "risks") && (
          <div className={`${filterMode === "all" ? "lg:col-span-7" : "lg:col-span-12"} space-y-3`}>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Diagnosed SERP &amp; SEO Changes ({activeHorizon.label})
            </div>
            {activeHorizon.anomalies.map((anom, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle
                      className={`h-4 w-4 shrink-0 ${
                        anom.severity === "CRITICAL" || anom.severity === "HIGH"
                          ? "text-amber-600"
                          : "text-teal-600"
                      }`}
                    />
                    <span className="text-xs font-bold text-slate-900">{anom.title}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${severityBadge(
                        anom.severity
                      )}`}
                    >
                      {anom.severity}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                      {anom.confidence} confidence
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-700 leading-relaxed">
                  <strong className="text-slate-900">What changed:</strong> {anom.whatChanged}
                </p>
                <p className="text-xs text-teal-950 bg-teal-50/70 border border-teal-100 rounded-lg p-2.5 leading-relaxed">
                  <strong className="text-teal-800">Why it happened:</strong> {anom.whyItHappened}
                </p>

                {anom.externalContext && anom.externalContext.length > 0 && (
                  <div className="space-y-1 pt-0.5">
                    {anom.externalContext.slice(0, 2).map((ext, ei) => (
                      <a
                        key={ei}
                        href={ext.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-indigo-700 hover:underline mr-3"
                      >
                        <ExternalLink className="h-3 w-3" /> [{ext.source}] {ext.title}
                      </a>
                    ))}
                  </div>
                )}

                {anom.recommendedActions.length > 0 && (
                  <div className="space-y-1 pt-1">
                    {anom.recommendedActions.slice(0, 2).map((act, ai) => (
                      <div key={ai} className="flex items-start gap-1.5 text-[11px] text-slate-700">
                        <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 mt-0.5 shrink-0" />
                        <span>{act}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Right 5 cols: Low-Hanging Opportunities + Positive Breakout Wins */}
        {(filterMode === "all" || filterMode === "opportunities" || filterMode === "wins") && (
          <div className={`${filterMode === "all" ? "lg:col-span-5" : "lg:col-span-12"} space-y-4`}>
            {(filterMode === "all" || filterMode === "opportunities") && (
              <div className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                  <Zap className="h-3.5 w-3.5 text-amber-500" /> Low-Hanging Opportunities
                </div>
                {data.lowHangingOpportunities.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No striking-distance opportunities detected yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {data.lowHangingOpportunities.map((opp, oi) => (
                      <Link
                        key={oi}
                        href={opp.href}
                        className="block rounded-xl border border-slate-200 bg-white hover:border-teal-500 p-3 transition-colors space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            {opp.title}
                          </span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 shrink-0">
                            {opp.metricBadge}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-600 truncate">
                          {opp.target}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
                          <span className="truncate">{opp.whyNow}</span>
                          <ArrowRight className="h-3 w-3 text-teal-600 shrink-0" />
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}

            {(filterMode === "all" || filterMode === "wins") &&
              activeHorizon.topGainingPages.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" /> Positive Momentum ({activeHorizon.days}d)
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 divide-y divide-emerald-100">
                    {activeHorizon.topGainingPages.map((p, pi) => (
                      <div
                        key={pi}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-mono text-[11px] text-slate-800 truncate" title={p.pageUrl}>
                          {p.pageUrl}
                        </span>
                        <span className="text-emerald-700 font-semibold tabular-nums shrink-0">
                          +{p.gainedClicks} ({p.deltaPct >= 0 ? "+" : ""}
                          {p.deltaPct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
          </div>
        )}
      </div>
    </div>
  );
}
