"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Download, Plus, Trash2 } from "lucide-react";

export const ALL_REPORT_METRICS = [
  { key: "gsc_clicks", label: "GSC · Google clicks", lowerIsBetter: false },
  { key: "gsc_impressions", label: "GSC · Google impressions", lowerIsBetter: false },
  { key: "gsc_ctr", label: "GSC · Click rate %", lowerIsBetter: false },
  { key: "gsc_position", label: "GSC · Avg position", lowerIsBetter: true },
  { key: "gsc_brand_clicks", label: "GSC · Brand clicks", lowerIsBetter: false },
  { key: "gsc_nonbrand_clicks", label: "GSC · Non-brand clicks", lowerIsBetter: false },
  { key: "ga4_visitors", label: "GA4 · Total visitors", lowerIsBetter: false },
  { key: "ga4_organic_visitors", label: "GA4 · Organic visitors", lowerIsBetter: false },
  { key: "ga4_engaged_rate", label: "GA4 · Engaged rate %", lowerIsBetter: false },
  { key: "ga4_signups", label: "GA4 · Sign-ups (key events)", lowerIsBetter: false },
  { key: "ga4_ai_visitors", label: "GA4 · AI assistant visitors", lowerIsBetter: false },
  { key: "bing_clicks", label: "Bing · Clicks", lowerIsBetter: false },
  { key: "bing_impressions", label: "Bing · Impressions", lowerIsBetter: false },
  { key: "bing_indexed", label: "Bing · Pages indexed", lowerIsBetter: false },
  { key: "cf_requests", label: "Cloudflare · Edge requests", lowerIsBetter: false },
  { key: "cf_bot_requests", label: "Cloudflare · Bot requests", lowerIsBetter: false },
  { key: "cf_ai_reads", label: "Cloudflare · AI bot reads", lowerIsBetter: false },
  { key: "vyuh_open_alerts", label: "Vyuh · Open alerts", lowerIsBetter: true },
  { key: "vyuh_opportunities", label: "Vyuh · Verified opportunities", lowerIsBetter: false },
  { key: "group_top10_queries", label: "Tracked Group · Queries in Top 10", lowerIsBetter: false },
  { key: "group_member_count", label: "Tracked Group · Member count", lowerIsBetter: false },
] as const;

export interface TrackedGroupReportOption {
  id: string;
  siteId: string;
  name: string;
  groupType: string;
  itemCount: number;
}

export interface SavedCustomReportItem {
  id: string;
  siteId: string;
  clientName: string;
  title: string;
  createdAt: string;
  cadence: "Weekly" | "Monthly";
  columns: Array<{ id: string; label: string; start: string; end: string }>;
  metricKeys: string[];
  groupId?: string | null;
  groupName?: string | null;
  narrative: string;
}

interface SiteOption {
  id: string;
  clientName: string;
  hostname: string;
}

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export function V4CustomReports({
  sites,
  initialSiteId,
  savedReports,
  trackedGroups = [],
  initialGroupId,
  initialPreset,
}: {
  sites: SiteOption[];
  initialSiteId?: string;
  savedReports: SavedCustomReportItem[];
  trackedGroups?: TrackedGroupReportOption[];
  initialGroupId?: string;
  initialPreset?: "wow" | "mom";
}) {
  const [reports, setReports] = useState<SavedCustomReportItem[]>(savedReports);
  const [builderOpen, setBuilderOpen] = useState(Boolean(initialGroupId || initialPreset));

  const [siteId, setSiteId] = useState(initialSiteId ?? sites[0]?.id ?? "");
  const [selectedGroupId, setSelectedGroupId] = useState<string>(initialGroupId ?? "");
  const selectedGroup = trackedGroups.find((g) => g.id === selectedGroupId) ?? null;

  const makeWowColumns = () => [
    { id: "w1", label: "Week -3", start: isoDaysAgo(31), end: isoDaysAgo(25) },
    { id: "w2", label: "Week -2", start: isoDaysAgo(24), end: isoDaysAgo(18) },
    { id: "w3", label: "Week -1", start: isoDaysAgo(17), end: isoDaysAgo(11) },
    { id: "w4", label: "Current Week", start: isoDaysAgo(10), end: isoDaysAgo(4) },
  ];
  const makeMomColumns = () => [
    { id: "m1", label: "2 Months Ago", start: isoDaysAgo(87), end: isoDaysAgo(60) },
    { id: "m2", label: "Last Month", start: isoDaysAgo(59), end: isoDaysAgo(32) },
    { id: "m3", label: "Current Month", start: isoDaysAgo(31), end: isoDaysAgo(4) },
  ];

  const [title, setTitle] = useState(
    selectedGroup
      ? `${selectedGroup.name} · ${initialPreset === "wow" ? "Week-on-Week" : "Month-on-Month"} Report`
      : initialPreset === "wow"
        ? "Week-on-Week SEO Scorecard"
        : "Month-on-Month SEO & GEO Scorecard"
  );
  const [cadence, setCadence] = useState<"Weekly" | "Monthly">(
    initialPreset === "wow" ? "Weekly" : "Monthly"
  );
  const [columns, setColumns] = useState(
    initialPreset === "wow" ? makeWowColumns() : makeMomColumns()
  );
  const [metricKeys, setMetricKeys] = useState<string[]>(
    initialGroupId
      ? [
          "gsc_clicks",
          "gsc_impressions",
          "gsc_ctr",
          "gsc_position",
          "group_top10_queries",
          "ga4_visitors",
          "ga4_signups",
        ]
      : [
          "gsc_clicks",
          "gsc_impressions",
          "gsc_ctr",
          "ga4_visitors",
          "ga4_signups",
          "cf_ai_reads",
        ]
  );
  const [cellValues, setCellValues] = useState<Record<string, Record<string, number>>>({});
  const [loadingCols, setLoadingCols] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingReportId, setEditingReportId] = useState<string | null>(null);

  const applyPreset = (mode: "wow" | "mom", groupIdOverride?: string) => {
    const gid = groupIdOverride !== undefined ? groupIdOverride : selectedGroupId;
    const grp = trackedGroups.find((g) => g.id === gid);
    setCadence(mode === "wow" ? "Weekly" : "Monthly");
    setColumns(mode === "wow" ? makeWowColumns() : makeMomColumns());
    setTitle(
      grp
        ? `${grp.name} · ${mode === "wow" ? "Week-on-Week" : "Month-on-Month"}`
        : mode === "wow"
          ? "Week-on-Week SEO & GEO Scorecard"
          : "Month-on-Month SEO & GEO Scorecard"
    );
    if (grp) {
      setMetricKeys(
        grp.groupType === "KEYWORD_GROUP"
          ? [
              "gsc_clicks",
              "gsc_impressions",
              "gsc_ctr",
              "gsc_position",
              "group_top10_queries",
              "bing_clicks",
            ]
          : [
              "gsc_clicks",
              "gsc_impressions",
              "gsc_ctr",
              "ga4_visitors",
              "ga4_signups",
              "cf_ai_reads",
            ]
      );
    }
    setBuilderOpen(true);
  };

  // Live fetch values for each column whenever siteId, selectedGroupId, or column dates change
  useEffect(() => {
    if (!builderOpen || !siteId) return;
    let cancelled = false;
    for (const col of columns) {
      if (!col.start || !col.end) continue;
      setLoadingCols((p) => ({ ...p, [col.id]: true }));
      const qs = new URLSearchParams({
        siteId,
        start: col.start,
        end: col.end,
      });
      if (selectedGroupId) qs.set("groupId", selectedGroupId);
      fetch(`/api/reports/custom?${qs.toString()}`)
        .then((r) => r.json())
        .then((json: { metrics?: Record<string, number> }) => {
          if (!cancelled && json.metrics) {
            setCellValues((prev) => ({ ...prev, [col.id]: json.metrics! }));
          }
        })
        .catch(() => null)
        .finally(() => {
          if (!cancelled) setLoadingCols((p) => ({ ...p, [col.id]: false }));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [builderOpen, siteId, selectedGroupId, columns]);

  const isImproved = (metricKey: string, colIdx: number): boolean => {
    if (colIdx === 0) return false;
    const prevCol = columns[colIdx - 1];
    const currCol = columns[colIdx];
    const prevVal = cellValues[prevCol.id]?.[metricKey];
    const currVal = cellValues[currCol.id]?.[metricKey];
    if (typeof prevVal !== "number" || typeof currVal !== "number") return false;
    if (currVal === prevVal) return false;
    const def = ALL_REPORT_METRICS.find((m) => m.key === metricKey);
    return def?.lowerIsBetter ? currVal < prevVal : currVal > prevVal;
  };

  // Compute Quick Wins across the latest two columns
  const quickWins: string[] = [];
  if (columns.length >= 2) {
    const prevCol = columns[columns.length - 2];
    const currCol = columns[columns.length - 1];
    for (const key of metricKeys) {
      const def = ALL_REPORT_METRICS.find((m) => m.key === key);
      const pv = cellValues[prevCol.id]?.[key];
      const cv = cellValues[currCol.id]?.[key];
      if (typeof pv === "number" && typeof cv === "number" && pv > 0) {
        const pct = ((cv - pv) / pv) * 100;
        const improved = def?.lowerIsBetter ? cv < pv : cv > pv;
        if (improved && Math.abs(pct) >= 5) {
          quickWins.push(
            `${def?.label ?? key} improved from ${pv} to ${cv} (${pct > 0 ? "+" : ""}${pct.toFixed(1)}%).`
          );
        }
      }
    }
  }

  const handleOpenSaved = (r: SavedCustomReportItem, mode: "view" | "edit" = "view") => {
    setSiteId(r.siteId);
    setSelectedGroupId(r.groupId ?? "");
    setTitle(r.title);
    setCadence(r.cadence);
    setColumns(r.columns);
    setMetricKeys(r.metricKeys);
    setEditingReportId(mode === "edit" ? r.id : null);
    setBuilderOpen(true);
  };

  const handleAddPeriod = () => {
    const days = cadence === "Weekly" ? 7 : 28;
    const last = columns[columns.length - 1];
    const end = last ? last.start : isoDaysAgo(4);
    const startDate = new Date(end);
    startDate.setDate(startDate.getDate() - days);
    setColumns((prev) => [
      ...prev,
      {
        id: `col-${Date.now()}`,
        label: `${cadence} ${prev.length + 1}`,
        start: startDate.toISOString().slice(0, 10),
        end,
      },
    ]);
  };

  const handleSave = async () => {
    if (!siteId) return;
    setSaving(true);
    try {
      const isEdit = Boolean(editingReportId);
      const res = await fetch("/api/reports/custom", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingReportId ?? undefined,
          siteId,
          title,
          cadence,
          columns,
          metricKeys,
          groupId: selectedGroupId || null,
          groupName: selectedGroup?.name ?? null,
          quickWinsSummary: quickWins.join(" "),
        }),
      });
      const json = (await res.json()) as { id?: string; ok?: boolean };
      if (json.ok && json.id) {
        const site = sites.find((s) => s.id === siteId);
        const savedItem: SavedCustomReportItem = {
          id: json.id,
          siteId,
          clientName: site?.clientName ?? "Client",
          title,
          createdAt: new Date().toISOString().slice(0, 10),
          cadence,
          columns,
          metricKeys,
          groupId: selectedGroupId || null,
          groupName: selectedGroup?.name ?? null,
          narrative: quickWins.join(" "),
        };
        if (isEdit) {
          setReports((prev) => prev.map((r) => (r.id === json.id ? savedItem : r)));
          setEditingReportId(null);
        } else {
          setReports((prev) => [savedItem, ...prev]);
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const buildRowsForExport = () => {
    const header = ["Metric", ...columns.map((c) => `${cadence} (${c.start} to ${c.end})`)];
    const body = metricKeys.map((k) => {
      const label = ALL_REPORT_METRICS.find((m) => m.key === k)?.label ?? k;
      return [label, ...columns.map((c) => String(cellValues[c.id]?.[k] ?? ""))];
    });
    return [header, ...body];
  };

  const handleDownloadCsv = () => {
    const rows = buildRowsForExport();
    const csv = rows.map((r) => r.map((v) => JSON.stringify(v)).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyTsv = () => {
    const rows = buildRowsForExport();
    const tsv = rows.map((r) => r.join("\t")).join("\n");
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(tsv).catch(() => null);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-5">
      {/* Header with single Create custom report button on the right */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
            REPORTS · LIVE SPREADSHEET SCORECARDS
          </div>
          <h1 className="font-serif-display text-[34px] leading-tight text-[#141413]">
            Reports
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => applyPreset("wow")}
            className="px-3.5 py-2 rounded-full bg-white border border-[#E7E3DA] text-[#141413] text-[12px] font-medium hover:bg-[#FAF9F5] cursor-pointer"
          >
            Week-on-Week (4w)
          </button>
          <button
            type="button"
            onClick={() => applyPreset("mom")}
            className="px-3.5 py-2 rounded-full bg-white border border-[#E7E3DA] text-[#141413] text-[12px] font-medium hover:bg-[#FAF9F5] cursor-pointer"
          >
            Month-on-Month (3m)
          </button>
          <button
            type="button"
            onClick={() => setBuilderOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#141413] text-white text-[13px] font-medium hover:bg-[#2C2B28] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {builderOpen ? "Close builder" : "Create custom report"}
          </button>
        </div>
      </div>

      {/* Interactive Spreadsheet Builder */}
      {builderOpen && (
        <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="text-[15px] font-semibold px-3.5 py-1.5 rounded-full border border-[#E7E3DA] bg-[#FAF9F5] w-72"
              />
              <select
                value={siteId}
                onChange={(e) => {
                  setSiteId(e.target.value);
                  setSelectedGroupId("");
                }}
                className="text-[13px] px-3.5 py-1.5 rounded-full border border-[#E7E3DA] bg-[#FAF9F5]"
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.clientName} ({s.hostname})
                  </option>
                ))}
              </select>
              {trackedGroups.filter((g) => g.siteId === siteId).length > 0 && (
                <select
                  aria-label="Report scope (Site or Tracked Group)"
                  value={selectedGroupId}
                  onChange={(e) => {
                    const gid = e.target.value;
                    setSelectedGroupId(gid);
                    if (gid) applyPreset(cadence === "Weekly" ? "wow" : "mom", gid);
                  }}
                  className="text-[13px] px-3.5 py-1.5 rounded-full border border-[#E7E3DA] bg-[#FAF9F5]"
                >
                  <option value="">Scope: Entire site</option>
                  {trackedGroups
                    .filter((g) => g.siteId === siteId)
                    .map((g) => (
                      <option key={g.id} value={g.id}>
                        Tracked Group: {g.name} ({g.groupType === "KEYWORD_GROUP" ? "Queries" : "Pages"} · {g.itemCount})
                      </option>
                    ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyTsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#E7E3DA] bg-white text-[12px] font-medium hover:bg-[#FAF9F5] cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#17683F]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied for Sheets" : "Copy for Sheets"}
              </button>
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#E7E3DA] bg-white text-[12px] font-medium hover:bg-[#FAF9F5] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Download CSV
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#141413] text-white text-[12px] font-medium hover:bg-[#2C2B28] disabled:opacity-50 cursor-pointer"
              >
                {saving ? "Saving..." : editingReportId ? "Save changes" : "Save report"}
              </button>
            </div>
          </div>

          {/* Spreadsheet Grid */}
          <div className="overflow-x-auto border border-[#E7E3DA] rounded-2xl">
            <table className="w-full text-[13px] border-collapse">
              <thead>
                <tr className="bg-[#FAF9F5] border-b border-[#E7E3DA]">
                  <th className="p-2.5 text-left min-w-[240px] border-r border-[#E7E3DA]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-label text-[11px] uppercase text-[#6B6A64]">
                        Col A · Metric
                      </span>
                      <select
                        value={cadence}
                        onChange={(e) => setCadence(e.target.value as "Weekly" | "Monthly")}
                        className="text-[11px] font-mono-label px-2 py-1 rounded-full border border-[#E7E3DA] bg-white"
                      >
                        <option value="Weekly">Weekly</option>
                        <option value="Monthly">Monthly</option>
                      </select>
                    </div>
                  </th>

                  {columns.map((col, cIdx) => (
                    <th key={col.id} className="p-2.5 text-left min-w-[210px] border-r border-[#E7E3DA] last:border-r-0">
                      <div className="font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">
                        Col {String.fromCharCode(66 + cIdx)} · {cadence}
                      </div>
                      <div className="flex items-center gap-1 text-[11px]">
                        <input
                          type="date"
                          value={col.start}
                          onChange={(e) =>
                            setColumns((prev) =>
                              prev.map((c) => (c.id === col.id ? { ...c, start: e.target.value } : c))
                            )
                          }
                          className="px-1.5 py-1 rounded border border-[#E7E3DA] bg-white font-mono-label text-[11px]"
                        />
                        <span>→</span>
                        <input
                          type="date"
                          value={col.end}
                          onChange={(e) =>
                            setColumns((prev) =>
                              prev.map((c) => (c.id === col.id ? { ...c, end: e.target.value } : c))
                            )
                          }
                          className="px-1.5 py-1 rounded border border-[#E7E3DA] bg-white font-mono-label text-[11px]"
                        />
                      </div>
                    </th>
                  ))}

                  <th className="p-2.5 w-24 text-center">
                    <button
                      type="button"
                      onClick={handleAddPeriod}
                      className="text-[11px] font-mono-label px-2.5 py-1 rounded-full border border-[#E7E3DA] bg-white hover:bg-[#F5F3EE] cursor-pointer"
                    >
                      + Period
                    </button>
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[#E7E3DA]">
                {metricKeys.map((mKey, rowIdx) => (
                  <tr key={`${mKey}-${rowIdx}`} className="hover:bg-[#FAF9F5]">
                    <td className="p-2 border-r border-[#E7E3DA]">
                      <select
                        value={mKey}
                        onChange={(e) =>
                          setMetricKeys((prev) =>
                            prev.map((k, i) => (i === rowIdx ? e.target.value : k))
                          )
                        }
                        className="w-full text-[13px] px-2.5 py-1.5 rounded-lg border border-[#E7E3DA] bg-white text-[#141413]"
                      >
                        {ALL_REPORT_METRICS.map((m) => (
                          <option key={m.key} value={m.key}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </td>

                    {columns.map((col, colIdx) => {
                      const val = cellValues[col.id]?.[mKey];
                      const improved = isImproved(mKey, colIdx);
                      return (
                        <td
                          key={col.id}
                          className={`p-2.5 text-right font-mono-label tabular-nums border-r border-[#E7E3DA] last:border-r-0 ${
                            improved
                              ? "bg-[#E4F3EA] text-[#17683F] font-semibold"
                              : "text-[#141413]"
                          }`}
                        >
                          {loadingCols[col.id]
                            ? "…"
                            : typeof val === "number"
                              ? val.toLocaleString("en-US")
                              : "—"}
                        </td>
                      );
                    })}

                    <td className="p-2 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          setMetricKeys((prev) => prev.filter((_, i) => i !== rowIdx))
                        }
                        className="p-1 text-[#6B6A64] hover:text-[#A3301B] cursor-pointer"
                        title="Remove row"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setMetricKeys((prev) => [...prev, "gsc_clicks"])}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#E7E3DA] bg-[#FAF9F5] text-[12px] font-medium hover:bg-[#F5F3EE] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add metric row
            </button>

            <span className="font-mono-label text-[11px] text-[#17683F]">
              Green cells = improved vs previous period
            </span>
          </div>

          {/* Quick Wins to Share With Client */}
          {quickWins.length > 0 && (
            <div className="bg-[#141413] text-[#F5F3EE] rounded-2xl p-4">
              <div className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#A8A69E] mb-2">
                Quick wins to share with client
              </div>
              <ul className="space-y-1 text-[13px]">
                {quickWins.map((qw, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-[#2E9E66] font-mono-label font-bold">↑</span>
                    <span>{qw}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Saved Reports List */}
      {reports.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {reports.map((r) => (
            <div
              key={r.id}
              className="text-left bg-white border border-[#E7E3DA] hover:border-[#CFC9BC] rounded-[20px] p-4 flex flex-col justify-between transition-colors"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <span className="font-mono-label text-[11px] uppercase text-[#6B6A64]">
                    {r.clientName} · {r.cadence}
                  </span>
                  {r.groupName && (
                    <span className="px-2 py-0.5 rounded-full bg-[#FAF9F5] border border-[#E7E3DA] font-mono-label text-[10px] text-[#3D3C38]">
                      Group: {r.groupName}
                    </span>
                  )}
                </div>
                <div className="text-[15px] font-semibold text-[#141413]">{r.title}</div>
                <div className="mt-1.5 text-[12px] text-[#5C5B55]">
                  {r.metricKeys.length} metrics · {r.columns.length} periods · auto-filled from APIs
                </div>
              </div>
              <div className="mt-4 pt-2.5 border-t border-[#F1EDE4] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenSaved(r, "view")}
                  className="font-mono-label text-[11px] text-[#3B6FD8] hover:underline cursor-pointer"
                >
                  Open spreadsheet →
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenSaved(r, "edit")}
                  className="px-2.5 py-1 rounded-full border border-[#E7E3DA] bg-[#FAF9F5] text-[11px] font-medium text-[#141413] hover:bg-[#F5F3EE] cursor-pointer"
                >
                  Edit settings
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
