"use client";

import { Fragment, useState } from "react";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";
import type {
  getCannibalizationDetail,
  getContentDecayDetail,
  getCoreWebVitalsDetail,
  getGoogleUpdatesDetail,
  getLowCtrDetail,
  getStrikingDistanceDetail,
} from "@/lib/semantic/insights-detail";
import { BeforeAfterBars, TopOpportunityBars } from "./InsightVisuals";
import { ChevronDown, ChevronRight, AlertTriangle, CheckCircle2, Info } from "lucide-react";

function KpiCard({
  label,
  value,
  sub,
  tone = "text-slate-900",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: string;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`text-2xl font-semibold tabular-nums mt-1 ${tone}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-400 mt-0.5">{sub}</div>}
    </div>
  );
}

/* 1. STRIKING DISTANCE */
export function StrikingDistanceView({
  data,
}: {
  data: Awaited<ReturnType<typeof getStrikingDistanceDetail>>;
}) {
  const [mode, setMode] = useState<"keywords" | "buckets">("keywords");

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Keywords in striking distance"
          value={formatNumber(data.kpis.keywordsCount)}
          sub={`Pos ${data.minPos}–${data.maxPos} · ≥${formatNumber(data.minImpressions)} impr`}
        />
        <KpiCard
          label={`Est. extra clicks / mo (+${data.climbSteps} spots)`}
          value={`≈ +${formatNumber(data.kpis.estExtraClicksPerMonth)}`}
          sub="Normalized to 30-day run rate"
          tone="text-teal-700"
        />
        <KpiCard
          label="Keyword buckets represented"
          value={formatNumber(data.kpis.bucketsCount)}
          sub={`${formatNumber(data.kpis.totalImpressions)} monthly impressions`}
        />
      </div>

      <TopOpportunityBars
        title={`Top 10 striking-distance opportunities (if climbing +${data.climbSteps} places)`}
        items={data.top10.map((x) => ({
          label: x.query,
          value: x.estExtraMonthly,
          sublabel: `pos ${formatPosition(x.weightedPosition)} → ${formatPosition(x.afterClimbPosition)}`,
        }))}
      />

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode("keywords")}
              className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                mode === "keywords" ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Keywords ({data.items.length})
            </button>
            <button
              type="button"
              onClick={() => setMode("buckets")}
              className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                mode === "buckets" ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Buckets ({data.bucketRollup.length})
            </button>
          </div>
          <span className="text-xs text-slate-500">Window: {data.dateRange}</span>
        </div>

        <div className="overflow-x-auto">
          {mode === "keywords" ? (
            data.items.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">
                No queries match the current position and impression thresholds. Try lowering minimum impressions or expanding the position range.
              </p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                    <th className="py-2.5 px-4">Keyword</th>
                    <th className="py-2.5 px-3">Bucket</th>
                    <th className="py-2.5 px-3 text-right">Position</th>
                    <th className="py-2.5 px-3 text-right">After +{data.climbSteps}</th>
                    <th className="py-2.5 px-3 text-right">Impr / mo</th>
                    <th className="py-2.5 px-3 text-right">Clicks / mo</th>
                    <th className="py-2.5 px-4 text-right">Est. extra / mo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((q) => (
                    <tr key={q.query} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {q.query}
                        {q.isBranded && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-[10px] text-slate-600">
                            Branded
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">{q.bucketName}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatPosition(q.weightedPosition)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-teal-700 font-medium">
                        {formatPosition(q.afterClimbPosition)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatNumber(q.impressionsPerMonth)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatNumber(q.clicksPerMonth)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-teal-700">
                        +{formatNumber(q.estExtraMonthly)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Keyword Bucket</th>
                  <th className="py-2.5 px-3 text-right">Queries</th>
                  <th className="py-2.5 px-3 text-right">Impr / mo</th>
                  <th className="py-2.5 px-3 text-right">Clicks / mo</th>
                  <th className="py-2.5 px-4 text-right">Est. extra / mo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.bucketRollup.map((b) => (
                  <tr key={b.bucketName} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-medium text-slate-900">{b.bucketName}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{formatNumber(b.queryCount)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{formatNumber(b.impressions)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{formatNumber(b.clicks)}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-teal-700">
                      +{formatNumber(b.estExtraMonthly)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/* 2. LOW CTR FOR POSITION */
export function LowCtrView({
  data,
}: {
  data: Awaited<ReturnType<typeof getLowCtrDetail>>;
}) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Keywords below usual CTR"
          value={formatNumber(data.kpis.keywordsCount)}
          sub={`Top ${data.maxPos} · ≥${data.gapPct}% below expected`}
        />
        <KpiCard
          label="Est. clicks / mo to win back"
          value={`≈ +${formatNumber(data.kpis.estWinBackClicksPerMonth)}`}
          sub={data.curveSource}
          tone="text-emerald-700"
        />
        <KpiCard
          label="Typical CTR gap"
          value={`-${data.kpis.typicalGapPct.toFixed(1)}%`}
          sub="Average shortfall vs expected curve"
          tone="text-rose-700"
        />
      </div>

      <TopOpportunityBars
        title="Biggest CTR gaps (recoverable clicks / mo)"
        accentClass="bg-emerald-600"
        items={data.top10.map((x) => ({
          label: x.query,
          value: x.recoverableClicks,
          sublabel: `${formatPercent(x.observedCtr)} vs ${formatPercent(x.expectedCtr)}`,
        }))}
      />

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800">
            Underperforming queries ({data.items.length})
          </span>
          <span className="text-slate-500">
            Baseline: {data.curveSource} · Window: {data.dateRange}
          </span>
        </div>
        <div className="overflow-x-auto">
          {data.items.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No queries are materially underperforming their expected CTR curve with the current settings.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Keyword</th>
                  <th className="py-2.5 px-3">Bucket</th>
                  <th className="py-2.5 px-3 text-right">Position</th>
                  <th className="py-2.5 px-3 text-right">Observed CTR</th>
                  <th className="py-2.5 px-3 text-right">Usual CTR</th>
                  <th className="py-2.5 px-3 text-right">Impressions</th>
                  <th className="py-2.5 px-4 text-right">Est. extra / mo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((x) => (
                  <tr key={x.query} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-medium text-slate-900">{x.query}</td>
                    <td className="py-2.5 px-3 text-slate-500">{x.bucketName}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatPosition(x.weightedPosition)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-rose-700 font-medium">
                      {formatPercent(x.observedCtr)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">
                      {formatPercent(x.expectedCtr)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatNumber(x.impressions)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-emerald-700">
                      +{formatNumber(x.recoverableClicks)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/* 3. CANNIBALIZATION */
export function CannibalizationView({
  data,
}: {
  data: Awaited<ReturnType<typeof getCannibalizationDetail>>;
}) {
  const [expanded, setExpanded] = useState<string | null>(data.items[0]?.id ?? null);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Keywords / intents split"
          value={formatNumber(data.kpis.splitKeywordsCount)}
          sub="Canonical conflicts + competing URL overlaps"
          tone="text-indigo-700"
        />
        <KpiCard
          label="Need a look (high severity)"
          value={formatNumber(data.kpis.needsLookCount)}
          sub="Secondary URL holding ≥30% share or canonical mismatch"
          tone="text-rose-700"
        />
        <KpiCard
          label="Clicks at stake"
          value={formatNumber(data.kpis.clicksAtStake)}
          sub={`Window: ${data.dateRange}`}
        />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800">
            Competing URL breakdown (click any row to inspect URL shares)
          </span>
          <span className="text-slate-500">{data.items.length} signals</span>
        </div>

        {data.items.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">
            No cannibalization conflicts detected for the current thresholds.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.items.map((item) => {
              const isOpen = expanded === item.id;
              return (
                <div key={item.id} className="text-xs">
                  <button
                    type="button"
                    onClick={() => setExpanded(isOpen ? null : item.id)}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{item.query}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {item.competingUrls.length} competing URLs · {item.source}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          item.severity === "HIGH"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {item.severity === "HIGH" ? "Needs a look" : "Watch"}
                      </span>
                      <div className="text-right tabular-nums">
                        <div className="font-semibold text-slate-900">
                          {formatNumber(item.totalImpressions)} impr
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatNumber(item.clicksAtStake)} clicks
                        </div>
                      </div>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-5 pb-4 pt-1 bg-slate-50/50 border-t border-slate-100">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="text-slate-500 uppercase text-[11px] border-b border-slate-200">
                            <th className="py-2 pr-3">Competing URL</th>
                            <th className="py-2 px-3 text-right">Share</th>
                            <th className="py-2 px-3 text-right">Clicks</th>
                            <th className="py-2 px-3 text-right">Impressions</th>
                            <th className="py-2 pl-3 text-right">Wtd. Pos</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/60">
                          {item.competingUrls.map((u) => (
                            <tr key={u.url}>
                              <td className="py-2 pr-3 font-mono text-[11px] text-slate-800">
                                {u.url}
                                {u.isPrimary && (
                                  <span className="ml-2 px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 font-sans text-[10px] font-semibold">
                                    Primary
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right tabular-nums font-semibold">
                                {u.sharePct}%
                              </td>
                              <td className="py-2 px-3 text-right tabular-nums">
                                {formatNumber(u.clicks)}
                              </td>
                              <td className="py-2 px-3 text-right tabular-nums">
                                {formatNumber(u.impressions)}
                              </td>
                              <td className="py-2 pl-3 text-right tabular-nums">
                                {u.weightedPosition > 0 ? formatPosition(u.weightedPosition) : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* 4. CONTENT DECAY */
export function ContentDecayView({
  data,
}: {
  data: Awaited<ReturnType<typeof getContentDecayDetail>>;
}) {
  const [expandedUrl, setExpandedUrl] = useState<string | null>(
    data.items[0]?.pageUrl ?? null
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label={data.direction === "lost" ? "Pages decaying" : "Pages recovering / growing"}
          value={formatNumber(data.kpis.pagesCount)}
          sub={`Threshold: ≥${data.minDecayPct}% vs prior peak`}
          tone={data.direction === "lost" ? "text-rose-700" : "text-emerald-700"}
        />
        <KpiCard
          label={data.direction === "lost" ? "Clicks lost vs peak" : "Clicks gained vs prior peak"}
          value={
            data.direction === "lost"
              ? `-${formatNumber(data.kpis.clicksDeltaTotal)}`
              : `+${formatNumber(data.kpis.clicksDeltaTotal)}`
          }
          sub={`Latest month: ${data.latestMonth}`}
          tone={data.direction === "lost" ? "text-rose-700" : "text-emerald-700"}
        />
        <KpiCard
          label="Pages analyzed"
          value={formatNumber(data.kpis.totalPagesAnalyzed)}
          sub={`Across ${data.months.length} months of stored GSC history`}
        />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800">
            Page trajectory by month (click any row to inspect monthly bars)
          </span>
          <span className="text-slate-500">{data.items.length} pages</span>
        </div>

        <div className="overflow-x-auto">
          {data.items.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No pages match the current {data.direction === "lost" ? "decay" : "recovery"} threshold.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Page URL</th>
                  <th className="py-2.5 px-3">Type</th>
                  {data.months.map((m) => (
                    <th key={m} className="py-2.5 px-2.5 text-right tabular-nums">
                      {m}
                    </th>
                  ))}
                  <th className="py-2.5 px-3 text-right">Change</th>
                  <th className="py-2.5 px-4 text-right">
                    {data.direction === "lost" ? "Lost" : "Gained"}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((p) => {
                  const isOpen = expandedUrl === p.pageUrl;
                  const maxMonthly = Math.max(1, ...p.monthlySeries.map((m) => m.clicks));
                  return (
                    <Fragment key={p.pageUrl}>
                      <tr
                        onClick={() => setExpandedUrl(isOpen ? null : p.pageUrl)}
                        className="hover:bg-slate-50/70 cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-medium text-slate-900">
                          <span className="inline-flex items-center gap-1.5">
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                            )}
                            {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-500">{p.pageType}</td>
                        {p.monthlySeries.map((ms) => (
                          <td key={ms.month} className="py-2.5 px-2.5 text-right tabular-nums text-slate-700">
                            {formatNumber(ms.clicks)}
                          </td>
                        ))}
                        <td
                          className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                            p.deltaPct < 0 ? "text-rose-700" : "text-emerald-700"
                          }`}
                        >
                          {formatDeltaPercent(p.deltaPct)}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right tabular-nums font-semibold ${
                            data.direction === "lost" ? "text-rose-700" : "text-emerald-700"
                          }`}
                        >
                          {data.direction === "lost"
                            ? `-${formatNumber(p.lostClicks)}`
                            : `+${formatNumber(p.gainedClicks)}`}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-slate-50/60">
                          <td colSpan={4 + data.months.length} className="px-6 py-4">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                              <div className="md:col-span-2">
                                <div className="text-[11px] font-semibold text-slate-600 mb-2">
                                  Monthly Clicks Trajectory (Peak: {p.peakMonth} with{" "}
                                  {formatNumber(p.peakClicks)} clicks)
                                </div>
                                <div className="h-20 flex items-end gap-2 border-b border-slate-200 pb-1">
                                  {p.monthlySeries.map((ms) => (
                                    <div key={ms.month} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                                      <div
                                        className={`w-full rounded-t-xs ${
                                          ms.month === p.peakMonth ? "bg-teal-600" : "bg-slate-400"
                                        }`}
                                        style={{
                                          height: `${Math.max(8, Math.round((ms.clicks / maxMonthly) * 100))}%`,
                                        }}
                                      />
                                      <span className="text-[10px] text-slate-500 tabular-nums">
                                        {ms.month.slice(5)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-2 text-xs">
                                <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                                  <div className="text-[11px] text-slate-500">Latest Impr</div>
                                  <div className="font-semibold tabular-nums mt-0.5">
                                    {formatNumber(p.recentImpressions)}
                                  </div>
                                </div>
                                <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                                  <div className="text-[11px] text-slate-500">Wtd. Position</div>
                                  <div className="font-semibold tabular-nums mt-0.5">
                                    {formatPosition(p.recentWeightedPosition)}
                                  </div>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/* 5. GOOGLE UPDATE IMPACT */
export function GoogleUpdatesView({
  data,
}: {
  data: Awaited<ReturnType<typeof getGoogleUpdatesDetail>>;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(data.updates[0]?.id ?? null);
  const [feedFilter, setFeedFilter] = useState<"ALL" | "GOOGLE_UPDATE" | "NOTE">("ALL");

  const filteredFeed = data.changesFeed.filter((c) => {
    if (feedFilter === "ALL") return true;
    if (feedFilter === "GOOGLE_UPDATE") return c.category === "GOOGLE_UPDATE";
    return c.category !== "GOOGLE_UPDATE";
  });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Logged Google updates"
          value={formatNumber(data.kpis.updatesCount)}
          sub={`Comparing ${data.windowDays}d before vs ${data.windowDays}d after`}
        />
        <KpiCard
          label="Likely hurt"
          value={formatNumber(data.kpis.hurtCount)}
          sub="Clicks declined ≥5% post-rollout"
          tone="text-rose-700"
        />
        <KpiCard
          label="Likely helped"
          value={formatNumber(data.kpis.helpedCount)}
          sub="Clicks gained ≥5% post-rollout"
          tone="text-emerald-700"
        />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
          Algorithm Rollout Impact (click any update to inspect Before/After chart & moved pages)
        </div>
        {data.updates.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">
            No Google algorithm update annotations logged for this site yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.updates.map((u) => {
              const isOpen = expandedId === u.id;
              return (
                <div key={u.id} className="text-xs">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : u.id)}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-slate-400" />
                      )}
                      <div>
                        <div className="font-semibold text-slate-900">{u.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Rollout: {u.date} · {data.windowDays}d before ({formatNumber(u.preClicks)} clicks) → after ({formatNumber(u.postClicks)} clicks)
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full font-semibold ${
                        u.verdict === "HURT"
                          ? "bg-rose-100 text-rose-800"
                          : u.verdict === "HELPED"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {u.verdict} ({formatDeltaPercent(u.deltaPct)})
                    </span>
                  </button>

                  {isOpen && (
                    <div className="px-6 pb-5 pt-2 bg-slate-50/50 border-t border-slate-100 space-y-4">
                      <BeforeAfterBars series={u.dailySeries} rolloutDate={u.date} />

                      {u.topMovedPages.length > 0 && (
                        <div>
                          <div className="text-[11px] font-semibold uppercase text-slate-500 mb-2">
                            What moved most (Pages)
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {u.topMovedPages.map((mp) => (
                              <div
                                key={mp.pageUrl}
                                className="px-3 py-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2"
                              >
                                <span className="truncate font-medium text-slate-800">
                                  {mp.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                                </span>
                                <span
                                  className={`tabular-nums font-semibold shrink-0 ${
                                    mp.diff >= 0 ? "text-emerald-700" : "text-rose-700"
                                  }`}
                                >
                                  {mp.diff >= 0 ? "+" : ""}
                                  {formatNumber(mp.diff)} ({formatDeltaPercent(mp.deltaPct)})
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Unified Changes Feed */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-800">
            Unified Changes Feed ({filteredFeed.length})
          </span>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
            {(["ALL", "GOOGLE_UPDATE", "NOTE"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFeedFilter(tab)}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  feedFilter === tab ? "bg-teal-600 text-white" : "text-slate-600"
                }`}
              >
                {tab === "ALL" ? "All" : tab === "GOOGLE_UPDATE" ? "Updates" : "Site Notes & Tests"}
              </button>
            ))}
          </div>
        </div>
        <div className="divide-y divide-slate-100 text-xs">
          {filteredFeed.length === 0 ? (
            <p className="p-5 text-slate-500">No annotations recorded.</p>
          ) : (
            filteredFeed.map((item) => (
              <div key={item.id} className="px-5 py-3 flex items-start justify-between gap-4">
                <div>
                  <div className="font-medium text-slate-900">{item.title}</div>
                  {item.description && (
                    <div className="text-slate-500 mt-0.5">{item.description}</div>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                    {item.category}
                  </span>
                  <div className="text-[11px] text-slate-400 tabular-nums mt-1">{item.date}</div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/* 6. CORE WEB VITALS */
export function CoreWebVitalsView({
  data,
}: {
  data: Awaited<ReturnType<typeof getCoreWebVitalsDetail>>;
}) {
  const [filter, setFilter] = useState<"ALL" | "LCP" | "INP" | "CLS">("ALL");

  const badge = (status: string) => {
    if (status === "GOOD")
      return "bg-emerald-100 text-emerald-800";
    if (status === "NI")
      return "bg-amber-100 text-amber-800";
    if (status === "POOR")
      return "bg-rose-100 text-rose-800";
    return "bg-slate-100 text-slate-500";
  };

  const filteredPages = data.pageDiagnostics.filter((p) => {
    if (filter === "LCP") return p.lcpStatus !== "GOOD";
    if (filter === "INP") return p.inpStatus !== "GOOD";
    if (filter === "CLS") return p.clsStatus !== "GOOD";
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <KpiCard
          label={`Pass rate (${data.device === "PHONE" ? "Mobile" : "Desktop"})`}
          value={data.hasRealData || data.isDemo ? `${data.kpis.passSharePct}%` : "N/A"}
          sub={data.originFallback ? "Origin-level CrUX fallback (≈)" : "URL-level CrUX"}
          tone="text-teal-700"
        />
        <KpiCard
          label="LCP (Largest Contentful Paint)"
          value={data.kpis.lcpMs > 0 ? `${(data.kpis.lcpMs / 1000).toFixed(2)}s` : "—"}
          sub="Good: ≤ 2.50s"
          tone={data.kpis.lcpStatus === "GOOD" ? "text-emerald-700" : "text-amber-700"}
        />
        <KpiCard
          label="INP (Interaction to Next Paint)"
          value={data.kpis.inpMs > 0 ? `${data.kpis.inpMs} ms` : "—"}
          sub="Good: ≤ 200 ms"
          tone={data.kpis.inpStatus === "GOOD" ? "text-emerald-700" : "text-amber-700"}
        />
        <KpiCard
          label="CLS (Cumulative Layout Shift)"
          value={data.hasRealData || data.isDemo ? data.kpis.cls.toFixed(2) : "—"}
          sub="Good: ≤ 0.10"
          tone={data.kpis.clsStatus === "GOOD" ? "text-emerald-700" : "text-amber-700"}
        />
      </div>

      <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-700 flex items-start gap-2.5">
        <Info className="h-4 w-4 text-teal-600 shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold">Provenance:</span> {data.dataSource}.{" "}
          {data.originFallback &&
            "Pages without sufficient individual CrUX traffic display the origin-level field metric marked with ≈ (never fabricated)."}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800">
            Top Search Landing Pages — Field CWV Status ({filteredPages.length})
          </span>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
            {(
              [
                { id: "ALL", label: "All" },
                { id: "LCP", label: "Failing LCP" },
                { id: "INP", label: "Failing INP" },
                { id: "CLS", label: "Failing CLS" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  filter === f.id ? "bg-teal-600 text-white" : "text-slate-600"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredPages.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> No pages failing this metric filter.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Page URL</th>
                  <th className="py-2.5 px-3 text-right">Clicks</th>
                  <th className="py-2.5 px-3 text-right">LCP</th>
                  <th className="py-2.5 px-3 text-right">INP</th>
                  <th className="py-2.5 px-4 text-right">CLS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPages.map((p) => (
                  <tr key={p.pageUrl} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                      {p.originFallback && (
                        <span className="ml-1.5 text-[10px] text-slate-400" title="Origin fallback">
                          ≈
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatNumber(p.clicks)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      <span className={`px-2 py-0.5 rounded-full font-medium ${badge(p.lcpStatus)}`}>
                        {p.lcpMs > 0 ? `${(p.lcpMs / 1000).toFixed(2)}s` : "—"}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      <span className={`px-2 py-0.5 rounded-full font-medium ${badge(p.inpStatus)}`}>
                        {p.inpMs > 0 ? `${p.inpMs}ms` : "—"}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      <span className={`px-2 py-0.5 rounded-full font-medium ${badge(p.clsStatus)}`}>
                        {data.hasRealData || data.isDemo ? p.cls.toFixed(2) : "—"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {!data.hasRealData && !data.isDemo && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-900 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          No CrUX records stored yet for this property. Trigger a sync from the site workspace to fetch live Chrome UX Report field metrics.
        </div>
      )}
    </div>
  );
}
