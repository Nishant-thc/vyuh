import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteHeader } from "@/lib/semantic/queries";
import { getBingAnalytics } from "@/lib/semantic/analytics";
import { SiteSubNav } from "@/components/SiteSubNav";
import { TrendChart } from "@/components/TrendChart";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";

const BING_CARDS = [
  { slug: "performance", title: "Bing Search Performance (Clicks, Impressions, CTR, Position)" },
  { slug: "crawl-health", title: "Bingbot Index & Crawl Health" },
  { slug: "crawl-issues", title: "Bing Crawl Issues & HTTP Errors" },
  { slug: "inbound-links", title: "Bing Inbound Links" },
] as const;

export default async function SiteBingCardDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; card: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const { siteId, card } = await params;
  const cardMeta = BING_CARDS.find((c) => c.slug === card);
  if (!cardMeta) notFound();

  const sp = await searchParams;
  const days = Math.min(480, Math.max(7, Number(sp.days ?? "28") || 28));
  const user = await getCurrentUser();

  let header;
  let bing;
  try {
    [header, bing] = await Promise.all([
      getSiteHeader(user, siteId),
      getBingAnalytics(user, siteId, { days }),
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
        activeTab="bing"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Link
            href={`/sites/${siteId}/bing?days=${days}`}
            className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Bing Webmaster
          </Link>
          <span>/</span>
          <span className="font-semibold text-slate-900">{cardMeta.title}</span>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {BING_CARDS.map((c) => (
          <Link
            key={c.slug}
            href={`/sites/${siteId}/bing/${c.slug}?days=${days}`}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
              c.slug === card
                ? "bg-teal-600 text-white border-teal-600"
                : "bg-white text-slate-600 border-slate-200 hover:border-teal-400"
            }`}
          >
            {c.title.replace("Bing ", "")}
          </Link>
        ))}
      </div>

      <div>
        <h1 className="text-xl font-semibold text-slate-900">{cardMeta.title}</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Source: <strong>Bing Webmaster Tools</strong> only · Window: {bing.dateRange} vs {bing.comparisonRange}
        </p>
      </div>

      {card === "performance" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Bing Clicks</div>
              <div className="text-2xl font-semibold tabular-nums mt-1">{formatNumber(bing.current.clicks)}</div>
              <div className="text-xs font-semibold text-emerald-700">{formatDeltaPercent(bing.deltas.clicksPct)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Bing Impressions</div>
              <div className="text-2xl font-semibold tabular-nums mt-1">{formatNumber(bing.current.impressions)}</div>
              <div className="text-xs font-semibold text-emerald-700">{formatDeltaPercent(bing.deltas.impressionsPct)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Average CTR</div>
              <div className="text-2xl font-semibold tabular-nums mt-1">{formatPercent(bing.current.ctr, 2)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Average Position</div>
              <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">{formatPosition(bing.current.weightedPosition)}</div>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Daily Bing Clicks Trend</h2>
            <TrendChart data={bing.dailySeries} />
          </div>
        </div>
      )}

      {(card === "crawl-health" || card === "inbound-links") && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Pages in Bing Index</div>
            <div className="text-2xl font-semibold tabular-nums mt-1">{formatNumber(bing.current.inIndex)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Pages Crawled by Bingbot</div>
            <div className="text-2xl font-semibold tabular-nums mt-1">{formatNumber(bing.current.pagesCrawled)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Bingbot Crawl Errors</div>
            <div className="text-2xl font-semibold tabular-nums text-rose-700 mt-1">{formatNumber(bing.current.crawlErrors)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Inbound Links (Bing)</div>
            <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">{formatNumber(bing.current.inboundLinks)}</div>
          </div>
        </div>
      )}

      {card === "crawl-issues" && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
            Bingbot Crawl Issues ({bing.issues.length} URLs)
          </div>
          {bing.issues.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No Bing crawl issues recorded for this property.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                    <th className="py-2.5 px-4">URL</th>
                    <th className="py-2.5 px-3">Issue Type</th>
                    <th className="py-2.5 px-3 text-right">HTTP Status</th>
                    <th className="py-2.5 px-4 text-right">Inbound Links</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bing.issues.map((issue) => (
                    <tr key={issue.id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-900">{issue.url}</td>
                      <td className="py-2.5 px-3 text-amber-800 font-medium">{issue.issueType}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold">{issue.statusCode}</td>
                      <td className="py-2.5 px-4 text-right tabular-nums">{formatNumber(issue.inboundLinks)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
