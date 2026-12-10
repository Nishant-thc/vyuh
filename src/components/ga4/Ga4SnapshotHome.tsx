"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { TrendChart } from "@/components/TrendChart";
import { CardExportButtons } from "@/components/CardExportButtons";
import { formatDeltaPercent, formatNumber, formatPercent } from "@/lib/utils";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Globe,
  MonitorSmartphone,
  Sparkles,
} from "lucide-react";

type HeroMetricKey = "users" | "sessions" | "views" | "keyEvents";

export interface Ga4SnapshotProps {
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

const DONUT_COLORS = ["#0D9488", "#4F46E5", "#0284C7", "#D97706", "#059669", "#64748B"];

export function Ga4SnapshotHome(props: Ga4SnapshotProps) {
  const [heroMetric, setHeroMetric] = useState<HeroMetricKey>("sessions");
  const [acqMetric, setAcqMetric] = useState<"sessions" | "keyEvents">("sessions");
  const [acqDim, setAcqDim] = useState<"channel" | "sourceMedium">("channel");
  const [pageDim, setPageDim] = useState<"path" | "title">("path");
  const [hoveredDonut, setHoveredDonut] = useState<number | null>(null);
  const [geoDim, setGeoDim] = useState<"country" | "city">("country");
  const [geoRows, setGeoRows] = useState<Array<{ primary: string; sessions: number; users: number }>>([]);
  const [deviceRows, setDeviceRows] = useState<Array<{ primary: string; sessions: number; users: number }>>([]);

  // Lazy-fetch live GA4 Geography & Device breakdown so initial page render stays instant
  useEffect(() => {
    let cancelled = false;
    fetch("/api/ga4/explore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId: props.siteId, primaryDimension: geoDim, days: props.days }),
    })
      .then((r) => r.json())
      .then((j: { live?: boolean; rows?: Array<{ primary: string; sessions: number; users: number }> }) => {
        if (!cancelled && j.live && Array.isArray(j.rows)) setGeoRows(j.rows.slice(0, 6));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [props.siteId, props.days, geoDim]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/ga4/explore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId: props.siteId, primaryDimension: "deviceCategory", days: props.days }),
    })
      .then((r) => r.json())
      .then((j: { live?: boolean; rows?: Array<{ primary: string; sessions: number; users: number }> }) => {
        if (!cancelled && j.live && Array.isArray(j.rows)) setDeviceRows(j.rows.slice(0, 4));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [props.siteId, props.days]);

  // Hero Metric-Tabbed Line Chart (GA4 Home style — updates in place!)
  const heroChartData = useMemo(() => {
    return props.dailyMetrics.map((d) => ({
      date: d.date,
      clicks:
        heroMetric === "users"
          ? d.users
          : heroMetric === "sessions"
            ? d.sessions
            : heroMetric === "views"
              ? d.views
              : d.keyEvents,
      impressions: d.views,
      weightedPosition: 0,
      isProvisional: false,
      previousClicks:
        heroMetric === "users"
          ? d.prevUsers
          : heroMetric === "sessions"
            ? d.prevSessions
            : heroMetric === "views"
              ? d.prevViews
              : d.prevKeyEvents,
    }));
  }, [props.dailyMetrics, heroMetric]);

  // Rolling 30d / 7d / 1d activity pulse (GA4 Snapshot style)
  const pulse30d = props.dailyMetrics.reduce((s, d) => s + d.users, 0);
  const pulse7d = props.dailyMetrics.slice(-7).reduce((s, d) => s + d.users, 0);
  const pulse1d = props.dailyMetrics.slice(-1)[0]?.users ?? 0;
  const recentBars = props.dailyMetrics.slice(-20);
  const maxRecentBar = Math.max(1, ...recentBars.map((d) => d.sessions));

  // Acquisition card rows based on in-card dropdowns
  const acqRows = useMemo(() => {
    if (acqDim === "channel") {
      return props.channels
        .map((c) => ({
          label: c.name,
          value: acqMetric === "keyEvents" ? c.keyEvents : c.sessions,
          delta: c.deltaPct,
          isAi: c.name === "AI Referral",
        }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 6);
    }
    return props.sourceMediums
      .map((s) => ({
        label: s.sourceMedium,
        value: acqMetric === "keyEvents" ? s.keyEvents : s.sessions,
        delta: s.deltaPct,
        isAi: s.isAiReferral,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [acqDim, acqMetric, props.channels, props.sourceMediums]);
  const maxAcqVal = Math.max(1, ...acqRows.map((r) => r.value));

  // Aggregated Landing Pages (switchable Path vs Page Title inside card!)
  const topPages = useMemo(() => {
    const map = new Map<string, { label: string; sessions: number; keyEvents: number }>();
    for (const p of props.landingPages) {
      const k = pageDim === "title" ? p.pageTitle : p.pagePath;
      const cur = map.get(k) ?? { label: k, sessions: 0, keyEvents: 0 };
      cur.sessions += p.sessions;
      cur.keyEvents += p.keyEvents;
      map.set(k, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 7);
  }, [props.landingPages, pageDim]);
  const maxPageSessions = Math.max(1, ...topPages.map((p) => p.sessions));

  // SVG Donut segments for Channel Share
  const donutSegments = useMemo(() => {
    const top = props.channels.slice(0, 6);
    const total = Math.max(1, top.reduce((s, c) => s + c.sessions, 0));
    let acc = 0;
    return top.map((c, idx) => {
      const pct = c.sessions / total;
      const start = acc;
      acc += pct;
      return {
        name: c.name,
        sessions: c.sessions,
        pct,
        start,
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
      };
    });
  }, [props.channels]);

  const heroTabs: Array<{
    key: HeroMetricKey;
    label: string;
    value: string;
    delta: number;
  }> = [
    { key: "sessions", label: "Sessions", value: formatNumber(props.current.sessions), delta: props.deltas.sessionsPct },
    { key: "users", label: "Active users", value: formatNumber(props.current.users), delta: props.deltas.usersPct },
    { key: "views", label: "Views", value: formatNumber(props.current.views), delta: props.deltas.viewsPct },
    { key: "keyEvents", label: "Key events", value: formatNumber(props.current.keyEvents), delta: props.deltas.keyEventsPct },
  ];

  return (
    <div className="space-y-5">
      {/* GA4 Snapshot Top Chip Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white border border-slate-200 rounded-xl px-4 py-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-900 font-semibold text-[11px]">
            <span className="h-2 w-2 rounded-full bg-teal-600" /> All Users
          </span>
          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
            <CheckCircle2 className="h-3.5 w-3.5" /> 100% of synced GA4 data
          </span>
          <span className="text-slate-400">·</span>
          <span className="text-slate-600">
            {props.dateRange} vs {props.comparisonRange}
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="text-slate-400 hidden sm:inline">
            {props.ga4Property ?? "GA4 Stream"}
          </span>
          <CardExportButtons siteId={props.siteId} dataset="ga4_channels" days={props.days} />
        </div>
      </div>

      {/* ROW 1: GA4 HOME HERO (2/3 Metric-Tabbed Comparison Chart + 1/3 Activity Pulse Mini-Bar) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 2/3 Metric-Tabbed Card */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden flex flex-col justify-between">
          <div>
            {/* 4 GA4-Style Metric Tabs with Top Accent Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 border-b border-slate-200">
              {heroTabs.map((t) => {
                const active = heroMetric === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setHeroMetric(t.key)}
                    className={`text-left px-4 py-3.5 border-t-2 transition-colors cursor-pointer ${
                      active
                        ? "border-t-teal-600 bg-teal-50/30"
                        : "border-t-transparent hover:bg-slate-50"
                    }`}
                  >
                    <div className="text-[11px] font-medium text-slate-500">{t.label}</div>
                    <div className="text-2xl font-semibold text-slate-900 tabular-nums mt-0.5">
                      {t.value}
                    </div>
                    <div
                      className={`text-[11px] font-semibold tabular-nums mt-0.5 ${
                        t.delta >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatDeltaPercent(t.delta)}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="p-5">
              <TrendChart data={heroChartData} />
            </div>
          </div>

          <div className="px-5 py-2.5 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs">
            <span className="text-slate-500">
              Engagement rate: <strong className="text-slate-800">{formatPercent(props.current.engagementRate)}</strong> · Avg session:{" "}
              <strong className="text-slate-800">{props.current.avgSessionSec}s</strong>
            </span>
            <Link
              href={`/sites/${props.siteId}/ga4/sessions?days=${props.days}`}
              className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-800"
            >
              View sessions report <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* 1/3 Activity Pulse + Vertical Mini Bar Chart Card */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl shadow-2xs flex flex-col justify-between">
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-teal-600" />
                User activity over time
              </span>
              <span className="text-[11px] font-semibold text-indigo-700">
                ${formatNumber(Math.round(props.current.revenue))} rev
              </span>
            </div>

            {/* 30d / 7d / 1d Rolling KPI Legend (GA4 Snapshot style) */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-lg bg-teal-50/60 border border-teal-100">
                <div className="text-[10px] font-semibold text-teal-800 uppercase">Window</div>
                <div className="text-lg font-semibold tabular-nums text-slate-900 mt-0.5">
                  {formatNumber(pulse30d)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-indigo-50/60 border border-indigo-100">
                <div className="text-[10px] font-semibold text-indigo-800 uppercase">7 Days</div>
                <div className="text-lg font-semibold tabular-nums text-slate-900 mt-0.5">
                  {formatNumber(pulse7d)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-amber-50/60 border border-amber-100">
                <div className="text-[10px] font-semibold text-amber-800 uppercase">Latest Day</div>
                <div className="text-lg font-semibold tabular-nums text-slate-900 mt-0.5">
                  {formatNumber(pulse1d)}
                </div>
              </div>
            </div>

            {/* Vertical Mini Bar Chart (GA4 Realtime-style bars) */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase text-slate-400">
                Sessions per day (last {recentBars.length} days)
              </div>
              <div className="h-24 flex items-end gap-1 border-b border-slate-200 pb-1">
                {recentBars.map((d) => (
                  <div
                    key={d.date}
                    title={`${d.date}: ${formatNumber(d.sessions)} sessions · ${formatNumber(d.users)} users`}
                    className="flex-1 h-full flex flex-col justify-end group"
                  >
                    <div
                      className="w-full rounded-t-xs bg-teal-600/85 group-hover:bg-teal-700 transition-colors"
                      style={{ height: `${Math.max(8, Math.round((d.sessions / maxRecentBar) * 100))}%` }}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="px-5 py-2.5 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs">
            <span className="text-slate-500">AI Referrals: {formatNumber(props.aiReferralSessions)}</span>
            <Link
              href={`/sites/${props.siteId}/ga4/ai-referrals?days=${props.days}`}
              className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-800"
            >
              View AI referrals <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* ROW 2: DIVERSE VISUALIZATIONS (In-Card Dropdown Bar List + SVG Donut Channel Mix) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Horizontal Bar List with In-Card Metric & Dimension Dropdowns */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-2xs flex flex-col justify-between">
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-slate-900">
                <select
                  value={acqMetric}
                  onChange={(e) => setAcqMetric(e.target.value as "sessions" | "keyEvents")}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-teal-800 cursor-pointer"
                >
                  <option value="sessions">Sessions</option>
                  <option value="keyEvents">Key events</option>
                </select>
                <span className="text-xs font-normal text-slate-500">by</span>
                <select
                  value={acqDim}
                  onChange={(e) => setAcqDim(e.target.value as "channel" | "sourceMedium")}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="channel">Session primary channel group</option>
                  <option value="sourceMedium">Session source / medium</option>
                </select>
              </div>
              <span className="text-[11px] text-slate-400">Top 6</span>
            </div>

            {acqRows.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">No acquisition rows synced for this window.</p>
            ) : (
              <div className="space-y-2.5">
                {acqRows.map((r) => (
                  <div key={r.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800 flex items-center gap-1.5 truncate pr-2">
                        {r.label}
                        {r.isAi && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-semibold">
                            AI
                          </span>
                        )}
                      </span>
                      <span className="tabular-nums flex items-center gap-2 shrink-0">
                        <strong className="text-slate-900">{formatNumber(r.value)}</strong>
                        <span
                          className={`text-[11px] font-semibold ${
                            r.delta >= 0 ? "text-emerald-700" : "text-rose-700"
                          }`}
                        >
                          {formatDeltaPercent(r.delta)}
                        </span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${r.isAi ? "bg-indigo-600" : "bg-teal-600"}`}
                        style={{ width: `${Math.max(3, (r.value / maxAcqVal) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="px-5 py-2.5 border-t border-slate-100 bg-slate-50/50 flex justify-end text-xs">
            <Link
              href={`/sites/${props.siteId}/ga4/${acqDim === "channel" ? "channels" : "source-medium"}?days=${props.days}`}
              className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-800"
            >
              View traffic acquisition <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* SVG Donut Chart Card — Channel Share Mix */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-2xs flex flex-col justify-between">
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Channel Mix Share</h2>
              <span className="text-[11px] text-slate-400">Hover slice</span>
            </div>

            {donutSegments.length === 0 ? (
              <p className="text-xs text-slate-500 py-6">No channel distribution available yet.</p>
            ) : (
              <div className="flex items-center gap-5">
                <div className="relative h-36 w-36 shrink-0">
                  <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
                    {donutSegments.map((seg, i) => {
                      const dash = seg.pct * 100;
                      const offset = -seg.start * 100;
                      const isHov = hoveredDonut === i;
                      return (
                        <circle
                          key={seg.name}
                          cx="18"
                          cy="18"
                          r="15.915"
                          fill="transparent"
                          stroke={seg.color}
                          strokeWidth={isHov ? "4.6" : "3.6"}
                          strokeDasharray={`${dash} ${100 - dash}`}
                          strokeDashoffset={offset}
                          className="transition-all cursor-pointer"
                          onMouseEnter={() => setHoveredDonut(i)}
                          onMouseLeave={() => setHoveredDonut(null)}
                        />
                      );
                    })}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                    <div className="text-sm font-semibold tabular-nums text-slate-900">
                      {hoveredDonut !== null && donutSegments[hoveredDonut]
                        ? `${Math.round(donutSegments[hoveredDonut].pct * 100)}%`
                        : formatNumber(props.current.sessions)}
                    </div>
                    <div className="text-[10px] text-slate-500 max-w-[80px] truncate">
                      {hoveredDonut !== null && donutSegments[hoveredDonut]
                        ? donutSegments[hoveredDonut].name
                        : "Sessions"}
                    </div>
                  </div>
                </div>

                <div className="flex-1 space-y-1.5 text-xs min-w-0">
                  {donutSegments.map((seg, i) => (
                    <div
                      key={seg.name}
                      onMouseEnter={() => setHoveredDonut(i)}
                      onMouseLeave={() => setHoveredDonut(null)}
                      className={`flex items-center justify-between gap-2 px-1.5 py-0.5 rounded cursor-pointer ${
                        hoveredDonut === i ? "bg-slate-100" : ""
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate text-slate-700">
                        <span
                          className="h-2.5 w-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: seg.color }}
                        />
                        <span className="truncate">{seg.name}</span>
                      </span>
                      <span className="tabular-nums font-semibold text-slate-900 shrink-0">
                        {Math.round(seg.pct * 100)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="px-5 py-2.5 border-t border-slate-100 bg-slate-50/50 flex justify-end text-xs">
            <Link
              href={`/sites/${props.siteId}/ga4/source-medium?days=${props.days}`}
              className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-800"
            >
              View source / medium <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* ROW 3: LANDING PAGES (PATH/TITLE DROPDOWN) + 404 & KEY EVENTS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-2xs flex flex-col justify-between">
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <span>Sessions by</span>
                <select
                  value={pageDim}
                  onChange={(e) => setPageDim(e.target.value as "path" | "title")}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-teal-800 cursor-pointer"
                >
                  <option value="path">Landing page</option>
                  <option value="title">Page title</option>
                </select>
              </div>
              <span className="text-[11px] text-slate-400">Top 7</span>
            </div>

            <div className="space-y-2 text-xs">
              {topPages.map((p) => (
                <div key={p.label} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`truncate text-slate-800 ${
                        pageDim === "path" ? "font-mono text-[11px]" : "font-medium"
                      }`}
                      title={p.label}
                    >
                      {p.label}
                    </span>
                    <span className="tabular-nums font-semibold text-slate-900 shrink-0">
                      {formatNumber(p.sessions)}
                    </span>
                  </div>
                  <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-sky-600 rounded-full"
                      style={{ width: `${Math.max(3, (p.sessions / maxPageSessions) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="px-5 py-2.5 border-t border-slate-100 bg-slate-50/50 flex justify-end text-xs">
            <Link
              href={`/sites/${props.siteId}/ga4/landing-pages?days=${props.days}`}
              className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-800"
            >
              View landing pages explorer <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 grid grid-cols-1 gap-4">
          <Link
            href={`/sites/${props.siteId}/ga4/key-events?days=${props.days}`}
            className="group bg-white border border-slate-200 rounded-xl p-5 shadow-2xs hover:border-teal-500 transition-all flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-emerald-600" />
                Key Events &amp; Conversions
              </span>
              <span className="text-xs font-semibold text-teal-700 group-hover:underline">
                View key events →
              </span>
            </div>
            <div className="text-2xl font-semibold tabular-nums text-emerald-700">
              {formatNumber(props.current.keyEvents)}
            </div>
            <p className="text-xs text-slate-500">
              {props.current.keyEvents > 0
                ? `${formatDeltaPercent(props.deltas.keyEventsPct)} vs prior period across all channels.`
                : "No GA4 Key Events triggered in this window. Mark conversions in GA4 to track them here."}
            </p>
          </Link>

          <Link
            href={`/sites/${props.siteId}/ga4/not-found?days=${props.days}`}
            className="group bg-white border border-slate-200 rounded-xl p-5 shadow-2xs hover:border-teal-500 transition-all flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-rose-600" />
                404 / Not-Found Landing Pages
              </span>
              <span className="text-xs font-semibold text-teal-700 group-hover:underline">
                View 404s →
              </span>
            </div>
            <div className="text-2xl font-semibold tabular-nums text-rose-700">
              {props.notFoundPages.length}
            </div>
            <p className="text-xs text-slate-500">
              {props.notFoundPages.length > 0
                ? "Broken landing URLs receiving active GA4 sessions."
                : "Clean! No 404 landing pages detected in GA4 for this period."}
            </p>
          </Link>
        </div>
      </div>

      {/* Row 4: Live GA4 Geography (Country / City) & Device Category Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-2xs flex flex-col justify-between overflow-hidden">
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Globe className="h-4 w-4 text-teal-600" />
                <span>Sessions by</span>
                <select
                  value={geoDim}
                  onChange={(e) => setGeoDim(e.target.value as "country" | "city")}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-teal-800 cursor-pointer"
                >
                  <option value="country">Country</option>
                  <option value="city">City</option>
                </select>
              </div>
              <span className="text-[11px] text-slate-400">Live GA4 API</span>
            </div>

            {geoRows.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Loading live GA4 {geoDim} breakdown…</p>
            ) : (
              <div className="space-y-2 text-xs">
                {geoRows.map((g) => {
                  const maxG = Math.max(1, geoRows[0]?.sessions ?? 1);
                  return (
                    <div key={g.primary} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-800 truncate">{g.primary}</span>
                        <span className="tabular-nums font-semibold text-slate-900">
                          {formatNumber(g.sessions)}
                        </span>
                      </div>
                      <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-indigo-500 rounded-full"
                          style={{ width: `${Math.max(4, (g.sessions / maxG) * 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="px-5 py-2.5 border-t border-slate-100 bg-slate-50/50 flex justify-end text-xs">
            <Link
              href={`/sites/${props.siteId}/ga4/channels?days=${props.days}`}
              className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-800"
            >
              Explore geography &amp; cross-dimensions <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-2xs flex flex-col justify-between overflow-hidden">
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <MonitorSmartphone className="h-4 w-4 text-teal-600" />
                Sessions by Device Category
              </span>
              <span className="text-[11px] text-slate-400">Live GA4 API</span>
            </div>

            {deviceRows.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Loading live GA4 devices…</p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {deviceRows.map((d) => {
                  const totalD = Math.max(
                    1,
                    deviceRows.reduce((s, r) => s + r.sessions, 0)
                  );
                  const pct = Math.round((d.sessions / totalD) * 100);
                  return (
                    <div key={d.primary} className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-800 capitalize">{d.primary}</span>
                        <span className="tabular-nums text-slate-700">
                          <strong className="text-slate-900">{formatNumber(d.sessions)}</strong> ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-teal-600 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="px-5 py-2.5 border-t border-slate-100 bg-slate-50/50 flex justify-end text-xs">
            <Link
              href={`/sites/${props.siteId}/ga4/sessions?days=${props.days}`}
              className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-800"
            >
              Open full device explorer <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
