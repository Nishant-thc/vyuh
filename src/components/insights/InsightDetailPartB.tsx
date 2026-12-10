"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";
import type {
  getFlatTrafficDetail,
  getHeatmapDetail,
  getNotFoundPagesDetail,
  getPerformanceAuditDetail,
  getSeoTestsDetail,
  getTrendingPagesDetail,
} from "@/lib/semantic/insights-detail";
import { createSeoTestAction, deleteSeoTestAction } from "@/app/actions";
import { BeforeAfterBars, CalendarHeatmapGrid, MiniSparkline } from "./InsightVisuals";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FlaskConical,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";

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

/* 7. TRENDING PAGES */
export function TrendingPagesView({
  data,
}: {
  data: Awaited<ReturnType<typeof getTrendingPagesDetail>>;
}) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Pages trending up"
          value={formatNumber(data.kpis.trendingCount)}
          sub={`≥${data.minGrowthPct}% click growth (${data.days}d)`}
          tone="text-emerald-700"
        />
        <KpiCard
          label="Clicks gained"
          value={`+${formatNumber(data.kpis.clicksGained)}`}
          sub={`Window: ${data.dateRange}`}
          tone="text-emerald-700"
        />
        <KpiCard
          label="Pages in both periods"
          value={formatNumber(data.kpis.pagesInBothPeriods)}
          sub="Eligible for period-over-period comparison"
        />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
          Rising pages ({data.items.length})
        </div>
        <div className="overflow-x-auto">
          {data.items.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No pages gained ≥{data.minGrowthPct}% in this window.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Page</th>
                  <th className="py-2.5 px-3 text-right">Clicks</th>
                  <th className="py-2.5 px-3 text-right">Before</th>
                  <th className="py-2.5 px-3 text-right">Change</th>
                  <th className="py-2.5 px-3 text-center">Trend</th>
                  <th className="py-2.5 px-3 text-right">Impr.</th>
                  <th className="py-2.5 px-4 text-right">Pos.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((p) => (
                  <tr key={p.pageUrl} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                      <span className="ml-2 text-[10px] text-slate-400">{p.pageType}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {formatNumber(p.recentClicks)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-500">
                      {formatNumber(p.previousClicks)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-emerald-700">
                      {p.isNew ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px]">
                          New (+{formatNumber(p.gainedClicks)})
                        </span>
                      ) : (
                        <>
                          +{formatNumber(p.gainedClicks)} ({formatDeltaPercent(p.deltaPct)})
                        </>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <MiniSparkline values={p.sparkline} color="#059669" />
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatNumber(p.impressions)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {formatPosition(p.weightedPosition)}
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

/* 8. FLAT TRAFFIC */
export function FlatTrafficView({
  data,
}: {
  data: Awaited<ReturnType<typeof getFlatTrafficDetail>>;
}) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Pages holding steady"
          value={formatNumber(data.kpis.flatCount)}
          sub={`Within ±${data.maxVariancePct}% band · ≥${data.minPriorClicks} clicks`}
        />
        <KpiCard
          label="Clicks in period"
          value={formatNumber(data.kpis.clicksInPeriod)}
          sub={`Window: ${data.dateRange}`}
          tone="text-teal-700"
        />
        <KpiCard
          label="Pages in both periods"
          value={formatNumber(data.kpis.pagesInBothPeriods)}
          sub="Eligible for stability analysis"
        />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
          Steady & stalled pages ({data.items.length})
        </div>
        <div className="overflow-x-auto">
          {data.items.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No pages stayed within ±{data.maxVariancePct}% with at least {data.minPriorClicks} prior clicks.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Page</th>
                  <th className="py-2.5 px-3 text-right">Clicks</th>
                  <th className="py-2.5 px-3 text-right">Before</th>
                  <th className="py-2.5 px-3 text-right">Variance</th>
                  <th className="py-2.5 px-3 text-center">Trend</th>
                  <th className="py-2.5 px-3 text-right">Impr.</th>
                  <th className="py-2.5 px-4 text-right">Pos.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((p) => (
                  <tr key={p.pageUrl} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                      <span className="ml-2 text-[10px] text-slate-400">{p.pageType}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {formatNumber(p.recentClicks)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-500">
                      {formatNumber(p.previousClicks)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-700">
                      {formatDeltaPercent(p.deltaPct)}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <MiniSparkline values={p.sparkline} color="#475569" />
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatNumber(p.impressions)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {formatPosition(p.weightedPosition)}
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

/* 9. PERFORMANCE HEATMAP */
export function HeatmapView({
  data,
}: {
  data: Awaited<ReturnType<typeof getHeatmapDetail>>;
}) {
  const fmtVal = (v: number) =>
    data.metric === "ctr"
      ? `${v.toFixed(2)}%`
      : data.metric === "position"
        ? v.toFixed(1)
        : formatNumber(v);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Best day of week"
          value={data.kpis.bestWeekday}
          sub={`${formatDeltaPercent(data.kpis.bestWeekdayBoostPct)} vs site average`}
          tone="text-teal-700"
        />
        <KpiCard
          label="Best single day"
          value={fmtVal(data.kpis.bestSingleDayValue)}
          sub={data.kpis.bestSingleDayDate}
        />
        <KpiCard
          label="Days with finalized data"
          value={formatNumber(data.kpis.daysWithData)}
          sub={data.dateRange}
        />
      </div>

      {/* Calendar Heatmap */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            By day — {data.metric.toUpperCase()} intensity
          </h2>
          <span className="text-xs text-slate-500">Hover any day cell for exact numbers</span>
        </div>
        <CalendarHeatmapGrid cells={data.cells} metric={data.metric} />
      </div>

      {/* 7-day weekday breakdown */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Day-of-week demand pattern</h2>
        <div className="grid grid-cols-2 sm:grid-cols-7 gap-2.5 text-center text-xs">
          {data.weekdays.map((w) => (
            <div
              key={w.day}
              className={`p-3 rounded-lg border ${
                w.vsAvgPct > 3
                  ? "bg-teal-50 border-teal-200 text-teal-900"
                  : w.vsAvgPct < -5
                    ? "bg-slate-50 border-slate-200 text-slate-500"
                    : "bg-white border-slate-200 text-slate-800"
              }`}
            >
              <div className="font-semibold">{w.day}</div>
              <div className="text-lg font-semibold tabular-nums mt-1">
                {fmtVal(w.avgValue)}
              </div>
              <div className="text-[11px] tabular-nums">
                {formatDeltaPercent(w.vsAvgPct)}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Top 7 Best Days */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
          Top 7 Best Days ({data.metric})
        </div>
        <div className="divide-y divide-slate-100 text-xs">
          {data.topDays.map((d, idx) => (
            <div key={d.date} className="px-5 py-2.5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="w-5 text-slate-400 font-semibold tabular-nums">#{idx + 1}</span>
                <span className="font-medium text-slate-900 tabular-nums">{d.date}</span>
                <span className="text-slate-500">{d.weekday}</span>
              </div>
              <div className="flex items-center gap-5 tabular-nums">
                <span className="text-slate-500">{formatNumber(d.impressions)} impr</span>
                <span className="font-semibold text-teal-700">{fmtVal(d.value)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* 10. PAGES BY MONTH (PERFORMANCE AUDIT) */
export function PerformanceAuditView({
  data,
}: {
  data: Awaited<ReturnType<typeof getPerformanceAuditDetail>>;
}) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <KpiCard label="Pages tracked" value={formatNumber(data.kpis.pagesCount)} sub={`Across ${data.months.length} months`} />
        <KpiCard label="Total GSC clicks" value={formatNumber(data.kpis.totalClicks)} tone="text-teal-700" />
        <KpiCard label="Total GSC impressions" value={formatNumber(data.kpis.totalImpressions)} />
        <KpiCard
          label="GA4 sessions"
          value={data.hasGa4 ? formatNumber(data.kpis.totalGa4Sessions) : "Not connected"}
          sub={data.hasGa4 ? "Matched by landing page path" : "Connect GA4 to overlay sessions"}
        />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800">
            Monthly Page Matrix — Metric: {data.metric.toUpperCase()}
          </span>
          <span className="text-slate-500">Most recent month first</span>
        </div>
        <div className="overflow-x-auto">
          {data.rows.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">No page facts available yet.</p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4 sticky left-0 bg-slate-50">Page</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                  {data.months.map((m) => (
                    <th key={m} className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                      {m}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r) => {
                  const total =
                    data.metric === "impressions"
                      ? r.totalImpressions
                      : data.metric === "sessions"
                        ? r.totalSessions
                        : r.totalClicks;
                  return (
                    <tr key={r.pageUrl} className="hover:bg-slate-50/60">
                      <td className="py-2 px-4 font-medium text-slate-900 max-w-[260px] truncate" title={r.pageUrl}>
                        {r.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums font-semibold text-slate-900">
                        {formatNumber(total)}
                      </td>
                      {data.months.map((m) => {
                        const cell = r.byMonth[m];
                        const val =
                          data.metric === "impressions"
                            ? (cell?.impressions ?? 0)
                            : data.metric === "sessions"
                              ? (cell?.sessions ?? 0)
                              : (cell?.clicks ?? 0);
                        return (
                          <td
                            key={m}
                            className={`py-2 px-2.5 text-right tabular-nums ${
                              val > 0 ? "text-slate-700" : "text-slate-300"
                            }`}
                          >
                            {val > 0 ? formatNumber(val) : "—"}
                          </td>
                        );
                      })}
                    </tr>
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

/* 11. 404 & AI-MADE URLS */
export function NotFoundPagesView({
  data,
  hostname,
}: {
  data: Awaited<ReturnType<typeof getNotFoundPagesDetail>>;
  hostname: string;
}) {
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  function copyPath(path: string) {
    navigator.clipboard.writeText(path).catch(() => {});
    setCopiedPath(path);
    setTimeout(() => setCopiedPath(null), 2000);
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="404 & failed URLs"
          value={formatNumber(data.kpis.notFoundCount)}
          sub={`GA4 404s + GSC failures + Bing 404s`}
          tone="text-rose-700"
        />
        <KpiCard
          label="404 landing sessions (GA4)"
          value={formatNumber(data.kpis.totalSessions)}
          sub={`Window: ${data.dateRange}`}
        />
        <KpiCard
          label="AI assistant referral sessions"
          value={formatNumber(data.kpis.aiReferredSessions)}
          sub={
            data.aiReferrers.length > 0
              ? `${data.aiReferrers.length} AI referrers detected`
              : "From GA4 AI referral channels"
          }
          tone="text-indigo-700"
        />
      </div>

      {data.aiReferrers.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 mb-2.5">
            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
            AI Assistant Referrers (GA4)
          </div>
          <div className="flex flex-wrap gap-2">
            {data.aiReferrers.map((r) => (
              <div
                key={r.sourceMedium}
                className="px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 flex items-center gap-2"
              >
                <span className="font-medium">{r.sourceMedium}</span>
                <span className="font-semibold tabular-nums">
                  {formatNumber(r.sessions)} sessions
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
          Broken & 404 URLs ({data.items.length})
        </div>
        <div className="overflow-x-auto">
          {data.items.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No 404 landing pages or failed URL inspections found in this window.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Path</th>
                  <th className="py-2.5 px-3">Issue / Title</th>
                  <th className="py-2.5 px-3">Source</th>
                  <th className="py-2.5 px-3 text-right">Sessions</th>
                  <th className="py-2.5 px-3 text-right">Last seen</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((item, i) => (
                  <tr key={`${item.url}-${i}`} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-900">
                      {item.url}
                      {item.isAi && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-sans text-[10px] font-semibold">
                          AI
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-rose-700">{item.issue}</td>
                    <td className="py-2.5 px-3 text-slate-500">{item.source}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatNumber(item.sessions)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-500">
                      {item.lastSeen}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyPath(item.url)}
                          className="p-1 rounded border border-slate-200 text-slate-600 hover:border-teal-500 hover:text-teal-700 cursor-pointer"
                          title="Copy path"
                        >
                          {copiedPath === item.url ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <a
                          href={`https://${hostname}${item.url.startsWith("/") ? item.url : `/${item.url}`}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1 rounded border border-slate-200 text-slate-600 hover:border-teal-500 hover:text-teal-700"
                          title="Open URL in new tab"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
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

/* 12. SEO TESTS */
export function SeoTestsView({
  data,
  siteId,
}: {
  data: Awaited<ReturnType<typeof getSeoTestsDetail>>;
  siteId: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [showBuilder, setShowBuilder] = useState(data.tests.length === 0);
  const [expandedId, setExpandedId] = useState<string | null>(data.tests[0]?.id ?? null);

  const [title, setTitle] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [testedUrls, setTestedUrls] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError("Please enter a test name.");
      return;
    }
    startTransition(async () => {
      try {
        await createSeoTestAction({ siteId, title, date, description, testedUrls });
        setTitle("");
        setDescription("");
        setTestedUrls("");
        setShowBuilder(false);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to create SEO test.");
      }
    });
  }

  function handleDelete(id: string) {
    startTransition(async () => {
      await deleteSeoTestAction(id, siteId);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <KpiCard label="Total SEO tests" value={formatNumber(data.kpis.testsCount)} sub={`${data.windowDays}d before vs after`} />
        <KpiCard label="Likely helped" value={formatNumber(data.kpis.helpedCount)} tone="text-emerald-700" />
        <KpiCard label="Likely hurt" value={formatNumber(data.kpis.hurtCount)} tone="text-rose-700" />
        <KpiCard label="Too early / running" value={formatNumber(data.kpis.runningCount)} tone="text-indigo-700" />
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setShowBuilder((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          {showBuilder ? "Close test builder" : "New SEO test"}
        </button>
      </div>

      {showBuilder && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-teal-200 rounded-xl p-5 shadow-2xs space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <FlaskConical className="h-4 w-4 text-teal-600" />
            Log a new SEO experiment
          </div>
          {error && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="sm:col-span-2 block">
              <span className="font-medium text-slate-700">Experiment title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Title tag + FAQ schema refresh on top 5 commercial pages"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Launch date</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="font-medium text-slate-700">Hypothesis / notes</span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What changed and what metric do we expect to move?"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Tested URLs (one per line or comma-separated)</span>
              <textarea
                rows={2}
                value={testedUrls}
                onChange={(e) => setTestedUrls(e.target.value)}
                placeholder="/pricing&#10;/solutions/enterprise"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono focus:border-teal-500 focus:outline-none"
              />
            </label>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isPending}
              className="px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              {isPending ? "Saving..." : "Save SEO test"}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
          Logged SEO experiments ({data.tests.length})
        </div>

        {data.tests.length === 0 ? (
          <p className="p-6 text-xs text-slate-500">
            No SEO tests logged yet. Use the form above to track a change and automatically measure {data.windowDays}-day before/after GSC + GA4 performance.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.tests.map((t) => {
              const isOpen = expandedId === t.id;
              return (
                <div key={t.id} className="text-xs">
                  <div className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : t.id)}
                      className="flex items-center gap-2.5 text-left flex-1 cursor-pointer"
                    >
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-slate-400" />
                      )}
                      <div>
                        <div className="font-semibold text-slate-900">{t.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Started {t.date} · {t.postDaysCount} post-change days ·{" "}
                          {t.testedUrls.length > 0
                            ? `${t.testedUrls.length} URLs tracked`
                            : "Site-wide cohort"}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`px-2.5 py-1 rounded-full font-semibold ${
                          t.verdict === "HELPED"
                            ? "bg-emerald-100 text-emerald-800"
                            : t.verdict === "HURT"
                              ? "bg-rose-100 text-rose-800"
                              : t.verdict === "TOO_EARLY"
                                ? "bg-indigo-100 text-indigo-800"
                                : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {t.verdict.replace("_", " ")} ({formatDeltaPercent(t.metrics.clicksDeltaPct)})
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDelete(t.id)}
                        disabled={isPending}
                        className="p-1.5 rounded border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-300 cursor-pointer"
                        title="Delete test"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="px-6 pb-5 pt-2 bg-slate-50/50 border-t border-slate-100 space-y-4">
                      {t.description && <p className="text-slate-600">{t.description}</p>}

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                        <div className="p-3 rounded-lg bg-white border border-slate-200">
                          <div className="text-[10px] uppercase text-slate-500">Clicks</div>
                          <div className="font-semibold tabular-nums mt-0.5">
                            {formatNumber(t.metrics.postClicks)}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            vs {formatNumber(t.metrics.preClicks)} ({formatDeltaPercent(t.metrics.clicksDeltaPct)})
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-white border border-slate-200">
                          <div className="text-[10px] uppercase text-slate-500">Impressions</div>
                          <div className="font-semibold tabular-nums mt-0.5">
                            {formatNumber(t.metrics.postImpr)}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {formatDeltaPercent(t.metrics.imprDeltaPct)}
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-white border border-slate-200">
                          <div className="text-[10px] uppercase text-slate-500">CTR</div>
                          <div className="font-semibold tabular-nums mt-0.5">
                            {formatPercent(t.metrics.postCtr)}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            vs {formatPercent(t.metrics.preCtr)}
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-white border border-slate-200">
                          <div className="text-[10px] uppercase text-slate-500">Wtd. Position</div>
                          <div className="font-semibold tabular-nums mt-0.5">
                            {formatPosition(t.metrics.postPos)}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            vs {formatPosition(t.metrics.prePos)}
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-white border border-slate-200">
                          <div className="text-[10px] uppercase text-slate-500">GA4 Sessions</div>
                          <div className="font-semibold tabular-nums mt-0.5">
                            {formatNumber(t.metrics.postGa4Sessions)}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            vs {formatNumber(t.metrics.preGa4Sessions)}
                          </div>
                        </div>
                      </div>

                      <BeforeAfterBars series={t.dailySeries} rolloutDate={t.date} />

                      {t.testedUrls.length > 0 && (
                        <div>
                          <div className="text-[11px] font-semibold uppercase text-slate-500 mb-1.5">
                            Tested URL Cohort
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {t.testedUrls.map((u) => (
                              <code
                                key={u}
                                className="px-2 py-1 rounded bg-white border border-slate-200 text-[11px] text-slate-700"
                              >
                                {u}
                              </code>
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
    </div>
  );
}
