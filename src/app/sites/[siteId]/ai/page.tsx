import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle, parseBotBreakdown } from "@/lib/semantic/v4-client-data";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { V4Card, V4UnavailableCard } from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";
import { V4Funnel } from "@/components/v4/charts";

export const dynamic = "force-dynamic";

export default async function ClientAiPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const [{ siteId }, sp, user] = await Promise.all([
    params,
    searchParams,
    getCurrentUser(),
  ]);
  const days = Number(sp.days ?? 28) || 28;
  const data = await getV4ClientBundle(user, siteId, days);
  const {
    topBar,
    connections,
    aiVis,
    aiAssistants,
    aiVisitorsTotal,
    fourTool,
    cfUrlStats,
    pages,
    keywords,
  } = data;

  const organicSessions =
    fourTool.ga4.channels.find((c) => c.name === "Organic Search")?.sessions ??
    fourTool.ga4.metrics.organicSessions;
  const shareOfSearchPct =
    organicSessions + aiVisitorsTotal > 0
      ? ((aiVisitorsTotal / (organicSessions + aiVisitorsTotal)) * 100).toFixed(1)
      : "0.0";
  const aiSignups = aiAssistants.reduce((s, a) => s + a.keyEvents, 0);
  const aiSignupRate =
    aiVisitorsTotal > 0 ? ((aiSignups / aiVisitorsTotal) * 100).toFixed(1) : "0.0";

  // Group AI crawlers by company (OpenAI, Google, Microsoft, Perplexity, Anthropic, Others)
  const companyMap = new Map<
    string,
    { live: number; search: number; training: number }
  >();
  const aiPagesList: Array<{
    url: string;
    fetches: number;
    status: number;
    googleClicks: number;
    aiVisits: number;
    bots: string[];
  }> = [];
  const gscPageClicks = new Map(pages.topPages.map((p) => [p.pageUrl, p.clicks]));

  const aiBotReads = fourTool.cloudflare.metrics.aiBotRequests;
  let blockedAiPages = 0;
  const aiReadSet = new Set<string>();
  const isNonHtmlAsset = (url: string) =>
    /\/(robots\.txt|sitemap[^/]*\.xml|ads\.txt|security\.txt)$|\.(xml|json|css|js|png|jpg|jpeg|svg|webp|ico|woff2?)$/i.test(
      url.split("?")[0] ?? ""
    );

  for (const u of cfUrlStats) {
    if (isNonHtmlAsset(u.url)) continue;
    const bMap = parseBotBreakdown(u.botBreakdownJson);
    let urlAiHits = 0;
    const urlBots: string[] = [];

    for (const [bot, count] of Object.entries(bMap)) {
      // Separate search crawlers (Googlebot, Bingbot) from AI bots
      if (!/gpt|openai|claude|anthropic|perplexity|oai|google-extended/i.test(bot)) {
        continue;
      }
      const company = /gpt|oai|openai/i.test(bot)
        ? "OpenAI"
        : /claude|anthropic/i.test(bot)
          ? "Anthropic"
          : /perplexity/i.test(bot)
            ? "Perplexity"
            : /google-extended/i.test(bot)
              ? "Google-Extended (robots rule)"
              : "Others";
      const cur = companyMap.get(company) ?? { live: 0, search: 0, training: 0 };
      if (/user|search|chat/i.test(bot)) cur.live += count;
      else if (/bot/i.test(bot)) cur.search += count;
      else cur.training += count;
      companyMap.set(company, cur);

      if (/gpt|claude|perplexity|oai|anthropic/i.test(bot)) {
        urlAiHits += count;
        urlBots.push(bot);
      }
    }

    if (urlAiHits > 0) {
      aiReadSet.add(u.url);
      if (u.statusCode === 403 || u.statusCode >= 500) blockedAiPages += 1;
      aiPagesList.push({
        url: u.url,
        fetches: urlAiHits,
        status: u.statusCode,
        googleClicks: gscPageClicks.get(u.url) ?? 0,
        aiVisits: u.aiViews,
        bots: urlBots,
      });
    }
  }

  const companyRows = Array.from(companyMap.entries())
    .map(([name, v]) => ({ name, ...v, total: v.live + v.search + v.training }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 6);
  const maxCompany = Math.max(...companyRows.map((c) => c.total), 1);

  const topGoogleIgnoredCount = pages.topPages
    .slice(0, 50)
    .filter((p) => !aiReadSet.has(p.pageUrl)).length;

  const aioSqueezeCount = keywords.rows.filter(
    (q) => q.weightedPosition <= 10 && q.previousClicks > 5 && q.clicks < q.previousClicks * 0.75
  ).length;

  return (
    <div className="space-y-4">
      <ClientTopBar {...topBar} />

      {/* 6 Violet Doto KPI Tiles (Page 4) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: "AI sessions", val: connections.ga4Connected ? formatCompact(aiVisitorsTotal) : "—", sub: "GA4 referrals" },
          { label: "AI share of organic", val: connections.ga4Connected ? `${shareOfSearchPct}%` : "—", sub: "of organic + AI" },
          { label: "AI conv. rate", val: connections.ga4Connected ? `${aiSignupRate}%` : "—", sub: `${aiSignups} sign-ups` },
          { label: "AI bot fetches", val: connections.cfConnected ? formatCompact(aiBotReads) : "—", sub: "Cloudflare verified" },
          { label: "Pages read by AI", val: connections.cfConnected ? formatCompact(aiReadSet.size) : "—", sub: "unique URLs" },
          { label: "Bing AI citations", val: connections.bingConnected ? formatCompact(aiVis.funnel.totalAiViews) : "—", sub: "Bing AI" },
        ].map((k) => (
          <div
            key={k.label}
            className="bg-white border border-[#E7E3DA] rounded-[20px] p-4 flex flex-col justify-between"
          >
            <div className="font-mono-label text-[10px] uppercase tracking-[0.06em] text-[#6B6A64]">
              {k.label}
            </div>
            <div className="mt-2 font-doto text-[26px] font-black leading-none text-[#7357E8]">
              {k.val}
            </div>
            <div className="mt-2 font-mono-label text-[10px] text-[#5C5B55]">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Who crawls you most + From crawl to customer */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-6">
          {connections.cfConnected ? (
            <V4Card
              title="Who crawls you most"
              source="ai"
              footerText="Verified bots only · split by Live answer / Search index / Training"
            >
              <div className="space-y-2.5">
                {companyRows.map((c) => (
                  <div key={c.name} className="grid grid-cols-12 items-center gap-2 text-[12px]">
                    <span className="col-span-3 font-medium text-[#141413] truncate">{c.name}</span>
                    <div className="col-span-7 h-3.5 rounded-md bg-[#F5F3EE] overflow-hidden flex">
                      <div
                        style={{ width: `${(c.live / maxCompany) * 100}%` }}
                        className="bg-[#141413] h-full"
                        title={`Live answer: ${c.live}`}
                      />
                      <div
                        style={{ width: `${(c.search / maxCompany) * 100}%` }}
                        className="bg-[#7357E8] h-full"
                        title={`Search index: ${c.search}`}
                      />
                      <div
                        style={{ width: `${(c.training / maxCompany) * 100}%` }}
                        className="bg-[#C7BBF7] h-full"
                        title={`Training: ${c.training}`}
                      />
                    </div>
                    <span className="col-span-2 text-right font-mono-label text-[11px] tabular-nums">
                      {formatCompact(c.total)}
                    </span>
                  </div>
                ))}
              </div>
            </V4Card>
          ) : (
            <V4UnavailableCard title="Who crawls you most" source="cloudflare" />
          )}
        </div>

        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="From crawl to customer"
            source="ai"
            href={`/sites/${siteId}/detail/ai-assistants?days=${days}`}
            footerText="Each layer uses its own verified source"
          >
            <V4Funnel
              steps={[
                { label: "AI bot fetches (Cloudflare)", value: aiBotReads, color: "#C7BBF7" },
                { label: "Pages read by AI", value: aiReadSet.size, color: "#7357E8" },
                { label: "AI referral visits (GA4)", value: aiVisitorsTotal, color: "#E07B2C" },
                { label: "AI sign-ups (GA4)", value: aiSignups, color: "#2E9E66" },
              ]}
            />
          </V4Card>
        </div>
      </div>

      {/* Pages AI reads most table */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E7E3DA] flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[#141413]">Pages AI reads most</h2>
          <span className="font-mono-label text-[11px] text-[#6B6A64]">
            {aiPagesList.length} URLs
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[11px] uppercase text-[#6B6A64]">
              <tr>
                <th className="py-2.5 px-4 text-left">Page</th>
                <th className="py-2.5 px-4 text-right">Fetches</th>
                <th className="py-2.5 px-4 text-center">Status</th>
                <th className="py-2.5 px-4 text-right">Google clicks</th>
                <th className="py-2.5 px-4 text-right">AI visits</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EDE4]">
              {aiPagesList.slice(0, 10).map((p) => (
                <tr key={p.url} className="hover:bg-[#FAF9F5]">
                  <td className="py-2.5 px-4 font-medium text-[#141413] truncate max-w-[340px]">
                    <Link
                      href={`/sites/${siteId}/page360?url=${encodeURIComponent(p.url)}`}
                      className="hover:underline"
                    >
                      {p.url.replace(/^https?:\/\/[^/]+/, "") || "/"}
                    </Link>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-label tabular-nums">
                    {formatCompact(p.fetches)}
                  </td>
                  <td className="py-2.5 px-4 text-center">
                    <span
                      className={`font-mono-label text-[11px] px-2 py-0.5 rounded-full ${
                        p.status >= 400
                          ? "bg-[#FBE8E3] text-[#A3301B]"
                          : "bg-[#E4F3EA] text-[#17683F]"
                      }`}
                    >
                      {p.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-label tabular-nums text-[#5C5B55]">
                    {formatCompact(p.googleClicks)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-label tabular-nums font-semibold">
                    {formatCompact(p.aiVisits)}
                  </td>
                </tr>
              ))}
              {aiPagesList.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-[#6B6A64]">
                    No AI bot fetches recorded for this client yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4 Diagnostic Mini-Cards (RISK / GAP / SPEED / AIO) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-4">
          <span className="font-mono-label text-[10px] uppercase px-2 py-0.5 rounded-full bg-[#FBE8E3] text-[#A3301B]">
            Risk
          </span>
          <div className="mt-2 font-doto text-[28px] font-black text-[#A3301B]">
            {blockedAiPages}
          </div>
          <p className="mt-1 text-[12px] text-[#5C5B55]">
            pages return 403/5xx to AI crawlers.
          </p>
        </div>

        <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-4">
          <span className="font-mono-label text-[10px] uppercase px-2 py-0.5 rounded-full bg-[#FAF9F5] text-[#3D3C38] border border-[#E7E3DA]">
            Gap
          </span>
          <div className="mt-2 font-doto text-[28px] font-black text-[#141413]">
            {topGoogleIgnoredCount}
          </div>
          <p className="mt-1 text-[12px] text-[#5C5B55]">
            of your top 50 Google pages were never fetched by AI.
          </p>
        </div>

        <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-4">
          <span className="font-mono-label text-[10px] uppercase px-2 py-0.5 rounded-full bg-[#EDE9FE] text-[#5B21B6]">
            Assistants
          </span>
          <div className="mt-2 font-doto text-[28px] font-black text-[#7357E8]">
            {aiAssistants.length}
          </div>
          <p className="mt-1 text-[12px] text-[#5C5B55]">
            distinct AI platforms sending referral sessions.
          </p>
        </div>

        <div className="bg-white border border-[#E7E3DA] rounded-[20px] p-4">
          <span className="font-mono-label text-[10px] uppercase px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E]">
            AIO
          </span>
          <div className="mt-2 font-doto text-[26px] font-black text-[#141413]">
            {aioSqueezeCount}
          </div>
          <p className="mt-1 text-[12px] text-[#5C5B55]">
            top-10 queries kept rank but lost 25%+ clicks.
          </p>
        </div>
      </div>

      {/* AI Crawl ↔ Page ↔ Referral: Relationship Module (Pages 13–15) */}
      <div className="bg-white border border-[#E7E3DA] rounded-[20px] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-full bg-[#EDE9FE] text-[#5B21B6] font-mono-label text-[10px] font-semibold">
                Vyuh-only
              </span>
              <h2 className="text-[15px] font-semibold text-[#141413]">
                AI crawl ↔ page ↔ referral: Assistant pairing &amp; yield
              </h2>
            </div>
            <p className="text-[12px] text-[#5C5B55] mt-0.5">
              Pairs Cloudflare bot reads with GA4 AI referral sessions by assistant. Live-answer reads carry the strongest signal; Google-Extended is a robots.txt rule, not a bot.
            </p>
          </div>
          <span className="font-mono-label text-[11px] text-[#6B6A64]">
            Overall yield:{" "}
            {aiBotReads > 0 ? ((aiVisitorsTotal / aiBotReads) * 1000).toFixed(1) : "0.0"} visits / 1K reads
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[10px] uppercase text-[#6B6A64]">
              <tr>
                <th className="py-2 px-3 text-left">Assistant (GA4 referrer)</th>
                <th className="py-2 px-3 text-left">Paired Bots (Cloudflare)</th>
                <th className="py-2 px-3 text-left">Read type</th>
                <th className="py-2 px-3 text-right">GA4 visits</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EDE4]">
              {[
                {
                  name: "ChatGPT (chatgpt.com)",
                  bots: "ChatGPT-User, OAI-SearchBot, GPTBot",
                  type: "Live answer, search index, training",
                  visits: aiAssistants
                    .filter((a) => /chatgpt|openai/i.test(a.assistant))
                    .reduce((s, a) => s + a.sessions, 0),
                },
                {
                  name: "Perplexity (perplexity.ai)",
                  bots: "Perplexity-User, PerplexityBot",
                  type: "Live answer, search index",
                  visits: aiAssistants
                    .filter((a) => /perplexity/i.test(a.assistant))
                    .reduce((s, a) => s + a.sessions, 0),
                },
                {
                  name: "Claude (claude.ai)",
                  bots: "Claude-User, Claude-SearchBot, ClaudeBot",
                  type: "Live answer, search index, training",
                  visits: aiAssistants
                    .filter((a) => /claude|anthropic/i.test(a.assistant))
                    .reduce((s, a) => s + a.sessions, 0),
                },
                {
                  name: "Copilot (copilot.microsoft.com, bing.com)",
                  bots: "Bingbot",
                  type: "Search index",
                  visits: aiAssistants
                    .filter((a) => /copilot|bing/i.test(a.assistant))
                    .reduce((s, a) => s + a.sessions, 0),
                },
                {
                  name: "Gemini / AI Overviews (gemini.google.com)",
                  bots: "Googlebot (Google-Extended is a robots rule)",
                  type: "Search index",
                  visits: aiAssistants
                    .filter((a) => /gemini/i.test(a.assistant))
                    .reduce((s, a) => s + a.sessions, 0),
                },
              ].map((row) => (
                <tr key={row.name} className="hover:bg-[#FAF9F5]">
                  <td className="py-2 px-3 font-medium text-[#141413]">{row.name}</td>
                  <td className="py-2 px-3 font-mono-label text-[11px] text-[#5C5B55]">{row.bots}</td>
                  <td className="py-2 px-3 text-[#5C5B55]">{row.type}</td>
                  <td className="py-2 px-3 text-right font-mono-label font-semibold text-[#7357E8] tabular-nums">
                    {formatCompact(row.visits)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
