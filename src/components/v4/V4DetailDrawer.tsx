"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Check, Copy, Download, ExternalLink, Plus, X } from "lucide-react";
import { formatCompact } from "./format";

export interface DrawerRow {
  id: string;
  label: string;
  segment?: string;
  before: number;
  now: number;
  unit?: string;
}

export interface V4DetailDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  comparisonLabel: string;
  sourceLabel: string;
  sourceUrl?: string;
  tag?: "SEO" | "AEO" | "GEO" | "CRO" | "TECH";
  whyItMatters: string;
  nextStep: string;
  rows: DrawerRow[];
  totalExpected?: number;
  siteId: string;
}

export function V4DetailDrawer({
  open,
  onClose,
  title,
  comparisonLabel,
  sourceLabel,
  sourceUrl = "https://search.google.com/search-console",
  tag = "SEO",
  whyItMatters,
  nextStep,
  rows,
  totalExpected,
  siteId,
}: V4DetailDrawerProps) {
  const [copied, setCopied] = useState(false);
  const [segmentFilter, setSegmentFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"now" | "delta">("now");
  const [page, setPage] = useState(0);

  const segments = useMemo(
    () => Array.from(new Set(rows.map((r) => r.segment).filter(Boolean))) as string[],
    [rows]
  );

  const filtered = useMemo(() => {
    const base = segmentFilter === "all" ? rows : rows.filter((r) => r.segment === segmentFilter);
    return [...base].sort((a, b) =>
      sortBy === "now" ? b.now - a.now : Math.abs(b.now - b.before) - Math.abs(a.now - a.before)
    );
  }, [rows, segmentFilter, sortBy]);

  const pageSize = 25;
  const paged = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));

  const sumNow = filtered.reduce((s, r) => s + r.now, 0);
  const sumBefore = filtered.reduce((s, r) => s + r.before, 0);
  const sumDelta = sumNow - sumBefore;
  const maxBar = Math.max(...filtered.slice(0, 8).map((r) => Math.max(r.now, r.before)), 1);
  const totalsMatch =
    totalExpected === undefined || Math.abs(sumNow - totalExpected) <= Math.max(2, totalExpected * 0.02);

  if (!open) return null;

  const exportCsv = () => {
    const header = ["Item", "Segment", "Before", "Now", "Change"].join(",");
    const body = filtered
      .map((r) =>
        [
          `"${r.label.replace(/"/g, '""')}"`,
          `"${r.segment ?? ""}"`,
          r.before,
          r.now,
          r.now - r.before,
        ].join(",")
      )
      .join("\n");
    const blob = new Blob([`${header}\n${body}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl bg-[#FAF9F5] border-l border-[#E7E3DA] h-full overflow-y-auto p-5 flex flex-col gap-4 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#6B6A64]">
              {sourceLabel} · {comparisonLabel}
            </div>
            <h2 className="font-serif-display text-[24px] leading-tight text-[#141413] mt-0.5">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-white border border-[#E7E3DA] text-[#5C5B55] hover:text-[#141413] cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(
                `${title} (${comparisonLabel}): ${sumNow} vs ${sumBefore} (${sumDelta >= 0 ? "+" : ""}${sumDelta})`
              );
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E7E3DA] text-[12px] font-medium text-[#141413] hover:bg-[#F5F3EE] cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#2E9E66]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E7E3DA] text-[12px] font-medium text-[#141413] hover:bg-[#F5F3EE] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
          <Link
            href={`/sites/${siteId}/reports`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-[#E7E3DA] text-[12px] font-medium text-[#141413] hover:bg-[#F5F3EE]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add to report
          </Link>
          <a
            href={sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#141413] text-white text-[12px] font-medium hover:bg-[#2C2B28]"
          >
            Open in {sourceLabel}
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        {/* 4 Summary Stats */}
        <div className="grid grid-cols-4 gap-2.5">
          <div className="bg-white border border-[#E7E3DA] rounded-xl p-3">
            <div className="font-mono-label text-[10px] uppercase text-[#6B6A64]">Now</div>
            <div className="font-doto text-[22px] font-black text-[#141413]">{formatCompact(sumNow)}</div>
          </div>
          <div className="bg-white border border-[#E7E3DA] rounded-xl p-3">
            <div className="font-mono-label text-[10px] uppercase text-[#6B6A64]">Before</div>
            <div className="font-doto text-[22px] font-black text-[#5C5B55]">{formatCompact(sumBefore)}</div>
          </div>
          <div className="bg-white border border-[#E7E3DA] rounded-xl p-3">
            <div className="font-mono-label text-[10px] uppercase text-[#6B6A64]">Change</div>
            <div
              className={`font-doto text-[22px] font-black ${
                sumDelta >= 0 ? "text-[#17683F]" : "text-[#A3301B]"
              }`}
            >
              {sumDelta >= 0 ? `+${formatCompact(sumDelta)}` : `-${formatCompact(Math.abs(sumDelta))}`}
            </div>
          </div>
          <div className="bg-white border border-[#E7E3DA] rounded-xl p-3">
            <div className="font-mono-label text-[10px] uppercase text-[#6B6A64]">Rows</div>
            <div className="font-doto text-[22px] font-black text-[#141413]">{filtered.length}</div>
          </div>
        </div>

        {/* Sorted Bar Chart */}
        <div className="bg-white border border-[#E7E3DA] rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono-label text-[#6B6A64]">
            <span>TOP ROWS</span>
            <span className={totalsMatch ? "text-[#17683F]" : "text-[#92400E]"}>
              {totalsMatch ? "✓ Totals match source" : "Partial sample"}
            </span>
          </div>
          {filtered.slice(0, 6).map((r) => (
            <div key={r.id} className="grid grid-cols-12 items-center gap-2 text-[12px]">
              <span className="col-span-5 truncate text-[#141413]" title={r.label}>
                {r.label}
              </span>
              <div className="col-span-5 h-2 rounded-full bg-[#F5F3EE] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#3B6FD8]"
                  style={{ width: `${Math.max(4, Math.round((r.now / maxBar) * 100))}%` }}
                />
              </div>
              <span className="col-span-2 text-right font-mono-label tabular-nums text-[#141413]">
                {formatCompact(r.now)}
              </span>
            </div>
          ))}
        </div>

        {/* Why it matters + Next step */}
        <div className="bg-white border border-[#E7E3DA] rounded-2xl p-4 space-y-2">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full bg-[#F5F3EE] border border-[#E7E3DA] font-mono-label text-[10px] font-semibold text-[#141413]">
              {tag}
            </span>
            <span className="text-[12px] font-semibold text-[#141413]">Why it matters</span>
          </div>
          <p className="text-[13px] text-[#3D3C38]">{whyItMatters}</p>
          <p className="text-[12px] text-[#5C5B55]">
            <strong>Next step:</strong> {nextStep}
          </p>
        </div>

        {/* Filter chips + Sort + 25/page Table */}
        <div className="bg-white border border-[#E7E3DA] rounded-2xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#E7E3DA] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSegmentFilter("all");
                  setPage(0);
                }}
                className={`px-2.5 py-0.5 rounded-full text-[11px] cursor-pointer ${
                  segmentFilter === "all"
                    ? "bg-[#141413] text-white"
                    : "bg-[#FAF9F5] border border-[#E7E3DA] text-[#5C5B55]"
                }`}
              >
                All
              </button>
              {segments.slice(0, 6).map((seg) => (
                <button
                  key={seg}
                  type="button"
                  onClick={() => {
                    setSegmentFilter(seg);
                    setPage(0);
                  }}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] cursor-pointer ${
                    segmentFilter === seg
                      ? "bg-[#141413] text-white"
                      : "bg-[#FAF9F5] border border-[#E7E3DA] text-[#5C5B55]"
                  }`}
                >
                  {seg}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSortBy((s) => (s === "now" ? "delta" : "now"))}
              className="font-mono-label text-[11px] text-[#5C5B55] hover:text-[#141413] cursor-pointer"
            >
              Sort: {sortBy === "now" ? "Current" : "Biggest change"}
            </button>
          </div>
          <table className="w-full text-[12px]">
            <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[10px] uppercase text-[#6B6A64]">
              <tr>
                <th className="py-2 px-3 text-left">Item</th>
                <th className="py-2 px-3 text-right">Before</th>
                <th className="py-2 px-3 text-right">Now</th>
                <th className="py-2 px-3 text-right">Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EDE4]">
              {paged.map((r) => {
                const d = r.now - r.before;
                return (
                  <tr key={r.id} className="hover:bg-[#FAF9F5]">
                    <td className="py-2 px-3 text-[#141413] max-w-[260px] truncate" title={r.label}>
                      {r.label}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-label tabular-nums text-[#5C5B55]">
                      {formatCompact(r.before)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-label tabular-nums text-[#141413]">
                      {formatCompact(r.now)}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono-label tabular-nums ${
                        d >= 0 ? "text-[#17683F]" : "text-[#A3301B]"
                      }`}
                    >
                      {d >= 0 ? `+${formatCompact(d)}` : `-${formatCompact(Math.abs(d))}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {totalPages > 1 && (
            <div className="px-4 py-2 border-t border-[#E7E3DA] flex items-center justify-between text-[11px] font-mono-label text-[#5C5B55]">
              <span>
                Page {page + 1} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="px-2 py-0.5 rounded border border-[#E7E3DA] disabled:opacity-40 cursor-pointer"
                >
                  Prev
                </button>
                <button
                  type="button"
                  disabled={page + 1 >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  className="px-2 py-0.5 rounded border border-[#E7E3DA] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
