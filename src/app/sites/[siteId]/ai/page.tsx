import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteHeader } from "@/lib/semantic/queries";
import { getSiteAiVisibilityReport } from "@/lib/semantic/ai-visibility";
import {
  AI_PLATFORM_META,
  getAiPlatformsAndPageMatrix,
} from "@/lib/semantic/ai-platforms";
import { SiteSubNav } from "@/components/SiteSubNav";
import { CardExportButtons } from "@/components/CardExportButtons";
import {
  formatDeltaPercent,
  formatNumber,
  formatPosition,
} from "@/lib/utils";
import {
  ArrowRight,
  Bot,
  Cloud,
  Layers,
  Search,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from "lucide-react";

export default async function SiteAiLlmPage({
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
  const days = Math.min(480, Math.max(1, Number(sp.days ?? "28") || 28));
  const user = await getCurrentUser();

  let header;
  let ai;
  let platforms;
  try {
    const rangeOpts = {
      days,
      start: sp.start,
      end: sp.end,
      compare: sp.compare,
      compareStart: sp.cStart,
      compareEnd: sp.cEnd,
    };
    [header, ai, platforms] = await Promise.all([
      getSiteHeader(user, siteId),
      getSiteAiVisibilityReport(user, siteId, rangeOpts),
      getAiPlatformsAndPageMatrix(user, siteId, rangeOpts),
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-indigo-600" />
            AI &amp; LLM Visibility — {header.clientName}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Unified Generative AI intelligence connecting Server/Cloudflare AI Crawlers → AI Citations → GA4 Website Users → Key Events ({ai.dateRange})
          </p>
        </div>
        <CardExportButtons siteId={siteId} dataset="ga4_channels" days={days} />
      </div>

      {/* 1. AI VISIBILITY RELATIONSHIP FUNNEL (Crawler -> Citation -> User -> Key Event) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              AI Citation → Crawler → User → Key Event Relationship
            </h2>
            <p className="text-xs text-slate-500">
              How AI bot crawls translate into citations, human visits from ChatGPT/Perplexity/Claude, and GA4 conversions.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-800 font-semibold">
              Crawl → User ratio: {ai.funnel.crawlToUserRatioPct.toFixed(1)}%
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 font-semibold">
              AI Key Event Rate: {ai.funnel.aiConversionRatePct.toFixed(2)}%
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Stage 1 */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Bot className="h-3.5 w-3.5 text-indigo-600" /> 1. AI Crawler Hits
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-300 hidden lg:block" />
            </div>
            <div className="text-2xl font-semibold tabular-nums text-indigo-700">
              {formatNumber(ai.funnel.aiCrawlerHits)}
            </div>
            <div className="text-[11px] text-slate-500">
              {ai.capabilities.hasCrawlerLogs ? (
                <span className="font-semibold text-slate-700">
                  {formatDeltaPercent(ai.funnel.aiCrawlerDeltaPct)} vs prior
                </span>
              ) : (
                <Link href="/connect" className="text-teal-700 font-semibold hover:underline">
                  Connect Cloudflare logs →
                </Link>
              )}
            </div>
          </div>

          {/* Stage 2 */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-teal-600" /> 2. Server AI Citations / Views
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-300 hidden lg:block" />
            </div>
            <div className="text-2xl font-semibold tabular-nums text-teal-700">
              {formatNumber(ai.funnel.totalAiViews)}
            </div>
            <div className="text-[11px] text-slate-500">
              {ai.capabilities.hasCrawlerLogs
                ? `${ai.citedPageGroups.length} page groups cited`
                : "Tracks live user-triggered AI fetches"}
            </div>
          </div>

          {/* Stage 3 */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-emerald-600" /> 3. AI Referral Sessions (GA4)
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-slate-300 hidden lg:block" />
            </div>
            <div className="text-2xl font-semibold tabular-nums text-slate-900">
              {formatNumber(ai.funnel.aiReferralSessions)}
            </div>
            <div className="text-[11px] text-slate-500">
              {ai.capabilities.hasGa4AiReferrals ? (
                <span className="font-semibold text-emerald-700">
                  {formatDeltaPercent(ai.funnel.aiReferralDeltaPct)} vs prior
                </span>
              ) : (
                "ChatGPT, Perplexity, Claude & Gemini referrals"
              )}
            </div>
          </div>

          {/* Stage 4 */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1">
            <div className="text-xs font-medium text-slate-500 inline-flex items-center gap-1.5">
              <Target className="h-3.5 w-3.5 text-amber-600" /> 4. AI Key Events (GA4)
            </div>
            <div className="text-2xl font-semibold tabular-nums text-emerald-700">
              {formatNumber(ai.funnel.aiKeyEvents)}
            </div>
            <div className="text-[11px] text-slate-500">
              {ai.capabilities.hasGa4KeyEvents
                ? `$${formatNumber(Math.round(ai.funnel.aiRevenue))} attributed revenue`
                : "Set GA4 Key Events to track AI conversions"}
            </div>
          </div>
        </div>
      </div>

      {/* 1B. PLATFORM-SPECIFIC AI CARDS (Click any platform for full drilldown) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            AI Platforms — Crawler Hits, Frequency &amp; Referral Users (Click any card to inspect)
          </h2>
          <span className="text-[11px] text-slate-500">5 major AI engines tracked</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {platforms.platformCards.map((pc) => (
            <Link
              key={pc.slug}
              href={`/sites/${siteId}/ai/${pc.slug}?days=${days}`}
              className="group bg-white border border-slate-200 rounded-xl p-4 shadow-2xs hover:border-teal-500 hover:shadow-sm transition-all flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-slate-900 group-hover:text-teal-800">
                    {pc.name}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 text-slate-300 group-hover:text-teal-600 shrink-0" />
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                  {pc.bots.join(" · ")}
                </div>
                <div className={`text-2xl font-semibold tabular-nums mt-2.5 ${pc.accent}`}>
                  {formatNumber(pc.crawlerHits)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {pc.weeklyFrequency} crawls/wk · {formatNumber(pc.ga4Sessions)} GA4 visits
                </div>
              </div>
              <div className="pt-2 border-t border-slate-100 text-[10px] text-slate-500 flex items-center justify-between">
                <span>{pc.pagesCrawledCount} pages</span>
                <span className="font-semibold text-teal-700">Open →</span>
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* 1C. WHICH CRAWLER VISITS WHICH PAGE & HOW OFTEN (Replicate What's Working) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-semibold text-slate-900">
              Page-by-Page AI Crawler Matrix — Which Crawler Visits Which Page &amp; Frequency
            </span>
            <span className="ml-2 text-slate-500">
              Spot which pages attract ChatGPT, Claude, Perplexity &amp; Gemini most so you can replicate what works
            </span>
          </div>
          <span className="text-slate-500">{platforms.pageMatrix.length} URLs</span>
        </div>
        <div className="overflow-x-auto">
          {platforms.pageMatrix.length === 0 ? (
            <div className="p-5 text-xs text-slate-600 flex items-center justify-between gap-3">
              <span>
                Connect Cloudflare or server logs to populate the per-page AI crawler frequency matrix (ChatGPT, Claude, Perplexity, Gemini, Copilot hits per URL).
              </span>
              <Link href="/connect" className="text-teal-700 font-semibold hover:underline shrink-0">
                Connect Logs →
              </Link>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Page URL</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-2.5 text-right">ChatGPT</th>
                  <th className="py-2.5 px-2.5 text-right">Claude</th>
                  <th className="py-2.5 px-2.5 text-right">Perplexity</th>
                  <th className="py-2.5 px-2.5 text-right">Gemini</th>
                  <th className="py-2.5 px-2.5 text-right">Copilot</th>
                  <th className="py-2.5 px-3 text-right">Freq / Wk</th>
                  <th className="py-2.5 px-4 text-right">Top Crawler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {platforms.pageMatrix.slice(0, 25).map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/60">
                    <td className="py-2 px-4 font-mono text-[11px] text-slate-900 max-w-[260px] truncate" title={row.url}>
                      {row.url}
                    </td>
                    <td className="py-2 px-3 text-slate-500">{row.pageType}</td>
                    <td className="py-2 px-2.5 text-right tabular-nums">{formatNumber(row.byPlatform.chatgpt)}</td>
                    <td className="py-2 px-2.5 text-right tabular-nums">{formatNumber(row.byPlatform.claude)}</td>
                    <td className="py-2 px-2.5 text-right tabular-nums">{formatNumber(row.byPlatform.perplexity)}</td>
                    <td className="py-2 px-2.5 text-right tabular-nums">{formatNumber(row.byPlatform.gemini)}</td>
                    <td className="py-2 px-2.5 text-right tabular-nums">{formatNumber(row.byPlatform.copilot)}</td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold text-teal-700">
                      {row.weeklyFrequency}× / wk
                    </td>
                    <td className="py-2 px-4 text-right">
                      {row.dominantPlatform ? (
                        <Link
                          href={`/sites/${siteId}/ai/${row.dominantPlatform}`}
                          className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 text-[10px] font-semibold hover:bg-indigo-100"
                        >
                          {AI_PLATFORM_META[row.dominantPlatform].vendor}
                        </Link>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* 2. MASSIVELY CITED PAGE TYPES / GROUPS + NEWLY APPEARING PAGES IN AI */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Page Types & Custom Silos Cited by AI */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Layers className="h-4 w-4 text-teal-600" />
              Page Types &amp; Groups Most Cited by AI (Server Data)
            </h2>
            <span className="text-[11px] text-slate-400">
              {ai.capabilities.logServerType ?? "Cloudflare / Logs"}
            </span>
          </div>

          {ai.citedPageGroups.length === 0 ? (
            <div className="p-4 rounded-lg bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-600 space-y-1.5">
              <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                <Cloud className="h-4 w-4 text-teal-600" /> Capability Ready — Connect Server Logs
              </div>
              <p>
                Groups your URLs into Blog &amp; Guides, Products, Collections, Commercial pages, and Custom Silos to reveal which content types AI engines cite most heavily.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 text-xs">
              {ai.citedPageGroups.map((g) => (
                <div key={g.groupName} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-slate-900">
                      {g.groupName}{" "}
                      <span className="text-slate-400 font-normal">({g.urlCount} URLs)</span>
                    </span>
                    <span className="tabular-nums">
                      <strong className="text-indigo-700">{formatNumber(g.aiViews)} AI views</strong>{" "}
                      <span className="text-slate-400">({g.shareOfAiViewsPct.toFixed(1)}%)</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-indigo-600"
                      style={{ width: `${Math.max(4, Math.round(g.shareOfAiViewsPct))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {ai.citedCustomSilos.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-1.5 text-xs">
              <div className="text-[11px] font-semibold uppercase text-slate-500">
                Your Custom Page Silos in AI
              </div>
              {ai.citedCustomSilos.map((s) => (
                <div key={s.id} className="flex items-center justify-between">
                  <Link
                    href={`/sites/${siteId}/groups/${s.id}`}
                    className="font-medium text-teal-700 hover:underline"
                  >
                    {s.name}
                  </Link>
                  <span className="tabular-nums text-slate-700">
                    {formatNumber(s.aiViews)} AI views · {formatNumber(s.botRequests)} bot hits
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Pages Newly Appearing in AI */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-600" />
            Pages Newly Appearing &amp; Rising in AI
          </h2>

          {ai.newlyAppearingInAi.length === 0 ? (
            <div className="p-4 rounded-lg bg-slate-50 border border-dashed border-slate-200 text-xs text-slate-600 space-y-1.5">
              <div className="font-semibold text-slate-800">Early AI Breakout Detection</div>
              <p>
                Automatically highlights newly published blogs or product pages as soon as ChatGPT-User, PerplexityBot, or ClaudeBot starts fetching and citing them.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {ai.newlyAppearingInAi.map((p) => (
                <div key={p.url} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-slate-900 truncate">{p.url}</div>
                    <div className="text-[10px] text-slate-500">{p.pageGroup}</div>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <span className="font-semibold text-indigo-700">
                      {formatNumber(p.aiViews)} AI views
                    </span>
                    <span className="ml-2 text-emerald-700 font-semibold">
                      {formatDeltaPercent(p.changePct)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 3. AI ASSISTANT REFERRERS (GA4) + BING INDEX READINESS + GSC CONVERSATIONAL QUERIES */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 space-y-4">
          {/* GA4 AI Referrers */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              AI Assistant Traffic Sources (GA4)
            </h2>
            {ai.aiReferrers.length === 0 ? (
              <p className="text-xs text-slate-500">
                No ChatGPT, Perplexity, Claude, or Gemini referral sessions recorded in GA4 for this period yet. Once AI referrals arrive, sessions and key events appear here automatically.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {ai.aiReferrers.map((r) => (
                  <div key={r.sourceMedium} className="py-2 flex items-center justify-between">
                    <span className="font-medium text-slate-800">{r.sourceMedium}</span>
                    <span className="tabular-nums">
                      <strong>{formatNumber(r.sessions)}</strong> sessions ·{" "}
                      <span className="text-emerald-700 font-semibold">
                        {formatNumber(r.keyEvents)} events
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Bing Index Readiness for ChatGPT Search & Copilot */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Bing Index Readiness (Powers ChatGPT Search &amp; Copilot)
            </h2>
            {ai.bingReadiness ? (
              <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="text-[10px] text-slate-500 uppercase">In Bing Index</div>
                  <div className="text-base font-semibold tabular-nums text-teal-700 mt-0.5">
                    {formatNumber(ai.bingReadiness.inIndex)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="text-[10px] text-slate-500 uppercase">Crawled</div>
                  <div className="text-base font-semibold tabular-nums mt-0.5">
                    {formatNumber(ai.bingReadiness.pagesCrawled)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="text-[10px] text-slate-500 uppercase">Crawl Errors</div>
                  <div className="text-base font-semibold tabular-nums text-rose-700 mt-0.5">
                    {formatNumber(ai.bingReadiness.crawlErrors)}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Connect Bing Webmaster Tools to monitor index coverage feeding ChatGPT Search and Microsoft Copilot.
              </p>
            )}
          </div>
        </div>

        {/* GSC Conversational / AI Overview Trigger Queries */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800 flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-teal-600" />
              GSC Conversational &amp; AI Overview Trigger Queries ({ai.conversationalQueries.length})
            </span>
            <span className="text-slate-500">5+ words &amp; question intent</span>
          </div>
          <div className="overflow-x-auto">
            {ai.conversationalQueries.length === 0 ? (
              <p className="p-5 text-xs text-slate-500">
                No conversational queries found in this window.
              </p>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                    <th className="py-2 px-4">Query</th>
                    <th className="py-2 px-3 text-right">Clicks</th>
                    <th className="py-2 px-3 text-right">Impressions</th>
                    <th className="py-2 px-4 text-right">Avg Position</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ai.conversationalQueries.map((q) => (
                    <tr key={q.query} className="hover:bg-slate-50/60">
                      <td className="py-2 px-4 font-medium text-slate-900">{q.query}</td>
                      <td className="py-2 px-3 text-right tabular-nums font-semibold">
                        {formatNumber(q.clicks)}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {formatNumber(q.impressions)}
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
      </div>
    </div>
  );
}
