import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { V4UnavailableCard } from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";
import { V4SearchTab, type V4SearchQueryItem } from "@/components/v4/V4SearchTab";

export const dynamic = "force-dynamic";

export default async function ClientSearchPage({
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
    overview,
    keywords,
    pages,
    fourTool,
    rankBuckets,
    countryBreakdown,
    deviceBreakdown,
    topics,
  } = data;

  if (!connections.gscConnected) {
    return (
      <div className="space-y-4">
        <ClientTopBar {...topBar} />
        <V4UnavailableCard title="Google Search Console" source="gsc" />
      </div>
    );
  }

  const brandClicks = overview.brandedSplit.branded.clicks;
  const nonBrandClicks = overview.brandedSplit.nonBranded.clicks;
  const brandSharePct =
    brandClicks + nonBrandClicks > 0
      ? Math.round((brandClicks / (brandClicks + nonBrandClicks)) * 100)
      : 0;
  const hiddenPct =
    overview.current.clicks > 0
      ? Math.max(
          0,
          Math.round(
            ((overview.current.clicks - (brandClicks + nonBrandClicks)) /
              overview.current.clicks) *
              100
          )
        )
      : 0;

  const bingPosMap = new Map(
    fourTool.bing.topQueries.map((b) => [b.query.toLowerCase(), b.weightedPosition])
  );

  const queryItems: V4SearchQueryItem[] = keywords.rows.map((q) => {
    const archetype = /\b(best|top)\b/i.test(q.query)
      ? "Best / Top-list"
      : /\bhow to\b/i.test(q.query)
        ? "How-to"
        : /\b(vs|versus|compare)\b/i.test(q.query)
          ? "Comparison"
          : /\b(price|cost|pricing)\b/i.test(q.query)
            ? "Pricing"
            : /\b(what is|meaning)\b/i.test(q.query)
              ? "What-is"
              : /\b(template|format)\b/i.test(q.query)
                ? "Template"
                : q.isBranded
                  ? "Navigational / Brand"
                  : "General";
    const intent = q.isBranded
      ? "Brand"
      : /\b(buy|price|cost|pricing|signup|demo)\b/i.test(q.query)
        ? "Buy"
        : /\b(best|top|vs|versus|compare)\b/i.test(q.query)
          ? "Compare"
          : "Learn";

    return {
      query: q.query,
      clicks: q.clicks,
      previousClicks: q.previousClicks,
      impressions: q.impressions,
      ctr: q.ctr,
      position: q.weightedPosition,
      isBranded: q.isBranded,
      archetype,
      intent,
      bingPosition: bingPosMap.get(q.query.toLowerCase()) ?? null,
    };
  });

  const questionsCount = queryItems.filter(
    (q) => q.query.split(/\s+/).length >= 5 || /^(what|how|why|when|where|who|which)\b/i.test(q.query)
  ).length;
  const questionsSharePct =
    queryItems.length > 0 ? Math.round((questionsCount / queryItems.length) * 100) : 0;

  const kpis = [
    { label: "Clicks", value: formatCompact(overview.current.clicks), sub: overview.provenance.dateRange },
    { label: "Non-brand clicks", value: formatCompact(nonBrandClicks), sub: `${100 - brandSharePct}% of visible` },
    { label: "Impressions", value: formatCompact(overview.current.impressions), sub: `${keywords.rows.length} queries` },
    { label: "CTR", value: `${(overview.current.ctr * 100).toFixed(2)}%`, sub: "weighted" },
    { label: "Avg position", value: overview.current.weightedPosition.toFixed(1), sub: `Top 3: ${rankBuckets.top3}` },
    { label: "Questions share", value: `${questionsSharePct}%`, sub: `${questionsCount} long/question` },
    { label: "Hidden queries", value: `${hiddenPct}%`, sub: "anonymised by Google" },
    { label: "Striking distance", value: String(rankBuckets.p4_10), sub: "queries in pos 4–10" },
  ];

  return (
    <div className="space-y-4">
      <ClientTopBar {...topBar} />

      {/* 8 KPI Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="bg-white border border-[#E7E3DA] rounded-[18px] p-3 flex flex-col justify-between"
          >
            <div className="font-mono-label text-[10px] uppercase tracking-[0.05em] text-[#6B6A64]">
              {k.label}
            </div>
            <div className="mt-2 font-doto text-[22px] font-black leading-none text-[#141413]">
              {k.value}
            </div>
            <div className="mt-2 text-[10px] font-mono-label text-[#6B6A64] truncate">
              {k.sub}
            </div>
          </div>
        ))}
      </div>

      <V4SearchTab
        siteId={siteId}
        days={days}
        dailySeries={overview.dailySeries.map((d) => ({
          date: d.date,
          primary: d.clicks,
          impressions: d.impressions,
          ctr: d.ctr,
          position: d.weightedPosition,
          eventLabel: overview.annotations.find((a) => a.date === d.date)?.title,
        }))}
        queries={queryItems}
        pages={pages.topPages.map((p) => ({
          pageUrl: p.pageUrl,
          clicks: p.clicks,
          previousClicks: p.previousClicks,
          impressions: p.impressions,
          ctr: p.ctr,
          position: p.weightedPosition,
        }))}
        pageGroups={topics}
        deviceBreakdown={deviceBreakdown}
        countryBreakdown={countryBreakdown}
      />
    </div>
  );
}
