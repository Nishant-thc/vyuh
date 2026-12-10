"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Columns3,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  Search,
  X,
} from "lucide-react";

export interface ExplorerColumn {
  key: string;
  label: string;
  align?: "left" | "right";
  format?: "text" | "mono" | "number" | "percent" | "delta" | "position" | "currency";
  defaultVisible?: boolean;
  /** Secondary dimension columns that users can add via "+ Add Column" (GA4 style) */
  secondary?: boolean;
}

export interface ExplorerFilterPill {
  id: string;
  label: string;
  field: string;
  op: "gt" | "lt" | "eq" | "truthy";
  value?: string | number | boolean;
}

export type ExplorerRow = Record<string, string | number | boolean | null | undefined>;

function formatCell(val: unknown, format?: ExplorerColumn["format"]): string {
  if (val === null || val === undefined || val === "") return "—";
  if (format === "number") return Number(val).toLocaleString("en-US");
  if (format === "currency") return `$${Math.round(Number(val)).toLocaleString("en-US")}`;
  if (format === "percent") return `${(Number(val) * 100).toFixed(1)}%`;
  if (format === "delta") {
    const n = Number(val);
    return `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
  }
  if (format === "position") {
    const n = Number(val);
    return n > 0 ? n.toFixed(1) : "—";
  }
  return String(val);
}

export function DataExplorerTable({
  title,
  columns,
  rows,
  filterPills = [],
  defaultSortKey,
  defaultSortDir = "desc",
  searchPlaceholder = "Search rows...",
  exportFilename = "oplus-explorer.csv",
  siteId,
  days = 28,
}: {
  title: string;
  columns: ExplorerColumn[];
  rows: ExplorerRow[];
  filterPills?: ExplorerFilterPill[];
  defaultSortKey?: string;
  defaultSortDir?: "asc" | "desc";
  searchPlaceholder?: string;
  exportFilename?: string;
  siteId?: string;
  days?: number;
}) {
  const [search, setSearch] = useState("");
  const [activePill, setActivePill] = useState<string>("ALL");
  const [sortKey, setSortKey] = useState<string>(defaultSortKey ?? columns[0]?.key ?? "");
  const [sortDir, setSortDir] = useState<"asc" | "desc">(defaultSortDir);
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const [colMenuOpen, setColMenuOpen] = useState(false);

  const [exportPicker, setExportPicker] = useState<"csv" | "sheets" | null>(null);
  const [exportLimit, setExportLimit] = useState<string>("all");
  const [customExportLimit, setCustomExportLimit] = useState<string>("");
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetMsg, setSheetMsg] = useState<string | null>(null);
  const [sheetNeedsAuth, setSheetNeedsAuth] = useState(false);

  const [visibleCols, setVisibleCols] = useState<string[]>(() =>
    columns.filter((c) => c.defaultVisible !== false && !c.secondary).map((c) => c.key)
  );

  function toggleColumn(key: string) {
    setVisibleCols((prev) =>
      prev.includes(key)
        ? prev.length > 1
          ? prev.filter((k) => k !== key)
          : prev
        : [...prev, key]
    );
  }

  function handleSort(key: string) {
    if (sortKey === key) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
    setPage(1);
  }

  const activeColumns = columns.filter((c) => visibleCols.includes(c.key));
  const secondaryCount = columns.filter((c) => c.secondary && visibleCols.includes(c.key)).length;

  const processedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const pill = filterPills.find((p) => p.id === activePill);

    const filtered = rows.filter((r) => {
      if (pill) {
        const v = r[pill.field];
        if (pill.op === "gt" && !(Number(v) > Number(pill.value ?? 0))) return false;
        if (pill.op === "lt" && !(Number(v) < Number(pill.value ?? 0))) return false;
        if (pill.op === "eq" && String(v) !== String(pill.value)) return false;
        if (pill.op === "truthy" && !v) return false;
      }
      if (!q) return true;
      return activeColumns.some((c) =>
        String(r[c.key] ?? "")
          .toLowerCase()
          .includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      const va = a[sortKey];
      const vb = b[sortKey];
      if (typeof va === "number" && typeof vb === "number") {
        return sortDir === "desc" ? vb - va : va - vb;
      }
      return sortDir === "desc"
        ? String(vb ?? "").localeCompare(String(va ?? ""))
        : String(va ?? "").localeCompare(String(vb ?? ""));
    });
  }, [rows, search, activePill, filterPills, activeColumns, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(processedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = processedRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  function resolveExportRows(): ExplorerRow[] {
    if (customExportLimit.trim()) {
      const n = Math.floor(Number(customExportLimit));
      if (Number.isFinite(n) && n > 0) return processedRows.slice(0, n);
    }
    if (exportLimit === "all") return processedRows;
    const n = Math.floor(Number(exportLimit));
    return Number.isFinite(n) && n > 0 ? processedRows.slice(0, n) : processedRows;
  }

  function downloadFilteredCsv() {
    const chosen = resolveExportRows();
    setExportPicker(null);
    const header = activeColumns.map((c) => `"${c.label.replace(/"/g, '""')}"`).join(",");
    const body = chosen
      .map((r) =>
        activeColumns
          .map((c) => `"${String(r[c.key] ?? "").replace(/"/g, '""')}"`)
          .join(",")
      )
      .join("\n");
    const blob = new Blob([`${header}\n${body}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = exportFilename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function openFilteredGoogleSheet() {
    const chosen = resolveExportRows();
    setExportPicker(null);
    const matrix: string[][] = [
      activeColumns.map((c) => c.label),
      ...chosen.map((r) => activeColumns.map((c) => String(r[c.key] ?? ""))),
    ];

    if (!siteId) {
      const tsv = matrix.map((r) => r.join("\t")).join("\n");
      if (navigator.clipboard) await navigator.clipboard.writeText(tsv).catch(() => {});
      window.open("https://sheets.new", "_blank", "noopener,noreferrer");
      setSheetMsg(`Copied ${chosen.length} rows — Ctrl+V in Google Sheets`);
      setTimeout(() => setSheetMsg(null), 4000);
      return;
    }

    setSheetBusy(true);
    setSheetMsg(null);
    setSheetNeedsAuth(false);
    const popup = window.open("about:blank", "_blank");
    try {
      const res = await fetch("/api/export/google-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId,
          type: title.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
          days,
          limit: "all",
          customTitle: `O+ ${title} (${chosen.length} rows · ${days}d)`,
          customRows: matrix,
        }),
      });
      const json = (await res.json()) as {
        fallback?: boolean;
        needsReconnect?: boolean;
        spreadsheetUrl?: string;
        tsv?: string;
      };
      if (res.ok && !json.fallback && json.spreadsheetUrl) {
        if (popup) popup.location.href = json.spreadsheetUrl;
        else window.open(json.spreadsheetUrl, "_blank", "noopener,noreferrer");
        setSheetMsg(`Populated ${chosen.length} rows in Google Sheets`);
        setTimeout(() => setSheetMsg(null), 4000);
      } else if (json.needsReconnect) {
        if (popup) popup.close();
        setSheetNeedsAuth(true);
      } else {
        if (json.tsv && navigator.clipboard) {
          await navigator.clipboard.writeText(json.tsv).catch(() => {});
        }
        if (popup) popup.location.href = "https://sheets.new";
        else window.open("https://sheets.new", "_blank", "noopener,noreferrer");
        setSheetMsg(`Copied ${chosen.length} rows — Ctrl+V in Sheets`);
        setTimeout(() => setSheetMsg(null), 4500);
      }
    } finally {
      setSheetBusy(false);
    }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
      {/* Toolbar: Search + Filter Pills + GA4-style "+ Add Column" + Sort + Export */}
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-900">
            {title} ({processedRows.length})
          </span>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={searchPlaceholder}
              className="pl-8 pr-3 py-1 rounded-lg border border-slate-200 bg-white text-xs w-48 focus:border-teal-500 focus:outline-none"
            />
          </div>

          {filterPills.length > 0 && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setActivePill("ALL");
                  setPage(1);
                }}
                className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                  activePill === "ALL" ? "bg-teal-600 text-white" : "text-slate-600"
                }`}
              >
                All
              </button>
              {filterPills.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setActivePill(p.id);
                    setPage(1);
                  }}
                  className={`px-2 py-0.5 rounded font-medium cursor-pointer ${
                    activePill === p.id ? "bg-teal-600 text-white" : "text-slate-600"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 relative">
          {/* GA4-Style + Add Column / Secondary Dimension Picker */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setColMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-teal-300 bg-teal-50 text-teal-800 text-[11px] font-semibold hover:bg-teal-100 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <Columns3 className="h-3 w-3" />
              Columns{secondaryCount > 0 ? ` (+${secondaryCount})` : ""}
            </button>

            {colMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 z-40 w-60 bg-white border border-slate-200 rounded-xl shadow-xl p-2 space-y-1 text-xs">
                <div className="px-2 py-1 text-[10px] font-semibold uppercase text-slate-400">
                  Add / Toggle Columns &amp; Secondary Dimensions
                </div>
                {columns.map((c) => {
                  const active = visibleCols.includes(c.key);
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => toggleColumn(c.key)}
                      className="w-full px-2 py-1.5 rounded-lg hover:bg-slate-50 flex items-center justify-between text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-2 text-slate-800">
                        <span
                          className={`h-3.5 w-3.5 rounded flex items-center justify-center border ${
                            active
                              ? "bg-teal-600 border-teal-600 text-white"
                              : "border-slate-300 bg-white"
                          }`}
                        >
                          {active && <Check className="h-2.5 w-2.5" />}
                        </span>
                        {c.label}
                      </span>
                      {c.secondary && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium">
                          +Dim
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setExportPicker((m) => (m === "csv" ? null : "csv"))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-600 hover:border-teal-500 hover:text-teal-700 cursor-pointer"
          >
            <Download className="h-3 w-3" /> CSV
          </button>

          {sheetNeedsAuth ? (
            <a
              href="/api/auth/google?mode=connect"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
            >
              <FileSpreadsheet className="h-3 w-3 text-amber-700" /> Authorize Sheets (1-click)
            </a>
          ) : (
            <button
              type="button"
              disabled={sheetBusy}
              onClick={() => setExportPicker((m) => (m === "sheets" ? null : "sheets"))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
            >
              {sheetBusy ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3 w-3" />
              )}
              Google Sheets
            </button>
          )}

          {sheetMsg && <span className="text-[11px] text-emerald-700 font-medium">{sheetMsg}</span>}

          {exportPicker && (
            <div className="absolute right-0 top-full mt-1.5 z-50 w-64 bg-white border border-slate-200 rounded-xl shadow-xl p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">
                  How many rows to export?
                </span>
                <button
                  type="button"
                  onClick={() => setExportPicker(null)}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="text-[11px] text-slate-500">
                {processedRows.length.toLocaleString("en-US")} matching rows available (no cap).
              </div>
              <div className="grid grid-cols-2 gap-1">
                {[
                  { label: `All (${processedRows.length})`, value: "all" },
                  { label: "Top 100", value: "100" },
                  { label: "Top 500", value: "500" },
                  { label: "Top 1,000", value: "1000" },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setExportLimit(opt.value);
                      setCustomExportLimit("");
                    }}
                    className={`px-2 py-1 rounded-md border text-[11px] font-medium text-left cursor-pointer ${
                      exportLimit === opt.value && !customExportLimit
                        ? "bg-teal-600 text-white border-teal-600"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:border-teal-400"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-slate-500">
                  Or custom row count (no cap):
                </label>
                <input
                  type="number"
                  min={1}
                  value={customExportLimit}
                  onChange={(e) => setCustomExportLimit(e.target.value)}
                  placeholder={`Up to ${processedRows.length} or any number`}
                  className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs focus:border-teal-500 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={exportPicker === "csv" ? downloadFilteredCsv : openFilteredGoogleSheet}
                className={`w-full py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer ${
                  exportPicker === "csv"
                    ? "bg-teal-600 hover:bg-teal-700"
                    : "bg-emerald-600 hover:bg-emerald-700"
                }`}
              >
                {exportPicker === "csv" ? "Download CSV" : "Open in Google Sheets"}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        {pageRows.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">
            No rows match the current search or filter.
          </p>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/50 text-slate-500 uppercase">
                {activeColumns.map((col) => (
                  <th
                    key={col.key}
                    onClick={() => handleSort(col.key)}
                    className={`py-2.5 px-3.5 cursor-pointer select-none hover:text-slate-900 whitespace-nowrap ${
                      col.align === "right" ? "text-right" : "text-left"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      {col.label}
                      {sortKey === col.key ? (
                        sortDir === "desc" ? (
                          <ArrowDown className="h-3 w-3 text-teal-600" />
                        ) : (
                          <ArrowUp className="h-3 w-3 text-teal-600" />
                        )
                      ) : (
                        <ArrowUpDown className="h-3 w-3 text-slate-300" />
                      )}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRows.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70">
                  {activeColumns.map((col) => {
                    const raw = row[col.key];
                    const formatted = formatCell(raw, col.format);
                    const deltaTone =
                      col.format === "delta"
                        ? Number(raw) >= 0
                          ? "text-emerald-700 font-semibold"
                          : "text-rose-700 font-semibold"
                        : "";
                    return (
                      <td
                        key={col.key}
                        className={`py-2 px-3.5 ${
                          col.align === "right" ? "text-right tabular-nums" : "text-left"
                        } ${col.format === "mono" ? "font-mono text-[11px]" : ""} ${deltaTone}`}
                      >
                        {formatted}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Footer Pagination */}
      {processedRows.length > pageSize && (
        <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs"
            >
              {[25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2 tabular-nums">
            <span>
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2 py-0.5 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2 py-0.5 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
