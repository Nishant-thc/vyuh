import Link from "next/link";
import { notFound } from "next/navigation";
import { AuthorizationError, getCurrentUser } from "@/lib/auth/rbac";
import {
  getKeywordIntelligence,
  getPageIntelligence,
  getSiteOverview,
} from "@/lib/semantic/queries";
import { getSiteAll12Insights } from "@/lib/semantic/insights";
import { getSiteDimensions } from "@/lib/semantic/analytics";
import { SiteSubNav } from "@/components/SiteSubNav";
import { TrendChart } from "@/components/TrendChart";
import { CardExportButtons } from "@/components/CardExportButtons";
import {
  formatDateShort,
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";
import {
  ArrowLeft,
  EyeOff,
  Info,
  Tag,
  TrendingDown,
  TrendingUp,
} from "lucide-react";

export default async function SiteWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{
    days?: string;
    start?: string;
    end?: string;
    compare?: "prev" | "dod" | "wow" | "mom" | "custom";
    cStart?: string;
    cEnd?: string;
  }>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const parsedDays = Number(sp.days);
  const days = parsedDays >= 1 && parsedDays <= 480 ? parsedDays : 28;
  const user = await getCurrentUser();

  let overview;
  let keywords;
  let pages;
  let insights;
  let dimensions;

  try {
    [overview, keywords, pages, insights, dimensions] = await Promise.all([
      getSiteOverview(user, siteId, {
        days,
        start: sp.start,
        end: sp.end,
        compare: sp.compare,
        compareStart: sp.cStart,
        compareEnd: sp.cEnd,
        includeProvisional: false,
      }),
      getKeywordIntelligence(user, siteId, { days, limit: 10 }),
      getPageIntelligence(user, siteId, { days, limit: 10 }),
      getSiteAll12Insights(user, siteId),
      getSiteDimensions(user, siteId, { days }),
    ]);
  } catch (err) {
    if (err instanceof AuthorizationError && err.statusCode === 403) {
      return (
        <div className="max-w-xl mx-auto mt-12 bg-white border border-rose-200 rounded-xl p-6">
          <h1 className="text-lg font-semibold text-rose-800">
            403 — Client Access Denied
          </h1>
          <p className="mt-2 text-sm text-slate-600">{err.message}</p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 mt-4 text-sm font-medium text-teal-700 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" /> Back to Authorized Portfolio
          </Link>
        </div>
      );
    }
    notFound();
  }

  const totalBrandedVisible =
    overview.brandedSplit.branded.clicks + overview.brandedSplit.nonBranded.clicks;
  const brandedShare =
    totalBrandedVisible > 0
      ? overview.brandedSplit.branded.clicks / totalBrandedVisible
      : 0;

  // Group pages by Page Type for inline bar comparison
  const pageTypeMap = new Map<string, { clicks: number; impressions: number; count: number }>();
  for (const p of pages.topPages) {
    const cur = pageTypeMap.get(p.pageType) ?? { clicks: 0, impressions: 0, count: 0 };
    cur.clicks += p.clicks;
    cur.impressions += p.impressions;
    cur.count += 1;
    pageTypeMap.set(p.pageType, cur);
  }
  const pageTypes = Array.from(pageTypeMap.entries())
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.clicks - a.clicks);

  const maxBucketClicks = Math.max(1, ...overview.buckets.map((b) => b.clicks));
  const maxPageTypeClicks = Math.max(1, ...pageTypes.map((p) => p.clicks));
  const maxKeywordClicks = Math.max(1, ...keywords.rows.map((k) => k.clicks));
  const maxPageClicks = Math.max(1, ...pages.topPages.map((p) => p.clicks));

  // Position bands across visible queries
  const bands = {
    top3: keywords.rows.filter((q) => q.weightedPosition <= 3.5).length,
    p4to10: keywords.rows.filter((q) => q.weightedPosition > 3.5 && q.weightedPosition <= 10.5).length,
    p11to20: keywords.rows.filter((q) => q.weightedPosition > 10.5 && q.weightedPosition <= 20.5).length,
    p21plus: keywords.rows.filter((q) => q.weightedPosition > 20.5).length,
  };
  const totalBandQueries = Math.max(1, keywords.rows.length);

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={overview.site.clientName}
        hostname={overview.site.hostname}
        gscProperty={overview.site.gscProperty}
        openAlertsCount={overview.openAlerts.length}
        activeTab="overview"
      />

      {/* Provenance & Date Range Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3.5 py-2">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center bg-slate-100 rounded-md p-0.5">
            {[7, 28, 60].map((d) => (
              <Link
                key={d}
                href={`/sites/${siteId}?days=${d}`}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                  days === d
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Last {d}d
              </Link>
            ))}
          </div>
          <span className="inline-flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 text-teal-600" />
            <strong>{overview.provenance.source}</strong> · {overview.provenance.dateRange} vs{" "}
            {overview.provenance.comparisonRange}
          </span>
        </div>
        <span className="text-amber-700 font-medium">
          Latest 3 provisional days shaded & excluded from headline totals
        </span>
      </div>

      {/* Headline KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Clicks (Finalised)</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums">
              {formatNumber(overview.current.clicks)}
            </span>
            <span
              className={`text-xs font-semibold ${
                overview.deltas.clicksPct >= 0 ? "text-emerald-700" : "text-rose-700"
              }`}
            >
              {formatDeltaPercent(overview.deltas.clicksPct)}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            vs {formatNumber(overview.previous.clicks)} prev
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Impressions</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums">
              {formatNumber(overview.current.impressions)}
            </span>
            <span
              className={`text-xs font-semibold ${
                overview.deltas.impressionsPct >= 0 ? "text-emerald-700" : "text-rose-700"
              }`}
            >
              {formatDeltaPercent(overview.deltas.impressionsPct)}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            vs {formatNumber(overview.previous.impressions)} prev
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Average CTR</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">
            {formatPercent(overview.current.ctr, 2)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            prev {formatPercent(overview.previous.ctr, 2)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Weighted Avg Position (GSC)
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums">
              {formatPosition(overview.current.weightedPosition)}
            </span>
            <span className="text-[11px] text-slate-400">Impression-weighted</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            prev {formatPosition(overview.previous.weightedPosition)}
          </div>
        </div>
      </div>

      {/* Main Performance Trend */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Performance Trend (28d vs Previous Period)
            </h2>
            <p className="text-xs text-slate-500">
              Solid teal: current clicks · Dashed slate: previous period · Amber shade:
              provisional days
            </p>
          </div>
          <Link
            href={`/sites/${siteId}/insights`}
            className="text-xs font-medium text-teal-700 hover:underline"
          >
            Explore all 12 Insights →
          </Link>
        </div>
        <TrendChart data={overview.dailySeries} />
      </div>

      {/* 2-Column Inline Bar Tables: Keyword Buckets | Page Types */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Keyword Buckets ({overview.buckets.length})
            </h2>
            <CardExportButtons siteId={siteId} dataset="buckets" days={days} />
          </div>
          <div className="space-y-2.5">
            {overview.buckets.map((b) => (
              <div key={b.name} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800">{b.name}</span>
                  <span className="tabular-nums text-slate-600">
                    <strong className="text-slate-900">{formatNumber(b.clicks)}</strong>{" "}
                    clicks · {formatNumber(b.impressions)} impr · Pos{" "}
                    {formatPosition(b.weightedPosition)}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-600 rounded-full"
                    style={{ width: `${Math.max(4, (b.clicks / maxBucketClicks) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Content / Page Types ({pageTypes.length})
            </h2>
            <span className="text-[11px] text-slate-400">28d finalised</span>
          </div>
          <div className="space-y-2.5">
            {pageTypes.map((pt) => (
              <div key={pt.name} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800">
                    {pt.name}{" "}
                    <span className="text-slate-400">({pt.count} URLs)</span>
                  </span>
                  <span className="tabular-nums text-slate-600">
                    <strong className="text-slate-900">{formatNumber(pt.clicks)}</strong>{" "}
                    clicks · {formatNumber(pt.impressions)} impr
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-500 rounded-full"
                    style={{
                      width: `${Math.max(4, (pt.clicks / maxPageTypeClicks) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 2-Column Inline Bar Tables: Top Keywords | Top Pages */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Top Keywords ({keywords.totalCount})
            </h2>
            <div className="flex items-center gap-2">
              <CardExportButtons siteId={siteId} dataset="queries" days={days} />
              <Link
                href={`/sites/${siteId}/keywords`}
                className="text-xs font-medium text-teal-700 hover:underline"
              >
                All →
              </Link>
            </div>
          </div>
          <div className="space-y-2.5">
            {keywords.rows.slice(0, 7).map((q) => (
              <div key={q.query} className="space-y-1">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-medium text-slate-800 truncate">{q.query}</span>
                  <span className="tabular-nums shrink-0 flex items-center gap-2">
                    <strong className="text-slate-900">{formatNumber(q.clicks)}</strong>
                    <span
                      className={`text-[11px] font-semibold ${
                        q.clicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatDeltaPercent(q.clicksDeltaPct)}
                    </span>
                    <span className="text-slate-400">
                      #{formatPosition(q.weightedPosition)}
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-500 rounded-full"
                    style={{ width: `${Math.max(4, (q.clicks / maxKeywordClicks) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Top Pages ({pages.topPages.length})
            </h2>
            <div className="flex items-center gap-2">
              <CardExportButtons siteId={siteId} dataset="pages" days={days} />
              <Link
                href={`/sites/${siteId}/insights`}
                className="text-xs font-medium text-teal-700 hover:underline"
              >
                Audit →
              </Link>
            </div>
          </div>
          <div className="space-y-2.5">
            {pages.topPages.slice(0, 7).map((p) => (
              <div key={p.pageUrl} className="space-y-1">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-medium text-slate-800 truncate">
                    {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                  </span>
                  <span className="tabular-nums shrink-0 flex items-center gap-2">
                    <strong className="text-slate-900">{formatNumber(p.clicks)}</strong>
                    <span
                      className={`text-[11px] font-semibold ${
                        p.clicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatDeltaPercent(p.clicksDeltaPct)}
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-slate-700 rounded-full"
                    style={{ width: `${Math.max(4, (p.clicks / maxPageClicks) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Gaining vs Losing Pages Spotlight */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <TrendingUp className="h-4 w-4 text-emerald-600" />
              Pages Gaining Clicks ({insights.trendingPages.count})
            </div>
            <Link
              href={`/sites/${siteId}/insights`}
              className="text-xs text-teal-700 hover:underline"
            >
              Trending report →
            </Link>
          </div>
          {insights.trendingPages.items.length === 0 ? (
            <p className="text-xs text-slate-400">
              No pages gained &gt;10% over the previous period.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {insights.trendingPages.items.slice(0, 4).map((p) => (
                <div key={p.pageUrl} className="py-2 flex items-center justify-between">
                  <span className="font-medium text-slate-800 truncate">
                    {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                  </span>
                  <span className="tabular-nums font-semibold text-emerald-700">
                    +{formatNumber(p.gainedClicks)} ({formatDeltaPercent(p.deltaPct)})
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <TrendingDown className="h-4 w-4 text-rose-600" />
              Pages Losing Clicks ({insights.contentDecay.count})
            </div>
            <Link
              href={`/sites/${siteId}/insights`}
              className="text-xs text-teal-700 hover:underline"
            >
              Content decay →
            </Link>
          </div>
          {insights.contentDecay.items.length === 0 ? (
            <p className="text-xs text-slate-400">
              No material content decay detected in this period.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {insights.contentDecay.items.slice(0, 4).map((p) => (
                <div key={p.pageUrl} className="py-2 flex items-center justify-between">
                  <span className="font-medium text-slate-800 truncate">
                    {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                  </span>
                  <span className="tabular-nums font-semibold text-rose-700">
                    -{formatNumber(p.lostClicks)} (-{p.decayPercent.toFixed(1)}%)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Position Distribution + Branded vs Non-Branded + Hidden Term Gap */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold text-slate-900">
            Keyword Position Bands
          </div>
          <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-100">
            <div
              className="bg-emerald-500"
              style={{ width: `${(bands.top3 / totalBandQueries) * 100}%` }}
            />
            <div
              className="bg-teal-500"
              style={{ width: `${(bands.p4to10 / totalBandQueries) * 100}%` }}
            />
            <div
              className="bg-amber-400"
              style={{ width: `${(bands.p11to20 / totalBandQueries) * 100}%` }}
            />
            <div
              className="bg-slate-400"
              style={{ width: `${(bands.p21plus / totalBandQueries) * 100}%` }}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs pt-1">
            <div className="flex justify-between p-2 rounded bg-slate-50">
              <span className="text-emerald-700 font-medium">Top 3</span>
              <span className="font-semibold tabular-nums">{bands.top3}</span>
            </div>
            <div className="flex justify-between p-2 rounded bg-slate-50">
              <span className="text-teal-700 font-medium">Pos 4–10</span>
              <span className="font-semibold tabular-nums">{bands.p4to10}</span>
            </div>
            <div className="flex justify-between p-2 rounded bg-slate-50">
              <span className="text-amber-700 font-medium">Pos 11–20</span>
              <span className="font-semibold tabular-nums">{bands.p11to20}</span>
            </div>
            <div className="flex justify-between p-2 rounded bg-slate-50">
              <span className="text-slate-600 font-medium">Pos 21+</span>
              <span className="font-semibold tabular-nums">{bands.p21plus}</span>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Tag className="h-4 w-4 text-teal-600" />
              Branded vs Non-Branded
            </div>
            <Link
              href={`/sites/${siteId}/settings`}
              className="text-[11px] text-teal-700 hover:underline"
            >
              Edit terms
            </Link>
          </div>
          <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
            <div
              className="bg-teal-600"
              style={{ width: `${Math.round(brandedShare * 100)}%` }}
            />
            <div className="bg-indigo-500 flex-1" />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-lg bg-teal-50/70 border border-teal-100">
              <div className="text-teal-800 font-medium">Branded</div>
              <div className="text-base font-semibold tabular-nums">
                {formatNumber(overview.brandedSplit.branded.clicks)}
              </div>
              <div className="text-[11px] text-slate-500">
                {formatPercent(brandedShare)}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-indigo-50/70 border border-indigo-100">
              <div className="text-indigo-800 font-medium">Non-Branded</div>
              <div className="text-base font-semibold tabular-nums">
                {formatNumber(overview.brandedSplit.nonBranded.clicks)}
              </div>
              <div className="text-[11px] text-slate-500">
                {formatPercent(1 - brandedShare)}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <EyeOff className="h-4 w-4 text-amber-600" />
            Hidden / Anonymised Terms
          </div>
          <p className="text-xs text-slate-500">
            Authoritative property totals vs visible query-row sum:
          </p>
          <div className="space-y-1 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-slate-500">Authoritative Total</span>
              <span className="font-semibold">
                {formatNumber(overview.hiddenTermGap.authoritativeClicks)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Visible Query Sum</span>
              <span>{formatNumber(overview.hiddenTermGap.visibleQueryClicks)}</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-slate-100 font-semibold text-amber-800">
              <span>Hidden Gap</span>
              <span>
                {formatNumber(overview.hiddenTermGap.hiddenClicks)} (
                {formatPercent(overview.hiddenTermGap.hiddenClicksShare)})
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Devices, Countries & Search Types Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold text-slate-900">Devices</div>
          <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-100">
            {dimensions.devices.map((d, idx) => (
              <div
                key={d.value}
                className={
                  idx === 0
                    ? "bg-teal-600"
                    : idx === 1
                      ? "bg-indigo-500"
                      : "bg-amber-400"
                }
                style={{ width: `${Math.round(d.share * 100)}%` }}
              />
            ))}
          </div>
          <div className="space-y-2 text-xs pt-1">
            {dimensions.devices.map((d) => (
              <div key={d.value} className="flex items-center justify-between">
                <span className="font-medium text-slate-700">{d.value}</span>
                <span className="tabular-nums text-slate-600">
                  <strong className="text-slate-900">{formatPercent(d.share)}</strong> ·{" "}
                  {formatNumber(d.clicks)} clicks
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold text-slate-900">Top Countries</div>
          <div className="space-y-2 text-xs">
            {dimensions.countries.slice(0, 5).map((c) => (
              <div key={c.value} className="flex items-center justify-between">
                <span className="font-medium text-slate-800">{c.value}</span>
                <span className="tabular-nums flex items-center gap-2">
                  <strong className="text-slate-900">{formatNumber(c.clicks)}</strong>
                  <span className="text-slate-400">{formatPercent(c.share)}</span>
                  <span
                    className={`text-[11px] font-semibold ${
                      c.clicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                    }`}
                  >
                    {formatDeltaPercent(c.clicksDeltaPct)}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="text-sm font-semibold text-slate-900">Search Types</div>
          <div className="space-y-2 text-xs">
            {dimensions.searchTypes.map((st) => (
              <div key={st.value} className="flex items-center justify-between">
                <span className="font-medium text-slate-800">{st.value}</span>
                <span className="tabular-nums text-slate-600">
                  <strong className="text-slate-900">{formatNumber(st.clicks)}</strong>{" "}
                  clicks ({formatPercent(st.share)})
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Annotations Strip */}
      {overview.annotations.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Recent Timeline Annotations
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {overview.annotations.slice(0, 3).map((a) => (
              <div
                key={a.id}
                className="p-3 rounded-lg border border-slate-100 bg-slate-50/70 text-xs"
              >
                <div className="text-[11px] text-teal-700 font-medium">
                  {formatDateShort(a.date)} · {a.category}
                </div>
                <div className="font-semibold text-slate-900 mt-0.5">{a.title}</div>
                {a.description && (
                  <div className="text-slate-500 mt-0.5 line-clamp-2">
                    {a.description}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
