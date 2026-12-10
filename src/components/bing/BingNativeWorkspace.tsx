"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { TrendChart } from "@/components/TrendChart";
import {
  ArrowDown,
  ArrowUp,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";

type BingMetricKey = "clicks" | "impressions" | "ctr" | "position";
type BingTab = "queries" | "pages" | "backlinks" | "issues";

interface BingRow {
  id: string;
  label: string;
  clicks: number;
  impressions: number;
  ctr: number;
  avgPosition: number;
  inboundLinks?: number;
  issueType?: string;
  statusCode?: number;
}

interface ActiveFilter {
  id: string;
  op: "contains" | "not_contains" | "exact" | "regex";
  value: string;
}

export interface BingNativeProps {
  siteId: string;
  days: number;
  dateRange: string;
  comparisonRange: string;
  current: {
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
    inIndex: number;
    pagesCrawled: number;
    crawlErrors: number;
    inboundLinks: number;
  };
  deltas: {
    clicksPct: number;
    impressionsPct: number;
  };
  dailySeries: Array<{
    date: string;
    clicks: number;
    impressions: number;
    weightedPosition: number;
    isProvisional: boolean;
    previousClicks: number | null;
  }>;
  issues: Array<{
    id: string;
    url: string;
    issueType: string;
    statusCode: number;
    inboundLinks: number;
  }>;
}

export function BingNativeWorkspace(props: BingNativeProps) {
  const [activeMetric, setActiveMetric] = useState<BingMetricKey>("clicks");
  const [granularity, setGranularity] = useState<"day" | "week">("day");
  const [activeTab, setActiveTab] = useState<BingTab>("queries");

  const [tabRows, setTabRows] = useState<Record<BingTab, BingRow[]>>({
    queries: [],
    pages: [],
    backlinks: [],
    issues: props.issues.map((i) => ({
      id: i.id,
      label: i.url,
      clicks: 0,
      impressions: 0,
      ctr: 0,
      avgPosition: 0,
      inboundLinks: i.inboundLinks,
      issueType: i.issueType,
      statusCode: i.statusCode,
    })),
  });
  const [loadedTabs, setLoadedTabs] = useState<Record<BingTab, boolean>>({
    queries: false,
    pages: false,
    backlinks: false,
    issues: props.issues.length > 0,
  });
  const [loadingTab, setLoadingTab] = useState(false);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<ActiveFilter[]>([]);
  const [showFilterBuilder, setShowFilterBuilder] = useState(false);
  const [newOp, setNewOp] = useState<ActiveFilter["op"]>("contains");
  const [newVal, setNewVal] = useState("");
  const [sortKey, setSortKey] = useState<keyof BingRow>("clicks");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);

  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetMsg, setSheetMsg] = useState<string | null>(null);
  const [sheetNeedsAuth, setSheetNeedsAuth] = useState(false);
  const [syncingBing, setSyncingBing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [needsBingImport, setNeedsBingImport] = useState(false);

  async function syncBingNow() {
    setSyncingBing(true);
    setSyncMsg(null);
    setNeedsBingImport(false);
    try {
      const res = await fetch("/api/bing/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteId: props.siteId }),
      });
      const json = (await res.json()) as {
        synced?: boolean;
        upsertedDays?: number;
        needsBingImport?: boolean;
        reason?: string;
      };
      if (json.synced) {
        setSyncMsg(`Synced ${json.upsertedDays ?? 0} days from Bing Webmaster API — refreshing…`);
        setLoadedTabs({ queries: false, pages: false, backlinks: false, issues: false });
        setTimeout(() => window.location.reload(), 900);
      } else {
        setNeedsBingImport(Boolean(json.needsBingImport));
        setSyncMsg(json.reason ?? "Could not sync Bing data.");
      }
    } catch {
      setSyncMsg("Network error while syncing Bing Webmaster API.");
    } finally {
      setSyncingBing(false);
    }
  }

  // Query live Bing Webmaster API whenever user opens Keywords / Pages / Backlinks / Issues
  useEffect(() => {
    if (loadedTabs[activeTab]) return;
    let cancelled = false;
    setLoadingTab(true);
    setLiveNotice(null);
    fetch("/api/bing/explore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId: props.siteId, tab: activeTab }),
    })
      .then((r) => r.json())
      .then(
        (json: {
          live?: boolean;
          reason?: string;
          rows?: Array<{
            id: string;
            label?: string;
            url?: string;
            clicks?: number;
            impressions?: number;
            ctr?: number;
            avgPosition?: number;
            inboundLinks?: number;
            issueType?: string;
            statusCode?: number;
          }>;
        }) => {
          if (cancelled) return;
          if (json.live && Array.isArray(json.rows)) {
            const normalized: BingRow[] = json.rows.map((r) => ({
              id: r.id,
              label: r.label ?? r.url ?? "(unknown)",
              clicks: r.clicks ?? 0,
              impressions: r.impressions ?? 0,
              ctr: r.ctr ?? 0,
              avgPosition: r.avgPosition ?? 0,
              inboundLinks: r.inboundLinks ?? 0,
              issueType: r.issueType,
              statusCode: r.statusCode,
            }));
            setTabRows((prev) => ({ ...prev, [activeTab]: normalized }));
          } else if (json.reason) {
            setLiveNotice(json.reason);
          }
          setLoadedTabs((prev) => ({ ...prev, [activeTab]: true }));
        }
      )
      .catch(() => {
        if (!cancelled) setLiveNotice("Could not reach live Bing Webmaster API.");
      })
      .finally(() => {
        if (!cancelled) setLoadingTab(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, loadedTabs, props.siteId]);

  const chartData = useMemo(() => {
    const mapped = props.dailySeries.map((d) => {
      const ctrPct = d.impressions > 0 ? Number(((d.clicks / d.impressions) * 100).toFixed(2)) : 0;
      const val =
        activeMetric === "clicks"
          ? d.clicks
          : activeMetric === "impressions"
            ? d.impressions
            : activeMetric === "ctr"
              ? ctrPct
              : Number(d.weightedPosition.toFixed(1));
      return {
        ...d,
        clicks: val,
        previousClicks: activeMetric === "clicks" ? d.previousClicks : null,
      };
    });
    if (granularity === "day") return mapped;
    const weeks: typeof mapped = [];
    for (let i = 0; i < mapped.length; i += 7) {
      const slice = mapped.slice(i, i + 7);
      if (slice.length === 0) continue;
      weeks.push({
        ...slice[0],
        clicks:
          activeMetric === "ctr" || activeMetric === "position"
            ? Number((slice.reduce((s, x) => s + x.clicks, 0) / slice.length).toFixed(2))
            : slice.reduce((s, x) => s + x.clicks, 0),
        previousClicks:
          activeMetric === "clicks"
            ? slice.reduce((s, x) => s + (x.previousClicks ?? 0), 0)
            : null,
      });
    }
    return weeks;
  }, [props.dailySeries, activeMetric, granularity]);

  const currentRows = tabRows[activeTab];

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return currentRows
      .filter((row) => {
        for (const f of filters) {
          const txt = row.label;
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
          row.label.toLowerCase().includes(q) ||
          (row.issueType ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const va = a[sortKey] ?? 0;
        const vb = b[sortKey] ?? 0;
        if (typeof va === "number" && typeof vb === "number") {
          return sortDir === "desc" ? vb - va : va - vb;
        }
        return sortDir === "desc"
          ? String(vb).localeCompare(String(va))
          : String(va).localeCompare(String(vb));
      });
  }, [currentRows, filters, search, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const totalClicks = filteredRows.reduce((s, r) => s + r.clicks, 0);
  const totalImpr = filteredRows.reduce((s, r) => s + r.impressions, 0);
  const totalCtr = totalImpr > 0 ? totalClicks / totalImpr : 0;
  const totalLinks = filteredRows.reduce((s, r) => s + (r.inboundLinks ?? 0), 0);

  function addFilter(e: React.FormEvent) {
    e.preventDefault();
    if (!newVal.trim()) return;
    setFilters((prev) => [...prev, { id: `${Date.now()}`, op: newOp, value: newVal.trim() }]);
    setNewVal("");
    setShowFilterBuilder(false);
    setPage(1);
  }

  function handleSort(key: keyof BingRow) {
    if (sortKey === key) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setSortKey(key);
      setSortDir("desc");
    }
    setPage(1);
  }

  function buildExportMatrix(): string[][] {
    if (activeTab === "queries" || activeTab === "pages") {
      return [
        [activeTab === "queries" ? "Bing Keyword" : "Bing Page", "Clicks", "Impressions", "CTR", "Avg Position"],
        ...filteredRows.map((r) => [
          r.label,
          String(r.clicks),
          String(r.impressions),
          `${(r.ctr * 100).toFixed(2)}%`,
          r.avgPosition.toFixed(1),
        ]),
      ];
    }
    if (activeTab === "backlinks") {
      return [
        ["Target URL", "Inbound Links"],
        ...filteredRows.map((r) => [r.label, String(r.inboundLinks ?? 0)]),
      ];
    }
    return [
      ["URL", "Issue Type", "HTTP Status", "Inbound Links"],
      ...filteredRows.map((r) => [
        r.label,
        r.issueType ?? "",
        String(r.statusCode ?? ""),
        String(r.inboundLinks ?? 0),
      ]),
    ];
  }

  function exportCsv() {
    const matrix = buildExportMatrix();
    const csv = matrix
      .map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `oplus-bing-${activeTab}-${props.days}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function openGoogleSheet() {
    setSheetBusy(true);
    setSheetMsg(null);
    setSheetNeedsAuth(false);
    try {
      const matrix = buildExportMatrix();
      const res = await fetch("/api/export/google-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId: props.siteId,
          type: `bing_${activeTab}`,
          days: props.days,
          customTitle: `O+ Bing — ${activeTab.toUpperCase()} (${props.days}d)`,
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
        setSheetMsg(`Opened Google Sheet (${matrix.length - 1} rows)`);
        setTimeout(() => setSheetMsg(null), 4000);
      } else {
        if (json.tsv && navigator.clipboard) {
          await navigator.clipboard.writeText(json.tsv).catch(() => {});
        }
        if (json.needsReconnect) {
          setSheetNeedsAuth(true);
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

  return (
    <div className="space-y-5">
      {/* Native Bing Filter Chip Bar */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-900 font-semibold text-[11px]">
          <span className="h-2 w-2 rounded-full bg-teal-600" /> Bing Search Performance
        </span>
        <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-medium">
          Date: {props.dateRange}
        </span>

        {filters.map((f) => (
          <span
            key={f.id}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] font-medium"
          >
            {activeTab} <span className="text-indigo-500">{f.op.replace("_", " ")}</span> &ldquo;
            {f.value}&rdquo;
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

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            disabled={syncingBing}
            onClick={syncBingNow}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-semibold hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
          >
            {syncingBing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            Sync Live Bing Data
          </button>
          <a
            href="https://www.bing.com/webmasters"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-600 hover:border-teal-400 hover:text-teal-700"
          >
            Import GSC → Bing <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {syncMsg && (
        <div
          className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
            needsBingImport
              ? "bg-amber-50 border-amber-200 text-amber-900"
              : "bg-teal-50 border-teal-200 text-teal-900"
          }`}
        >
          <span>{syncMsg}</span>
          {needsBingImport && (
            <a
              href="https://www.bing.com/webmasters"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 text-white font-semibold hover:bg-amber-700"
            >
              Open Bing Webmaster Tools (Import from GSC) <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}

      {showFilterBuilder && (
        <form
          onSubmit={addFilter}
          className="bg-white border border-teal-200 rounded-xl p-3.5 shadow-2xs flex flex-wrap items-center gap-2 text-xs"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-teal-600" />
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
            placeholder="Keyword, URL, or regex..."
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs w-52 focus:border-teal-500 focus:outline-none"
          />
          <button
            type="submit"
            className="px-3 py-1 rounded-lg bg-teal-600 text-white font-semibold hover:bg-teal-700 cursor-pointer"
          >
            Apply filter
          </button>
        </form>
      )}

      {/* 4 Interactive Metric-Switching Bing KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {(
          [
            {
              key: "clicks" as const,
              label: "Total Clicks",
              val: formatNumber(props.current.clicks),
              delta: props.deltas.clicksPct,
            },
            {
              key: "impressions" as const,
              label: "Total Impressions",
              val: formatNumber(props.current.impressions),
              delta: props.deltas.impressionsPct,
            },
            {
              key: "ctr" as const,
              label: "Average CTR",
              val: formatPercent(props.current.ctr, 2),
              delta: null,
            },
            {
              key: "position" as const,
              label: "Average Position",
              val: formatPosition(props.current.weightedPosition),
              delta: null,
            },
          ]
        ).map((c) => {
          const active = activeMetric === c.key;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => setActiveMetric(c.key)}
              className={`text-left bg-white border rounded-xl p-4 transition-all cursor-pointer ${
                active
                  ? "border-teal-600 ring-2 ring-teal-500/20 shadow-sm"
                  : "border-slate-200 hover:border-slate-300 shadow-2xs"
              }`}
            >
              <div className="text-xs text-slate-500 flex items-center justify-between">
                <span>{c.label}</span>
                {active && <span className="h-2 w-2 rounded-full bg-teal-600" />}
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular-nums text-slate-900">
                  {c.val}
                </span>
                {c.delta !== null && (
                  <span
                    className={`text-xs font-semibold tabular-nums ${
                      c.delta >= 0 ? "text-emerald-700" : "text-rose-700"
                    }`}
                  >
                    {formatDeltaPercent(c.delta)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Interactive Chart Responding Directly to Top Cards + Day/Week Toggle */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Bing{" "}
            {activeMetric === "clicks"
              ? "Clicks"
              : activeMetric === "impressions"
                ? "Impressions"
                : activeMetric === "ctr"
                  ? "CTR (%)"
                  : "Average Position"}{" "}
            ({props.dateRange})
          </h2>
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
        <TrendChart data={chartData} />
      </div>

      {/* Crawl Health Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500">Pages in Bing Index</div>
          <div className="text-2xl font-semibold tabular-nums mt-1">
            {formatNumber(props.current.inIndex)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500">Pages Crawled</div>
          <div className="text-2xl font-semibold tabular-nums mt-1">
            {formatNumber(props.current.pagesCrawled)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500">Crawl Errors</div>
          <div className="text-2xl font-semibold tabular-nums text-rose-700 mt-1">
            {formatNumber(props.current.crawlErrors)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500">Inbound Links</div>
          <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">
            {formatNumber(props.current.inboundLinks)}
          </div>
        </div>
      </div>

      {/* Native Bing Explorer Tabs (Keywords, Pages, Backlinks, Crawl Issues) */}
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            {(
              [
                { id: "queries" as const, label: "Keywords", icon: KeyRound },
                { id: "pages" as const, label: "Pages", icon: Globe },
                { id: "backlinks" as const, label: "Backlinks", icon: Link2 },
                {
                  id: "issues" as const,
                  label: `Crawl Issues (${tabRows.issues.length})`,
                  icon: ShieldAlert,
                },
              ]
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(t.id);
                    setSortKey(t.id === "queries" || t.id === "pages" ? "clicks" : "inboundLinks");
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    activeTab === t.id
                      ? "bg-teal-600 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3 w-3" /> {t.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder={`Search ${activeTab}...`}
                className="pl-8 pr-3 py-1 rounded-lg border border-slate-200 bg-white text-xs w-48 focus:border-teal-500 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-700 hover:border-teal-400 cursor-pointer"
            >
              <Download className="h-3 w-3" /> CSV
            </button>
            <button
              type="button"
              onClick={openGoogleSheet}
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
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-50 border border-amber-300 text-amber-900 font-semibold text-[11px]"
              >
                Authorize Sheets (1-click)
              </a>
            )}
            {sheetMsg && <span className="text-[11px] text-emerald-700">{sheetMsg}</span>}
          </div>
        </div>

        {loadingTab ? (
          <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-teal-600" /> Querying live Bing Webmaster API…
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-xs text-slate-600">
              {liveNotice ?? `No Bing ${activeTab} rows returned for this property yet.`}
            </p>
            <Link
              href="/connect"
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
            >
              Connect Bing Webmaster API in Connect Sources →
            </Link>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/40 text-slate-600">
                    <th className="py-2.5 px-3 w-8 text-slate-400">#</th>
                    <th className="py-2.5 px-3 font-semibold text-slate-800">
                      {activeTab === "queries"
                        ? "Keyword"
                        : activeTab === "pages"
                          ? "Page URL"
                          : activeTab === "backlinks"
                            ? "Target URL"
                            : "Issue URL"}
                    </th>
                    {(activeTab === "queries" || activeTab === "pages") && (
                      <>
                        {(
                          [
                            { key: "clicks", label: "Clicks" },
                            { key: "impressions", label: "Impressions" },
                            { key: "ctr", label: "CTR" },
                            { key: "avgPosition", label: "Avg Position" },
                          ] as Array<{ key: keyof BingRow; label: string }>
                        ).map((col) => (
                          <th
                            key={col.key}
                            onClick={() => handleSort(col.key)}
                            className="py-2.5 px-3 text-right cursor-pointer select-none hover:text-slate-900"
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
                      </>
                    )}
                    {activeTab === "backlinks" && (
                      <th
                        onClick={() => handleSort("inboundLinks")}
                        className="py-2.5 px-3 text-right cursor-pointer"
                      >
                        Inbound Links
                      </th>
                    )}
                    {activeTab === "issues" && (
                      <>
                        <th className="py-2.5 px-3">Issue Type</th>
                        <th className="py-2.5 px-3 text-right">HTTP Status</th>
                        <th
                          onClick={() => handleSort("inboundLinks")}
                          className="py-2.5 px-3 text-right cursor-pointer"
                        >
                          Inbound Links
                        </th>
                      </>
                    )}
                  </tr>

                  {/* Pinned Total Row */}
                  <tr className="border-b border-slate-200 bg-slate-50/80 font-semibold text-slate-900">
                    <td className="py-2 px-3" />
                    <td className="py-2 px-3">Total ({filteredRows.length} rows)</td>
                    {(activeTab === "queries" || activeTab === "pages") && (
                      <>
                        <td className="py-2 px-3 text-right tabular-nums">
                          {formatNumber(totalClicks)}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums">
                          {formatNumber(totalImpr)}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums">
                          {formatPercent(totalCtr, 2)}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-400">—</td>
                      </>
                    )}
                    {activeTab === "backlinks" && (
                      <td className="py-2 px-3 text-right tabular-nums">
                        {formatNumber(totalLinks)}
                      </td>
                    )}
                    {activeTab === "issues" && (
                      <>
                        <td className="py-2 px-3 text-slate-400">—</td>
                        <td className="py-2 px-3 text-right text-slate-400">—</td>
                        <td className="py-2 px-3 text-right tabular-nums">
                          {formatNumber(totalLinks)}
                        </td>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageRows.map((row, idx) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 text-slate-400 tabular-nums">
                        {(safePage - 1) * pageSize + idx + 1}
                      </td>
                      <td
                        className={`py-2 px-3 max-w-[360px] truncate ${
                          activeTab === "queries"
                            ? "font-medium text-slate-900"
                            : "font-mono text-[11px] text-slate-800"
                        }`}
                        title={row.label}
                      >
                        {row.label}
                      </td>
                      {(activeTab === "queries" || activeTab === "pages") && (
                        <>
                          <td className="py-2 px-3 text-right tabular-nums font-semibold text-slate-900">
                            {formatNumber(row.clicks)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-slate-700">
                            {formatNumber(row.impressions)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-slate-700">
                            {formatPercent(row.ctr, 2)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-slate-700">
                            {formatPosition(row.avgPosition)}
                          </td>
                        </>
                      )}
                      {activeTab === "backlinks" && (
                        <td className="py-2 px-3 text-right tabular-nums font-semibold text-teal-700">
                          {formatNumber(row.inboundLinks ?? 0)}
                        </td>
                      )}
                      {activeTab === "issues" && (
                        <>
                          <td className="py-2 px-3 text-slate-700">{row.issueType}</td>
                          <td className="py-2 px-3 text-right tabular-nums text-rose-700 font-semibold">
                            {row.statusCode ?? "—"}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            {formatNumber(row.inboundLinks ?? 0)}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs text-slate-600 tabular-nums">
              <label className="inline-flex items-center gap-1.5">
                <span>Rows:</span>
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
              <div className="flex items-center gap-2">
                <span>
                  {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredRows.length)}{" "}
                  of {filteredRows.length}
                </span>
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
          </>
        )}
      </div>
    </div>
  );
}
