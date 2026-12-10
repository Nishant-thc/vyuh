"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { TrendChart } from "@/components/TrendChart";
import { DataExplorerTable } from "@/components/DataExplorerTable";
import { CardExportButtons } from "@/components/CardExportButtons";
import { formatDeltaPercent, formatNumber, formatPercent } from "@/lib/utils";
import { ArrowUpRight, Filter, Layers, Sparkles } from "lucide-react";

type Ga4MetricKey =
  | "sessions"
  | "users"
  | "views"
  | "engagementRate"
  | "keyEvents"
  | "revenue";

type PrimaryDim =
  | "channel"
  | "sourceMedium"
  | "landingPage"
  | "pageTitle"
  | "notFound";

export interface Ga4NativeProps {
  siteId: string;
  days: number;
  dateRange: string;
  comparisonRange: string;
  ga4Property: string | null;
  current: {
    sessions: number;
    users: number;
    views: number;
    engagementRate: number;
    avgSessionSec: number;
    keyEvents: number;
    revenue: number;
  };
  deltas: {
    sessionsPct: number;
    usersPct: number;
    viewsPct: number;
    keyEventsPct: number;
    revenuePct: number;
  };
  dailyMetrics: Array<{
    date: string;
    sessions: number;
    prevSessions: number | null;
    users: number;
    prevUsers: number | null;
    views: number;
    prevViews: number | null;
    engagementRate: number;
    prevEngagementRate: number | null;
    avgSessionSec: number;
    keyEvents: number;
    prevKeyEvents: number | null;
    revenue: number;
    prevRevenue: number | null;
  }>;
  channels: Array<{
    name: string;
    sessions: number;
    keyEvents: number;
    share: number;
    deltaPct: number;
  }>;
  sourceMediums: Array<{
    channel: string;
    sourceMedium: string;
    isAiReferral: boolean;
    sessions: number;
    keyEvents: number;
    deltaPct: number;
  }>;
  landingPages: Array<{
    id: string;
    date: string;
    pagePath: string;
    pageTitle: string;
    sessions: number;
    keyEvents: number;
  }>;
  notFoundPages: Array<{
    id: string;
    date: string;
    pagePath: string;
    pageTitle: string;
    sessions: number;
    keyEvents: number;
  }>;
  aiReferralSessions: number;
}

const METRIC_CARDS: Array<{
  key: Ga4MetricKey;
  label: string;
  accent: string;
}> = [
  { key: "sessions", label: "Sessions", accent: "border-teal-600 ring-teal-500/20" },
  { key: "users", label: "Users", accent: "border-indigo-600 ring-indigo-500/20" },
  { key: "views", label: "Views", accent: "border-sky-600 ring-sky-500/20" },
  { key: "engagementRate", label: "Engagement Rate", accent: "border-emerald-600 ring-emerald-500/20" },
  { key: "keyEvents", label: "Key Events", accent: "border-amber-600 ring-amber-500/20" },
  { key: "revenue", label: "Revenue", accent: "border-emerald-600 ring-emerald-500/20" },
];

export function Ga4NativeWorkspace(props: Ga4NativeProps) {
  const [activeMetric, setActiveMetric] = useState<Ga4MetricKey>("sessions");
  const [primaryDim, setPrimaryDim] = useState<PrimaryDim>("channel");
  const [filterOp, setFilterOp] = useState<"contains" | "not_contains" | "regex">("contains");
  const [filterQuery, setFilterQuery] = useState("");

  // Switching any top KPI card updates the main chart below in place!
  const chartData = useMemo(() => {
    return props.dailyMetrics.map((d) => {
      const val =
        activeMetric === "sessions"
          ? d.sessions
          : activeMetric === "users"
            ? d.users
            : activeMetric === "views"
              ? d.views
              : activeMetric === "engagementRate"
                ? d.engagementRate
                : activeMetric === "keyEvents"
                  ? d.keyEvents
                  : d.revenue;
      const prev =
        activeMetric === "sessions"
          ? d.prevSessions
          : activeMetric === "users"
            ? d.prevUsers
            : activeMetric === "views"
              ? d.prevViews
              : activeMetric === "engagementRate"
                ? d.prevEngagementRate
                : activeMetric === "keyEvents"
                  ? d.prevKeyEvents
                  : d.prevRevenue;
      return {
        date: d.date,
        clicks: val,
        impressions: d.views,
        weightedPosition: 0,
        isProvisional: false,
        previousClicks: prev,
      };
    });
  }, [props.dailyMetrics, activeMetric]);

  const activeMetricLabel =
    METRIC_CARDS.find((m) => m.key === activeMetric)?.label ?? "Sessions";

  function applyFilter(text: string): boolean {
    const q = filterQuery.trim();
    if (!q) return true;
    try {
      if (filterOp === "regex") return new RegExp(q, "i").test(text);
      const hit = text.toLowerCase().includes(q.toLowerCase());
      return filterOp === "not_contains" ? !hit : hit;
    } catch {
      return true;
    }
  }

  // Build rows for the selected GA4 Primary Dimension (with optional secondary columns!)
  const explorerRows = useMemo(() => {
    if (primaryDim === "channel") {
      return props.channels
        .filter((c) => applyFilter(c.name))
        .map((c) => ({
          primary: c.name,
          sessions: c.sessions,
          share: c.share,
          deltaPct: c.deltaPct,
          keyEvents: c.keyEvents,
          convRate: c.sessions > 0 ? c.keyEvents / c.sessions : 0,
          secondarySource:
            props.sourceMediums.find((s) => s.channel === c.name)?.sourceMedium ?? "—",
          secondaryLanding: props.landingPages[0]?.pagePath ?? "/",
          engagementRate: props.current.engagementRate,
          avgSessionSec: `${props.current.avgSessionSec}s`,
        }));
    }
    if (primaryDim === "sourceMedium") {
      return props.sourceMediums
        .filter((s) => applyFilter(`${s.sourceMedium} ${s.channel}`))
        .map((s) => ({
          primary: s.sourceMedium,
          sessions: s.sessions,
          share: props.current.sessions > 0 ? s.sessions / props.current.sessions : 0,
          deltaPct: s.deltaPct,
          keyEvents: s.keyEvents,
          convRate: s.sessions > 0 ? s.keyEvents / s.sessions : 0,
          secondarySource: s.channel,
          secondaryLanding: props.landingPages[0]?.pagePath ?? "/",
          engagementRate: props.current.engagementRate,
          avgSessionSec: `${props.current.avgSessionSec}s`,
          isAi: s.isAiReferral,
        }));
    }
    const lpSource = primaryDim === "notFound" ? props.notFoundPages : props.landingPages;
    // Aggregate by path or title cleanly
    const map = new Map<
      string,
      { primary: string; other: string; sessions: number; keyEvents: number; date: string }
    >();
    for (const p of lpSource) {
      const key = primaryDim === "pageTitle" ? p.pageTitle : p.pagePath;
      const other = primaryDim === "pageTitle" ? p.pagePath : p.pageTitle;
      if (!applyFilter(`${key} ${other}`)) continue;
      const cur = map.get(key) ?? {
        primary: key,
        other,
        sessions: 0,
        keyEvents: 0,
        date: p.date,
      };
      cur.sessions += p.sessions;
      cur.keyEvents += p.keyEvents;
      map.set(key, cur);
    }
    return Array.from(map.values()).map((r) => ({
      primary: r.primary,
      sessions: r.sessions,
      share: props.current.sessions > 0 ? r.sessions / props.current.sessions : 0,
      deltaPct: 0,
      keyEvents: r.keyEvents,
      convRate: r.sessions > 0 ? r.keyEvents / r.sessions : 0,
      secondarySource: r.other,
      secondaryLanding: r.date,
      engagementRate: props.current.engagementRate,
      avgSessionSec: `${props.current.avgSessionSec}s`,
    }));
  }, [
    primaryDim,
    props.channels,
    props.sourceMediums,
    props.landingPages,
    props.notFoundPages,
    props.current,
    filterOp,
    filterQuery,
  ]);

  const cardVal = (k: Ga4MetricKey) => {
    if (k === "sessions") return { v: formatNumber(props.current.sessions), d: props.deltas.sessionsPct };
    if (k === "users") return { v: formatNumber(props.current.users), d: props.deltas.usersPct };
    if (k === "views") return { v: formatNumber(props.current.views), d: props.deltas.viewsPct };
    if (k === "engagementRate") return { v: formatPercent(props.current.engagementRate), d: null };
    if (k === "keyEvents") return { v: formatNumber(props.current.keyEvents), d: props.deltas.keyEventsPct };
    return { v: `$${formatNumber(props.current.revenue)}`, d: props.deltas.revenuePct };
  };

  return (
    <div className="space-y-5">
      {/* Header Provenance */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white border border-slate-200 rounded-lg px-3.5 py-2">
        <span className="text-slate-600">
          <strong>Google Analytics 4 (GA4)</strong> · {props.dateRange} vs {props.comparisonRange} ·{" "}
          <span className="text-teal-700 font-medium">Click any KPI card below to update the trend graph</span>
        </span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 text-[11px] font-semibold">
            <Sparkles className="h-3 w-3" /> {formatNumber(props.aiReferralSessions)} AI sessions
          </span>
          <span className="text-slate-400">Property: {props.ga4Property ?? "Not linked"}</span>
          <CardExportButtons siteId={props.siteId} dataset="ga4_channels" days={props.days} />
        </div>
      </div>

      {/* 6 Interactive Metric-Switching KPI Cards (Updates Chart Below In Place!) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {METRIC_CARDS.map((c) => {
          const { v, d } = cardVal(c.key);
          const active = activeMetric === c.key;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => setActiveMetric(c.key)}
              className={`text-left bg-white border rounded-xl p-3.5 transition-all cursor-pointer ${
                active
                  ? `${c.accent} ring-2 shadow-sm`
                  : "border-slate-200 hover:border-slate-300 shadow-2xs"
              }`}
            >
              <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
                <span>{c.label}</span>
                {active && (
                  <span className="h-2 w-2 rounded-full bg-teal-600" />
                )}
              </div>
              <div className="text-xl font-semibold text-slate-900 tabular-nums mt-1">
                {v}
              </div>
              {d !== null ? (
                <div
                  className={`text-[11px] font-semibold tabular-nums ${
                    d >= 0 ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {formatDeltaPercent(d)}
                </div>
              ) : (
                <div className="text-[10px] text-slate-400">
                  Avg {props.current.avgSessionSec}s session
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Interactive Chart Responding Directly to Top KPI Cards */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-slate-900">
            GA4 Daily {activeMetricLabel} vs Previous Period
          </h2>
          <Link
            href={`/sites/${props.siteId}/ga4/sessions?days=${props.days}`}
            className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"
          >
            Open dedicated Sessions view <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <TrendChart data={chartData} />
      </div>

      {/* GA4 Native Dimension Switcher + Regex Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
            <Layers className="h-3.5 w-3.5 text-teal-600" /> Primary Dimension:
          </span>
          <select
            value={primaryDim}
            onChange={(e) => setPrimaryDim(e.target.value as PrimaryDim)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 cursor-pointer"
          >
            <option value="channel">Channel Group ({props.channels.length})</option>
            <option value="sourceMedium">Source / Medium ({props.sourceMediums.length})</option>
            <option value="landingPage">Landing Page Path ({props.landingPages.length})</option>
            <option value="pageTitle">Page Title ({props.landingPages.length})</option>
            <option value="notFound">404 / Not-Found Pages ({props.notFoundPages.length})</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-slate-500">
            <Filter className="h-3.5 w-3.5" /> Filter:
          </span>
          <select
            value={filterOp}
            onChange={(e) => setFilterOp(e.target.value as "contains" | "not_contains" | "regex")}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
          >
            <option value="contains">Contains</option>
            <option value="not_contains">Excludes</option>
            <option value="regex">Regex</option>
          </select>
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="e.g. organic|chatgpt or /blog/"
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs w-52 focus:border-teal-500 focus:outline-none"
          />
        </div>
      </div>

      {/* GA4 Explorer Table with "+ Columns" Secondary Dimensions, Filter & Sort */}
      <DataExplorerTable
        title={`GA4 ${
          primaryDim === "channel"
            ? "Channels"
            : primaryDim === "sourceMedium"
              ? "Source / Medium"
              : primaryDim === "pageTitle"
                ? "Page Titles"
                : primaryDim === "notFound"
                  ? "404 Landing Pages"
                  : "Landing Pages"
        }`}
        defaultSortKey="sessions"
        searchPlaceholder="Quick search rows..."
        exportFilename={`oplus-ga4-${primaryDim}-${props.days}d.csv`}
        filterPills={[
          { id: "events", label: "With Key Events", field: "keyEvents", op: "gt", value: 0 },
          { id: "rising", label: "Rising", field: "deltaPct", op: "gt", value: 0 },
        ]}
        columns={[
          {
            key: "primary",
            label:
              primaryDim === "channel"
                ? "Channel"
                : primaryDim === "sourceMedium"
                  ? "Source / Medium"
                  : primaryDim === "pageTitle"
                    ? "Page Title"
                    : "Landing Page Path",
            align: "left",
            format: primaryDim === "landingPage" || primaryDim === "notFound" ? "mono" : "text",
          },
          { key: "sessions", label: "Sessions", align: "right", format: "number" },
          { key: "share", label: "Share", align: "right", format: "percent" },
          { key: "keyEvents", label: "Key Events", align: "right", format: "number" },
          { key: "deltaPct", label: "Change %", align: "right", format: "delta", secondary: true },
          { key: "convRate", label: "Event Rate", align: "right", format: "percent", secondary: true },
          {
            key: "secondarySource",
            label:
              primaryDim === "channel"
                ? "Top Source / Medium"
                : primaryDim === "sourceMedium"
                  ? "Channel Group"
                  : primaryDim === "pageTitle"
                    ? "Landing Page Path"
                    : "Page Title",
            align: "left",
            secondary: true,
          },
          { key: "secondaryLanding", label: "Landing Page / Date", align: "left", format: "mono", secondary: true },
          { key: "engagementRate", label: "Site Engagement", align: "right", format: "percent", secondary: true },
          { key: "avgSessionSec", label: "Avg Session", align: "right", secondary: true },
        ]}
        rows={explorerRows}
      />
    </div>
  );
}
