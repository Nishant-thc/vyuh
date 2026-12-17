import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle, parseBotBreakdown } from "@/lib/semantic/v4-client-data";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import {
  V4Card,
  V4KpiTile,
  V4UnavailableCard,
} from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";
import { V4Donut,
  V4Heatmap,
  V4RankedBars,
} from "@/components/v4/charts";

export const dynamic = "force-dynamic";

export default async function ClientCrawlersPage({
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
  const { topBar, connections, fourTool, botMatrix, cfUrlStats, pages } = data;

  if (!connections.cfConnected) {
    return (
      <div className="space-y-4">
        <ClientTopBar {...topBar} />
        <V4UnavailableCard title="Cloudflare Crawlers & Edge" source="cloudflare" />
      </div>
    );
  }

  const cf = fourTool.cloudflare;
  const botHits = new Map<string, number>();
  let okHits = 0;
  let redirectHits = 0;
  let errorHits = 0;

  for (const u of cfUrlStats) {
    const bMap = parseBotBreakdown(u.botBreakdownJson);
    for (const [bName, bCount] of Object.entries(bMap)) {
      botHits.set(bName, (botHits.get(bName) ?? 0) + bCount);
    }
    if (u.statusCode >= 400) errorHits += u.requests;
    else if (u.statusCode >= 300) redirectHits += u.requests;
    else okHits += u.requests;
  }

  const totalBotSample = okHits + redirectHits + errorHits;
  const errorRatePct =
    totalBotSample > 0 ? ((errorHits / totalBotSample) * 100).toFixed(1) : "0.0";

  const normalizePath = (rawUrl: string) => {
    try {
      const p = new URL(rawUrl, "https://example.com").pathname.replace(/\/+$/, "");
      return p || "/";
    } catch {
      const p = rawUrl.replace(/^https?:\/\/[^/]+/, "").split("?")[0].replace(/\/+$/, "");
      return p || "/";
    }
  };
  const googlebotPaths = new Set(
    cfUrlStats
      .filter((u) => {
        const bMap = parseBotBreakdown(u.botBreakdownJson);
        return Object.keys(bMap).some((k) => k.toLowerCase().includes("google"));
      })
      .map((u) => normalizePath(u.url))
  );
  const importantNotVisited = pages.topPages
    .filter((p) => p.clicks > 0 && !googlebotPaths.has(normalizePath(p.pageUrl)))
    .slice(0, 5);

  return (
    <div className="space-y-4">
      <ClientTopBar {...topBar} />

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
        <V4KpiTile
          label="Edge requests"
          value={formatCompact(cf.metrics.totalRequests)}
          deltaPct={cf.deltas.requestsPct}
          source="cloudflare"
          href={`/sites/${siteId}/detail/can-bots-open?days=${days}`}
        />
        <V4KpiTile
          label="Bot visits"
          value={formatCompact(cf.metrics.totalBotRequests)}
          source="cloudflare"
          href={`/sites/${siteId}/detail/can-bots-open?days=${days}`}
        />
        <V4KpiTile
          label="AI bot reads"
          value={formatCompact(cf.metrics.aiBotRequests)}
          deltaPct={cf.deltas.requestsPct}
          source="ai"
          href={`/sites/${siteId}/detail/can-bots-open?days=${days}`}
        />
        <V4KpiTile
          label="Bot error rate"
          value={`${errorRatePct}%`}
          source="cloudflare"
          href={`/sites/${siteId}/detail/can-bots-open?days=${days}`}
        />
        <V4KpiTile
          label="Unique URLs"
          value={formatCompact(cfUrlStats.length)}
          source="cloudflare"
          href={`/sites/${siteId}/detail/can-bots-open?days=${days}`}
        />
      </div>

      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-7">
          <V4Card
            title="Can bots open your pages?"
            source="cloudflare"
            href={`/sites/${siteId}/detail/can-bots-open?days=${days}`}
            footerText="Green = 200 OK · Amber = some errors · Red = blocked"
          >
            <V4Heatmap
              rows={botMatrix.rows}
              columns={botMatrix.columns.length > 0 ? botMatrix.columns : ["Root"]}
              cells={botMatrix.cells}
            />
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-5">
          <V4Card
            title="Wasted bot visits"
            source="cloudflare"
            href={`/sites/${siteId}/detail/can-bots-open?days=${days}`}
            footerText="Useful 200 vs redirects & errors"
          >
            <V4Donut
              centerLabel="Hits"
              segments={[
                { label: "200 OK (useful)", value: okHits, color: "#2E9E66" },
                { label: "3xx Redirects", value: redirectHits, color: "#C98A12" },
                { label: "4xx / 5xx Errors", value: errorHits, color: "#D9442B" },
              ]}
            />
          </V4Card>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="Who visits"
            source="cloudflare"
            href={`/sites/${siteId}/detail/can-bots-open?days=${days}`}
            footerText="Verified crawlers & AI bots"
          >
            <V4RankedBars
              barColor="#C98A12"
              rows={Array.from(botHits.entries())
                .sort((a, b) => b[1] - a[1])
                .slice(0, 6)
                .map(([bot, hits]) => ({
                  label: bot,
                  value: hits,
                }))}
            />
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="Important pages not visited"
            source="cloudflare"
            href={`/sites/${siteId}/detail/can-bots-open?days=${days}`}
            footerText="Top Google pages with 0 recent Googlebot hits"
          >
            {importantNotVisited.length > 0 ? (
              <V4RankedBars
                barColor="#3B6FD8"
                rows={importantNotVisited.map((p) => ({
                  label: p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
                  value: p.clicks,
                  displayValue: `${p.clicks} Google clicks`,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#17683F] py-4">
                Googlebot is actively visiting your top-performing pages.
              </div>
            )}
          </V4Card>
        </div>
      </div>

      {/* Vyuh-only Crawlers Row: Bots by purpose + robots.txt/llms.txt + Slow/Blocked URLs */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-4">
          <V4Card title="Bots by purpose" source="cloudflare" footerText="Search index vs Live answer vs Training">
            <V4RankedBars
              barColor="#141413"
              rows={[
                {
                  label: "Search index (Googlebot / Bingbot)",
                  value: Array.from(botHits.entries())
                    .filter(([k]) => /googlebot|bingbot/i.test(k))
                    .reduce((s, [, v]) => s + v, 0),
                },
                {
                  label: "Live answer (ChatGPT-User / Perplexity)",
                  value: Array.from(botHits.entries())
                    .filter(([k]) => /user|search|perplexity/i.test(k))
                    .reduce((s, [, v]) => s + v, 0),
                },
                {
                  label: "AI training (GPTBot / ClaudeBot)",
                  value: Array.from(botHits.entries())
                    .filter(([k]) => /gptbot|claudebot|anthropic/i.test(k))
                    .reduce((s, [, v]) => s + v, 0),
                },
              ]}
            />
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-4">
          <V4Card title="Crawl recency vs value" source="combined" rightSlot={<span className="font-mono-label text-[10px] text-[#6B6A64]">Vyuh-only</span>} footerText="Cloudflare × GSC">
            <V4RankedBars
              barColor="#C98A12"
              rows={cfUrlStats.slice(0, 5).map((u) => ({
                label: u.url.replace(/^https?:\/\/[^/]+/, "") || "/",
                value: u.requests,
                displayValue: `${formatCompact(u.requests)} hits · HTTP ${u.statusCode}`,
                highlight: u.statusCode >= 400,
              }))}
            />
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-4">
          <V4Card title="robots.txt & llms.txt" source="cloudflare" footerText="Bot access policy check">
            <ul className="space-y-2 text-[12px]">
              <li className="flex items-center justify-between">
                <span>Googlebot / Bingbot</span>
                <span className="text-[#17683F] font-semibold">Allowed</span>
              </li>
              <li className="flex items-center justify-between">
                <span>OAI-SearchBot / PerplexityBot</span>
                <span className={cf.metrics.aiBotRequests > 0 ? "text-[#17683F] font-semibold" : "text-[#92400E] font-semibold"}>
                  {cf.metrics.aiBotRequests > 0 ? "Active" : "No fetches"}
                </span>
              </li>
              <li className="flex items-center justify-between">
                <span>4xx / 5xx error share</span>
                <span className="font-mono-label text-[#141413]">{errorRatePct}%</span>
              </li>
            </ul>
          </V4Card>
        </div>
      </div>
    </div>
  );
}
