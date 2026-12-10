"use client";

import type { getSeasonalFestiveIntelligence } from "@/lib/semantic/seasonal-festive";
import { formatDeltaPercent, formatNumber } from "@/lib/utils";
import { Calendar, Flame, Sparkles, TrendingDown, TrendingUp } from "lucide-react";

export function SeasonalFestiveView({
  data,
}: {
  data: Awaited<ReturnType<typeof getSeasonalFestiveIntelligence>>;
}) {
  return (
    <div className="space-y-5">
      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">Peak seasonal month</div>
          <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">
            {data.peakMonth ? data.peakMonth.month : "—"}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {data.peakMonth
              ? `Index ${data.peakMonth.seasonalityIndex} (${formatDeltaPercent(data.peakMonth.vsSiteAvgPct)} vs avg)`
              : "Need more history"}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">Lowest seasonal month</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-800 mt-1">
            {data.troughMonth ? data.troughMonth.month : "—"}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {data.troughMonth
              ? `Index ${data.troughMonth.seasonalityIndex} (${formatDeltaPercent(data.troughMonth.vsSiteAvgPct)} vs avg)`
              : "Need more history"}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">Festive surges detected</div>
          <div className="text-2xl font-semibold tabular-nums text-emerald-700 mt-1">
            {data.surgeCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {data.dipCount} holiday dip(s) across {data.observedEvents.length} observed events
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs font-medium text-slate-500">Baseline daily clicks</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatNumber(data.overallAvgDailyClicks)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {data.daysAnalyzed} finalized days ({data.dateRange})
          </div>
        </div>
      </div>

      {/* Upcoming Festive Windows */}
      {data.upcomingEvents.length > 0 && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
            <Flame className="h-4 w-4 text-amber-600" />
            Upcoming Festive & Seasonal Windows (Next 60 Days)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.upcomingEvents.map((u) => (
              <div
                key={u.id}
                className="bg-white border border-amber-200/80 rounded-lg p-3.5 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{u.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold text-[10px]">
                    In {u.daysAway}d · {u.startDate}
                  </span>
                </div>
                <p className="text-slate-600 leading-relaxed">{u.recommendation}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Monthly Seasonality Index */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Calendar className="h-4 w-4 text-teal-600" />
            Month-by-Month Seasonality Index (100 = Site Average)
          </h2>
          <span className="text-xs text-slate-500">
            ≥112 Peak Season · ≤88 Low Season
          </span>
        </div>

        {data.monthlySeasonality.length === 0 ? (
          <p className="text-xs text-slate-500">
            No finalized monthly history yet. Sync up to 16 months of GSC history to unlock full YoY seasonality.
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5 text-xs">
            {data.monthlySeasonality.map((m) => (
              <div
                key={m.month}
                className={`p-3 rounded-lg border ${
                  m.classification === "PEAK_SEASON"
                    ? "bg-teal-50 border-teal-200"
                    : m.classification === "LOW_SEASON"
                      ? "bg-slate-50 border-slate-200"
                      : "bg-white border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 tabular-nums">{m.month}</span>
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                      m.classification === "PEAK_SEASON"
                        ? "bg-teal-100 text-teal-800"
                        : m.classification === "LOW_SEASON"
                          ? "bg-slate-200 text-slate-700"
                          : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    Idx {m.seasonalityIndex}
                  </span>
                </div>
                <div className="text-base font-semibold tabular-nums text-slate-900 mt-1.5">
                  {formatNumber(m.avgDailyClicks)}
                  <span className="text-[10px] font-normal text-slate-500"> /day</span>
                </div>
                <div
                  className={`text-[11px] tabular-nums font-medium mt-0.5 ${
                    m.vsSiteAvgPct >= 0 ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {formatDeltaPercent(m.vsSiteAvgPct)} vs avg
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Observed Festive Windows */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-teal-600" />
            Observed Festive & Seasonal Windows ({data.observedEvents.length})
          </span>
          <span className="text-slate-500">
            Compared vs 14-day pre-event baseline
          </span>
        </div>

        {data.observedEvents.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">
            Stored history ({data.dateRange}) does not yet span a festive calendar window. Run a 16-month GSC backfill to analyze Diwali, Holi, Navratri, Black Friday, and Year-End swings.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.observedEvents.map((ev) => (
              <div key={ev.id} className="p-5 text-xs space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900 flex items-center gap-2">
                      {ev.name}
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium">
                        {ev.region} · {ev.category}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {ev.startDate} to {ev.endDate} ({ev.daysCovered}d covered) · Pre-baseline{" "}
                      {formatNumber(ev.preBaselineAvgClicks)}/d → Festive{" "}
                      {formatNumber(ev.festiveAvgClicks)}/d
                      {ev.postAvgClicks > 0 && ` → Post ${formatNumber(ev.postAvgClicks)}/d`}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full font-semibold tabular-nums ${
                      ev.verdict === "FESTIVE_SURGE"
                        ? "bg-emerald-100 text-emerald-800"
                        : ev.verdict === "FESTIVE_DIP"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {ev.verdict === "FESTIVE_SURGE" ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : ev.verdict === "FESTIVE_DIP" ? (
                      <TrendingDown className="h-3.5 w-3.5" />
                    ) : null}
                    {ev.verdict.replace("_", " ")} ({formatDeltaPercent(ev.liftPct)})
                  </span>
                </div>
                <p className="text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-3.5 py-2">
                  <span className="font-semibold text-slate-800">AI Diagnostic:</span>{" "}
                  {ev.aiInterpretation}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
