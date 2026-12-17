import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { evaluateSiteRuleLibrary } from "@/lib/semantic/rule-library";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { DeltaChip, SourceDot, type V4Source } from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";
import { V4Funnel } from "@/components/v4/charts";
import { V4ComboChart } from "@/components/v4/V4ComboChart";

export const dynamic = "force-dynamic";

export default async function ClientOverviewPage({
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

  const ga4Daily = await prisma.ga4DailyFact.findMany({
    where: {
      siteId,
      date: { gte: data.win.currentStart, lte: data.win.currentEnd },
    },
    orderBy: { date: "asc" },
  });
  const ga4ByDate = new Map(ga4Daily.map((d) => [d.date, d.sessions]));

  const {
    topBar,
    connections,
    verifications,
    overview,
    fourTool,
    aiVisitorsTotal,
    cfUrlStats,
  } = data;

  const comparisonHidden = verifications.gsc.baselineCoveragePct < 60;
  const baselinePct = verifications.gsc.baselineCoveragePct;

  const aiBotReads = fourTool.cloudflare.metrics.aiBotRequests;
  const botErrors = cfUrlStats.filter((u) => u.statusCode >= 500).length;
  const isIndianClient =
    /\.in\b|nayara|mgmotor|tata|flipkart|zomato|swiggy|paytm/i.test(
      `${data.site.hostname} ${data.site.client.name}`
    );
  const currencySymbol = isIndianClient ? "₹" : "$";
  const isSyncStale =
    !data.site.lastSyncAt ||
    Date.now() - new Date(data.site.lastSyncAt).getTime() > 48 * 3600_000;
  const lastSyncLabel = data.site.lastSyncAt
    ? new Date(data.site.lastSyncAt).toISOString().slice(0, 10)
    : "Never";
  const healthScore = Math.max(
    10,
    Math.min(
      100,
      Math.round(
        (connections.gscConnected ? 35 : 0) +
          (connections.ga4Connected ? 25 : 0) +
          (connections.bingConnected ? 15 : 0) +
          (connections.cfConnected ? 15 : 0) +
          (overview.openAlerts.length === 0 ? 10 : Math.max(0, 10 - overview.openAlerts.length * 2))
      )
    )
  );

  const kpiStrip: Array<{
    label: string;
    source: V4Source;
    connected: boolean;
    value: string;
    deltaPct?: number | null;
    href: string;
  }> = [
    {
      label: "Google clicks",
      source: "gsc",
      connected: connections.gscConnected,
      value: formatCompact(overview.current.clicks),
      deltaPct: overview.deltas.clicksPct,
      href: `/sites/${siteId}/detail/search-clicks?days=${days}`,
    },
    {
      label: "Bing clicks",
      source: "bing",
      connected: connections.bingConnected,
      value: formatCompact(fourTool.bing.metrics.clicks),
      deltaPct: fourTool.bing.deltas.clicksPct,
      href: `/sites/${siteId}/detail/google-vs-bing?days=${days}`,
    },
    {
      label: "Sessions",
      source: "ga4",
      connected: connections.ga4Connected,
      value: formatCompact(fourTool.ga4.metrics.totalSessions),
      deltaPct: fourTool.ga4.deltas.sessionsPct,
      href: `/sites/${siteId}/detail/where-visitors-come-from?days=${days}`,
    },
    {
      label: "Conversions",
      source: "ga4",
      connected: connections.ga4Connected,
      value: formatCompact(fourTool.ga4.metrics.keyEvents),
      deltaPct: fourTool.ga4.deltas.keyEventsPct,
      href: `/sites/${siteId}/ga4`,
    },
    {
      label: "Revenue",
      source: "ga4",
      connected: connections.ga4Connected,
      value:
        fourTool.ga4.metrics.revenue > 0
          ? `${currencySymbol}${formatCompact(fourTool.ga4.metrics.revenue)}`
          : "—",
      deltaPct: fourTool.ga4.deltas.revenuePct,
      href: `/sites/${siteId}/ga4`,
    },
    {
      label: "AI sessions",
      source: "ai",
      connected: connections.ga4Connected,
      value: formatCompact(aiVisitorsTotal),
      href: `/sites/${siteId}/detail/ai-assistants?days=${days}`,
    },
    {
      label: "AI bot fetches",
      source: "cloudflare",
      connected: connections.cfConnected,
      value: formatCompact(aiBotReads),
      deltaPct: fourTool.cloudflare.deltas.requestsPct,
      href: `/sites/${siteId}/detail/can-bots-open?days=${days}`,
    },
    {
      label: "Health",
      source: "combined",
      connected: true,
      value: String(healthScore),
      href: `/sites/${siteId}/insights`,
    },
  ];

  // Exact midpoint click change decomposition for "Why it moved" (§04)
  const c1 = overview.previous.clicks;
  const c2 = overview.current.clicks;
  const i1 = overview.previous.impressions;
  const i2 = overview.current.impressions;
  const ctr1 = i1 > 0 ? c1 / i1 : 0;
  const ctr2 = i2 > 0 ? c2 / i2 : 0;
  const demandComponent = Math.round((i2 - i1) * ((ctr1 + ctr2) / 2));
  const ctrComponent = Math.round((ctr2 - ctr1) * ((i1 + i2) / 2));
  const totalDelta = c2 - c1;
  const posDelta = Math.round(overview.deltas.positionDelta * 10);

  const drivers = [
    { label: "Search demand", value: demandComponent },
    { label: "CTR (SERP)", value: ctrComponent },
    { label: "Ranking shift", value: posDelta },
  ];
  const maxDriver = Math.max(...drivers.map((d) => Math.abs(d.value ?? 0)), 1);

  const ruleFindings = evaluateSiteRuleLibrary(data);
  const topGrow = ruleFindings.find((f) => f.lane === "Grow");
  const topProtect = ruleFindings.find((f) => f.lane === "Protect");
  const topAi = ruleFindings.find((f) => f.lane === "AI-first");

  const orgSessions = fourTool.ga4.metrics.organicSessions || fourTool.ga4.metrics.totalSessions;
  const engagedSessions = Math.min(
    orgSessions,
    Math.round(orgSessions * fourTool.ga4.metrics.engagementRate)
  );
  const trackingRatio =
    overview.current.clicks > 0 ? (orgSessions / overview.current.clicks).toFixed(2) : "—";

  return (
    <div className="space-y-4">
      <ClientTopBar {...topBar} />

      {/* Data-freshness banner when sync is late */}
      {isSyncStale && (
        <div className="bg-[#FEF6E6] border border-[#E7D4A8] rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#5C4818]">
          <span>
            <strong>Data sync is behind.</strong> Last successful update was {lastSyncLabel}. Numbers below reflect the latest synced window ({data.win.currentStart} to {data.win.currentEnd}).
          </span>
          <Link
            href="/connect"
            className="px-3.5 py-1.5 rounded-full bg-[#141413] text-white text-[12px] font-medium hover:bg-[#2C2B28]"
          >
            Sync sources
          </Link>
        </div>
      )}

      {/* Baseline incomplete banner (Page 2) */}
      {comparisonHidden && (
        <div className="bg-[#FEF6E6] border border-[#E7D4A8] rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#5C4818]">
          <span>
            <strong>Comparison hidden.</strong> Only {baselinePct}% of the window is synced, so
            period deltas are suppressed until backfill completes.
          </span>
          <Link
            href="/connect"
            className="px-3.5 py-1.5 rounded-full bg-[#141413] text-white text-[12px] font-medium hover:bg-[#2C2B28]"
          >
            Backfill 16 months
          </Link>
        </div>
      )}

      {/* 8-Tile Compact KPI Strip (Page 2) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        {kpiStrip.map((tile) => (
          <Link
            key={tile.label}
            href={tile.connected ? tile.href : "/connect"}
            className="bg-white border border-[#E7E3DA] hover:border-[#CFC9BC] rounded-[18px] p-3 flex flex-col justify-between transition-colors"
          >
            <div className="flex items-center gap-1.5 font-mono-label text-[10px] uppercase tracking-[0.05em] text-[#6B6A64] truncate">
              <SourceDot source={tile.source} />
              <span className="truncate">{tile.label}</span>
            </div>
            <div className="mt-2 font-doto text-[24px] font-black leading-none text-[#141413]">
              {tile.connected ? tile.value : "—"}
            </div>
            <div className="mt-2">
              {tile.connected ? (
                <DeltaChip
                  deltaPct={tile.deltaPct}
                  comparisonHidden={comparisonHidden}
                  baselinePct={baselinePct}
                />
              ) : (
                <span className="inline-flex px-2 py-0.5 rounded-full border border-[#E7E3DA] bg-[#FAF9F5] font-mono-label text-[10px] text-[#5C5B55]">
                  Connect
                </span>
              )}
            </div>
          </Link>
        ))}
      </div>

      {/* Hero Combo Chart: "Search and site, together" */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-[18px]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <Link
            href={`/sites/${siteId}/detail/search-clicks?days=${days}`}
            className="text-[15px] font-semibold text-[#141413] hover:underline"
          >
            Search and site, together
          </Link>
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono-label text-[#5C5B55]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#3B6FD8]" />
              Google clicks
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 bg-[#E07B2C]" />
              {connections.ga4Connected ? "Organic sessions" : "GA4 · not connected"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-provisional-hatch border border-[#3B6FD8]" />
              Provisional
            </span>
          </div>
        </div>
        <V4ComboChart
          series={overview.dailySeries.map((d) => ({
            date: d.date,
            clicks: d.clicks,
            sessions: ga4ByDate.get(d.date),
            isProvisional: d.isProvisional,
            eventLabel: overview.annotations.find((a) => a.date === d.date)?.title,
          }))}
        />
      </div>

      {/* Middle Row: Search to conversion (6 cols) + Why it moved (6 cols) */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-6 bg-white border border-[#E7E3DA] rounded-[22px] p-[18px]">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-[#141413]">
              Search to conversion
            </h2>
            <span className="font-mono-label text-[11px] text-[#6B6A64]">
              GSC + GA4
            </span>
          </div>
          <V4Funnel
            steps={[
              { label: "Impressions", value: overview.current.impressions, color: "#3B6FD8" },
              { label: "Clicks", value: overview.current.clicks, color: "#7FA3EE" },
              { label: "Org. sessions", value: orgSessions, color: "#E07B2C" },
              { label: "Engaged", value: engagedSessions, color: "#C98A12" },
              { label: "Key events", value: fourTool.ga4.metrics.keyEvents, color: "#141413" },
            ]}
          />
        </div>

        <div className="col-span-12 lg:col-span-6 bg-white border border-[#E7E3DA] rounded-[22px] p-[18px] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[14px] font-semibold text-[#141413]">Why it moved</h2>
              <span className="font-mono-label text-[11px] uppercase text-[#6B6A64]">
                CLICK CHANGE: {totalDelta >= 0 ? `+${totalDelta}` : totalDelta}
              </span>
            </div>
            <div className="space-y-3">
              {drivers.map((d) => {
                const v = d.value;
                const widthPct =
                  v === null ? 0 : Math.max(6, Math.round((Math.abs(v) / maxDriver) * 100));
                return (
                  <div key={d.label} className="grid grid-cols-12 items-center gap-2 text-[12px]">
                    <span className="col-span-4 text-[#3D3C38]">{d.label}</span>
                    <div className="col-span-6 h-2.5 rounded-full bg-[#F5F3EE] overflow-hidden">
                      {v !== null && (
                        <div
                          className={`h-full rounded-full ${
                            v >= 0 ? "bg-[#2E9E66]" : "bg-[#D9442B]"
                          }`}
                          style={{ width: `${widthPct}%` }}
                        />
                      )}
                    </div>
                    <span className="col-span-2 text-right font-mono-label tabular-nums text-[#141413]">
                      {v === null ? "n/a" : `${v >= 0 ? "+" : "-"}${formatCompact(Math.abs(v))}`}
                    </span>
                  </div>
                );
              })}
            </div>
            {connections.bingConnected && (
              <div className="mt-3 pt-2.5 border-t border-[#F1EDE4] flex items-center justify-between text-[12px] text-[#5C5B55]">
                <span>Bing (separate engine)</span>
                <span className="font-mono-label tabular-nums text-[#141413]">
                  {formatCompact(fourTool.bing.metrics.clicks)} clicks
                </span>
              </div>
            )}
          </div>
          <div className="mt-4 pt-2.5 border-t border-[#F1EDE4]">
            <Link
              href={
                overview.openAlerts[0]
                  ? `/alerts/${overview.openAlerts[0].id}`
                  : `/sites/${siteId}/insights`
              }
              className="font-mono-label text-[11px] text-[#3B6FD8] hover:underline"
            >
              Open diagnosis →
            </Link>
          </div>
        </div>
      </div>

      {/* Bottom 3 Action Cards: GROW / PROTECT / AI-FIRST */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {[
          {
            badge: "GROW",
            badgeCls: "bg-[#E4F3EA] text-[#17683F]",
            item: topGrow,
            fallbackTitle: "Explore striking-distance queries",
            fallbackHref: `/sites/${siteId}/keywords`,
          },
          {
            badge: "PROTECT",
            badgeCls: "bg-[#FBE8E3] text-[#A3301B]",
            item: topProtect,
            fallbackTitle: "Check pages losing clicks",
            fallbackHref: `/sites/${siteId}/gsc`,
          },
          {
            badge: "AI-FIRST",
            badgeCls: "bg-[#EDE9FE] text-[#5B21B6]",
            item: topAi,
            fallbackTitle: "Inspect AI crawler & referral traffic",
            fallbackHref: `/sites/${siteId}/ai`,
          },
        ].map((card) => (
          <Link
            key={card.badge}
            href={card.item?.href ?? card.fallbackHref}
            className="bg-white border border-[#E7E3DA] hover:border-[#CFC9BC] rounded-[22px] p-[18px] flex flex-col justify-between transition-colors"
          >
            <div>
              <span
                className={`inline-block font-mono-label text-[10px] uppercase px-2.5 py-0.5 rounded-full ${card.badgeCls}`}
              >
                {card.badge}
              </span>
              <h3 className="mt-2.5 text-[14px] font-semibold text-[#141413]">
                {card.item?.title ?? card.fallbackTitle}
              </h3>
            </div>
            <div className="mt-4">
              <div className="font-doto text-[28px] font-black leading-none text-[#141413]">
                {card.item ? formatCompact(card.item.metricValue) : "—"}
              </div>
              <div className="mt-1.5 font-mono-label text-[11px] text-[#6B6A64]">
                {card.item ? `${card.item.metricLabel} · ${card.item.effort}` : "Open tab →"}
              </div>
            </div>
          </Link>
        ))}
      </div>

      {/* Bottom Health Strip (Page 2) */}
      <div className="bg-white border border-[#E7E3DA] rounded-2xl px-4 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] font-mono-label text-[#5C5B55]">
        <strong className="text-[#141413]">HEALTH {healthScore}</strong>
        <span>● GSC {connections.gscConnected ? "Connected" : "Connect"}</span>
        <span>● Tracking ratio {trackingRatio}×</span>
        <span>● 5xx {connections.cfConnected ? `${botErrors} URLs` : "connect Cloudflare"}</span>
        <span>
          ● AI bot access{" "}
          {connections.cfConnected ? `${formatCompact(aiBotReads)} hits` : "connect Cloudflare"}
        </span>
      </div>
    </div>
  );
}
