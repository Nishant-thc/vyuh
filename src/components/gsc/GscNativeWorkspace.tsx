"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { TrendChart } from "@/components/TrendChart";
import { DataExplorerTable } from "@/components/DataExplorerTable";
import { CardExportButtons } from "@/components/CardExportButtons";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";
import {
  EyeOff,
  FileSpreadsheet,
  Filter,
  FolderKanban,
  Globe,
  KeyRound,
  Loader2,
  MonitorSmartphone,
  Plus,
  X,
} from "lucide-react";

type GscMetricKey = "clicks" | "impressions" | "ctr" | "position";

export interface GscNativeProps {
  siteId: string;
  days: number;
  dateRange: string;
  comparisonRange: string;
  current: {
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  };
  previous: {
    clicks: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  };
  deltas: {
    clicksPct: number;
    impressionsPct: number;
  };
  brandedClicks: number;
  nonBrandedClicks: number;
  hiddenClicks: number;
  hiddenClicksShare: number;
  dailySeries: Array<{
    date: string;
    clicks: number;
    impressions: number;
    weightedPosition: number;
    isProvisional: boolean;
    previousClicks: number | null;
  }>;
  queries: Array<{
    query: string;
    isBranded: boolean;
    bucketName: string | null;
    clicks: number;
    previousClicks: number;
    clicksDeltaPct: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  }>;
  pages: Array<{
    pageUrl: string;
    pageType: string;
    clicks: number;
    previousClicks: number;
    clicksDeltaPct: number;
    impressions: number;
    ctr: number;
    weightedPosition: number;
  }>;
  silos: Array<{
    id: string;
    name: string;
    groupType: "KEYWORD_GROUP" | "PAGE_GROUP";
    items: string[];
    matchMode: "EXACT" | "CONTAINS";
  }>;
  devices: Array<{ value: string; clicks: number; impressions: number; ctr: number; weightedPosition: number; share: number }>;
  countries: Array<{ value: string; clicks: number; impressions: number; ctr: number; weightedPosition: number; share: number }>;
}

export function GscNativeWorkspace(props: GscNativeProps) {
  const [activeMetric, setActiveMetric] = useState<GscMetricKey>("clicks");
  const [granularity, setGranularity] = useState<"day" | "week" | "month">("day");
  const [activeTab, setActiveTab] = useState<"queries" | "pages" | "countries" | "devices" | "days">("queries");
  const [selectedSiloId, setSelectedSiloId] = useState("ALL");
  const [filterOp, setFilterOp] = useState<"contains" | "not_contains" | "exact" | "regex" | "not_regex">("contains");
  const [filterExpr, setFilterExpr] = useState("");
  const [chips, setChips] = useState<
    Array<{ id: string; dim: "query" | "page"; op: "contains" | "not_contains" | "exact" | "regex"; value: string }>
  >([]);
  const [showChipForm, setShowChipForm] = useState(false);
  const [chipDim, setChipDim] = useState<"query" | "page">("query");
  const [chipOp, setChipOp] = useState<"contains" | "not_contains" | "exact" | "regex">("contains");
  const [chipVal, setChipVal] = useState("");
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetMsg, setSheetMsg] = useState<string | null>(null);
  const [sheetNeedsAuth, setSheetNeedsAuth] = useState(false);

  const activeSilo = props.silos.find((s) => s.id === selectedSiloId) ?? null;

  function addChip(e: React.FormEvent) {
    e.preventDefault();
    if (!chipVal.trim()) return;
    setChips((prev) => [
      ...prev,
      { id: `${Date.now()}`, dim: chipDim, op: chipOp, value: chipVal.trim() },
    ]);
    setChipVal("");
    setShowChipForm(false);
  }

  // Clicking top GSC KPI cards updates the main chart right below in place + supports Daily/Weekly/Monthly!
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
    const step = granularity === "week" ? 7 : 30;
    const buckets: typeof mapped = [];
    for (let i = 0; i < mapped.length; i += step) {
      const slice = mapped.slice(i, i + step);
      if (slice.length === 0) continue;
      buckets.push({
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
    return buckets;
  }, [props.dailySeries, activeMetric, granularity]);

  function matchesRule(
    text: string,
    op: "contains" | "not_contains" | "exact" | "regex" | "not_regex",
    val: string
  ): boolean {
    const q = val.trim();
    if (!q) return true;
    const lower = text.toLowerCase();
    const qLower = q.toLowerCase();
    try {
      if (op === "contains") return lower.includes(qLower);
      if (op === "not_contains") return !lower.includes(qLower);
      if (op === "exact") return lower === qLower;
      if (op === "regex") return new RegExp(q, "i").test(text);
      if (op === "not_regex") return !new RegExp(q, "i").test(text);
    } catch {
      return true;
    }
    return true;
  }

  const filteredQueries = useMemo(() => {
    const queryChips = chips.filter((c) => c.dim === "query");
    return props.queries
      .filter((r) => {
        if (!matchesRule(r.query, filterOp, filterExpr)) return false;
        for (const c of queryChips) {
          if (!matchesRule(r.query, c.op, c.value)) return false;
        }
        if (activeSilo && activeSilo.groupType === "KEYWORD_GROUP") {
          const t = r.query.toLowerCase();
          return activeSilo.items.some((it) =>
            activeSilo.matchMode === "EXACT" ? t === it.toLowerCase() : t.includes(it.toLowerCase())
          );
        }
        return true;
      })
      .map((q) => ({
        query: q.query,
        clicks: q.clicks,
        impressions: q.impressions,
        ctr: q.ctr,
        weightedPosition: q.weightedPosition,
        clicksDeltaPct: q.clicksDeltaPct,
        previousClicks: q.previousClicks,
        segment: q.isBranded ? "Branded" : "Non-Branded",
        bucketName: q.bucketName ?? "Unclassified",
      }));
  }, [props.queries, filterOp, filterExpr, chips, activeSilo]);

  const filteredPages = useMemo(() => {
    const pageChips = chips.filter((c) => c.dim === "page");
    return props.pages
      .filter((r) => {
        if (!matchesRule(r.pageUrl, filterOp, filterExpr)) return false;
        for (const c of pageChips) {
          if (!matchesRule(r.pageUrl, c.op, c.value)) return false;
        }
        if (activeSilo && activeSilo.groupType === "PAGE_GROUP") {
          const t = r.pageUrl.toLowerCase();
          return activeSilo.items.some((it) =>
            activeSilo.matchMode === "EXACT"
              ? t === it.toLowerCase() || t.endsWith(it.toLowerCase())
              : t.includes(it.toLowerCase())
          );
        }
        return true;
      })
      .map((p) => ({
        pageUrl: p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
        clicks: p.clicks,
        impressions: p.impressions,
        ctr: p.ctr,
        weightedPosition: p.weightedPosition,
        clicksDeltaPct: p.clicksDeltaPct,
        previousClicks: p.previousClicks,
        pageType: p.pageType,
      }));
  }, [props.pages, filterOp, filterExpr, chips, activeSilo]);

  const dailyRows = useMemo(
    () =>
      props.dailySeries.map((d) => ({
        date: d.date,
        clicks: d.clicks,
        impressions: d.impressions,
        ctr: d.impressions > 0 ? d.clicks / d.impressions : 0,
        weightedPosition: d.weightedPosition,
      })),
    [props.dailySeries]
  );

  async function openFilteredGoogleSheet() {
    setSheetBusy(true);
    setSheetMsg(null);
    setSheetNeedsAuth(false);
    try {
      let matrix: string[][];
      if (activeTab === "pages") {
        matrix = [
          ["Top pages", "Clicks", "Impressions", "CTR", "Position"],
          ...filteredPages.map((p) => [
            p.pageUrl,
            String(p.clicks),
            String(p.impressions),
            `${(p.ctr * 100).toFixed(2)}%`,
            p.weightedPosition.toFixed(1),
          ]),
        ];
      } else if (activeTab === "days") {
        matrix = [
          ["Date", "Clicks", "Impressions", "CTR", "Position"],
          ...dailyRows.map((d) => [
            d.date,
            String(d.clicks),
            String(d.impressions),
            `${(d.ctr * 100).toFixed(2)}%`,
            d.weightedPosition.toFixed(1),
          ]),
        ];
      } else if (activeTab === "countries" || activeTab === "devices") {
        const src = activeTab === "countries" ? props.countries : props.devices;
        matrix = [
          [activeTab === "countries" ? "Country" : "Device", "Clicks", "Impressions", "CTR", "Position"],
          ...src.map((r) => [
            r.value,
            String(r.clicks),
            String(r.impressions),
            `${(r.ctr * 100).toFixed(2)}%`,
            r.weightedPosition.toFixed(1),
          ]),
        ];
      } else {
        matrix = [
          ["Top queries", "Clicks", "Impressions", "CTR", "Position"],
          ...filteredQueries.map((q) => [
            q.query,
            String(q.clicks),
            String(q.impressions),
            `${(q.ctr * 100).toFixed(2)}%`,
            q.weightedPosition.toFixed(1),
          ]),
        ];
      }

      const res = await fetch("/api/export/google-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId: props.siteId,
          type: `gsc_${activeTab}`,
          days: props.days,
          customTitle: `O+ GSC — ${activeTab.toUpperCase()} (${props.days}d)`,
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

  const totalBranded = props.brandedClicks + props.nonBrandedClicks;
  const brandedShare = totalBranded > 0 ? Math.round((props.brandedClicks / totalBranded) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Native GSC Filter Chips Bar */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-900 font-semibold text-[11px]">
          <span className="h-2 w-2 rounded-full bg-teal-600" /> Search type: Web
        </span>
        <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-medium">
          Date: {props.dateRange}
        </span>

        {chips.map((c) => (
          <span
            key={c.id}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px] font-medium"
          >
            {c.dim === "query" ? "Query" : "Page"}{" "}
            <span className="text-indigo-500">{c.op.replace("_", " ")}</span> &ldquo;{c.value}&rdquo;
            <button
              type="button"
              onClick={() => setChips((prev) => prev.filter((x) => x.id !== c.id))}
              className="hover:text-rose-600 cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}

        <button
          type="button"
          onClick={() => setShowChipForm((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-dashed border-slate-300 text-slate-600 hover:border-teal-500 hover:text-teal-700 text-[11px] font-medium cursor-pointer"
        >
          <Plus className="h-3 w-3" /> Add filter
        </button>
      </div>

      {showChipForm && (
        <form
          onSubmit={addChip}
          className="bg-white border border-teal-200 rounded-xl p-3.5 shadow-2xs flex flex-wrap items-center gap-2 text-xs"
        >
          <select
            value={chipDim}
            onChange={(e) => setChipDim(e.target.value as "query" | "page")}
            className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
          >
            <option value="query">Query</option>
            <option value="page">Page URL</option>
          </select>
          <select
            value={chipOp}
            onChange={(e) =>
              setChipOp(e.target.value as "contains" | "not_contains" | "exact" | "regex")
            }
            className="rounded-lg border border-slate-200 px-2 py-1 text-xs"
          >
            <option value="contains">contains</option>
            <option value="not_contains">does not contain</option>
            <option value="exact">exact match</option>
            <option value="regex">matches regex</option>
          </select>
          <input
            type="text"
            value={chipVal}
            onChange={(e) => setChipVal(e.target.value)}
            placeholder="Keyword, URL path, or regex..."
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

      {/* 4 Interactive Metric-Switching GSC KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {(
          [
            {
              key: "clicks" as const,
              label: "Total Clicks",
              val: formatNumber(props.current.clicks),
              delta: props.deltas.clicksPct,
              sub: `vs ${formatNumber(props.previous.clicks)} (${props.comparisonRange})`,
              ring: "border-teal-600 ring-teal-500/20",
            },
            {
              key: "impressions" as const,
              label: "Total Impressions",
              val: formatNumber(props.current.impressions),
              delta: props.deltas.impressionsPct,
              sub: `vs ${formatNumber(props.previous.impressions)}`,
              ring: "border-indigo-600 ring-indigo-500/20",
            },
            {
              key: "ctr" as const,
              label: "Average CTR",
              val: formatPercent(props.current.ctr, 2),
              delta: null,
              sub: `Prior: ${formatPercent(props.previous.ctr, 2)}`,
              ring: "border-emerald-600 ring-emerald-500/20",
            },
            {
              key: "position" as const,
              label: "Average Position",
              val: formatPosition(props.current.weightedPosition),
              delta: null,
              sub: `Prior: ${formatPosition(props.previous.weightedPosition)}`,
              ring: "border-amber-600 ring-amber-500/20",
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
                active ? `${c.ring} ring-2 shadow-sm` : "border-slate-200 hover:border-slate-300 shadow-2xs"
              }`}
            >
              <div className="text-xs font-medium text-slate-500 flex items-center justify-between">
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
              <div className="text-[11px] text-slate-400 mt-0.5">{c.sub}</div>
            </button>
          );
        })}
      </div>

      {/* Main GSC Trend Chart + Branded Split & Hidden Gap */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-9 bg-white border border-slate-200 rounded-xl p-5 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              GSC{" "}
              {activeMetric === "clicks"
                ? "Clicks"
                : activeMetric === "impressions"
                  ? "Impressions"
                  : activeMetric === "ctr"
                    ? "CTR (%)"
                    : "Average Position"}{" "}
              ({props.dateRange})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                {(["day", "week", "month"] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGranularity(g)}
                    className={`px-2 py-0.5 rounded font-medium capitalize cursor-pointer ${
                      granularity === g ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={openFilteredGoogleSheet}
                disabled={sheetBusy}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
              >
                {sheetBusy ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <FileSpreadsheet className="h-3 w-3" />
                )}
                Open Filtered in Sheets
              </button>
              {sheetNeedsAuth && (
                <a
                  href="/api/auth/google?mode=connect"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 font-semibold text-[11px]"
                >
                  Authorize Sheets (1-click)
                </a>
              )}
              {sheetMsg && <span className="text-[11px] text-emerald-700">{sheetMsg}</span>}
              <CardExportButtons
                siteId={props.siteId}
                dataset={activeSilo ? "tracked_group" : activeTab === "pages" ? "pages" : "queries"}
                days={props.days}
                extraQuery={activeSilo ? `groupId=${encodeURIComponent(activeSilo.id)}` : ""}
              />
            </div>
          </div>
          <TrendChart data={chartData} />
        </div>

        <div className="lg:col-span-3 space-y-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-2">
            <div className="text-xs font-semibold text-slate-900">Branded vs Non-Branded</div>
            <div className="h-2 w-full rounded-full overflow-hidden flex bg-slate-100">
              <div className="bg-indigo-600" style={{ width: `${brandedShare}%` }} />
              <div className="bg-teal-500" style={{ width: `${100 - brandedShare}%` }} />
            </div>
            <div className="flex justify-between text-[11px] tabular-nums">
              <span className="text-indigo-700 font-semibold">Branded {brandedShare}%</span>
              <span className="text-teal-700 font-semibold">Non-Branded {100 - brandedShare}%</span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-1">
            <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <EyeOff className="h-3.5 w-3.5 text-amber-600" /> Hidden Query Gap
            </div>
            <div className="text-lg font-semibold tabular-nums text-slate-900">
              {formatPercent(props.hiddenClicksShare, 1)}
            </div>
            <p className="text-[11px] text-slate-500">
              {formatNumber(props.hiddenClicks)} clicks anonymised by Google in query rows.
            </p>
          </div>

          <Link
            href={`/sites/${props.siteId}/ai?days=${props.days}`}
            className="block bg-teal-50/70 border border-teal-200 rounded-xl p-3.5 hover:border-teal-400 transition-colors"
          >
            <div className="text-xs font-semibold text-teal-900">
              Generative AI Search Visibility →
            </div>
            <p className="text-[11px] text-teal-800/80 mt-0.5">
              Inspect ChatGPT, Claude, Perplexity &amp; Gemini citations alongside GSC performance.
            </p>
          </Link>
        </div>
      </div>

      {/* Native GSC Tabs + Regex Filter + Tracked Silo Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {(
              [
                { id: "queries", label: `Queries (${filteredQueries.length})`, icon: KeyRound },
                { id: "pages", label: `Pages (${filteredPages.length})`, icon: Globe },
                { id: "countries", label: `Countries (${props.countries.length})`, icon: Globe },
                { id: "devices", label: `Devices (${props.devices.length})`, icon: MonitorSmartphone },
                { id: "days", label: `Days (${dailyRows.length})`, icon: Filter },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    activeTab === t.id ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3 w-3" /> {t.label}
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center gap-1">
            <FolderKanban className="h-3.5 w-3.5 text-teal-600" />
            <select
              value={selectedSiloId}
              onChange={(e) => {
                setSelectedSiloId(e.target.value);
                const found = props.silos.find((s) => s.id === e.target.value);
                if (found?.groupType === "PAGE_GROUP") setActiveTab("pages");
                if (found?.groupType === "KEYWORD_GROUP") setActiveTab("queries");
              }}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700"
            >
              <option value="ALL">All Tracked Silos</option>
              {props.silos.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.groupType === "KEYWORD_GROUP" ? "[KW] " : "[URL] "}
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Native GSC Regex & Condition Filter */}
        {(activeTab === "queries" || activeTab === "pages") && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-slate-500">
              <Filter className="h-3.5 w-3.5" /> {activeTab === "queries" ? "Query" : "Page"}:
            </span>
            <select
              value={filterOp}
              onChange={(e) =>
                setFilterOp(
                  e.target.value as "contains" | "not_contains" | "exact" | "regex" | "not_regex"
                )
              }
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
            >
              <option value="contains">Contains</option>
              <option value="not_contains">Does not contain</option>
              <option value="exact">Exact match</option>
              <option value="regex">Custom Regex</option>
              <option value="not_regex">Does not match Regex</option>
            </select>
            <input
              type="text"
              value={filterExpr}
              onChange={(e) => setFilterExpr(e.target.value)}
              placeholder={activeTab === "queries" ? "e.g. ^(how|what)|price" : "e.g. /blog/.*"}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-mono w-52 focus:border-teal-500 focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* DataExplorerTable for Active Tab */}
      {activeTab === "queries" && (
        <DataExplorerTable
          title="GSC Queries"
          siteId={props.siteId}
          days={props.days}
          defaultSortKey="clicks"
          searchPlaceholder="Quick filter..."
          exportFilename={`oplus-gsc-queries-${props.days}d.csv`}
          filterPills={[
            { id: "branded", label: "Branded", field: "segment", op: "eq", value: "Branded" },
            { id: "nonbranded", label: "Non-Branded", field: "segment", op: "eq", value: "Non-Branded" },
            { id: "top10", label: "Top 10", field: "weightedPosition", op: "lt", value: 10.5 },
            { id: "rising", label: "Rising", field: "clicksDeltaPct", op: "gt", value: 0 },
          ]}
          columns={[
            { key: "query", label: "Top queries", align: "left" },
            { key: "clicks", label: "Clicks", align: "right", format: "number" },
            { key: "impressions", label: "Impressions", align: "right", format: "number" },
            { key: "ctr", label: "CTR", align: "right", format: "percent" },
            { key: "weightedPosition", label: "Position", align: "right", format: "position" },
            { key: "clicksDeltaPct", label: "Clicks Difference (%)", align: "right", format: "delta", secondary: true },
            { key: "previousClicks", label: "Previous Clicks", align: "right", format: "number", secondary: true },
          ]}
          rows={filteredQueries}
        />
      )}

      {activeTab === "pages" && (
        <DataExplorerTable
          title="GSC Pages"
          siteId={props.siteId}
          days={props.days}
          defaultSortKey="clicks"
          searchPlaceholder="Quick filter..."
          exportFilename={`oplus-gsc-pages-${props.days}d.csv`}
          filterPills={[
            { id: "rising", label: "Rising", field: "clicksDeltaPct", op: "gt", value: 0 },
            { id: "declining", label: "Declining", field: "clicksDeltaPct", op: "lt", value: 0 },
          ]}
          columns={[
            { key: "pageUrl", label: "Top pages", align: "left", format: "mono" },
            { key: "clicks", label: "Clicks", align: "right", format: "number" },
            { key: "impressions", label: "Impressions", align: "right", format: "number" },
            { key: "ctr", label: "CTR", align: "right", format: "percent" },
            { key: "weightedPosition", label: "Position", align: "right", format: "position" },
            { key: "clicksDeltaPct", label: "Clicks Difference (%)", align: "right", format: "delta", secondary: true },
            { key: "previousClicks", label: "Previous Clicks", align: "right", format: "number", secondary: true },
          ]}
          rows={filteredPages}
        />
      )}

      {(activeTab === "countries" || activeTab === "devices") && (
        <DataExplorerTable
          title={activeTab === "countries" ? "GSC Countries" : "GSC Devices"}
          siteId={props.siteId}
          days={props.days}
          defaultSortKey="clicks"
          exportFilename={`oplus-gsc-${activeTab}-${props.days}d.csv`}
          columns={[
            { key: "value", label: activeTab === "countries" ? "Country" : "Device", align: "left" },
            { key: "clicks", label: "Clicks", align: "right", format: "number" },
            { key: "impressions", label: "Impressions", align: "right", format: "number" },
            { key: "ctr", label: "CTR", align: "right", format: "percent" },
            { key: "weightedPosition", label: "Position", align: "right", format: "position" },
          ]}
          rows={activeTab === "countries" ? props.countries : props.devices}
        />
      )}

      {activeTab === "days" && (
        <DataExplorerTable
          title="GSC Daily Breakdown"
          siteId={props.siteId}
          days={props.days}
          defaultSortKey="date"
          exportFilename={`oplus-gsc-days-${props.days}d.csv`}
          columns={[
            { key: "date", label: "Date", align: "left", format: "mono" },
            { key: "clicks", label: "Clicks", align: "right", format: "number" },
            { key: "impressions", label: "Impressions", align: "right", format: "number" },
            { key: "ctr", label: "CTR", align: "right", format: "percent" },
            { key: "weightedPosition", label: "Position", align: "right", format: "position" },
          ]}
          rows={dailyRows}
        />
      )}
    </div>
  );
}
