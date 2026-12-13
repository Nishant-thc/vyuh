"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { TrendChart, type DailyPoint } from "@/components/TrendChart";
import type { PortfolioSiteRow } from "@/lib/semantic/queries";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  LayoutGrid,
  List,
  Pin,
  Search,
} from "lucide-react";

function MiniSparkline({
  points,
  declining,
}: {
  points: Array<{ clicks: number; previousClicks: number | null }>;
  declining: boolean;
}) {
  if (points.length < 2) return null;
  const w = 260;
  const h = 44;
  const allVals = points.flatMap((p) =>
    p.previousClicks !== null ? [p.clicks, p.previousClicks] : [p.clicks]
  );
  const min = Math.min(...allVals) * 0.92;
  const max = Math.max(...allVals) * 1.05 || 1;
  const range = Math.max(1, max - min);

  const toPath = (vals: Array<number | null>) =>
    vals
      .map((v, i) => {
        if (v === null) return "";
        const x = (i / (points.length - 1)) * w;
        const y = h - ((v - min) / range) * (h - 6) - 3;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .filter(Boolean)
      .join(" ");

  const curPath = toPath(points.map((p) => p.clicks));
  const prevPath = toPath(points.map((p) => p.previousClicks));

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full h-11 overflow-visible"
      aria-hidden="true"
    >
      {prevPath && (
        <path
          d={prevPath}
          fill="none"
          stroke="#cbd5e1"
          strokeWidth="1.25"
          strokeDasharray="3 3"
        />
      )}
      <path
        d={curPath}
        fill="none"
        stroke={declining ? "#e11d48" : "#0d9488"}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface AttentionAlert {
  id: string;
  siteId: string;
  clientName: string;
  hostname: string;
  title: string;
  severity: string;
  category: string;
}

export function PortfolioView({
  sites,
  aggregateSeries,
  totals,
  openAlerts,
  dateRange,
  comparisonRange,
}: {
  sites: PortfolioSiteRow[];
  aggregateSeries: DailyPoint[];
  totals: {
    siteCount: number;
    clientCount: number;
    clicks: number;
    impressions: number;
    clicksDeltaPct: number;
    openAlertsCount: number;
  };
  openAlerts: AttentionAlert[];
  dateRange: string;
  comparisonRange: string;
}) {
  const [group, setGroup] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "Growing" | "Steady" | "Declining"
  >("ALL");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [search, setSearch] = useState("");

  const groups = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sites) {
      map.set(s.groupName, (map.get(s.groupName) ?? 0) + 1);
    }
    return Array.from(map.entries());
  }, [sites]);

  const counts = useMemo(
    () => ({
      all: sites.length,
      growing: sites.filter((s) => s.trendStatus === "Growing").length,
      steady: sites.filter((s) => s.trendStatus === "Steady").length,
      declining: sites.filter((s) => s.trendStatus === "Declining").length,
    }),
    [sites]
  );

  const filtered = useMemo(() => {
    return sites
      .filter((s) => (group === "ALL" ? true : s.groupName === group))
      .filter((s) =>
        statusFilter === "ALL" ? true : s.trendStatus === statusFilter
      )
      .filter((s) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          s.clientName.toLowerCase().includes(q) ||
          s.hostname.toLowerCase().includes(q) ||
          s.groupName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return a.clicksDeltaPct - b.clicksDeltaPct;
      });
  }, [sites, group, statusFilter, search]);

  return (
    <div className="space-y-5">
      {/* Group Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setGroup("ALL")}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
            group === "ALL"
              ? "bg-slate-900 text-white border-slate-900"
              : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
          }`}
        >
          All sites ({sites.length})
        </button>
        {groups.map(([g, count]) => (
          <button
            key={g}
            type="button"
            onClick={() => setGroup(g)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              group === g
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
            }`}
          >
            {g} ({count})
          </button>
        ))}
      </div>

      {/* Aggregate Portfolio Performance Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-4">
          <div className="flex flex-wrap items-baseline gap-6">
            <div>
              <div className="text-xs font-medium text-slate-500">
                All {totals.siteCount} Authorized Sites · Finalised Clicks (28d)
              </div>
              <div className="flex items-baseline gap-2.5 mt-1">
                <span className="text-3xl font-semibold tracking-tight text-slate-900 tabular-nums">
                  {formatNumber(totals.clicks)}
                </span>
                <span
                  className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                    totals.clicksDeltaPct >= 0
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-rose-50 text-rose-700"
                  }`}
                >
                  {formatDeltaPercent(totals.clicksDeltaPct)} vs previous period
                </span>
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500">Impressions</div>
              <div className="text-xl font-semibold text-slate-800 tabular-nums mt-1">
                {formatNumber(totals.impressions)}
              </div>
            </div>
          </div>
          <div className="text-xs text-slate-500">
            {dateRange} vs {comparisonRange}
          </div>
        </div>
        <TrendChart data={aggregateSeries} />
      </div>

      {/* Needs Attention Horizontal Strip */}
      {openAlerts.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              Needs Attention ({openAlerts.length} open SEO alerts)
            </div>
            <Link
              href="/alerts"
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              See all alerts →
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {openAlerts.slice(0, 4).map((a) => (
              <Link
                key={a.id}
                href={`/sites/${a.siteId}/alerts`}
                className="p-3 rounded-lg border border-slate-200 bg-slate-50/60 hover:border-teal-400 hover:bg-white transition-colors flex flex-col justify-between gap-2"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 truncate">
                      {a.hostname}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${
                        a.category === "GOOD_NEWS"
                          ? "bg-emerald-100 text-emerald-800"
                          : a.severity === "CRITICAL"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {a.category === "GOOD_NEWS" ? "Good news" : "Needs a look"}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 line-clamp-2 leading-snug">
                    {a.title}
                  </div>
                </div>
                <span className="text-[11px] font-medium text-teal-700">
                  Open project alert →
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Search, Status Filter & Cards/Table Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search clients, hostnames, or groups..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 text-xs">
            {(
              [
                ["ALL", `All ${counts.all}`],
                ["Growing", `Growing ${counts.growing}`],
                ["Steady", `Steady ${counts.steady}`],
                ["Declining", `Declining ${counts.declining}`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  statusFilter === key
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                viewMode === "cards"
                  ? "bg-teal-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Cards
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                viewMode === "table"
                  ? "bg-teal-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <List className="h-3.5 w-3.5" /> Table
            </button>
          </div>
        </div>
      </div>

      {/* Cards Grid or Dense Table */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          No sites match your current filters.
        </div>
      ) : viewMode === "cards" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {filtered.map((s) => (
            <Link
              key={s.siteId}
              href={`/sites/${s.siteId}`}
              className="group bg-white border border-slate-200 rounded-xl p-4 shadow-2xs hover:border-teal-500 hover:shadow-sm transition-all flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {s.pinned && (
                        <Pin className="h-3 w-3 text-teal-600 shrink-0" />
                      )}
                      <span
                        className="text-sm font-semibold text-slate-900 truncate group-hover:text-teal-700 font-mono"
                        title={s.gscProperty || s.hostname}
                      >
                        {s.gscProperty || s.hostname}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {s.clientName}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                      s.trendStatus === "Growing"
                        ? "bg-emerald-50 text-emerald-700"
                        : s.trendStatus === "Declining"
                          ? "bg-rose-50 text-rose-700"
                          : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {s.trendStatus}
                  </span>
                </div>

                <div>
                  <div className="flex items-baseline justify-between">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                        {formatNumber(s.current.clicks)}
                      </span>
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          s.clicksDeltaPct >= 0
                            ? "text-emerald-700"
                            : "text-rose-700"
                        }`}
                      >
                        {formatDeltaPercent(s.clicksDeltaPct)}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      vs {formatNumber(s.previous.clicks)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    More clicks than previous period on{" "}
                    <strong className="text-slate-700">
                      {s.daysBetterThanPrev} of {s.sparkline.length}
                    </strong>{" "}
                    days
                  </div>
                </div>

                <MiniSparkline
                  points={s.sparkline}
                  declining={s.trendStatus === "Declining"}
                />
              </div>

              <div className="pt-2.5 border-t border-slate-100 grid grid-cols-3 gap-2 text-[11px] tabular-nums">
                <div>
                  <div className="text-slate-400">Impr.</div>
                  <div className="font-semibold text-slate-800">
                    {formatNumber(s.current.impressions)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">CTR</div>
                  <div className="font-semibold text-slate-800">
                    {formatPercent(s.current.ctr)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Wtd. Pos</div>
                  <div className="font-semibold text-slate-800">
                    {formatPosition(s.current.weightedPosition)}
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4">Client / Site</th>
                  <th className="py-2.5 px-3 text-right">Clicks (28d)</th>
                  <th className="py-2.5 px-3 text-right">Delta</th>
                  <th className="py-2.5 px-3 text-right">Impressions</th>
                  <th className="py-2.5 px-3 text-right">CTR</th>
                  <th className="py-2.5 px-3 text-right">Wtd. Pos</th>
                  <th className="py-2.5 px-3">Sync</th>
                  <th className="py-2.5 px-3">Alerts</th>
                  <th className="py-2.5 px-4 text-right">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((s) => (
                  <tr key={s.siteId} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <Link
                        href={`/sites/${s.siteId}`}
                        className="font-semibold text-slate-900 hover:text-teal-700"
                      >
                        {s.clientName}
                      </Link>
                      <div className="text-xs text-slate-500">
                        {s.hostname} · {s.groupName}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums font-semibold">
                      {formatNumber(s.current.clicks)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums">
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                          s.clicksDeltaPct >= 0
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {formatDeltaPercent(s.clicksDeltaPct)}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-600">
                      {formatNumber(s.current.impressions)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-slate-600">
                      {formatPercent(s.current.ctr)}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums font-medium">
                      {formatPosition(s.current.weightedPosition)}
                    </td>
                    <td className="py-3 px-3 text-xs">
                      {s.syncStatus === "HEALTHY" ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Healthy
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700">
                          <Clock className="h-3.5 w-3.5" /> {s.syncStatus}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs">
                      {s.openAlertsCount > 0 ? (
                        <span className="font-semibold text-rose-700">
                          {s.openAlertsCount} open
                        </span>
                      ) : (
                        <span className="text-slate-400">None</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Link
                        href={`/sites/${s.siteId}`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
                      >
                        Workspace <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
