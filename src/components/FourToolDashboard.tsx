"use client";

import { useState } from "react";
import Link from "next/link";
import type {
  FourToolPortfolioOverview,
  FourToolSiteOverview,
  ToolDataStatus,
} from "@/lib/semantic/four-tools";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Bot,
  Cloud,
  Compass,
  Globe,
  Info,
  Layers,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

type TabKey = "comparison" | "gsc" | "ga4" | "cloudflare" | "bing";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let val = bytes;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i += 1;
  }
  return `${val.toFixed(val >= 100 ? 0 : 1)} ${units[i]}`;
}

function StatusPill({ status }: { status: ToolDataStatus }) {
  const styles: Record<ToolDataStatus, string> = {
    live: "bg-emerald-50 text-emerald-700 border-emerald-200",
    preliminary: "bg-amber-50 text-amber-800 border-amber-200",
    demo: "bg-indigo-50 text-indigo-700 border-indigo-200",
    syncing: "bg-sky-50 text-sky-700 border-sky-200",
    disconnected: "bg-slate-100 text-slate-600 border-slate-200",
    empty: "bg-slate-100 text-slate-500 border-slate-200",
  };
  const labels: Record<ToolDataStatus, string> = {
    live: "Live",
    preliminary: "Live + Fresh",
    demo: "Demo Data",
    syncing: "Syncing",
    disconnected: "Disconnected",
    empty: "No Data",
  };
  return (
    <span
      className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full border ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

export function FourToolDashboard({
  data,
}: {
  data: FourToolSiteOverview | FourToolPortfolioOverview;
}) {
  const [activeTab, setActiveTab] = useState<TabKey>("comparison");
  const siteId = data.scope === "site" ? data.site.id : null;
  const { gsc, ga4, cloudflare, bing, crossToolComparison: comp } = data;

  const cfStatusTotal = Math.max(
    1,
    cloudflare.metrics.status2xx +
      cloudflare.metrics.status3xx +
      cloudflare.metrics.status4xx +
      cloudflare.metrics.status5xx
  );

  return (
    <section className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-teal-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              All 4 Tools Unified Telemetry (GSC · GA4 · Cloudflare · Bing)
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Source-attributed metrics for{" "}
            <strong className="text-slate-700">{data.dateRange}</strong>
            {gsc.preliminary.daysCount > 0 && (
              <>
                {" "}
                +{" "}
                <span className="text-amber-700 font-medium">
                  {gsc.preliminary.daysCount} fresh/preliminary GSC day(s) (
                  {gsc.preliminary.dateRange})
                </span>
              </>
            )}
            . Click any tool card or tab to inspect breakdowns.
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
          <span>No cross-tool double-counting · RBAC-scoped</span>
        </div>
      </div>

      {/* 4-Tool Summary Cards Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* 1. Google Search Console */}
        <button
          type="button"
          onClick={() => setActiveTab("gsc")}
          className={`text-left bg-white rounded-xl p-4 border transition-all cursor-pointer space-y-2.5 ${
            activeTab === "gsc"
              ? "border-teal-500 ring-2 ring-teal-500/15 shadow-xs"
              : "border-slate-200 hover:border-teal-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="h-6 w-6 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center">
                <Search className="h-3.5 w-3.5" />
              </span>
              <span className="text-xs font-semibold text-slate-900">
                Google Search Console
              </span>
            </div>
            <StatusPill status={gsc.status} />
          </div>

          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {formatNumber(gsc.finalized.clicks)}
              </span>
              <span
                className={`text-[11px] font-semibold tabular-nums ${
                  gsc.finalized.clicksDeltaPct >= 0
                    ? "text-emerald-700"
                    : "text-rose-700"
                }`}
              >
                {formatDeltaPercent(gsc.finalized.clicksDeltaPct)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-1">
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200/70">
                Finalized ({gsc.finalized.daysCount}d)
              </span>
              {gsc.preliminary.daysCount > 0 && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                  +{formatNumber(gsc.preliminary.clicks)} Fresh/Prelim (
                  {gsc.preliminary.daysCount}d)
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100 text-[11px] tabular-nums">
            <div>
              <div className="text-[10px] text-slate-400">Impr.</div>
              <div className="font-semibold text-slate-800">
                {formatNumber(gsc.finalized.impressions)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">CTR</div>
              <div className="font-semibold text-slate-800">
                {formatPercent(gsc.finalized.ctr)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Avg Pos</div>
              <div className="font-semibold text-slate-800">
                #{formatPosition(gsc.finalized.weightedPosition)}
              </div>
            </div>
          </div>
        </button>

        {/* 2. GA4 */}
        <button
          type="button"
          onClick={() => setActiveTab("ga4")}
          className={`text-left bg-white rounded-xl p-4 border transition-all cursor-pointer space-y-2.5 ${
            activeTab === "ga4"
              ? "border-indigo-500 ring-2 ring-indigo-500/15 shadow-xs"
              : "border-slate-200 hover:border-indigo-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="h-6 w-6 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center">
                <BarChart3 className="h-3.5 w-3.5" />
              </span>
              <span className="text-xs font-semibold text-slate-900">
                GA4 Analytics
              </span>
            </div>
            <StatusPill status={ga4.status} />
          </div>

          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {formatNumber(ga4.metrics.organicSessions)}
              </span>
              <span
                className={`text-[11px] font-semibold tabular-nums ${
                  ga4.deltas.sessionsPct >= 0 ? "text-emerald-700" : "text-rose-700"
                }`}
              >
                {formatDeltaPercent(ga4.deltas.sessionsPct)}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              Organic sessions ({ga4.metrics.organicSharePct}% of{" "}
              {formatNumber(ga4.metrics.totalSessions)} total)
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100 text-[11px] tabular-nums">
            <div>
              <div className="text-[10px] text-slate-400">Users</div>
              <div className="font-semibold text-slate-800">
                {formatNumber(ga4.metrics.users)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Engaged</div>
              <div className="font-semibold text-slate-800">
                {formatPercent(ga4.metrics.engagementRate)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Key Events</div>
              <div className="font-semibold text-indigo-700">
                {formatNumber(ga4.metrics.keyEvents)}
              </div>
            </div>
          </div>
        </button>

        {/* 3. Cloudflare */}
        <button
          type="button"
          onClick={() => setActiveTab("cloudflare")}
          className={`text-left bg-white rounded-xl p-4 border transition-all cursor-pointer space-y-2.5 ${
            activeTab === "cloudflare"
              ? "border-orange-500 ring-2 ring-orange-500/15 shadow-xs"
              : "border-slate-200 hover:border-orange-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="h-6 w-6 rounded-lg bg-orange-50 text-orange-700 flex items-center justify-center">
                <Cloud className="h-3.5 w-3.5" />
              </span>
              <span className="text-xs font-semibold text-slate-900">
                Cloudflare Edge
              </span>
            </div>
            <StatusPill status={cloudflare.status} />
          </div>

          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {formatNumber(cloudflare.metrics.totalRequests)}
              </span>
              <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                {formatPercent(cloudflare.metrics.cacheHitRate)} cached
              </span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              Edge hits · {formatBytes(cloudflare.metrics.bandwidthBytes)} ·{" "}
              {cloudflare.metrics.avgEdgeResponseMs}ms avg
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100 text-[11px] tabular-nums">
            <div>
              <div className="text-[10px] text-slate-400">Bot Hits</div>
              <div className="font-semibold text-slate-800">
                {formatNumber(cloudflare.metrics.totalBotRequests)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Uptime</div>
              <div className="font-semibold text-emerald-700">
                {cloudflare.metrics.availabilityPct.toFixed(2)}%
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">4xx / 5xx</div>
              <div className="font-semibold text-rose-700">
                {formatNumber(
                  cloudflare.metrics.status4xx + cloudflare.metrics.status5xx
                )}
              </div>
            </div>
          </div>
        </button>

        {/* 4. Bing Webmaster */}
        <button
          type="button"
          onClick={() => setActiveTab("bing")}
          className={`text-left bg-white rounded-xl p-4 border transition-all cursor-pointer space-y-2.5 ${
            activeTab === "bing"
              ? "border-sky-500 ring-2 ring-sky-500/15 shadow-xs"
              : "border-slate-200 hover:border-sky-300"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="h-6 w-6 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center">
                <Compass className="h-3.5 w-3.5" />
              </span>
              <span className="text-xs font-semibold text-slate-900">
                Bing Webmaster
              </span>
            </div>
            <StatusPill status={bing.status} />
          </div>

          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900 tabular-nums">
                {formatNumber(bing.metrics.clicks)}
              </span>
              <span
                className={`text-[11px] font-semibold tabular-nums ${
                  bing.deltas.clicksPct >= 0 ? "text-emerald-700" : "text-rose-700"
                }`}
              >
                {formatDeltaPercent(bing.deltas.clicksPct)}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {formatNumber(bing.metrics.impressions)} impr · CTR{" "}
              {formatPercent(bing.metrics.ctr)}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100 text-[11px] tabular-nums">
            <div>
              <div className="text-[10px] text-slate-400">Avg Pos</div>
              <div className="font-semibold text-slate-800">
                #{formatPosition(bing.metrics.weightedPosition)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Indexed</div>
              <div className="font-semibold text-slate-800">
                {formatNumber(bing.metrics.inIndex)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Crawl Err</div>
              <div className="font-semibold text-amber-700">
                {formatNumber(bing.metrics.crawlErrors)}
              </div>
            </div>
          </div>
        </button>
      </div>

      {/* Tabbed Breakdown Container */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-1 overflow-x-auto -mb-px">
            {(
              [
                { key: "comparison", label: "Cross-Tool Comparison" },
                {
                  key: "gsc",
                  label: `GSC (Finalized + ${gsc.preliminary.daysCount}d Fresh)`,
                },
                { key: "ga4", label: "GA4 Sessions & Conversions" },
                { key: "cloudflare", label: "Cloudflare Edge & Crawlers" },
                { key: "bing", label: "Bing Queries & Index" },
              ] as Array<{ key: TabKey; label: string }>
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`px-3 py-2 text-xs font-medium border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === t.key
                    ? "border-teal-600 text-teal-800 font-semibold bg-white rounded-t-md"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {siteId && (
            <div className="pb-2 flex items-center gap-2 text-[11px]">
              <Link
                href={`/sites/${siteId}/ga4`}
                className="text-indigo-700 hover:underline font-medium"
              >
                Full GA4 →
              </Link>
              <Link
                href={`/sites/${siteId}/crawlers`}
                className="text-orange-700 hover:underline font-medium"
              >
                Full Cloudflare →
              </Link>
              <Link
                href={`/sites/${siteId}/bing`}
                className="text-sky-700 hover:underline font-medium"
              >
                Full Bing →
              </Link>
            </div>
          )}
        </div>

        <div className="p-4 text-xs">
          {/* TAB 1: CROSS-TOOL COMPARISON */}
          {activeTab === "comparison" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3 rounded-lg bg-teal-50/50 border border-teal-100">
                  <div className="text-[10px] font-semibold uppercase text-teal-800">
                    GSC Search Clicks
                  </div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatNumber(comp.gscFinalizedClicks)}{" "}
                    <span className="text-xs font-medium text-amber-700">
                      (+{formatNumber(comp.gscPreliminaryClicks)} fresh)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    Combined: {formatNumber(comp.gscCombinedClicks)} clicks
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-indigo-50/50 border border-indigo-100">
                  <div className="text-[10px] font-semibold uppercase text-indigo-800">
                    GA4 Organic vs GSC Ratio
                  </div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatNumber(comp.ga4OrganicSessions)} sessions
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    {comp.ga4OrganicToGscClickRatio !== null
                      ? `${comp.ga4OrganicToGscClickRatio}× GA4 organic sessions per GSC click`
                      : "Ratio unavailable"}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-orange-50/50 border border-orange-100">
                  <div className="text-[10px] font-semibold uppercase text-orange-800">
                    Cloudflare Edge &amp; Search Bots
                  </div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatNumber(comp.cloudflareEdgeRequests)} edge hits
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    {formatNumber(comp.cloudflareSearchBotRequests)} search bot hits ·{" "}
                    {formatPercent(comp.cloudflareCacheHitRate)} cache hit
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-sky-50/50 border border-sky-100">
                  <div className="text-[10px] font-semibold uppercase text-sky-800">
                    Bing Search Share
                  </div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatNumber(comp.bingClicks)} Bing clicks
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    {comp.bingToGscClickSharePct !== null
                      ? `${comp.bingToGscClickSharePct}% of combined Google + Bing clicks`
                      : "Bing share unavailable"}
                  </div>
                </div>
              </div>

              {data.scope === "portfolio" && data.perSiteSummary.length > 0 && (
                <div className="overflow-x-auto border border-slate-100 rounded-lg">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="py-2 px-3">Authorized Client</th>
                        <th className="py-2 px-3 text-right">GSC Finalized</th>
                        <th className="py-2 px-3 text-right">GSC Fresh</th>
                        <th className="py-2 px-3 text-right">GA4 Organic</th>
                        <th className="py-2 px-3 text-right">GA4 Key Events</th>
                        <th className="py-2 px-3 text-right">Cloudflare Hits</th>
                        <th className="py-2 px-3 text-right">Cache Hit</th>
                        <th className="py-2 px-3 text-right">Bing Clicks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {data.perSiteSummary.map((s) => (
                        <tr key={s.siteId} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3">
                            <Link
                              href={`/sites/${s.siteId}`}
                              className="font-semibold text-slate-900 hover:text-teal-700 inline-flex items-center gap-1"
                            >
                              {s.clientName}
                              <ArrowUpRight className="h-3 w-3 text-slate-400" />
                            </Link>
                            <div className="text-[10px] text-slate-400">{s.hostname}</div>
                          </td>
                          <td className="py-2 px-3 text-right font-semibold text-slate-900">
                            {formatNumber(s.gscFinalizedClicks)}
                          </td>
                          <td className="py-2 px-3 text-right text-amber-700 font-medium">
                            +{formatNumber(s.gscPreliminaryClicks)}
                          </td>
                          <td className="py-2 px-3 text-right text-indigo-700 font-medium">
                            {formatNumber(s.ga4OrganicSessions)}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-700">
                            {formatNumber(s.ga4KeyEvents)}
                          </td>
                          <td className="py-2 px-3 text-right text-orange-700 font-medium">
                            {formatNumber(s.cloudflareEdgeRequests)}
                          </td>
                          <td className="py-2 px-3 text-right text-emerald-700">
                            {formatPercent(s.cloudflareCacheHitRate)}
                          </td>
                          <td className="py-2 px-3 text-right text-sky-700 font-semibold">
                            {formatNumber(s.bingClicks)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <Info className="h-3 w-3 text-teal-600" /> Source Attribution &amp;
                  Reconciliation
                </div>
                <ul className="list-disc pl-4 text-[11px] text-slate-600 space-y-0.5">
                  {comp.reconciliationNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* TAB 2: GOOGLE SEARCH CONSOLE (FINALIZED + FRESH/PRELIMINARY) */}
          {activeTab === "gsc" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3 rounded-lg bg-teal-50/50 border border-teal-200/70 space-y-1">
                  <div className="text-[10px] font-semibold uppercase text-teal-800">
                    Finalized GSC ({gsc.finalized.daysCount} days)
                  </div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums">
                    {formatNumber(gsc.finalized.clicks)} clicks
                  </div>
                  <div className="text-[11px] text-slate-600 tabular-nums">
                    {formatNumber(gsc.finalized.impressions)} impr · CTR{" "}
                    {formatPercent(gsc.finalized.ctr)} · Pos #
                    {formatPosition(gsc.finalized.weightedPosition)}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Window: {gsc.finalized.dateRange}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200 space-y-1">
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase text-amber-800">
                    <Sparkles className="h-3 w-3" /> Fresh / Preliminary GSC (
                    {gsc.preliminary.daysCount} days)
                  </div>
                  <div className="text-lg font-bold text-amber-950 tabular-nums">
                    {formatNumber(gsc.preliminary.clicks)} clicks
                  </div>
                  <div className="text-[11px] text-amber-900 tabular-nums">
                    {formatNumber(gsc.preliminary.impressions)} impr · CTR{" "}
                    {formatPercent(gsc.preliminary.ctr)} · Pos #
                    {formatPosition(gsc.preliminary.weightedPosition)}
                  </div>
                  <div className="text-[10px] text-amber-800">
                    Dates:{" "}
                    {gsc.preliminary.dates.length > 0
                      ? gsc.preliminary.dates.join(", ")
                      : "None in window"}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-[10px] font-semibold uppercase text-slate-600">
                    Combined All-State ({gsc.combined.daysCount} days)
                  </div>
                  <div className="text-lg font-bold text-slate-900 tabular-nums">
                    {formatNumber(gsc.combined.clicks)} clicks
                  </div>
                  <div className="text-[11px] text-slate-600 tabular-nums">
                    {formatNumber(gsc.combined.impressions)} impr · CTR{" "}
                    {formatPercent(gsc.combined.ctr)}
                  </div>
                  <div className="text-[10px] text-slate-500">{gsc.combined.note}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <div className="text-[11px] font-semibold text-slate-800 mb-2">
                    Top GSC Queries (Finalized + Fresh)
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg">
                    {gsc.topQueries.slice(0, 6).map((q) => (
                      <div
                        key={q.query}
                        className="px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className="font-medium text-slate-800 truncate">
                            {q.query}
                          </span>
                          {q.hasPreliminaryData && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                              +Fresh
                            </span>
                          )}
                        </div>
                        <span className="tabular-nums text-slate-600 shrink-0">
                          <strong className="text-slate-900">
                            {formatNumber(q.clicks)}
                          </strong>{" "}
                          · #{formatPosition(q.weightedPosition)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-slate-800 mb-2">
                    Top GSC Pages (Finalized + Fresh)
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg">
                    {gsc.topPages.slice(0, 6).map((p) => (
                      <div
                        key={p.pageUrl}
                        className="px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className="font-medium text-slate-800 truncate">
                            {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                          </span>
                          {p.hasPreliminaryData && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                              +Fresh
                            </span>
                          )}
                        </div>
                        <span className="tabular-nums text-slate-600 shrink-0">
                          <strong className="text-slate-900">
                            {formatNumber(p.clicks)}
                          </strong>{" "}
                          clicks · {formatPercent(p.ctr)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: GA4 */}
          {activeTab === "ga4" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 tabular-nums">
                <div className="p-2.5 rounded-lg bg-indigo-50/50 border border-indigo-100">
                  <div className="text-[10px] text-indigo-700 font-semibold uppercase">
                    Organic Sessions
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    {formatNumber(ga4.metrics.organicSessions)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="text-[10px] text-slate-500 font-semibold uppercase">
                    Engagement Rate
                  </div>
                  <div className="text-base font-bold text-emerald-700">
                    {formatPercent(ga4.metrics.engagementRate)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="text-[10px] text-slate-500 font-semibold uppercase">
                    Bounce Rate
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    {formatPercent(ga4.metrics.bounceRate)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="text-[10px] text-slate-500 font-semibold uppercase">
                    Key Events
                  </div>
                  <div className="text-base font-bold text-indigo-700">
                    {formatNumber(ga4.metrics.keyEvents)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="text-[10px] text-slate-500 font-semibold uppercase">
                    AI Referrals
                  </div>
                  <div className="text-base font-bold text-teal-700">
                    {formatNumber(ga4.metrics.aiReferralSessions)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <div className="text-[11px] font-semibold text-slate-800 mb-2">
                    GA4 Acquisition Channels
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg">
                    {ga4.channels.slice(0, 6).map((c) => (
                      <div
                        key={c.name}
                        className="px-3 py-2 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <span className="font-medium text-slate-800">{c.name}</span>
                        <span className="text-slate-600">
                          <strong className="text-slate-900">
                            {formatNumber(c.sessions)}
                          </strong>{" "}
                          ({formatPercent(c.share)}) · {formatNumber(c.keyEvents)} conv.
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-slate-800 mb-2">
                    Top GA4 Landing Pages ({ga4.notFoundPagesCount} 404 pages detected)
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg">
                    {ga4.topLandingPages.slice(0, 6).map((p) => (
                      <div
                        key={p.pagePath}
                        className="px-3 py-2 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <span className="font-medium text-slate-800 truncate">
                          {p.pagePath}
                        </span>
                        <span className="text-slate-600 shrink-0">
                          <strong className="text-slate-900">
                            {formatNumber(p.sessions)}
                          </strong>{" "}
                          sess · {formatNumber(p.keyEvents)} conv.
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: CLOUDFLARE */}
          {activeTab === "cloudflare" && (
            <div className="space-y-4">
              {/* HTTP Status Code Bar */}
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <Activity className="h-3.5 w-3.5 text-orange-600" />
                    HTTP Status Distribution &amp; Edge Performance
                  </div>
                  <div className="text-[11px] text-slate-600 tabular-nums">
                    Bandwidth: <strong>{formatBytes(cloudflare.metrics.bandwidthBytes)}</strong>{" "}
                    · Cache Hit:{" "}
                    <strong className="text-emerald-700">
                      {formatPercent(cloudflare.metrics.cacheHitRate)}
                    </strong>{" "}
                    · Threats Blocked:{" "}
                    <strong>{formatNumber(cloudflare.metrics.threatsBlocked)}</strong>
                  </div>
                </div>
                <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200">
                  <div
                    className="bg-emerald-500 h-full"
                    style={{
                      width: `${(cloudflare.metrics.status2xx / cfStatusTotal) * 100}%`,
                    }}
                    title={`2xx: ${cloudflare.metrics.status2xx}`}
                  />
                  <div
                    className="bg-sky-500 h-full"
                    style={{
                      width: `${(cloudflare.metrics.status3xx / cfStatusTotal) * 100}%`,
                    }}
                    title={`3xx: ${cloudflare.metrics.status3xx}`}
                  />
                  <div
                    className="bg-amber-500 h-full"
                    style={{
                      width: `${(cloudflare.metrics.status4xx / cfStatusTotal) * 100}%`,
                    }}
                    title={`4xx: ${cloudflare.metrics.status4xx}`}
                  />
                  <div
                    className="bg-rose-600 h-full"
                    style={{
                      width: `${Math.max(
                        cloudflare.metrics.status5xx > 0 ? 1 : 0,
                        (cloudflare.metrics.status5xx / cfStatusTotal) * 100
                      )}%`,
                    }}
                    title={`5xx: ${cloudflare.metrics.status5xx}`}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums">
                  <div className="text-emerald-700">
                    2xx OK: <strong>{formatNumber(cloudflare.metrics.status2xx)}</strong>
                  </div>
                  <div className="text-sky-700">
                    3xx Redirects:{" "}
                    <strong>{formatNumber(cloudflare.metrics.status3xx)}</strong>
                  </div>
                  <div className="text-amber-800">
                    4xx Client Err:{" "}
                    <strong>{formatNumber(cloudflare.metrics.status4xx)}</strong>
                  </div>
                  <div className="text-rose-700">
                    5xx Server Err:{" "}
                    <strong>{formatNumber(cloudflare.metrics.status5xx)}</strong>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 mb-2">
                    <Bot className="h-3.5 w-3.5 text-orange-600" />
                    Bot &amp; Crawler Activity (Search:{" "}
                    {formatNumber(cloudflare.metrics.searchBotRequests)} · AI:{" "}
                    {formatNumber(cloudflare.metrics.aiBotRequests)})
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg">
                    {cloudflare.botBreakdown.slice(0, 6).map((b) => (
                      <div
                        key={b.botFamily}
                        className="px-3 py-2 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-slate-800">
                            {b.botFamily}
                          </span>
                          <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            {b.botCategory.replace("_", " ")}
                          </span>
                        </div>
                        <span className="text-slate-600">
                          <strong className="text-slate-900">
                            {formatNumber(b.requests)}
                          </strong>{" "}
                          reqs
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-slate-800 mb-2">
                    Top Crawled Edge URLs
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg">
                    {cloudflare.topUrls.slice(0, 6).map((u) => (
                      <div
                        key={u.url}
                        className="px-3 py-2 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                              u.statusCode >= 400
                                ? "bg-rose-100 text-rose-800"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {u.statusCode}
                          </span>
                          <span className="font-medium text-slate-800 truncate">
                            {u.url}
                          </span>
                        </div>
                        <span className="text-slate-600 shrink-0">
                          <strong className="text-slate-900">
                            {formatNumber(u.requests)}
                          </strong>{" "}
                          hits
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: BING WEBMASTER */}
          {activeTab === "bing" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums">
                <div className="p-2.5 rounded-lg bg-sky-50/50 border border-sky-100">
                  <div className="text-[10px] text-sky-700 font-semibold uppercase">
                    Indexed Pages
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    {formatNumber(bing.metrics.inIndex)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="text-[10px] text-slate-500 font-semibold uppercase">
                    Pages Crawled
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    {formatNumber(bing.metrics.pagesCrawled)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="text-[10px] text-slate-500 font-semibold uppercase">
                    Crawl Errors
                  </div>
                  <div className="text-base font-bold text-amber-700">
                    {formatNumber(bing.metrics.crawlErrors)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="text-[10px] text-slate-500 font-semibold uppercase">
                    Inbound Links
                  </div>
                  <div className="text-base font-bold text-slate-900">
                    {formatNumber(bing.metrics.inboundLinks)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 mb-2">
                    <Globe className="h-3.5 w-3.5 text-sky-600" /> Top Bing Queries
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg">
                    {bing.topQueries.slice(0, 6).map((q) => (
                      <div
                        key={q.query}
                        className="px-3 py-2 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <span className="font-medium text-slate-800 truncate">
                          {q.query}
                        </span>
                        <span className="text-slate-600 shrink-0">
                          <strong className="text-slate-900">
                            {formatNumber(q.clicks)}
                          </strong>{" "}
                          clicks · #{formatPosition(q.weightedPosition)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-semibold text-slate-800 mb-2">
                    Top Bing Pages &amp; Crawl Issues ({bing.issues.length})
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg">
                    {bing.topPages.slice(0, 4).map((p) => (
                      <div
                        key={p.pageUrl}
                        className="px-3 py-2 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <span className="font-medium text-slate-800 truncate">
                          {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                        </span>
                        <span className="text-slate-600 shrink-0">
                          <strong className="text-slate-900">
                            {formatNumber(p.clicks)}
                          </strong>{" "}
                          clicks · {formatPercent(p.ctr)}
                        </span>
                      </div>
                    ))}
                    {bing.issues.slice(0, 2).map((iss, idx) => (
                      <div
                        key={`${iss.url}-${idx}`}
                        className="px-3 py-2 flex items-center justify-between gap-2 bg-amber-50/40"
                      >
                        <span className="text-amber-900 truncate">
                          [{iss.statusCode}] {iss.url}
                        </span>
                        <span className="text-[10px] font-semibold text-amber-800 shrink-0">
                          {iss.issueType}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
