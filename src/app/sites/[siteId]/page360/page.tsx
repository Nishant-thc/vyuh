import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle, parseBotBreakdown } from "@/lib/semantic/v4-client-data";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { V4Card, V4KpiTile } from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";
import { V4RankedBars, V4TrendChart } from "@/components/v4/charts";

export const dynamic = "force-dynamic";

export default async function Page360View({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ url?: string; days?: string }>;
}) {
  const [{ siteId }, sp, user] = await Promise.all([
    params,
    searchParams,
    getCurrentUser(),
  ]);
  const days = Number(sp.days ?? 28) || 28;
  const bundle = await getV4ClientBundle(user, siteId, days);
  const targetUrl = sp.url ?? bundle.pages.topPages[0]?.pageUrl ?? "/";

  const [pageFacts, qpFacts, ga4Landing, cfBots] = await Promise.all([
    prisma.gscPageFact.findMany({
      where: {
        siteId,
        pageUrl: targetUrl,
        date: { gte: bundle.win.currentStart, lte: bundle.win.currentEnd },
      },
      orderBy: { date: "asc" },
    }),
    prisma.gscQueryPageFact.findMany({
      where: {
        siteId,
        pageUrl: targetUrl,
        date: { gte: bundle.win.currentStart, lte: bundle.win.currentEnd },
      },
      take: 200,
    }),
    prisma.ga4LandingPageFact.findMany({
      where: {
        siteId,
        pagePath: { contains: targetUrl.replace(/^https?:\/\/[^/]+/, "") || "/" },
        date: { gte: bundle.win.currentStart, lte: bundle.win.currentEnd },
      },
    }),
    prisma.crawlerUrlStat.findMany({
      where: { siteId, url: targetUrl },
      orderBy: { requests: "desc" },
    }),
  ]);

  const gscClicks = pageFacts.reduce((s, r) => s + r.clicks, 0);
  const gscImpr = pageFacts.reduce((s, r) => s + r.impressions, 0);
  const ga4Sessions = ga4Landing.reduce((s, r) => s + r.sessions, 0);
  const ga4Signups = ga4Landing.reduce((s, r) => s + r.keyEvents, 0);
  const totalBotReads = cfBots.reduce((s, r) => s + r.requests, 0);

  const queryAgg = new Map<string, { clicks: number; impressions: number; posSum: number }>();
  for (const r of qpFacts) {
    const cur = queryAgg.get(r.query) ?? { clicks: 0, impressions: 0, posSum: 0 };
    cur.clicks += r.clicks;
    cur.impressions += r.impressions;
    cur.posSum += r.positionSum;
    queryAgg.set(r.query, cur);
  }
  const topQueries = Array.from(queryAgg.entries())
    .map(([query, v]) => ({
      query,
      clicks: v.clicks,
      impressions: v.impressions,
      pos: v.impressions > 0 ? v.posSum / v.impressions : 0,
    }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
    .slice(0, 15);

  return (
    <div className="space-y-4">
      <ClientTopBar {...bundle.topBar} />

      <div>
        <Link
          href={`/sites/${siteId}/gsc`}
          className="inline-flex items-center gap-1.5 text-[12px] text-[#5C5B55] hover:text-[#141413] mb-1"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Search
        </Link>
        <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
          PAGE 360
        </div>
        <h2 className="font-serif-display text-[26px] text-[#141413] break-all">
          {targetUrl}
        </h2>
      </div>

      {/* 5 Tiles */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
        <V4KpiTile label="Google clicks" value={formatCompact(gscClicks)} source="gsc" />
        <V4KpiTile label="Impressions" value={formatCompact(gscImpr)} source="gsc" />
        <V4KpiTile label="Visitors" value={formatCompact(ga4Sessions)} source="ga4" />
        <V4KpiTile label="Sign-ups" value={formatCompact(ga4Signups)} source="ga4" />
        <V4KpiTile label="Bot reads" value={formatCompact(totalBotReads)} source="cloudflare" />
      </div>

      {/* Timeline */}
      <V4Card title="Daily Google clicks for this URL" source="gsc">
        <V4TrendChart
          series={pageFacts.map((d) => ({ date: d.date, primary: d.clicks }))}
          primaryColor="#3B6FD8"
          height={150}
        />
      </V4Card>

      {/* Searches & Bots */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-7">
          <V4Card title="Searches bringing clicks" source="gsc">
            {topQueries.length > 0 ? (
              <V4RankedBars
                barColor="#3B6FD8"
                rows={topQueries.map((q) => ({
                  label: q.query,
                  value: q.clicks || q.impressions,
                  displayValue: `${q.clicks} clicks · pos ${q.pos.toFixed(1)}`,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                No query × page pairs recorded for this URL yet.
              </div>
            )}
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-5">
          <V4Card title="Bots visiting this URL" source="cloudflare">
            {cfBots.length > 0 ? (
              <V4RankedBars
                barColor="#C98A12"
                rows={cfBots.slice(0, 6).map((b) => {
                  const bMap = parseBotBreakdown(b.botBreakdownJson);
                  const topBot = Object.entries(bMap).sort((x, y) => y[1] - x[1])[0]?.[0] ?? "Bot";
                  return {
                    label: `${topBot} (${b.statusCode})`,
                    value: b.requests,
                  };
                })}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                No Cloudflare crawler logs recorded for this URL.
              </div>
            )}
          </V4Card>
        </div>
      </div>
    </div>
  );
}
