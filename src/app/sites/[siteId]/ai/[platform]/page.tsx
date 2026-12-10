import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Bot, Cloud, Sparkles } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteHeader } from "@/lib/semantic/queries";
import {
  AI_PLATFORM_META,
  AI_PLATFORM_SLUGS,
  getAiPlatformDetail,
  isValidAiPlatform,
} from "@/lib/semantic/ai-platforms";
import { SiteSubNav } from "@/components/SiteSubNav";
import { CardExportButtons } from "@/components/CardExportButtons";
import { formatDeltaPercent, formatNumber } from "@/lib/utils";

export default async function SiteAiPlatformDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; platform: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const { siteId, platform } = await params;
  if (!isValidAiPlatform(platform)) {
    notFound();
  }
  const sp = await searchParams;
  const days = Math.min(480, Math.max(1, Number(sp.days ?? "28") || 28));
  const user = await getCurrentUser();

  let header;
  let detail;
  try {
    [header, detail] = await Promise.all([
      getSiteHeader(user, siteId),
      getAiPlatformDetail(user, siteId, platform, { days }),
    ]);
  } catch {
    notFound();
  }

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={header.clientName}
        hostname={header.hostname}
        gscProperty={header.gscProperty}
        openAlertsCount={header.openAlertsCount}
        activeTab="ai"
      />

      {/* Breadcrumb + Platform Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Link
            href={`/sites/${siteId}/ai`}
            className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> AI / LLM Workspace
          </Link>
          <span>/</span>
          <span className="font-semibold text-slate-900">{detail.platform.name}</span>
        </div>
        <CardExportButtons siteId={siteId} dataset="pages" days={days} />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {AI_PLATFORM_SLUGS.map((slug) => (
          <Link
            key={slug}
            href={`/sites/${siteId}/ai/${slug}`}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
              slug === platform
                ? "bg-teal-600 text-white border-teal-600"
                : "bg-white text-slate-600 border-slate-200 hover:border-teal-400"
            }`}
          >
            {AI_PLATFORM_META[slug].name}
          </Link>
        ))}
      </div>

      <div>
        <h1 className="text-xl font-semibold text-slate-900 flex items-center gap-2">
          <Bot className="h-5 w-5 text-indigo-600" />
          {detail.platform.name} — {header.clientName}
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          {detail.platform.description} Bots tracked:{" "}
          <span className="font-mono text-slate-700">{detail.platform.bots.join(", ")}</span> ·{" "}
          {detail.dateRange}
        </p>
      </div>

      {/* Platform KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500">Crawler Hits ({days}d)</div>
          <div className={`text-2xl font-semibold tabular-nums mt-1 ${detail.platform.accent}`}>
            {formatNumber(detail.platform.crawlerHits)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {formatDeltaPercent(detail.platform.crawlerDeltaPct)} vs prior
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500">Crawl Frequency</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {detail.platform.weeklyFrequency}
            <span className="text-xs font-normal text-slate-400"> /wk</span>
          </div>
          <div className="text-[11px] text-slate-500">
            Across {detail.platform.pagesCrawledCount} pages
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500">Verified Official IP</div>
          <div className="text-2xl font-semibold tabular-nums text-emerald-700 mt-1">
            {detail.platform.verifiedSharePct.toFixed(0)}%
          </div>
          <div className="text-[11px] text-slate-500">
            {formatNumber(detail.platform.errorHits)} error hits
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500">GA4 Referral Sessions</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatNumber(detail.platform.ga4Sessions)}
          </div>
          <div className="text-[11px] text-slate-500">Human visitors from {detail.platform.vendor}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500">GA4 Key Events</div>
          <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">
            {formatNumber(detail.platform.ga4KeyEvents)}
          </div>
          <div className="text-[11px] text-slate-500">Conversions from this AI platform</div>
        </div>
      </div>

      {/* What's Working — Replicate This Pattern */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-teal-600" />
          What&apos;s Working on {detail.platform.name} — Replicate These Page Types
        </h2>
        {detail.winningPageTypes.length === 0 ? (
          <div className="p-4 rounded-lg bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-600 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-teal-600 shrink-0" />
              Connect Cloudflare or server logs to see which page types {detail.platform.name} crawls most frequently so you can replicate winning templates.
            </span>
            <Link href="/connect" className="text-teal-700 font-semibold hover:underline shrink-0">
              Connect Logs →
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {detail.winningPageTypes.map((wt) => (
              <div key={wt.pageType} className="p-3 rounded-lg bg-teal-50/50 border border-teal-200">
                <div className="font-semibold text-slate-900">{wt.pageType}</div>
                <div className="text-lg font-semibold tabular-nums text-teal-800 mt-1">
                  {formatNumber(wt.hits)} hits
                </div>
                <div className="text-[11px] text-slate-500">Across {wt.pages} crawled pages</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Per-Page Crawl Frequency Table for This Platform */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
          Pages Crawled by {detail.platform.name} &amp; Visit Frequency ({detail.pages.length})
        </div>
        <div className="overflow-x-auto">
          {detail.pages.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No per-URL hits from {detail.platform.name} recorded yet for this site.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Page URL</th>
                  <th className="py-2.5 px-3">Page Type</th>
                  <th className="py-2.5 px-3 text-right">Platform Hits</th>
                  <th className="py-2.5 px-3 text-right">Frequency / Wk</th>
                  <th className="py-2.5 px-3 text-right">AI Views</th>
                  <th className="py-2.5 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {detail.pages.map((p) => (
                  <tr key={p.url} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-900">{p.url}</td>
                    <td className="py-2.5 px-3 text-slate-600">{p.pageType}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {formatNumber(p.platformHits)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-teal-700 font-semibold">
                      {p.weeklyFrequency}× / wk
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-indigo-700">
                      {formatNumber(p.aiViews)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          p.statusCode < 300
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {p.statusCode}
                      </span>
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
