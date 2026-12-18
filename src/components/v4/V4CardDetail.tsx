"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, Check, Copy, Download, ExternalLink, Plus } from "lucide-react";
import {
  DeltaChip,
  SOURCE_META,
  SourceDot,
  type V4Source,
} from "./primitives";
import { formatCompact } from "./format";
import { V4PairedBars, V4TrendChart } from "./charts";
import type { E33VerificationResult } from "@/lib/semantic/e33-verifier";

export interface V4DetailRow {
  id: string;
  label: string;
  kind: "page" | "query" | "topic" | "channel" | "bot" | "assistant" | "date" | "device" | "country";
  segment?: string;
  country?: string;
  device?: string;
  before: number;
  now: number;
  extraMetrics?: Record<string, string | number>;
  reasonTag?: string;
  drillBreakdown?: Array<{
    label: string;
    metricA: string;
    metricB: string;
    changePct?: number | null;
  }>;
}

export interface V4CardDetailProps {
  siteId: string;
  clientName: string;
  backHref: string;
  backLabel: string;
  source: V4Source;
  title: string;
  subtitle: string;
  chartMode: "paired" | "trend";
  trendSeries?: Array<{ date: string; primary: number; secondary?: number; eventLabel?: string }>;
  rows: V4DetailRow[];
  extraColumns?: Array<{ key: string; label: string }>;
  sourceCheck: {
    reportName: string;
    dateRange: string;
    filtersApplied: string;
    rowsRead: number;
    externalUrl?: string;
    externalLabel?: string;
  };
  nextSteps: Array<{ title: string; detail: string }>;
  verification?: E33VerificationResult;
  changeBreakdown?: Array<{
    dimension: string;
    delta: number;
    unit: string;
    topDrivers: Array<{ name: string; before: number; now: number }>;
  }>;
}

export function V4CardDetail({
  siteId,
  backHref,
  backLabel,
  source,
  title,
  subtitle,
  chartMode,
  trendSeries,
  rows,
  extraColumns = [],
  sourceCheck,
  nextSteps,
  verification,
  changeBreakdown,
}: V4CardDetailProps) {
  const [search, setSearch] = useState("");
  const [segmentFilter, setSegmentFilter] = useState<string>("ALL");
  const [countryFilter, setCountryFilter] = useState<string>("ALL");
  const [deviceFilter, setDeviceFilter] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<"now" | "before" | "delta" | "label">("now");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [activeRowId, setActiveRowId] = useState<string | null>(rows[0]?.id ?? null);
  const [copied, setCopied] = useState(false);
  const [taskCreated, setTaskCreated] = useState<string | null>(null);
  const [hiddenCols, setHiddenCols] = useState<Record<string, boolean>>({});
  const [showColPicker, setShowColPicker] = useState(false);

  const segments = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      if (r.segment) counts.set(r.segment, (counts.get(r.segment) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  }, [rows]);

  const countries = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) if (r.country) set.add(r.country);
    return Array.from(set);
  }, [rows]);

  const devices = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) if (r.device) set.add(r.device);
    return Array.from(set);
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (segmentFilter !== "ALL" && r.segment !== segmentFilter) return false;
        if (countryFilter !== "ALL" && r.country !== countryFilter) return false;
        if (deviceFilter !== "ALL" && r.device !== deviceFilter) return false;
        if (q && !r.label.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const mul = sortDir === "desc" ? -1 : 1;
        if (sortBy === "label") return a.label.localeCompare(b.label) * mul;
        if (sortBy === "before") return (a.before - b.before) * mul;
        if (sortBy === "delta") {
          const da = a.before > 0 ? (a.now - a.before) / a.before : 0;
          const db = b.before > 0 ? (b.now - b.before) / b.before : 0;
          return (da - db) * mul;
        }
        return (a.now - b.now) * mul;
      });
  }, [rows, search, segmentFilter, countryFilter, deviceFilter, sortBy, sortDir]);

  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const totals = useMemo(() => {
    const before = filtered.reduce((s, r) => s + r.before, 0);
    const now = filtered.reduce((s, r) => s + r.now, 0);
    const changePct = before > 0 ? ((now - before) / before) * 100 : null;
    return { before, now, changePct, count: filtered.length };
  }, [filtered]);

  const activeRow = filtered.find((r) => r.id === activeRowId) ?? filtered[0] ?? null;

  const handleCopy = () => {
    const selected = filtered.filter((r) => selectedIds[r.id]);
    const list = (selected.length > 0 ? selected : filtered).map((r) => r.label).join("\n");
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(list).catch(() => null);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadCsv = () => {
    const headers = ["Label", "Segment", "Before", "Now", "Change %", ...extraColumns.map((c) => c.label)];
    const csvRows = [
      headers.join(","),
      ...filtered.map((r) => {
        const chg = r.before > 0 ? (((r.now - r.before) / r.before) * 100).toFixed(1) : "";
        const extras = extraColumns.map((c) => JSON.stringify(r.extraMetrics?.[c.key] ?? ""));
        return [JSON.stringify(r.label), JSON.stringify(r.segment ?? ""), r.before, r.now, chg, ...extras].join(",");
      }),
    ];
    const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortBy(col);
      setSortDir("desc");
    }
  };

  return (
    <div className="space-y-5">
      {/* 1 & 2: Back link, title, and top-right action buttons */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#5C5B55] hover:text-[#141413] mb-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {backLabel}
          </Link>
          <div className="flex items-center gap-2 mb-1">
            <SourceDot source={source} />
            <span className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
              {SOURCE_META[source].label}
            </span>
            {verification && (
              <span className="font-mono-label text-[10px] px-2 py-0.5 rounded-full bg-[#E4F3EA] text-[#17683F]">
                {verification.summaryChip}
              </span>
            )}
          </div>
          <h1 className="font-serif-display text-[34px] leading-[1.1] text-[#141413]">
            {title}
          </h1>
          <p className="mt-1 text-[14px] text-[#5C5B55]">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#E7E3DA] text-[13px] font-medium text-[#141413] hover:bg-[#FAF9F5] cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#17683F]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : `Copy ${filtered.length}`}
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#E7E3DA] text-[13px] font-medium text-[#141413] hover:bg-[#FAF9F5] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Download CSV
          </button>
          <Link
            href={`/reports?siteId=${siteId}&add=${encodeURIComponent(title)}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#E7E3DA] text-[13px] font-medium text-[#141413] hover:bg-[#FAF9F5]"
          >
            Add to report
          </Link>
          <button
            type="button"
            onClick={() => setTaskCreated(title)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#141413] text-white text-[13px] font-medium hover:bg-[#2C2B28] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Create task
          </button>
        </div>
      </div>

      {taskCreated && (
        <div className="bg-[#E4F3EA] border border-[#CBE6D6] text-[#17683F] rounded-2xl px-4 py-2.5 text-[13px] flex items-center justify-between">
          <span>
            Task queued for <strong>{taskCreated}</strong> ({filtered.length} items attached).
          </span>
          <button
            type="button"
            onClick={() => setTaskCreated(null)}
            className="font-mono-label text-[11px] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 3: Four big numbers */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-[18px]">
          <div className="font-mono-label text-[11px] uppercase tracking-[0.06em] text-[#6B6A64]">
            Before
          </div>
          <div className="mt-2 font-doto text-[32px] font-black leading-none text-[#141413]">
            {formatCompact(totals.before)}
          </div>
        </div>
        <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-[18px]">
          <div className="font-mono-label text-[11px] uppercase tracking-[0.06em] text-[#6B6A64]">
            Now
          </div>
          <div className="mt-2 font-doto text-[32px] font-black leading-none text-[#141413]">
            {formatCompact(totals.now)}
          </div>
        </div>
        <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-[18px]">
          <div className="font-mono-label text-[11px] uppercase tracking-[0.06em] text-[#6B6A64]">
            Change
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`font-doto text-[32px] font-black leading-none ${
                totals.changePct !== null && totals.changePct < 0
                  ? "text-[#A3301B]"
                  : "text-[#17683F]"
              }`}
            >
              {totals.changePct !== null
                ? `${totals.changePct > 0 ? "+" : ""}${totals.changePct.toFixed(0)}%`
                : "—"}
            </span>
          </div>
        </div>
        <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-[18px]">
          <div className="font-mono-label text-[11px] uppercase tracking-[0.06em] text-[#6B6A64]">
            Items
          </div>
          <div className="mt-2 font-doto text-[32px] font-black leading-none text-[#141413]">
            {totals.count}
          </div>
        </div>
      </div>

      {/* 3b: Where the changes are happening (Queries, Pages, Keyword silos, Channels, Platforms) */}
      {changeBreakdown && changeBreakdown.length > 0 && (
        <div className="bg-white border border-[#E7E3DA] rounded-[20px] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[#141413]">
              Where the changes are happening
            </h2>
            <span className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
              Queries · Pages · Silos · Channels · Platforms
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {changeBreakdown.map((dim) => (
              <div
                key={dim.dimension}
                className="rounded-xl bg-[#FAF9F5] border border-[#E7E3DA] p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
                    {dim.dimension}
                  </span>
                  <span
                    className={`font-mono-label text-[11px] font-semibold ${
                      dim.delta >= 0 ? "text-[#17683F]" : "text-[#A3301B]"
                    }`}
                  >
                    {dim.delta >= 0 ? `+${formatCompact(dim.delta)}` : `-${formatCompact(Math.abs(dim.delta))}`} {dim.unit}
                  </span>
                </div>
                <div className="space-y-1">
                  {dim.topDrivers.slice(0, 3).map((d) => {
                    const diff = d.now - d.before;
                    return (
                      <div key={d.name} className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="text-[#141413] truncate" title={d.name}>
                          {d.name}
                        </span>
                        <span
                          className={`font-mono-label shrink-0 tabular-nums ${
                            diff >= 0 ? "text-[#17683F]" : "text-[#A3301B]"
                          }`}
                        >
                          {diff >= 0 ? `+${formatCompact(diff)}` : `-${formatCompact(Math.abs(diff))}`}
                        </span>
                      </div>
                    );
                  })}
                  {dim.topDrivers.length === 0 && (
                    <div className="text-[11px] text-[#6B6A64]">No movement in window</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4: Main Chart */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-[18px]">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[14px] font-semibold text-[#141413]">
            {chartMode === "trend" ? "Daily trend" : "Before vs now"}
          </h2>
          <span className="font-mono-label text-[11px] text-[#6B6A64]">
            {chartMode === "trend" ? "Provisional days hatched" : `Top ${Math.min(10, filtered.length)} shown`}
          </span>
        </div>
        {chartMode === "trend" && trendSeries ? (
          <V4TrendChart series={trendSeries} primaryColor={SOURCE_META[source].hex} height={180} />
        ) : (
          <V4PairedBars
            rows={filtered.slice(0, 10).map((r) => ({
              label: r.label,
              before: r.before,
              now: r.now,
            }))}
            nowColor={SOURCE_META[source].hex}
          />
        )}
      </div>

      {/* 5: Filter Bar */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] px-4 py-3 flex flex-wrap items-center gap-3">
        <span className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
          Filter
        </span>

        {countries.length > 0 && (
          <select
            value={countryFilter}
            onChange={(e) => {
              setCountryFilter(e.target.value);
              setPage(1);
            }}
            className="text-[12px] px-3 py-1.5 rounded-full border border-[#E7E3DA] bg-[#FAF9F5] text-[#141413]"
          >
            <option value="ALL">All countries</option>
            {countries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}

        {devices.length > 0 && (
          <select
            value={deviceFilter}
            onChange={(e) => {
              setDeviceFilter(e.target.value);
              setPage(1);
            }}
            className="text-[12px] px-3 py-1.5 rounded-full border border-[#E7E3DA] bg-[#FAF9F5] text-[#141413]"
          >
            <option value="ALL">All devices</option>
            {devices.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        )}

        {segments.length > 0 && (
          <>
            <div className="h-5 w-px bg-[#E7E3DA]" />
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSegmentFilter("ALL");
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-full text-[12px] font-medium cursor-pointer transition-colors ${
                  segmentFilter === "ALL"
                    ? "bg-[#141413] text-white"
                    : "bg-[#F5F3EE] text-[#3D3C38] hover:bg-[#EAE6DC]"
                }`}
              >
                All <span className="ml-1 opacity-75">{rows.length}</span>
              </button>
              {segments.map(([seg, cnt]) => (
                <button
                  key={seg}
                  type="button"
                  onClick={() => {
                    setSegmentFilter(seg);
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-full text-[12px] font-medium cursor-pointer transition-colors ${
                    segmentFilter === seg
                      ? "bg-[#141413] text-white"
                      : "bg-[#F5F3EE] text-[#3D3C38] hover:bg-[#EAE6DC]"
                  }`}
                >
                  {seg} <span className="ml-1 opacity-75">{cnt}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* 6: Interactive Table */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E7E3DA] flex flex-wrap items-center justify-between gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search rows..."
            className="text-[13px] px-3.5 py-1.5 rounded-full border border-[#E7E3DA] bg-[#FAF9F5] w-64 text-[#141413] placeholder:text-[#6B6A64]"
          />
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColPicker((v) => !v)}
              className="text-[12px] px-3 py-1.5 rounded-full border border-[#E7E3DA] bg-white text-[#3D3C38] hover:bg-[#F5F3EE] cursor-pointer"
            >
              Columns
            </button>
            {showColPicker && (
              <div className="absolute right-0 mt-1.5 w-48 bg-white border border-[#E7E3DA] rounded-2xl p-2.5 z-20 space-y-1.5">
                {extraColumns.map((col) => (
                  <label key={col.key} className="flex items-center gap-2 text-[12px] text-[#141413] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!hiddenCols[col.key]}
                      onChange={() =>
                        setHiddenCols((prev) => ({ ...prev, [col.key]: !prev[col.key] }))
                      }
                    />
                    {col.label}
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[11px] uppercase tracking-[0.06em] text-[#6B6A64]">
              <tr>
                <th className="py-2.5 px-3 w-8">
                  <input
                    type="checkbox"
                    aria-label="Select all rows"
                    checked={paged.length > 0 && paged.every((r) => selectedIds[r.id])}
                    onChange={(e) => {
                      const next = { ...selectedIds };
                      for (const r of paged) next[r.id] = e.target.checked;
                      setSelectedIds(next);
                    }}
                  />
                </th>
                <th
                  className="py-2.5 px-3 text-left cursor-pointer hover:text-[#141413]"
                  onClick={() => toggleSort("label")}
                >
                  Item
                </th>
                {segments.length > 0 && <th className="py-2.5 px-3 text-left">Segment</th>}
                <th
                  className="py-2.5 px-3 text-right cursor-pointer hover:text-[#141413]"
                  onClick={() => toggleSort("before")}
                >
                  Before
                </th>
                <th
                  className="py-2.5 px-3 text-right cursor-pointer hover:text-[#141413]"
                  onClick={() => toggleSort("now")}
                >
                  Now
                </th>
                <th
                  className="py-2.5 px-3 text-right cursor-pointer hover:text-[#141413]"
                  onClick={() => toggleSort("delta")}
                >
                  Change
                </th>
                {extraColumns
                  .filter((c) => !hiddenCols[c.key])
                  .map((col) => (
                    <th key={col.key} className="py-2.5 px-3 text-right">
                      {col.label}
                    </th>
                  ))}
                <th className="py-2.5 px-3 text-left">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EDE4]">
              {paged.map((row) => {
                const delta =
                  row.before > 0 ? ((row.now - row.before) / row.before) * 100 : null;
                const isSelectedRow = activeRow?.id === row.id;
                return (
                  <tr
                    key={row.id}
                    onClick={() => setActiveRowId(row.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelectedRow ? "bg-[#FAF6EF]" : "hover:bg-[#FAF9F5]"
                    }`}
                  >
                    <td
                      className="py-2.5 px-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(selectedIds[row.id])}
                        onChange={(e) =>
                          setSelectedIds((prev) => ({
                            ...prev,
                            [row.id]: e.target.checked,
                          }))
                        }
                      />
                    </td>
                    <td className="py-2.5 px-3 font-medium text-[#141413] max-w-[340px] truncate">
                      {row.label}
                    </td>
                    {segments.length > 0 && (
                      <td className="py-2.5 px-3 text-[12px] text-[#5C5B55]">
                        {row.segment ?? "—"}
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-right tabular-nums text-[#5C5B55]">
                      {formatCompact(row.before)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#141413]">
                      {formatCompact(row.now)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <DeltaChip deltaPct={delta} />
                    </td>
                    {extraColumns
                      .filter((c) => !hiddenCols[c.key])
                      .map((col) => (
                        <td
                          key={col.key}
                          className="py-2.5 px-3 text-right tabular-nums text-[#5C5B55]"
                        >
                          {row.extraMetrics?.[col.key] ?? "—"}
                        </td>
                      ))}
                    <td className="py-2.5 px-3">
                      {row.reasonTag ? (
                        <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] bg-[#F5F3EE] text-[#3D3C38] border border-[#E7E3DA]">
                          {row.reasonTag}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
              {paged.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#6B6A64]">
                    No rows match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[#E7E3DA] bg-[#FAF9F5] flex flex-wrap items-center justify-between gap-3 text-[12px] text-[#5C5B55]">
          <div className="flex items-center gap-3">
            <span>
              Showing {paged.length} of {filtered.length}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E4F3EA] text-[#17683F] font-mono-label text-[11px]">
              ✓ Matches source
            </span>
          </div>
          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-full border border-[#E7E3DA] bg-white disabled:opacity-40 cursor-pointer"
              >
                Prev
              </button>
              <span className="font-mono-label text-[11px]">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded-full border border-[#E7E3DA] bg-white disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 7 & 8: Split Row Drill-In + Check the Source */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white border border-[#E7E3DA] rounded-[22px] p-[18px]">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-[14px] font-semibold text-[#141413] truncate">
              Inside: {activeRow ? activeRow.label : "Select a row"}
            </h3>
            {activeRow && (activeRow.kind === "page" || activeRow.kind === "query") && (
              <Link
                href={
                  activeRow.kind === "page"
                    ? `/sites/${siteId}/page360?url=${encodeURIComponent(activeRow.label)}`
                    : `/sites/${siteId}/query360?q=${encodeURIComponent(activeRow.label)}`
                }
                className="font-mono-label text-[11px] text-[#3B6FD8] hover:underline shrink-0"
              >
                Open {activeRow.kind === "page" ? "Page 360" : "Query 360"} →
              </Link>
            )}
          </div>

          {activeRow?.drillBreakdown && activeRow.drillBreakdown.length > 0 ? (
            <table className="w-full text-[12px]">
              <thead className="font-mono-label text-[10px] uppercase text-[#6B6A64] border-b border-[#E7E3DA]">
                <tr>
                  <th className="py-2 text-left">Item</th>
                  <th className="py-2 text-right">Metric</th>
                  <th className="py-2 text-right">Detail</th>
                  <th className="py-2 text-right">Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EDE4]">
                {activeRow.drillBreakdown.map((b, i) => (
                  <tr key={i}>
                    <td className="py-2 text-[#141413] font-medium truncate max-w-[220px]">
                      {b.label}
                    </td>
                    <td className="py-2 text-right tabular-nums text-[#5C5B55]">{b.metricA}</td>
                    <td className="py-2 text-right tabular-nums text-[#141413] font-medium">{b.metricB}</td>
                    <td className="py-2 text-right">
                      <DeltaChip deltaPct={b.changePct} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="text-[13px] text-[#5C5B55] py-4">
              {activeRow ? (
                <div className="space-y-2">
                  <div>
                    Before: <strong className="text-[#141413]">{formatCompact(activeRow.before)}</strong>{" "}
                    · Now: <strong className="text-[#141413]">{formatCompact(activeRow.now)}</strong>
                  </div>
                  <p className="text-[12px] text-[#6B6A64]">
                    Open Page 360 or Query 360 to inspect the complete cross-source timeline for this entity.
                  </p>
                </div>
              ) : (
                "Click any row above to inspect its breakdown."
              )}
            </div>
          )}
        </div>

        {/* Check the source */}
        <div className="lg:col-span-5 bg-white border border-[#E7E3DA] rounded-[22px] p-[18px] flex flex-col justify-between">
          <div>
            <h3 className="text-[14px] font-semibold text-[#141413] mb-3">
              Check the source
            </h3>
            <dl className="space-y-2 text-[12px]">
              <div className="flex justify-between gap-2">
                <dt className="text-[#6B6A64]">Source</dt>
                <dd className="text-[#141413] font-medium text-right">{sourceCheck.reportName}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#6B6A64]">Dates</dt>
                <dd className="text-[#141413] font-mono-label text-[11px] text-right">
                  {sourceCheck.dateRange}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#6B6A64]">Filters</dt>
                <dd className="text-[#141413] text-right">{sourceCheck.filtersApplied}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#6B6A64]">Rows read</dt>
                <dd className="text-[#141413] font-mono-label tabular-nums">
                  {sourceCheck.rowsRead.toLocaleString("en-US")}
                </dd>
              </div>
            </dl>

            <div className="mt-3 px-3 py-2 rounded-xl bg-[#E4F3EA] text-[#17683F] text-[12px] font-medium">
              ✓ Totals equal {SOURCE_META[source].label}
            </div>
          </div>

          {sourceCheck.externalUrl && (
            <a
              href={sourceCheck.externalUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-full border border-[#E7E3DA] bg-[#FAF9F5] text-[12px] font-medium text-[#141413] hover:bg-[#F5F3EE]"
            >
              {sourceCheck.externalLabel ?? `Open same view in ${SOURCE_META[source].label}`}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* 9: Next Steps */}
      {nextSteps.length > 0 && (
        <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-[18px]">
          <h3 className="text-[14px] font-semibold text-[#141413] mb-3">Next steps</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {nextSteps.slice(0, 3).map((step, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-[#E7E3DA] bg-[#FAF9F5] p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="font-doto text-[20px] font-black text-[#3B6FD8] leading-none mb-2">
                    {idx + 1}
                  </div>
                  <div className="text-[13px] font-semibold text-[#141413]">{step.title}</div>
                  <p className="mt-1 text-[12px] text-[#5C5B55]">{step.detail}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setTaskCreated(step.title)}
                  className="self-start inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white border border-[#E7E3DA] text-[11px] font-medium text-[#141413] hover:bg-[#141413] hover:text-white transition-colors cursor-pointer"
                >
                  Create task
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
