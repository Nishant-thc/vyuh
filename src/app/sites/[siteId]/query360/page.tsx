import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { V4Card, V4KpiTile } from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";
import { V4RankedBars, V4TrendChart } from "@/components/v4/charts";

export const dynamic = "force-dynamic";

export default async function Query360View({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ q?: string; days?: string }>;
}) {
  const [{ siteId }, sp, user] = await Promise.all([
    params,
    searchParams,
    getCurrentUser(),
  ]);
  const days = Number(sp.days ?? 28) || 28;
  const bundle = await getV4ClientBundle(user, siteId, days);
  const targetQuery = sp.q ?? bundle.keywords.rows[0]?.query ?? "";

  const [queryFacts, qpFacts, bingFacts] = await Promise.all([
    prisma.gscQueryFact.findMany({
      where: {
        siteId,
        query: targetQuery,
        date: { gte: bundle.win.currentStart, lte: bundle.win.currentEnd },
      },
      orderBy: { date: "asc" },
    }),
    prisma.gscQueryPageFact.findMany({
      where: {
        siteId,
        query: targetQuery,
        date: { gte: bundle.win.currentStart, lte: bundle.win.currentEnd },
      },
      take: 200,
    }),
    prisma.bingQueryFact.findMany({
      where: {
        siteId,
        query: targetQuery,
        date: { gte: bundle.win.currentStart, lte: bundle.win.currentEnd },
      },
    }),
  ]);

  const clicks = queryFacts.reduce((s, r) => s + r.clicks, 0);
  const impressions = queryFacts.reduce((s, r) => s + r.impressions, 0);
  const posSum = queryFacts.reduce((s, r) => s + r.positionSum, 0);
  const avgPos = impressions > 0 ? (posSum / impressions).toFixed(1) : "—";
  const ctr = impressions > 0 ? `${((clicks / impressions) * 100).toFixed(2)}%` : "—";

  const bingClicks = bingFacts.reduce((s, r) => s + r.clicks, 0);

  const pageAgg = new Map<string, number>();
  for (const r of qpFacts) {
    pageAgg.set(r.pageUrl, (pageAgg.get(r.pageUrl) ?? 0) + r.clicks);
  }
  const pagesShown = Array.from(pageAgg.entries()).sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-4">
      <ClientTopBar {...bundle.topBar} />

      <div>
        <Link
          href={`/sites/${siteId}/keywords`}
          className="inline-flex items-center gap-1.5 text-[12px] text-[#5C5B55] hover:text-[#141413] mb-1"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Keywords &amp; Prompts
        </Link>
        <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
          QUERY 360
        </div>
        <h2 className="font-serif-display text-[28px] text-[#141413]">
          {targetQuery || "Select a query"}
        </h2>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
        <V4KpiTile label="Google clicks" value={formatCompact(clicks)} source="gsc" />
        <V4KpiTile label="Impressions" value={formatCompact(impressions)} source="gsc" />
        <V4KpiTile label="Click rate" value={ctr} source="gsc" />
        <V4KpiTile label="Google position" value={avgPos} source="gsc" />
        <V4KpiTile label="Bing clicks" value={formatCompact(bingClicks)} source="bing" />
      </div>

      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-7">
          <V4Card title="Daily clicks for this search" source="gsc">
            <V4TrendChart
              series={queryFacts.map((d) => ({ date: d.date, primary: d.clicks }))}
              primaryColor="#3B6FD8"
              height={150}
            />
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-5">
          <V4Card title="Pages Google showed" source="gsc">
            {pagesShown.length > 0 ? (
              <V4RankedBars
                barColor="#3B6FD8"
                rows={pagesShown.slice(0, 6).map(([url, c]) => ({
                  label: url.replace(/^https?:\/\/[^/]+/, "") || "/",
                  value: c,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                No page-level split recorded for this query yet.
              </div>
            )}
          </V4Card>
        </div>
      </div>
    </div>
  );
}
