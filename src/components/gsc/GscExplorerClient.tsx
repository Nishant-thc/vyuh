"use client";

import { useMemo, useState } from "react";
import { CardExportButtons } from "@/components/CardExportButtons";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";
import { FolderKanban, Globe, KeyRound, MonitorSmartphone, Search } from "lucide-react";

export interface GscExplorerProps {
  siteId: string;
  days: number;
  dateRange: string;
  comparisonRange: string;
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
  devices: Array<{ name: string; clicks: number; impressions: number; share: number }>;
  countries: Array<{ name: string; clicks: number; impressions: number; share: number }>;
}

export function GscExplorerClient({
  siteId,
  days,
  dateRange,
  comparisonRange,
  queries,
  pages,
  silos,
  devices,
  countries,
}: GscExplorerProps) {
  const [activeTab, setActiveTab] = useState<"keywords" | "urls" | "dimensions">("keywords");
  const [selectedSiloId, setSelectedSiloId] = useState<string>("ALL");
  const [brandedFilter, setBrandedFilter] = useState<"ALL" | "BRANDED" | "NON_BRANDED">("ALL");
  const [search, setSearch] = useState("");

  const activeSilo = silos.find((s) => s.id === selectedSiloId) ?? null;

  const filteredQueries = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    return queries.filter((row) => {
      if (brandedFilter === "BRANDED" && !row.isBranded) return false;
      if (brandedFilter === "NON_BRANDED" && row.isBranded) return false;
      if (qLower && !row.query.toLowerCase().includes(qLower)) return false;
      if (activeSilo && activeSilo.groupType === "KEYWORD_GROUP") {
        const text = row.query.toLowerCase();
        const hit = activeSilo.items.some((it) => {
          const t = it.toLowerCase();
          return activeSilo.matchMode === "EXACT" ? text === t : text.includes(t);
        });
        if (!hit) return false;
      }
      return true;
    });
  }, [queries, brandedFilter, search, activeSilo]);

  const filteredPages = useMemo(() => {
    const qLower = search.trim().toLowerCase();
    return pages.filter((row) => {
      if (qLower && !row.pageUrl.toLowerCase().includes(qLower)) return false;
      if (activeSilo && activeSilo.groupType === "PAGE_GROUP") {
        const text = row.pageUrl.toLowerCase();
        const hit = activeSilo.items.some((it) => {
          const t = it.toLowerCase();
          return activeSilo.matchMode === "EXACT"
            ? text.endsWith(t) || text === t
            : text.includes(t);
        });
        if (!hit) return false;
      }
      return true;
    });
  }, [pages, search, activeSilo]);

  const exportDataset = activeSilo
    ? "tracked_group"
    : activeTab === "urls"
      ? "pages"
      : "queries";

  return (
    <div className="space-y-4">
      {/* Interactive Filter & Export Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Tab Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab("keywords")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                activeTab === "keywords"
                  ? "bg-teal-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" /> Keywords ({filteredQueries.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("urls")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                activeTab === "urls"
                  ? "bg-teal-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Globe className="h-3.5 w-3.5" /> URLs ({filteredPages.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("dimensions")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                activeTab === "dimensions"
                  ? "bg-teal-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <MonitorSmartphone className="h-3.5 w-3.5" /> Devices &amp; Countries
            </button>
          </div>

          {/* Tracked Silo Selector */}
          <div className="inline-flex items-center gap-1.5 text-xs">
            <FolderKanban className="h-3.5 w-3.5 text-teal-600" />
            <select
              value={selectedSiloId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedSiloId(val);
                const found = silos.find((s) => s.id === val);
                if (found?.groupType === "PAGE_GROUP") setActiveTab("urls");
                if (found?.groupType === "KEYWORD_GROUP") setActiveTab("keywords");
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-500 focus:outline-none cursor-pointer"
            >
              <option value="ALL">All Tracked Silos (Full Site)</option>
              {silos.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.groupType === "KEYWORD_GROUP" ? "[KW] " : "[URL] "}
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {/* Search box */}
          {activeTab !== "dimensions" && (
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={activeTab === "keywords" ? "Filter keywords..." : "Filter URLs..."}
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs w-48 focus:border-teal-500 focus:outline-none"
              />
            </div>
          )}

          {/* Branded Filter */}
          {activeTab === "keywords" && (
            <select
              value={brandedFilter}
              onChange={(e) =>
                setBrandedFilter(e.target.value as "ALL" | "BRANDED" | "NON_BRANDED")
              }
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
            >
              <option value="ALL">All Queries</option>
              <option value="BRANDED">Branded Only</option>
              <option value="NON_BRANDED">Non-Branded Only</option>
            </select>
          )}
        </div>

        {/* Export filtered dataset */}
        <CardExportButtons
          siteId={siteId}
          dataset={exportDataset}
          days={days}
          extraQuery={activeSilo ? `groupId=${encodeURIComponent(activeSilo.id)}` : ""}
        />
      </div>

      {/* Data Table / Views */}
      {activeTab === "keywords" && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800">
              GSC Keywords ({filteredQueries.length})
              {activeSilo && ` · Silo: ${activeSilo.name}`}
            </span>
            <span className="text-slate-500">
              {dateRange} vs {comparisonRange}
            </span>
          </div>
          <div className="overflow-x-auto">
            {filteredQueries.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">
                No keywords match the current filter or tracked silo.
              </p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                    <th className="py-2.5 px-4">Keyword</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3 text-right">Clicks</th>
                    <th className="py-2.5 px-3 text-right">Change</th>
                    <th className="py-2.5 px-3 text-right">Impressions</th>
                    <th className="py-2.5 px-3 text-right">CTR</th>
                    <th className="py-2.5 px-4 text-right">Average Position</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredQueries.slice(0, 200).map((q) => (
                    <tr key={q.query} className="hover:bg-slate-50/60">
                      <td className="py-2 px-4 font-medium text-slate-900">{q.query}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                            q.isBranded
                              ? "bg-indigo-50 text-indigo-700"
                              : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {q.isBranded ? "Branded" : "Non-Branded"}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums font-semibold">
                        {formatNumber(q.clicks)}
                      </td>
                      <td
                        className={`py-2 px-3 text-right tabular-nums font-semibold ${
                          q.clicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                        }`}
                      >
                        {formatDeltaPercent(q.clicksDeltaPct)}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {formatNumber(q.impressions)}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {formatPercent(q.ctr, 1)}
                      </td>
                      <td className="py-2 px-4 text-right tabular-nums">
                        {formatPosition(q.weightedPosition)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === "urls" && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800">
              GSC URLs / Pages ({filteredPages.length})
              {activeSilo && ` · Silo: ${activeSilo.name}`}
            </span>
            <span className="text-slate-500">
              {dateRange} vs {comparisonRange}
            </span>
          </div>
          <div className="overflow-x-auto">
            {filteredPages.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">
                No URLs match the current filter or tracked silo.
              </p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                    <th className="py-2.5 px-4">URL</th>
                    <th className="py-2.5 px-3">Page Type</th>
                    <th className="py-2.5 px-3 text-right">Clicks</th>
                    <th className="py-2.5 px-3 text-right">Change</th>
                    <th className="py-2.5 px-3 text-right">Impressions</th>
                    <th className="py-2.5 px-3 text-right">CTR</th>
                    <th className="py-2.5 px-4 text-right">Average Position</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPages.slice(0, 200).map((p) => (
                    <tr key={p.pageUrl} className="hover:bg-slate-50/60">
                      <td className="py-2 px-4 font-mono text-[11px] text-slate-900">
                        {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                      </td>
                      <td className="py-2 px-3 text-slate-500">{p.pageType}</td>
                      <td className="py-2 px-3 text-right tabular-nums font-semibold">
                        {formatNumber(p.clicks)}
                      </td>
                      <td
                        className={`py-2 px-3 text-right tabular-nums font-semibold ${
                          p.clicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                        }`}
                      >
                        {formatDeltaPercent(p.clicksDeltaPct)}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {formatNumber(p.impressions)}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {formatPercent(p.ctr, 1)}
                      </td>
                      <td className="py-2 px-4 text-right tabular-nums">
                        {formatPosition(p.weightedPosition)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {activeTab === "dimensions" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Device Breakdown</h2>
            {devices.length === 0 ? (
              <p className="text-xs text-slate-500">
                No device breakdown synced yet. Run a GSC sync to populate Mobile, Desktop, and Tablet splits.
              </p>
            ) : (
              <div className="space-y-2.5 text-xs">
                {devices.map((d) => (
                  <div key={d.name} className="space-y-1">
                    <div className="flex justify-between">
                      <span className="font-medium text-slate-800">{d.name}</span>
                      <span className="tabular-nums">
                        <strong>{formatNumber(d.clicks)}</strong> clicks ({formatPercent(d.share)})
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-teal-600 rounded-full"
                        style={{ width: `${Math.max(3, d.share * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Top Countries</h2>
            {countries.length === 0 ? (
              <p className="text-xs text-slate-500">
                No country breakdown synced yet. Run a GSC sync to populate geographic search demand.
              </p>
            ) : (
              <div className="space-y-2 text-xs">
                {countries.slice(0, 12).map((c) => (
                  <div key={c.name} className="flex items-center justify-between py-1 border-b border-slate-100">
                    <span className="font-medium text-slate-800">{c.name}</span>
                    <span className="tabular-nums">
                      <strong>{formatNumber(c.clicks)}</strong> clicks ·{" "}
                      <span className="text-slate-500">{formatNumber(c.impressions)} impr</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
