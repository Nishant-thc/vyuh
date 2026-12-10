"use client";

import { useMemo, useState } from "react";
import { TrendChart } from "@/components/TrendChart";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { formatNumber, formatPercent } from "@/lib/utils";

export interface ExplorerItem {
  id: string;
  primary: string;
  secondaryA: string;
  secondaryB: string;
  sessions: number;
  users: number;
  keyEvents: number;
  revenue: number;
  engagementRate: number;
  avgSessionSec: number;
}

export const GA4_DIMENSION_OPTIONS = [
  { key: "sessionDefaultChannelGroup", label: "Session primary channel group" },
  { key: "sessionSourceMedium", label: "Session source / medium" },
  { key: "landingPage", label: "Landing page" },
  { key: "pageTitle", label: "Page title" },
  { key: "country", label: "Country" },
  { key: "city", label: "City" },
  { key: "deviceCategory", label: "Device category" },
] as const;

interface ActiveFilter {
  id: string;
  field: "primary" | "secondaryA";
  op: "contains" | "not_contains" | "exact" | "regex";
  value: string;
}

export function Ga4ExplorerDetail({
  siteId,
  days,
  title,
  initialPrimaryDim,
  items: initialItems,
  dailySeries,
}: {
  siteId: string;
  days: number;
  title: string;
  initialPrimaryDim: string;
  items: ExplorerItem[];
  dailySeries: Array<{
    date: string;
    clicks: number;
    impressions: number;
    weightedPosition: number;
    isProvisional: boolean;
    previousClicks: number | null;
  }>;
}) {
  const [primaryDim, setPrimaryDim] = useState<string>(initialPrimaryDim);
  const [secondaryDim, setSecondaryDim] = useState<string | null>(null);
  const [liveItems, setLiveItems] = useState<ExplorerItem[]>(initialItems);
  const [loadingLive, setLoadingLive] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [granularity, setGranularity] = useState<"day" | "week">("day");
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<keyof ExplorerItem>("sessions");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);

  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const [showFilterBuilder, setShowFilterBuilder] = useState(false);
  const [newField, setNewField] = useState<"primary" | "secondaryA">("primary");
  const [newOp, setNewOp] = useState<ActiveFilter["op"]>("contains");
  const [newVal, setNewVal] = useState("");
  const [showSecPicker, setShowSecPicker] = useState(false);

  const [checkedIds, setCheckedIds] = useState<string[]>(() =>
    initialItems.slice(0, 5).map((i) => i.id)
  );
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetMsg, setSheetMsg] = useState<string | null>(null);
  const [sheetNeedsAuth, setSheetNeedsAuth] = useState(false);

  function buildExportMatrix(): string[][] {
    const header = [
      primaryLabel,
      ...(secondaryLabel ? [secondaryLabel] : []),
      "Sessions",
      "Active users",
      "Average engagement time (sec)",
      "Key events",
      "Total revenue",
      "Engagement rate",
    ];
    const body = filteredRows.map((r) => [
      r.primary,
      ...(secondaryLabel ? [r.secondaryA || "(not set)"] : []),
      String(r.sessions),
      String(r.users),
      String(r.avgSessionSec),
      String(r.keyEvents),
      String(Math.round(r.revenue)),
      `${(r.engagementRate * 100).toFixed(1)}%`,
    ]);
    return [header, ...body];
  }

  function exportCurrentCsv() {
    const matrix = buildExportMatrix();
    const csv = matrix
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `oplus-ga4-${primaryDim}${secondaryDim ? `-x-${secondaryDim}` : ""}-${days}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function openCurrentInGoogleSheets() {
    setSheetBusy(true);
    setSheetMsg(null);
    setSheetNeedsAuth(false);
    try {
      const matrix = buildExportMatrix();
      const customTitle = `O+ GA4 — ${primaryLabel}${secondaryLabel ? ` × ${secondaryLabel}` : ""} (${days}d)`;
      const res = await fetch("/api/export/google-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId,
          type: "ga4_explorer",
          days,
          customTitle,
          customRows: matrix,
        }),
      });
      const json = (await res.json()) as {
        fallback?: boolean;
        needsReconnect?: boolean;
        spreadsheetUrl?: string;
        tsv?: string;
        reason?: string;
      };
      if (!json.fallback && json.spreadsheetUrl) {
        window.open(json.spreadsheetUrl, "_blank", "noopener,noreferrer");
        setSheetMsg(`Opened Google Sheet (${matrix.length - 1} rows populated)`);
        setTimeout(() => setSheetMsg(null), 4000);
      } else {
        if (json.tsv && navigator.clipboard) {
          await navigator.clipboard.writeText(json.tsv).catch(() => {});
        }
        if (json.needsReconnect) {
          setSheetNeedsAuth(true);
          setSheetMsg("Click 'Authorize Sheets' once for 1-click auto-fill.");
        } else {
          window.open("https://sheets.new", "_blank", "noopener,noreferrer");
          setSheetMsg(json.reason ?? "Copied rows — press Ctrl+V in Google Sheets");
          setTimeout(() => setSheetMsg(null), 5000);
        }
      }
    } finally {
      setSheetBusy(false);
    }
  }

  // Live GA4 Data API cross-tabulation whenever Primary or Secondary Dimension changes!
  async function loadLiveDimensions(nextPrimary: string, nextSecondary: string | null) {
    setPrimaryDim(nextPrimary);
    setSecondaryDim(nextSecondary);
    setShowSecPicker(false);
    setLoadingLive(true);
    setLiveError(null);
    try {
      const res = await fetch("/api/ga4/explore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId,
          primaryDimension: nextPrimary,
          secondaryDimension: nextSecondary,
          days,
        }),
      });
      const json = (await res.json()) as {
        live?: boolean;
        rows?: ExplorerItem[];
        error?: string;
        reason?: string;
      };
      if (!res.ok) {
        setLiveError(json.error ?? "Could not query live GA4 dimensions.");
      } else if (json.live && Array.isArray(json.rows)) {
        setLiveItems(json.rows);
        setCheckedIds(json.rows.slice(0, 5).map((r) => r.id));
        setPage(1);
      } else if (json.reason) {
        setLiveError(json.reason);
      }
    } catch {
      setLiveError("Network error while fetching live GA4 cross-dimension breakdown.");
    } finally {
      setLoadingLive(false);
    }
  }

  function toggleRowCheck(id: string) {
    setCheckedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 5) return prev;
      return [...prev, id];
    });
  }

  function addFilter(e: React.FormEvent) {
    e.preventDefault();
    if (!newVal.trim()) return;
    setFilters((prev) => [
      ...prev,
      { id: `${Date.now()}`, field: newField, op: newOp, value: newVal.trim() },
    ]);
    setNewVal("");
    setShowFilterBuilder(false);
    setPage(1);
  }

  function handleSort(key: keyof ExplorerItem) {
    if (sortKey === key) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setSortKey(key);
      setSortDir("desc");
    }
    setPage(1);
  }

  const primaryLabel =
    GA4_DIMENSION_OPTIONS.find((d) => d.key === primaryDim)?.label ?? primaryDim;
  const secondaryLabel = secondaryDim
    ? GA4_DIMENSION_OPTIONS.find((d) => d.key === secondaryDim)?.label ?? secondaryDim
    : null;

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return liveItems
      .filter((row) => {
        for (const f of filters) {
          const txt = String(row[f.field] ?? "");
          try {
            if (f.op === "contains" && !txt.toLowerCase().includes(f.value.toLowerCase()))
              return false;
            if (f.op === "not_contains" && txt.toLowerCase().includes(f.value.toLowerCase()))
              return false;
            if (f.op === "exact" && txt.toLowerCase() !== f.value.toLowerCase()) return false;
            if (f.op === "regex" && !new RegExp(f.value, "i").test(txt)) return false;
          } catch {
            // ignore invalid regex
          }
        }
        if (!q) return true;
        return (
          row.primary.toLowerCase().includes(q) ||
          row.secondaryA.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const va = a[sortKey];
        const vb = b[sortKey];
        if (typeof va === "number" && typeof vb === "number") {
          return sortDir === "desc" ? vb - va : va - vb;
        }
        return sortDir === "desc"
          ? String(vb).localeCompare(String(va))
          : String(va).localeCompare(String(vb));
      });
  }, [liveItems, filters, search, sortKey, sortDir]);

  const chartSeries = useMemo(() => {
    if (granularity === "day") return dailySeries;
    const weeks: typeof dailySeries = [];
    for (let i = 0; i < dailySeries.length; i += 7) {
      const slice = dailySeries.slice(i, i + 7);
      if (slice.length === 0) continue;
      weeks.push({
        date: slice[0].date,
        clicks: slice.reduce((s, x) => s + x.clicks, 0),
        impressions: slice.reduce((s, x) => s + x.impressions, 0),
        weightedPosition: 0,
        isProvisional: false,
        previousClicks: slice.reduce((s, x) => s + (x.previousClicks ?? 0), 0),
      });
    }
    return weeks;
  }, [dailySeries, granularity]);

  const totalSessions = Math.max(1, filteredRows.reduce((s, r) => s + r.sessions, 0));
  const totalUsers = Math.max(1, filteredRows.reduce((s, r) => s + r.users, 0));
  const totalEvents = filteredRows.reduce((s, r) => s + r.keyEvents, 0);
  const totalRev = filteredRows.reduce((s, r) => s + r.revenue, 0);
  const avgEventRate = totalEvents / totalSessions;

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="space-y-4">
      {/* Filter Chips + [+ Add filter] */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-900 font-semibold text-[11px]">
          <span className="h-2 w-2 rounded-full bg-teal-600" /> All Users
        </span>

        {filters.map((f) => (
          <span
            key={f.id}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] font-medium"
          >
            {f.field === "primary" ? primaryLabel : secondaryLabel ?? "Secondary"}{" "}
            <span className="text-indigo-500">{f.op.replace("_", " ")}</span> &ldquo;{f.value}&rdquo;
            <button
              type="button"
              onClick={() => setFilters((prev) => prev.filter((x) => x.id !== f.id))}
              className="hover:text-rose-600 cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}

        <button
          type="button"
          onClick={() => setShowFilterBuilder((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-dashed border-slate-300 text-slate-600 hover:border-teal-500 hover:text-teal-700 text-[11px] font-medium cursor-pointer"
        >
          <Plus className="h-3 w-3" /> Add filter
        </button>

        {loadingLive && (
          <span className="inline-flex items-center gap-1.5 text-teal-700 font-medium">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Querying live GA4 API…
          </span>
        )}
      </div>

      {liveError && (
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
          {liveError}
        </div>
      )}

      {showFilterBuilder && (
        <form
          onSubmit={addFilter}
          className="bg-white border border-teal-200 rounded-xl p-3.5 shadow-2xs flex flex-wrap items-center gap-2 text-xs"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-teal-600" />
          <select
            value={newField}
            onChange={(e) => setNewField(e.target.value as "primary" | "secondaryA")}
            className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
          >
            <option value="primary">{primaryLabel}</option>
            {secondaryLabel && <option value="secondaryA">{secondaryLabel}</option>}
          </select>
          <select
            value={newOp}
            onChange={(e) => setNewOp(e.target.value as ActiveFilter["op"])}
            className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
          >
            <option value="contains">contains</option>
            <option value="not_contains">does not contain</option>
            <option value="exact">exactly matches</option>
            <option value="regex">matches regex</option>
          </select>
          <input
            type="text"
            value={newVal}
            onChange={(e) => setNewVal(e.target.value)}
            placeholder="Value or regex..."
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs w-48 focus:border-teal-500 focus:outline-none"
          />
          <button
            type="submit"
            className="px-3 py-1 rounded-lg bg-teal-600 text-white font-semibold hover:bg-teal-700 cursor-pointer"
          >
            Apply filter
          </button>
        </form>
      )}

      {/* Trend Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold text-slate-900">
            {title} over time
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
            {(["day", "week"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`px-2.5 py-0.5 rounded font-medium capitalize cursor-pointer ${
                  granularity === g ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
        <TrendChart data={chartSeries} />
      </div>

      {/* GA4 Table with Live Primary Dimension Dropdown + Live "+" Secondary Dimension */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search rows..."
              className="pl-8 pr-3 py-1 rounded-lg border border-slate-200 bg-white text-xs w-56 focus:border-teal-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 text-slate-600 tabular-nums">
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={exportCurrentCsv}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:border-teal-400 hover:text-teal-700 cursor-pointer"
              >
                <Download className="h-3 w-3" /> CSV
              </button>
              <button
                type="button"
                onClick={openCurrentInGoogleSheets}
                disabled={sheetBusy}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
              >
                {sheetBusy ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <FileSpreadsheet className="h-3 w-3" />
                )}
                Google Sheet
              </button>
              {sheetNeedsAuth && (
                <a
                  href="/api/auth/google?mode=connect"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-50 border border-amber-300 text-amber-900 font-semibold text-[11px] hover:bg-amber-100"
                >
                  Authorize Sheets (1-click)
                </a>
              )}
              {sheetMsg && !sheetNeedsAuth && (
                <span className="text-[11px] text-emerald-700 font-medium">{sheetMsg}</span>
              )}
            </div>
            <label className="inline-flex items-center gap-1.5">
              <span>Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs"
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <span>
              {filteredRows.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, filteredRows.length)} of {filteredRows.length}
            </span>
            <div className="inline-flex gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2 py-0.5 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
              >
                ‹
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2 py-0.5 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
              >
                ›
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/40 text-slate-600">
                <th className="py-2.5 px-3 w-8" />
                <th className="py-2.5 px-2 w-8 text-slate-400">#</th>
                <th className="py-2.5 px-3">
                  <div className="inline-flex items-center gap-1.5 relative">
                    {/* Live Primary Dimension Dropdown */}
                    <select
                      value={primaryDim}
                      onChange={(e) => loadLiveDimensions(e.target.value, secondaryDim)}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      {GA4_DIMENSION_OPTIONS.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    {/* Live "+" Secondary Dimension Button */}
                    <button
                      type="button"
                      onClick={() => setShowSecPicker((v) => !v)}
                      title="Add live GA4 secondary dimension"
                      className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-teal-50 border border-teal-300 text-teal-700 hover:bg-teal-100 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>

                    {showSecPicker && (
                      <div className="absolute left-0 top-full mt-1 z-40 w-56 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 space-y-0.5 text-xs font-normal">
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase text-slate-400">
                          Add Live GA4 Secondary Dimension
                        </div>
                        {GA4_DIMENSION_OPTIONS.filter((o) => o.key !== primaryDim).map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() =>
                              loadLiveDimensions(
                                primaryDim,
                                secondaryDim === opt.key ? null : opt.key
                              )
                            }
                            className="w-full px-2 py-1.5 rounded-lg hover:bg-slate-50 flex items-center justify-between text-left cursor-pointer"
                          >
                            <span>{opt.label}</span>
                            {secondaryDim === opt.key && (
                              <Check className="h-3.5 w-3.5 text-teal-600" />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </th>

                {secondaryLabel && (
                  <th className="py-2.5 px-3 font-semibold text-teal-800 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      {secondaryLabel}
                      <button
                        type="button"
                        onClick={() => loadLiveDimensions(primaryDim, null)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  </th>
                )}

                {(
                  [
                    { key: "sessions", label: "Sessions" },
                    { key: "users", label: "Active users" },
                    { key: "avgSessionSec", label: "Average engagement time" },
                    { key: "keyEvents", label: "Key events" },
                    { key: "revenue", label: "Total revenue" },
                    { key: "engagementRate", label: "Engagement rate" },
                  ] as Array<{ key: keyof ExplorerItem; label: string }>
                ).map((col) => (
                  <th
                    key={col.key}
                    onClick={() => handleSort(col.key)}
                    className="py-2.5 px-3 text-right cursor-pointer select-none hover:text-slate-900 whitespace-nowrap"
                  >
                    <span className="inline-flex items-center gap-1">
                      {sortKey === col.key &&
                        (sortDir === "desc" ? (
                          <ArrowDown className="h-3 w-3 text-teal-600" />
                        ) : (
                          <ArrowUp className="h-3 w-3 text-teal-600" />
                        ))}
                      {col.label}
                    </span>
                  </th>
                ))}
              </tr>

              {/* Pinned Total Row */}
              <tr className="border-b border-slate-200 bg-slate-50/80 font-semibold text-slate-900">
                <td className="py-2.5 px-3" />
                <td className="py-2.5 px-2" />
                <td className="py-2.5 px-3">Total</td>
                {secondaryLabel && <td className="py-2.5 px-3 text-slate-400">—</td>}
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatNumber(totalSessions)}
                  <div className="text-[10px] font-normal text-slate-400">100% of total</div>
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatNumber(totalUsers)}
                  <div className="text-[10px] font-normal text-slate-400">100% of total</div>
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {filteredRows[0]?.avgSessionSec ?? 0}s
                  <div className="text-[10px] font-normal text-slate-400">Avg</div>
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatNumber(totalEvents)}
                  <div className="text-[10px] font-normal text-slate-400">
                    {formatPercent(avgEventRate, 1)} rate
                  </div>
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  ${formatNumber(Math.round(totalRev))}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatPercent(filteredRows[0]?.engagementRate ?? 0, 1)}
                </td>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {pageRows.map((row, idx) => {
                const checked = checkedIds.includes(row.id);
                const disabledCheck = !checked && checkedIds.length >= 5;
                return (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabledCheck}
                        onChange={() => toggleRowCheck(row.id)}
                        className="rounded border-slate-300 text-teal-600 disabled:opacity-30 cursor-pointer"
                      />
                    </td>
                    <td className="py-2 px-2 text-slate-400 tabular-nums">
                      {(safePage - 1) * pageSize + idx + 1}
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-900 max-w-[260px] truncate" title={row.primary}>
                      {row.primary}
                    </td>
                    {secondaryLabel && (
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-700 max-w-[240px] truncate" title={row.secondaryA}>
                        {row.secondaryA || "(not set)"}
                      </td>
                    )}
                    <td className="py-2 px-3 text-right tabular-nums">
                      <span className="font-semibold text-slate-900">{formatNumber(row.sessions)}</span>{" "}
                      <span className="text-[10px] text-slate-400">
                        ({((row.sessions / totalSessions) * 100).toFixed(1)}%)
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      {formatNumber(row.users)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-slate-600">
                      {row.avgSessionSec}s
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold text-emerald-700">
                      {formatNumber(row.keyEvents)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      ${formatNumber(Math.round(row.revenue))}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      {formatPercent(row.engagementRate, 1)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
