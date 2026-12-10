"use client";

import { useState } from "react";
import { Check, Download, Loader2, Table2, X } from "lucide-react";

export type CardDataset =
  | "queries"
  | "pages"
  | "buckets"
  | "striking_distance"
  | "low_ctr"
  | "cannibalization"
  | "content_decay"
  | "google_updates"
  | "cwv"
  | "trending_pages"
  | "flat_traffic"
  | "heatmap"
  | "pages_by_month"
  | "not_found_pages"
  | "seo_tests"
  | "seasonal_festive"
  | "tracked_group"
  | "ga4_channels"
  | "alerts";

const ROW_PRESETS = [
  { label: "All rows (No cap)", value: "all" },
  { label: "Top 100", value: "100" },
  { label: "Top 500", value: "500" },
  { label: "Top 1,000", value: "1000" },
  { label: "Top 5,000", value: "5000" },
  { label: "Top 25,000", value: "25000" },
] as const;

export function CardExportButtons({
  siteId,
  dataset,
  days = 28,
  extraQuery = "",
}: {
  siteId: string;
  dataset: CardDataset;
  days?: number;
  extraQuery?: string;
}) {
  const [sheetsState, setSheetsState] = useState<
    "idle" | "creating" | "opened" | "copied" | "needs_auth"
  >("idle");
  const [pickerMode, setPickerMode] = useState<"csv" | "sheets" | null>(null);
  const [selectedLimit, setSelectedLimit] = useState<string>("all");
  const [customLimit, setCustomLimit] = useState<string>("");

  const extra = extraQuery ? `&${extraQuery}` : "";

  function resolveLimit(): number | "all" {
    if (customLimit.trim()) {
      const n = Math.floor(Number(customLimit));
      if (Number.isFinite(n) && n > 0) return n;
    }
    if (selectedLimit === "all") return "all";
    return Math.max(1, Math.floor(Number(selectedLimit) || 1000));
  }

  function triggerCsv() {
    const lim = resolveLimit();
    setPickerMode(null);
    const url = `/api/export?siteId=${encodeURIComponent(
      siteId
    )}&type=${dataset}&days=${days}&limit=${encodeURIComponent(String(lim))}${extra}`;
    window.location.href = url;
  }

  async function triggerGoogleSheets() {
    const lim = resolveLimit();
    setPickerMode(null);
    setSheetsState("creating");
    const popup = window.open("about:blank", "_blank");
    try {
      const res = await fetch("/api/export/google-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteId, type: dataset, days, extraQuery, limit: lim }),
      });
      const json = (await res.json()) as {
        fallback?: boolean;
        needsReconnect?: boolean;
        spreadsheetUrl?: string;
        tsv?: string;
      };

      if (res.ok && json.spreadsheetUrl && !json.fallback) {
        if (popup) popup.location.href = json.spreadsheetUrl;
        else window.open(json.spreadsheetUrl, "_blank", "noopener,noreferrer");
        setSheetsState("opened");
        setTimeout(() => setSheetsState("idle"), 3500);
        return;
      }

      if (json.needsReconnect) {
        if (popup) popup.close();
        setSheetsState("needs_auth");
        return;
      }

      if (json.tsv) {
        await navigator.clipboard.writeText(json.tsv).catch(() => {});
      }
      if (popup) popup.location.href = "https://sheets.new";
      else window.open("https://sheets.new", "_blank", "noopener,noreferrer");
      setSheetsState("copied");
      setTimeout(() => setSheetsState("idle"), 4500);
    } catch {
      if (popup) popup.location.href = "https://sheets.new";
      setSheetsState("idle");
    }
  }

  return (
    <div className="inline-flex items-center gap-1 relative">
      <button
        type="button"
        onClick={() => setPickerMode((m) => (m === "csv" ? null : "csv"))}
        title="Choose row count and download CSV (no cap)"
        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white text-[11px] font-medium text-slate-600 hover:border-teal-500 hover:text-teal-700 transition-colors cursor-pointer"
      >
        <Download className="h-3 w-3" /> CSV
      </button>

      {sheetsState === "needs_auth" ? (
        <a
          href="/api/auth/google?mode=connect"
          title="Grant Google Sheets permission once so every click opens a pre-populated Sheet"
          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-300 bg-amber-50 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 transition-colors"
        >
          <Table2 className="h-3 w-3 text-amber-700" /> Authorize Sheets (1-click)
        </a>
      ) : (
        <button
          type="button"
          disabled={sheetsState === "creating"}
          onClick={() => setPickerMode((m) => (m === "sheets" ? null : "sheets"))}
          title="Choose row count and open in a new Google Sheet (no cap)"
          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-200 bg-emerald-50 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer disabled:opacity-60"
        >
          {sheetsState === "creating" ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-emerald-600" /> Creating…
            </>
          ) : sheetsState === "opened" ? (
            <>
              <Check className="h-3 w-3 text-emerald-600" /> Sheet Populated
            </>
          ) : sheetsState === "copied" ? (
            <>
              <Check className="h-3 w-3 text-emerald-600" /> Copied · Ctrl+V
            </>
          ) : (
            <>
              <Table2 className="h-3 w-3 text-emerald-600" /> Google Sheets
            </>
          )}
        </button>
      )}

      {pickerMode && (
        <div className="absolute right-0 top-full mt-1.5 z-50 w-64 bg-white border border-slate-200 rounded-xl shadow-xl p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-900">
              How many rows to export?
            </span>
            <button
              type="button"
              onClick={() => setPickerMode(null)}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1">
            {ROW_PRESETS.map((p) => (
              <button
                key={p.value}
                type="button"
                onClick={() => {
                  setSelectedLimit(p.value);
                  setCustomLimit("");
                }}
                className={`px-2 py-1 rounded-md border text-[11px] font-medium text-left cursor-pointer ${
                  selectedLimit === p.value && !customLimit
                    ? "bg-teal-600 text-white border-teal-600"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:border-teal-400"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-medium text-slate-500">
              Or enter custom row count (no cap):
            </label>
            <input
              type="number"
              min={1}
              value={customLimit}
              onChange={(e) => setCustomLimit(e.target.value)}
              placeholder="e.g. 15000"
              className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs focus:border-teal-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={pickerMode === "csv" ? triggerCsv : triggerGoogleSheets}
            className={`w-full py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer ${
              pickerMode === "csv"
                ? "bg-teal-600 hover:bg-teal-700"
                : "bg-emerald-600 hover:bg-emerald-700"
            }`}
          >
            {pickerMode === "csv" ? "Download CSV" : "Open in Google Sheets"}
          </button>
        </div>
      )}
    </div>
  );
}
