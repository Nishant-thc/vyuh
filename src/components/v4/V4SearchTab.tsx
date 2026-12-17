"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatCompact } from "./format";
import { V4Card } from "./primitives";
import { V4RankedBars, V4Scatter, V4TrendChart } from "./charts";

export interface V4SearchQueryItem {
  query: string;
  clicks: number;
  previousClicks: number;
  impressions: number;
  ctr: number;
  position: number;
  isBranded: boolean;
  archetype: string;
  intent: string;
  bingPosition?: number | null;
}

export function V4SearchTab({
  siteId,
  days,
  dailySeries,
  queries,
  countryBreakdown,
}: {
  siteId: string;
  days: number;
  dailySeries: Array<{ date: string; primary: number; eventLabel?: string }>;
  queries: V4SearchQueryItem[];
  countryBreakdown: Array<{ country: string; clicks: number; impressions: number }>;
}) {
  const [deviceFilter, setDeviceFilter] = useState("ALL");
  const [brandFilter, setBrandFilter] = useState<"ALL" | "BRAND" | "NON_BRAND">("ALL");
  const [archetypeFilter, setArchetypeFilter] = useState<string>("ALL");
  const [regexStr, setRegexStr] = useState("");
  const [queryChip, setQueryChip] = useState<"STRIKING" | "WINNERS" | "LOSERS" | "ALL">("STRIKING");

  const filteredQueries = useMemo(() => {
    let re: RegExp | null = null;
    if (regexStr.trim()) {
      try {
        re = new RegExp(regexStr.trim(), "i");
      } catch {
        re = null;
      }
    }
    return queries.filter((q) => {
      if (brandFilter === "BRAND" && !q.isBranded) return false;
      if (brandFilter === "NON_BRAND" && q.isBranded) return false;
      if (archetypeFilter !== "ALL" && q.archetype !== archetypeFilter) return false;
      if (re && !re.test(q.query)) return false;
      return true;
    });
  }, [queries, brandFilter, archetypeFilter, regexStr]);

  // Archetype Treemap aggregation
  const archetypes = useMemo(() => {
    const map = new Map<
      string,
      { clicks: number; prevClicks: number; impressions: number; posSum: number; samples: string[] }
    >();
    for (const q of filteredQueries) {
      const cur = map.get(q.archetype) ?? {
        clicks: 0,
        prevClicks: 0,
        impressions: 0,
        posSum: 0,
        samples: [],
      };
      cur.clicks += q.clicks;
      cur.prevClicks += q.previousClicks;
      cur.impressions += q.impressions;
      cur.posSum += q.position * Math.max(1, q.impressions);
      if (cur.samples.length < 3) cur.samples.push(q.query);
      map.set(q.archetype, cur);
    }
    return Array.from(map.entries())
      .map(([name, v]) => {
        const avgPos = v.impressions > 0 ? v.posSum / v.impressions : 10;
        const actualCtr = v.impressions > 0 ? v.clicks / v.impressions : 0;
        const expectedCtr = avgPos <= 3 ? 0.1 : avgPos <= 10 ? 0.035 : 0.01;
        const ctrIndex = expectedCtr > 0 ? actualCtr / expectedCtr : 1;
        return {
          name,
          clicks: v.clicks,
          prevClicks: v.prevClicks,
          impressions: v.impressions,
          avgPos,
          ctrIndex,
          uplift: Math.max(0, Math.round(v.impressions * (expectedCtr - actualCtr))),
          samples: v.samples,
        };
      })
      .sort((a, b) => b.impressions - a.impressions);
  }, [filteredQueries]);

  const [selectedArchName, setSelectedArchName] = useState<string>(
    archetypes[0]?.name ?? "General"
  );
  const selectedArch =
    archetypes.find((a) => a.name === selectedArchName) ?? archetypes[0] ?? null;

  const totalArchImpr = Math.max(
    1,
    archetypes.reduce((s, a) => s + a.impressions, 0)
  );

  const tableRows = useMemo(() => {
    if (queryChip === "STRIKING") {
      return filteredQueries
        .filter((q) => q.position >= 4 && q.position <= 10)
        .sort((a, b) => b.impressions - a.impressions);
    }
    if (queryChip === "WINNERS") {
      return filteredQueries
        .filter((q) => q.clicks > q.previousClicks)
        .sort((a, b) => b.clicks - b.previousClicks - (a.clicks - a.previousClicks));
    }
    if (queryChip === "LOSERS") {
      return filteredQueries
        .filter((q) => q.clicks < q.previousClicks)
        .sort((a, b) => a.clicks - a.previousClicks - (b.clicks - b.previousClicks));
    }
    return [...filteredQueries].sort((a, b) => b.clicks - a.clicks);
  }, [filteredQueries, queryChip]);

  // Funnel by intent
  const intentStages = ["Awareness", "Consideration", "Evaluation", "Conversion"].map((stage) => {
    const matched = filteredQueries.filter((q) => {
      if (stage === "Conversion") return q.intent === "Buy";
      if (stage === "Evaluation") return q.intent === "Compare";
      if (stage === "Consideration") return q.isBranded;
      return q.intent === "Learn" && !q.isBranded;
    });
    return {
      stage,
      clicks: matched.reduce((s, q) => s + q.clicks, 0),
    };
  });
  const maxStageClicks = Math.max(...intentStages.map((s) => s.clicks), 1);

  return (
    <div className="space-y-4">
      {/* Page 5 Filter Bar */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] px-4 py-2.5 flex flex-wrap items-center gap-2.5">
        <span className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#6B6A64]">
          Filters
        </span>
        <span className="px-3 py-1 rounded-full bg-[#141413] text-white text-[12px] font-medium">
          Web
        </span>
        <select
          value={deviceFilter}
          onChange={(e) => setDeviceFilter(e.target.value)}
          className="text-[12px] px-3 py-1 rounded-full border border-[#E7E3DA] bg-[#FAF9F5]"
        >
          <option value="ALL">All devices</option>
          <option value="DESKTOP">Desktop</option>
          <option value="MOBILE">Mobile</option>
        </select>
        <select
          value={brandFilter}
          onChange={(e) => setBrandFilter(e.target.value as typeof brandFilter)}
          className="text-[12px] px-3 py-1 rounded-full border border-[#E7E3DA] bg-[#FAF9F5]"
        >
          <option value="ALL">All queries</option>
          <option value="NON_BRAND">Non-brand</option>
          <option value="BRAND">Brand</option>
        </select>
        <select
          value={archetypeFilter}
          onChange={(e) => setArchetypeFilter(e.target.value)}
          className="text-[12px] px-3 py-1 rounded-full border border-[#E7E3DA] bg-[#FAF9F5]"
        >
          <option value="ALL">All archetypes</option>
          {archetypes.map((a) => (
            <option key={a.name} value={a.name}>
              {a.name}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={regexStr}
          onChange={(e) => setRegexStr(e.target.value)}
          placeholder="+ Regex filter..."
          className="text-[12px] px-3 py-1 rounded-full border border-[#E7E3DA] bg-[#FAF9F5] w-44 font-mono-label"
        />
      </div>

      {/* Interactive Trend Chart */}
      <V4Card
        title="Clicks over time"
        source="gsc"
        href={`/sites/${siteId}/detail/search-clicks?days=${days}`}
      >
        <V4TrendChart series={dailySeries} primaryColor="#3B6FD8" height={175} />
      </V4Card>

      {/* Page 5 Query Intelligence: Treemap (left) + Selected Archetype Panel (right) */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-[18px]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#141413]">Query intelligence</h2>
            <p className="text-[12px] text-[#5C5B55]">
              {filteredQueries.length} queries tagged by archetype. Size = impressions, color = CTR vs expected.
            </p>
          </div>
          <span className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
            Click any tile to inspect
          </span>
        </div>

        <div className="grid grid-cols-12 gap-4 items-stretch">
          <div className="col-span-12 lg:col-span-7 grid grid-cols-12 gap-1.5">
            {archetypes.slice(0, 8).map((arch, idx) => {
              const share = Math.round((arch.impressions / totalArchImpr) * 100);
              const span = idx < 2 ? "col-span-6" : "col-span-4";
              const isSelected = selectedArch?.name === arch.name;
              const bg =
                arch.ctrIndex >= 1.05
                  ? "bg-[#97C9AD] text-[#0E3F24]"
                  : arch.ctrIndex < 0.7
                    ? "bg-[#D94D2B] text-white"
                    : "bg-[#EED5C8] text-[#4A2519]";
              return (
                <button
                  key={arch.name}
                  type="button"
                  onClick={() => setSelectedArchName(arch.name)}
                  className={`${span} text-left rounded-xl p-3 flex flex-col justify-between min-h-[84px] cursor-pointer transition-all ${bg} ${
                    isSelected ? "ring-2 ring-[#141413]" : ""
                  }`}
                >
                  <div className="text-[13px] font-semibold truncate">{arch.name}</div>
                  <div className="mt-3 font-mono-label text-[11px] tabular-nums opacity-90">
                    {share}% · {arch.ctrIndex.toFixed(2)}×
                  </div>
                </button>
              );
            })}
          </div>

          {selectedArch && (
            <div className="col-span-12 lg:col-span-5 rounded-2xl border border-[#E7E3DA] bg-[#FAF9F5] p-4 flex flex-col justify-between">
              <div>
                <div className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#6B6A64]">
                  Archetype · {selectedArch.name}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <div className="font-doto text-[24px] font-black leading-none text-[#141413]">
                      {formatCompact(selectedArch.clicks)}
                    </div>
                    <div className="mt-1 font-mono-label text-[10px] uppercase text-[#6B6A64]">
                      Clicks
                    </div>
                  </div>
                  <div>
                    <div className="font-doto text-[24px] font-black leading-none text-[#141413]">
                      {selectedArch.avgPos.toFixed(1)}
                    </div>
                    <div className="mt-1 font-mono-label text-[10px] uppercase text-[#6B6A64]">
                      Avg position
                    </div>
                  </div>
                  <div>
                    <div className="font-doto text-[24px] font-black leading-none text-[#A3301B]">
                      {selectedArch.ctrIndex.toFixed(2)}×
                    </div>
                    <div className="mt-1 font-mono-label text-[10px] uppercase text-[#6B6A64]">
                      CTR vs expected
                    </div>
                  </div>
                  <div>
                    <div className="font-doto text-[24px] font-black leading-none text-[#17683F]">
                      +{formatCompact(selectedArch.uplift)}
                    </div>
                    <div className="mt-1 font-mono-label text-[10px] uppercase text-[#6B6A64]">
                      Uplift / mo
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {selectedArch.samples.map((s) => (
                    <Link
                      key={s}
                      href={`/sites/${siteId}/query360?q=${encodeURIComponent(s)}`}
                      className="px-2.5 py-1 rounded-full bg-white border border-[#E7E3DA] text-[11px] text-[#141413] hover:border-[#141413]"
                    >
                      {s}
                    </Link>
                  ))}
                </div>
              </div>

              <div className="mt-4 pt-2 border-t border-[#E7E3DA]">
                <Link
                  href={`/sites/${siteId}/insights`}
                  className="font-mono-label text-[11px] text-[#3B6FD8] hover:underline"
                >
                  Open playbook →
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Funnel by intent + CTR vs position */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-6 bg-white border border-[#E7E3DA] rounded-[22px] p-[18px]">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-[#141413]">Funnel by intent</h2>
            <span className="font-mono-label text-[10px] uppercase text-[#6B6A64]">Clicks</span>
          </div>
          <div className="space-y-2.5">
            {intentStages.map((s) => (
              <div key={s.stage} className="grid grid-cols-12 items-center gap-2 text-[12px]">
                <span className="col-span-4 text-[#3D3C38]">{s.stage}</span>
                <div className="col-span-6 h-2.5 rounded-full bg-[#F5F3EE] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#3B6FD8]"
                    style={{ width: `${Math.max(4, (s.clicks / maxStageClicks) * 100)}%` }}
                  />
                </div>
                <span className="col-span-2 text-right font-mono-label tabular-nums">
                  {formatCompact(s.clicks)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="CTR vs position"
            source="gsc"
            footerText="Hover any dot to inspect query & CTR"
          >
            <V4Scatter
              xLabel="Position"
              yLabel="Click rate %"
              source="gsc"
              points={filteredQueries.slice(0, 80).map((q) => {
                const ctrPct = Number((q.ctr * 100).toFixed(2));
                const exp = q.position <= 3 ? 12 : q.position <= 10 ? 3.5 : 1;
                return {
                  label: q.query,
                  x: Number(q.position.toFixed(1)),
                  y: ctrPct,
                  flag: ctrPct < exp * 0.5 && q.impressions >= 100 ? "bad" : "good",
                };
              })}
            />
          </V4Card>
        </div>
      </div>

      {/* Bottom Row: Queries Table + Local Demand */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-8 bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E7E3DA] flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[#141413]">Queries</h2>
            <div className="flex flex-wrap gap-1.5">
              {(["STRIKING", "WINNERS", "LOSERS", "ALL"] as const).map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setQueryChip(chip)}
                  className={`px-3 py-1 rounded-full font-mono-label text-[10px] uppercase cursor-pointer ${
                    queryChip === chip
                      ? "bg-[#141413] text-white"
                      : "bg-[#FAF9F5] border border-[#E7E3DA] text-[#5C5B55]"
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[10px] uppercase text-[#6B6A64]">
                <tr>
                  <th className="py-2 px-4 text-left">Query</th>
                  <th className="py-2 px-3 text-left">Tag</th>
                  <th className="py-2 px-3 text-right">Clicks</th>
                  <th className="py-2 px-3 text-right">Position</th>
                  <th className="py-2 px-3 text-right">Bing pos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EDE4]">
                {tableRows.slice(0, 15).map((q) => (
                  <tr key={q.query} className="hover:bg-[#FAF9F5]">
                    <td className="py-2 px-4 font-medium text-[#141413]">
                      <Link
                        href={`/sites/${siteId}/query360?q=${encodeURIComponent(q.query)}`}
                        className="hover:underline"
                      >
                        {q.query}
                      </Link>
                    </td>
                    <td className="py-2 px-3">
                      <span className="font-mono-label text-[10px] uppercase px-2 py-0.5 rounded-full bg-[#EDF2FC] text-[#3B6FD8]">
                        {q.archetype}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono-label tabular-nums font-semibold">
                      {formatCompact(q.clicks)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-label tabular-nums">
                      {q.position.toFixed(1)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-label tabular-nums text-[#5C5B55]">
                      {q.bingPosition ? q.bingPosition.toFixed(1) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="col-span-12 lg:col-span-4">
          <V4Card title="Countries & local demand" source="gsc" footerText="By impressions">
            {countryBreakdown.length > 0 ? (
              <V4RankedBars
                barColor="#3B6FD8"
                rows={countryBreakdown.slice(0, 6).map((c) => ({
                  label: c.country,
                  value: c.impressions,
                  displayValue: `${formatCompact(c.impressions)} impr`,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                Country demand will appear after next GSC dimension sync.
              </div>
            )}
          </V4Card>
        </div>
      </div>
    </div>
  );
}
