"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeftRight, CalendarDays } from "lucide-react";

const PRESETS = [
  { label: "7d", days: 7 },
  { label: "28d", days: 28 },
  { label: "60d", days: 60 },
  { label: "90d", days: 90 },
  { label: "6m", days: 180 },
  { label: "12m", days: 365 },
  { label: "16m", days: 480 },
];

const COMPARE_OPTIONS = [
  { value: "prev", label: "vs Previous period" },
  { value: "dod", label: "Day over Day (DoD)" },
  { value: "wow", label: "Week over Week (WoW)" },
  { value: "mom", label: "Month over Month (MoM)" },
  { value: "custom", label: "Compare 2 timeframes…" },
];

export function DateRangePicker({
  defaultDays = 28,
  compact = false,
}: {
  defaultDays?: number;
  compact?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const currentDays = Number(searchParams.get("days") ?? defaultDays) || defaultDays;
  const currentStart = searchParams.get("start") ?? "";
  const currentEnd = searchParams.get("end") ?? "";
  const currentCompare = searchParams.get("compare") ?? "prev";
  const currentCStart = searchParams.get("cStart") ?? "";
  const currentCEnd = searchParams.get("cEnd") ?? "";

  const [showCustom, setShowCustom] = useState(false);
  const [startDate, setStartDate] = useState(currentStart);
  const [endDate, setEndDate] = useState(currentEnd);
  const [compareStart, setCompareStart] = useState(currentCStart);
  const [compareEnd, setCompareEnd] = useState(currentCEnd);
  const [customCompareMode, setCustomCompareMode] = useState(currentCompare === "custom");

  function pushParams(mutate: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(searchParams.toString());
    mutate(next);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  function selectDays(days: number) {
    pushParams((next) => {
      next.set("days", String(days));
      next.delete("start");
      next.delete("end");
      if (next.get("compare") === "custom") {
        next.set("compare", "prev");
        next.delete("cStart");
        next.delete("cEnd");
      }
    });
    setShowCustom(false);
  }

  function selectCompare(mode: string) {
    if (mode === "custom") {
      setCustomCompareMode(true);
      setShowCustom(true);
      return;
    }
    setCustomCompareMode(false);
    pushParams((next) => {
      if (mode === "prev") {
        next.delete("compare");
      } else {
        next.set("compare", mode);
      }
      next.delete("cStart");
      next.delete("cEnd");
      if (mode === "dod") {
        next.set("days", "1");
        next.delete("start");
        next.delete("end");
      } else if (mode === "wow") {
        next.set("days", "7");
        next.delete("start");
        next.delete("end");
      } else if (mode === "mom") {
        next.set("days", "30");
        next.delete("start");
        next.delete("end");
      }
    });
  }

  function applyCustomRange(e: React.FormEvent) {
    e.preventDefault();
    if (!startDate || !endDate) return;
    pushParams((next) => {
      next.set("start", startDate);
      next.set("end", endDate);
      next.delete("days");
      if (customCompareMode && compareStart && compareEnd) {
        next.set("compare", "custom");
        next.set("cStart", compareStart);
        next.set("cEnd", compareEnd);
      } else {
        next.delete("cStart");
        next.delete("cEnd");
        if (next.get("compare") === "custom") next.delete("compare");
      }
    });
    setShowCustom(false);
  }

  const isCustomActive = Boolean(currentStart && currentEnd);

  return (
    <div className="relative inline-flex flex-wrap items-center gap-1.5">
      {/* Range Presets + Custom */}
      <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] shadow-2xs">
        <span className="px-1.5 text-slate-400 hidden sm:inline-flex items-center">
          <CalendarDays className="h-3.5 w-3.5" />
        </span>
        {PRESETS.map((p) => {
          const active = !isCustomActive && currentDays === p.days && currentCompare !== "dod";
          return (
            <button
              key={p.days}
              type="button"
              onClick={() => selectDays(p.days)}
              className={`px-2 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-teal-600 text-white"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
              }`}
            >
              {p.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setShowCustom((v) => !v)}
          className={`px-2 py-1 rounded-md font-medium transition-colors cursor-pointer ${
            showCustom || isCustomActive
              ? "bg-slate-900 text-white"
              : "text-slate-500 hover:text-slate-900"
          }`}
        >
          {isCustomActive ? `${currentStart.slice(5)} → ${currentEnd.slice(5)}` : "Custom"}
        </button>
      </div>

      {/* Comparison Mode (DoD / WoW / MoM / Timeframe vs Timeframe) */}
      {!compact && (
        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] shadow-2xs">
          <ArrowLeftRight className="h-3 w-3 text-teal-600 shrink-0" />
          <select
            value={currentCompare}
            onChange={(e) => selectCompare(e.target.value)}
            aria-label="Comparison period"
            className="bg-transparent font-medium text-slate-700 focus:outline-none cursor-pointer"
          >
            {COMPARE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Custom Date & Timeframe-to-Timeframe Popover */}
      {showCustom && (
        <form
          onSubmit={applyCustomRange}
          className="absolute right-0 top-full mt-1.5 z-50 bg-white border border-slate-200 rounded-xl p-3.5 shadow-xl space-y-3 w-[320px] text-xs"
        >
          <div className="font-semibold text-slate-900">Custom Date Range</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[10px] text-slate-500 font-medium">Period A — From</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs"
                required
              />
            </label>
            <label className="block">
              <span className="text-[10px] text-slate-500 font-medium">Period A — To</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs"
                required
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={customCompareMode}
              onChange={(e) => setCustomCompareMode(e.target.checked)}
              className="rounded border-slate-300 text-teal-600"
            />
            Compare against a specific second timeframe
          </label>

          {customCompareMode && (
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
              <label className="block">
                <span className="text-[10px] text-slate-500 font-medium">Period B — From</span>
                <input
                  type="date"
                  value={compareStart}
                  onChange={(e) => setCompareStart(e.target.value)}
                  className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs"
                  required
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-slate-500 font-medium">Period B — To</span>
                <input
                  type="date"
                  value={compareEnd}
                  onChange={(e) => setCompareEnd(e.target.value)}
                  className="mt-0.5 w-full rounded border border-slate-200 px-2 py-1 text-xs"
                  required
                />
              </label>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowCustom(false)}
              className="px-2.5 py-1.5 rounded border border-slate-200 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1.5 rounded bg-teal-600 text-white font-semibold hover:bg-teal-700 cursor-pointer"
            >
              Apply Range
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
