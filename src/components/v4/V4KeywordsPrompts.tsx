"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { formatCompact } from "./format";
import { DeltaChip, V4Card, V4KpiTile } from "./primitives";
import { V4ColumnChart, V4RankedBars, V4SplitBar, V4Treemap } from "./charts";

export interface V4KeywordRow {
  query: string;
  brand: "Brand" | "Non-brand" | "Competitor";
  intent: "Learn" | "Compare" | "Buy" | "Brand" | "Local" | "Support";
  queryType: string;
  topic: string;
  clicks: number;
  previousClicks: number;
  impressions: number;
  position: number;
}

export interface V4PromptRow {
  id: string;
  prompt: string;
  topic: string;
  stage: string;
  sourceQuery: string;
  impressions: number;
  targetPage: string | null;
}

export function V4KeywordsPrompts({
  siteId,
  topics,
  keywords,
  prompts,
}: {
  siteId: string;
  topics: Array<{ label: string; clicks: number; pageCount: number; deltaPct: number | null }>;
  keywords: V4KeywordRow[];
  prompts: V4PromptRow[];
}) {
  const [subTab, setSubTab] = useState<"Insights" | "Topics" | "Keywords" | "Prompts">("Insights");
  const [search, setSearch] = useState("");
  const [intentFilter, setIntentFilter] = useState<string>("ALL");
  const [brandFilter, setBrandFilter] = useState<string>("ALL");

  const taggedCount = keywords.filter((k) => k.intent !== "Learn" || k.brand === "Brand").length;
  const taggingPct = keywords.length > 0 ? Math.round((taggedCount / keywords.length) * 100) : 0;

  const rankBuckets = useMemo(() => {
    const b = { top3: 0, p4_10: 0, p11_20: 0, p21Plus: 0 };
    for (const k of keywords) {
      if (k.position <= 3) b.top3 += 1;
      else if (k.position <= 10) b.p4_10 += 1;
      else if (k.position <= 20) b.p11_20 += 1;
      else b.p21Plus += 1;
    }
    return b;
  }, [keywords]);

  const intentTotals = useMemo(() => {
    const map: Record<string, number> = { Learn: 0, Compare: 0, Buy: 0, Brand: 0 };
    for (const k of keywords) {
      if (k.intent === "Compare") map.Compare += k.clicks || 1;
      else if (k.intent === "Buy") map.Buy += k.clicks || 1;
      else if (k.intent === "Brand") map.Brand += k.clicks || 1;
      else map.Learn += k.clicks || 1;
    }
    return map;
  }, [keywords]);

  const queryTypeTiles = useMemo(() => {
    const agg = new Map<string, number>();
    for (const k of keywords) {
      agg.set(k.queryType, (agg.get(k.queryType) ?? 0) + k.impressions);
    }
    return Array.from(agg.entries()).map(([label, value]) => ({
      label,
      value,
      deltaPct: null,
    }));
  }, [keywords]);

  const almostOnTop = useMemo(
    () =>
      keywords
        .filter((k) => k.position >= 4 && k.position <= 10 && k.impressions >= 20)
        .sort((a, b) => b.impressions - a.impressions)
        .slice(0, 5),
    [keywords]
  );

  const zeroClickHighImpr = useMemo(
    () =>
      keywords
        .filter((k) => k.clicks === 0 && k.impressions >= 50)
        .sort((a, b) => b.impressions - a.impressions)
        .slice(0, 5),
    [keywords]
  );

  const filteredKeywords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return keywords.filter((k) => {
      if (intentFilter !== "ALL" && k.intent !== intentFilter) return false;
      if (brandFilter !== "ALL" && k.brand !== brandFilter) return false;
      if (q && !k.query.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [keywords, search, intentFilter, brandFilter]);

  const promptTopics = useMemo(() => {
    const agg = new Map<string, number>();
    for (const p of prompts) {
      agg.set(p.topic || "General", (agg.get(p.topic || "General") ?? 0) + 1);
    }
    return Array.from(agg.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [prompts]);

  return (
    <div className="space-y-4">
      {/* Sub-tabs (Insights-first) */}
      <div className="flex flex-wrap items-center gap-2">
        {(["Insights", "Topics", "Keywords", "Prompts"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setSubTab(t)}
            className={`px-4 py-1.5 rounded-full text-[13px] font-medium cursor-pointer transition-colors ${
              subTab === t
                ? "bg-[#141413] text-white"
                : "bg-white border border-[#E7E3DA] text-[#3D3C38] hover:bg-[#FAF9F5]"
            }`}
          >
            {t}
            {t !== "Insights" && (
              <span className="ml-1.5 font-mono-label text-[11px] opacity-75">
                {t === "Topics" ? topics.length : t === "Keywords" ? keywords.length : prompts.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Insights-First Landing View */}
      {subTab === "Insights" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
            <V4KpiTile label="Tracked searches" value={String(keywords.length)} source="gsc" />
            <V4KpiTile label="Almost on top (4–10)" value={String(rankBuckets.p4_10)} source="gsc" />
            <V4KpiTile label="Tagging coverage" value={`${taggingPct}%`} source="gsc" />
            <V4KpiTile label="Prompt ideas" value={String(prompts.length)} source="ai" />
          </div>

          <div className="grid grid-cols-12 gap-3.5">
            <div className="col-span-12 lg:col-span-5">
              <V4Card title="Position spread" source="gsc" footerText="Where your searches rank">
                <V4ColumnChart
                  columns={[
                    { label: "Top 3", value: rankBuckets.top3, color: "#2E9E66" },
                    { label: "4–10", value: rankBuckets.p4_10, color: "#3B6FD8" },
                    { label: "11–20", value: rankBuckets.p11_20, color: "#C98A12" },
                    { label: "21+", value: rankBuckets.p21Plus, color: "#CFC9BC" },
                  ]}
                />
              </V4Card>
            </div>
            <div className="col-span-12 lg:col-span-7">
              <V4Card title="Query types by impressions" source="gsc" footerText="Grouped by search pattern">
                <V4Treemap tiles={queryTypeTiles} />
              </V4Card>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-3.5">
            <div className="col-span-12 lg:col-span-4">
              <V4Card title="Intent mix" source="gsc" footerText="Clicks by search intent">
                <V4SplitBar
                  segments={[
                    { label: "Learn", value: intentTotals.Learn, color: "#3B6FD8" },
                    { label: "Compare", value: intentTotals.Compare, color: "#7357E8" },
                    { label: "Buy", value: intentTotals.Buy, color: "#2E9E66" },
                    { label: "Brand", value: intentTotals.Brand, color: "#141413" },
                  ]}
                />
              </V4Card>
            </div>

            <div className="col-span-12 lg:col-span-4">
              <V4Card title="Quick wins (pos 4–10)" source="gsc" footerText="Highest-impression striking distance">
                {almostOnTop.length > 0 ? (
                  <V4RankedBars
                    barColor="#3B6FD8"
                    rows={almostOnTop.map((k) => ({
                      label: k.query,
                      value: k.impressions,
                      displayValue: `pos ${k.position.toFixed(1)} · ${formatCompact(k.impressions)}`,
                    }))}
                  />
                ) : (
                  <div className="text-[12px] text-[#6B6A64] py-4">No pos 4–10 quick wins yet.</div>
                )}
              </V4Card>
            </div>

            <div className="col-span-12 lg:col-span-4">
              <V4Card title="Seen but 0 clicks" source="gsc" footerText="Snippet / title CTR opportunities">
                {zeroClickHighImpr.length > 0 ? (
                  <V4RankedBars
                    barColor="#D9442B"
                    rows={zeroClickHighImpr.map((k) => ({
                      label: k.query,
                      value: k.impressions,
                      displayValue: `${formatCompact(k.impressions)} impr · pos ${k.position.toFixed(1)}`,
                    }))}
                  />
                ) : (
                  <div className="text-[12px] text-[#17683F] py-4">No high-impression zero-click queries.</div>
                )}
              </V4Card>
            </div>
          </div>
        </div>
      )}

      {/* 10a: Topics */}
      {subTab === "Topics" && (
        <div className="space-y-4">
          <div className="grid grid-cols-12 gap-3.5">
            <div className="col-span-12 lg:col-span-7">
              <V4Card title="Topic map" source="gsc" footerText="Size = clicks · Color = growth">
                <V4Treemap
                  tiles={topics.map((t) => ({
                    label: t.label,
                    value: t.clicks,
                    deltaPct: t.deltaPct,
                  }))}
                />
              </V4Card>
            </div>
            <div className="col-span-12 lg:col-span-5">
              <V4Card title="Top silos by clicks" source="gsc">
                <V4RankedBars
                  barColor="#3B6FD8"
                  rows={topics.slice(0, 6).map((t) => ({
                    label: t.label,
                    value: t.clicks,
                    deltaPct: t.deltaPct,
                  }))}
                />
              </V4Card>
            </div>
          </div>

          <div className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
            <table className="w-full text-[13px]">
              <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[11px] uppercase text-[#6B6A64]">
                <tr>
                  <th className="py-2.5 px-4 text-left">Topic</th>
                  <th className="py-2.5 px-4 text-right">Pages</th>
                  <th className="py-2.5 px-4 text-right">Clicks</th>
                  <th className="py-2.5 px-4 text-right">Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EDE4]">
                {topics.map((t) => (
                  <tr key={t.label} className="hover:bg-[#FAF9F5]">
                    <td className="py-2.5 px-4 font-medium text-[#141413]">{t.label}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-[#5C5B55]">{t.pageCount}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums font-semibold">{formatCompact(t.clicks)}</td>
                    <td className="py-2.5 px-4 text-right">
                      <DeltaChip deltaPct={t.deltaPct} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 10b: Keywords Explorer Table */}
      {subTab === "Keywords" && (
        <div className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E7E3DA] flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search keywords..."
              className="text-[13px] px-3.5 py-1.5 rounded-full border border-[#E7E3DA] bg-[#FAF9F5] w-64"
            />
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="text-[12px] px-3 py-1.5 rounded-full border border-[#E7E3DA] bg-[#FAF9F5]"
            >
              <option value="ALL">All brands</option>
              <option value="Brand">Brand</option>
              <option value="Non-brand">Non-brand</option>
            </select>
            <select
              value={intentFilter}
              onChange={(e) => setIntentFilter(e.target.value)}
              className="text-[12px] px-3 py-1.5 rounded-full border border-[#E7E3DA] bg-[#FAF9F5]"
            >
              <option value="ALL">All intents</option>
              <option value="Learn">Learn</option>
              <option value="Compare">Compare</option>
              <option value="Buy">Buy</option>
              <option value="Brand">Brand</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[11px] uppercase text-[#6B6A64]">
                <tr>
                  <th className="py-2.5 px-4 text-left">Search</th>
                  <th className="py-2.5 px-4 text-left">Brand</th>
                  <th className="py-2.5 px-4 text-left">Intent</th>
                  <th className="py-2.5 px-4 text-left">Type</th>
                  <th className="py-2.5 px-4 text-right">Clicks</th>
                  <th className="py-2.5 px-4 text-right">Impressions</th>
                  <th className="py-2.5 px-4 text-right">Position</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EDE4]">
                {filteredKeywords.slice(0, 60).map((k) => (
                  <tr key={k.query} className="hover:bg-[#FAF9F5]">
                    <td className="py-2.5 px-4 font-medium text-[#141413]">
                      <Link
                        href={`/sites/${siteId}/query360?q=${encodeURIComponent(k.query)}`}
                        className="hover:underline"
                      >
                        {k.query}
                      </Link>
                    </td>
                    <td className="py-2.5 px-4 text-[12px] text-[#5C5B55]">{k.brand}</td>
                    <td className="py-2.5 px-4">
                      <span className="font-mono-label text-[11px] px-2 py-0.5 rounded-full bg-[#F5F3EE] text-[#3D3C38]">
                        {k.intent}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-[12px] text-[#5C5B55]">{k.queryType}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums font-semibold">
                      {formatCompact(k.clicks)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-[#5C5B55]">
                      {formatCompact(k.impressions)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-label text-[12px] text-[#5C5B55]">
                      {k.position.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 10c: Prompts with Transparent Creation Logic */}
      {subTab === "Prompts" && (
        <div className="space-y-4">
          <div className="bg-[#141413] text-[#F5F3EE] rounded-[22px] p-[18px]">
            <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#A8A69E] mb-2">
              How prompts are created from impressions
            </div>
            <p className="text-[13px] leading-relaxed text-[#F5F3EE]">
              Every prompt below is deterministically built from real Google Search Console queries (weighted by{" "}
              <strong>total impressions</strong>): queries matching question, comparison (<em>vs</em>, <em>best</em>,{" "}
              <em>top</em>), or price archetypes are converted into natural customer questions, prioritized by search
              impression volume, and mapped to your best landing page — never fabricated or simulated on AI chatbots.
            </p>
          </div>

          <div className="grid grid-cols-12 gap-3.5">
            <div className="col-span-12 lg:col-span-4">
              <V4KpiTile
                label="Prompt library"
                value={String(prompts.length)}
                source="ai"
                subtitle="Backed by GSC impression demand"
              />
            </div>
            <div className="col-span-12 lg:col-span-8">
              <V4Card title="Prompts by topic" source="ai">
                {promptTopics.length > 0 ? (
                  <V4RankedBars
                    barColor="#7357E8"
                    rows={promptTopics.map(([topic, count]) => ({
                      label: topic,
                      value: count,
                      displayValue: `${count} prompts`,
                    }))}
                  />
                ) : (
                  <div className="text-[12px] text-[#6B6A64] py-4">
                    No prompt opportunities generated yet.
                  </div>
                )}
              </V4Card>
            </div>
          </div>

          <div className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
            <table className="w-full text-[13px]">
              <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[11px] uppercase text-[#6B6A64]">
                <tr>
                  <th className="py-2.5 px-4 text-left">Suggested prompt</th>
                  <th className="py-2.5 px-4 text-left">Source query</th>
                  <th className="py-2.5 px-4 text-right">Impressions</th>
                  <th className="py-2.5 px-4 text-left">Stage</th>
                  <th className="py-2.5 px-4 text-left">Target page</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EDE4]">
                {prompts.slice(0, 50).map((p) => (
                  <tr key={p.id} className="hover:bg-[#FAF9F5]">
                    <td className="py-2.5 px-4 font-medium text-[#141413]">{p.prompt}</td>
                    <td className="py-2.5 px-4 text-[12px] font-mono-label text-[#5C5B55]">
                      {p.sourceQuery || "—"}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums font-semibold">
                      {formatCompact(p.impressions)}
                    </td>
                    <td className="py-2.5 px-4 font-mono-label text-[11px] text-[#5C5B55]">{p.stage}</td>
                    <td className="py-2.5 px-4 text-[12px] text-[#3B6FD8] truncate max-w-[220px]">
                      {p.targetPage ?? "—"}
                    </td>
                  </tr>
                ))}
                {prompts.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#6B6A64]">
                      No prompts built yet for this client.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
