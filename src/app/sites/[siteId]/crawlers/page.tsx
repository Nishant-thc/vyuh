import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteHeader } from "@/lib/semantic/queries";
import { getCrawlerAnalytics } from "@/lib/semantic/analytics";
import { SiteSubNav } from "@/components/SiteSubNav";
import { TrendChart } from "@/components/TrendChart";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatRelativeTime,
} from "@/lib/utils";
import { Bot, CheckCircle2, ShieldAlert } from "lucide-react";

export default async function SiteCrawlersPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ days?: string; hideUnverified?: string }>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const days = sp.days === "7" ? 7 : 28;
  const hideUnverified = sp.hideUnverified === "true";
  const user = await getCurrentUser();

  let header;
  let crawlers;
  try {
    [header, crawlers] = await Promise.all([
      getSiteHeader(user, siteId),
      getCrawlerAnalytics(user, siteId, { days, hideUnverified }),
    ]);
  } catch {
    notFound();
  }

  const maxBotReqs = Math.max(1, ...crawlers.bots.map((b) => b.requests));
  const respTotal = Math.max(1, crawlers.responses.total);

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={header.clientName}
        hostname={header.hostname}
        gscProperty={header.gscProperty}
        openAlertsCount={header.openAlertsCount}
        activeTab="crawlers"
      />

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs bg-white border border-slate-200 rounded-lg px-3.5 py-2">
        <div className="flex items-center gap-3">
          <div className="flex items-center bg-slate-100 rounded-md p-0.5">
            {[7, 28].map((d) => (
              <Link
                key={d}
                href={`/sites/${siteId}/crawlers?days=${d}&hideUnverified=${hideUnverified}`}
                className={`px-2.5 py-1 rounded text-xs font-medium ${
                  days === d
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Last {d}d
              </Link>
            ))}
          </div>
          <span className="text-slate-600">
            <strong>{formatNumber(crawlers.totalRequests)}</strong> bot requests · 180-day
            retention policy
          </span>
        </div>

        <Link
          href={`/sites/${siteId}/crawlers?days=${days}&hideUnverified=${!hideUnverified}`}
          className={`px-3 py-1 rounded-md border font-medium transition-colors ${
            hideUnverified
              ? "bg-teal-600 text-white border-teal-600"
              : "bg-white text-slate-700 border-slate-200 hover:border-slate-300"
          }`}
        >
          {hideUnverified ? "Showing verified bots only" : "Hide unverified bots"}
        </Link>
      </div>

      {/* Category KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Search Engines</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatNumber(crawlers.categoryTotals.SEARCH ?? 0)}
          </div>
          <div className="text-[11px] text-slate-400">Googlebot · Bingbot · Applebot</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">AI Assistants</div>
          <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">
            {formatNumber(crawlers.categoryTotals.AI_ASSISTANT ?? 0)}
          </div>
          <div className="text-[11px] text-slate-400">
            ChatGPT-User · ClaudeBot · PerplexityBot
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">AI Training</div>
          <div className="text-2xl font-semibold tabular-nums text-indigo-700 mt-1">
            {formatNumber(crawlers.categoryTotals.AI_TRAINING ?? 0)}
          </div>
          <div className="text-[11px] text-slate-400">GPTBot</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">SEO Tools & Other</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-700 mt-1">
            {formatNumber(
              (crawlers.categoryTotals.SEO_TOOL ?? 0) +
                (crawlers.categoryTotals.OTHER ?? 0)
            )}
          </div>
          <div className="text-[11px] text-slate-400">AhrefsBot & other crawlers</div>
        </div>
      </div>

      {/* Daily Requests Trend */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">
          Daily Crawler Requests ({days}d)
        </h2>
        <TrendChart data={crawlers.dailySeries} />
      </div>

      {/* Who's Crawling + HTTP Responses */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Bot className="h-4 w-4 text-teal-600" />
            Who&apos;s Crawling ({crawlers.bots.length} bot families)
          </div>
          <div className="space-y-3">
            {crawlers.bots.map((b) => (
              <div key={b.botFamily} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{b.botFamily}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      {b.botCategory}
                    </span>
                    {b.verified ? (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-700 font-medium">
                        <CheckCircle2 className="h-3 w-3" /> Verified IP
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-700 font-medium">
                        <ShieldAlert className="h-3 w-3" /> Unverified
                      </span>
                    )}
                  </div>
                  <span className="tabular-nums font-semibold text-slate-900">
                    {formatNumber(b.requests)} reqs
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-600 rounded-full"
                    style={{
                      width: `${Math.max(4, (b.requests / maxBotReqs) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            HTTP Status Responses ({formatNumber(crawlers.responses.total)})
          </h2>
          <div className="h-3 w-full rounded-full overflow-hidden flex bg-slate-100">
            <div
              className="bg-emerald-500"
              style={{ width: `${(crawlers.responses.status2xx / respTotal) * 100}%` }}
            />
            <div
              className="bg-amber-400"
              style={{ width: `${(crawlers.responses.status3xx / respTotal) * 100}%` }}
            />
            <div
              className="bg-rose-500"
              style={{ width: `${(crawlers.responses.status4xx / respTotal) * 100}%` }}
            />
            <div
              className="bg-purple-600"
              style={{ width: `${(crawlers.responses.status5xx / respTotal) * 100}%` }}
            />
          </div>
          <div className="space-y-2 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-emerald-700 font-medium">2xx Successful</span>
              <span>
                <strong>{formatNumber(crawlers.responses.status2xx)}</strong> (
                {formatPercent(crawlers.responses.status2xx / respTotal)})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-amber-700 font-medium">3xx Redirects</span>
              <span>
                <strong>{formatNumber(crawlers.responses.status3xx)}</strong> (
                {formatPercent(crawlers.responses.status3xx / respTotal)})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-rose-700 font-medium">4xx Not Found / Blocked</span>
              <span>
                <strong>{formatNumber(crawlers.responses.status4xx)}</strong> (
                {formatPercent(crawlers.responses.status4xx / respTotal)})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-purple-700 font-medium">5xx Server Errors</span>
              <span>
                <strong>{formatNumber(crawlers.responses.status5xx)}</strong> (
                {formatPercent(crawlers.responses.status5xx / respTotal)})
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Top Crawled URLs */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between text-sm font-semibold text-slate-900">
          <span>Most Crawled URLs ({crawlers.urls.length})</span>
          {crawlers.totalRequests === 0 && (
            <Link href="/connect" className="text-xs font-semibold text-teal-700 hover:underline">
              Connect Cloudflare / Server Logs →
            </Link>
          )}
        </div>
        {crawlers.urls.length === 0 ? (
          <div className="p-6 text-xs text-slate-600 space-y-2">
            <div className="font-semibold text-slate-900">
              First-Party AI &amp; Search Crawler Intelligence Ready
            </div>
            <p>
              Send your client our pre-selected read-only Cloudflare log template (or stream Nginx, Apache, or AWS CloudFront logs) to unlock live per-URL tracking for Googlebot, GPTBot, ChatGPT-User, ClaudeBot, PerplexityBot, and Bingbot.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-semibold text-slate-800">AI Citation &amp; Views</div>
                <div className="text-[11px] text-slate-500 mt-0.5">See which pages and content groups AI assistants cite most.</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-semibold text-slate-800">Blocked Bot Detection</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Catch 403/404/5xx errors stopping AI and search bots.</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-semibold text-slate-800">Verified IP Filtering</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Separate official bots from unverified scrapers automatically.</div>
              </div>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                  <th className="py-2.5 px-4">URL</th>
                  <th className="py-2.5 px-3 text-right">Requests</th>
                  <th className="py-2.5 px-3 text-right">Change</th>
                  <th className="py-2.5 px-3 text-right">Status</th>
                  <th className="py-2.5 px-3">Google Index</th>
                  <th className="py-2.5 px-3 text-right">AI Views</th>
                  <th className="py-2.5 px-4 text-right">Last Crawled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {crawlers.urls.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-slate-800">{u.url}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {formatNumber(u.requests)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                        u.changePct >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatDeltaPercent(u.changePct)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      <span
                        className={`px-1.5 py-0.5 rounded font-semibold ${
                          u.statusCode === 200
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {u.statusCode}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{u.googleIndexStatus}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-medium text-teal-700">
                      {formatNumber(u.aiViews)}
                    </td>
                    <td className="py-2.5 px-4 text-right text-slate-400">
                      {formatRelativeTime(u.lastCrawledAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
