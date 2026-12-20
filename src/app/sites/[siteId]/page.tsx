import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { getUnifiedSiteIntelligence } from "@/lib/semantic/unified-intelligence";
import { evaluateSiteRuleLibrary } from "@/lib/semantic/rule-library";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { CrossSourceIntelligenceSection } from "@/components/v4/CrossSourceIntelligenceSection";
import {
  DeltaChip,
  SourceDot,
  V4Card,
  V4TakeawaysCard,
  type V4Source,
} from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";
import {
  V4Donut,
  V4Funnel,
  V4Heatmap,
  V4RankedBars,
  V4SplitBar,
} from "@/components/v4/charts";
import { V4ComboChart } from "@/components/v4/V4ComboChart";

export const dynamic = "force-dynamic";

function ScoreRing({
  label,
  score,
  color,
}: {
  label: string;
  score: number;
  color: string;
}) {
  const r = 24;
  const c = 2 * Math.PI * r;
  const dash = (Math.min(100, Math.max(0, score)) / 100) * c;
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="relative h-16 w-16 flex items-center justify-center">
        <svg viewBox="0 0 60 60" className="h-16 w-16 -rotate-90">
          <circle cx="30" cy="30" r={r} fill="none" stroke="#F1EDE4" strokeWidth="6" />
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="6"
            strokeDasharray={`${dash} ${c}`}
            strokeLinecap="round"
          />
        </svg>
        <span className="absolute font-doto text-[16px] font-black text-[#141413]">
          {score}
        </span>
      </div>
      <span className="font-mono-label text-[11px] uppercase text-[#5C5B55]">{label}</span>
    </div>
  );
}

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
  const unified = await getUnifiedSiteIntelligence(siteId, days);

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
    aiVis,
    aiAssistants,
    aiVisitorsTotal,
    takeaways,
    topics,
    botMatrix,
    cfUrlStats,
    visibilityScores,
  } = data;

  const comparisonHidden = verifications.gsc.baselineCoveragePct < 60;
  const baselinePct = verifications.gsc.baselineCoveragePct;

  const aiBotReads = fourTool.cloudflare.metrics.aiBotRequests;
  const botErrors = cfUrlStats.filter((u) => u.statusCode >= 500).length;
  const botErrorRatePct =
    cfUrlStats.length > 0 ? ((botErrors / cfUrlStats.length) * 100).toFixed(1) : "0.0";

  const isIndianClient =
    /\.in\b|nayara|mgmotor|tata|flipkart|zomato|swiggy|paytm/i.test(
      `${data.site.hostname} ${data.site.client.name}`
    );
  const currencySymbol = isIndianClient ? "₹" : "$";
  const keyEventLabel = /nayara/i.test(data.site.client.name) ? "Dealer enquiries" : "Key events";

  // Row 1: 8-Tile Compact KPI Strip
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
        label: "Organic sessions",
        source: "ga4",
        connected: connections.ga4Connected,
        value: formatCompact(fourTool.ga4.metrics.organicSessions),
        deltaPct: fourTool.ga4.deltas.sessionsPct,
        href: `/sites/${siteId}/detail/where-visitors-come-from?days=${days}`,
      },
      {
        label: keyEventLabel,
        source: "ga4",
        connected: connections.ga4Connected,
        value: formatCompact(fourTool.ga4.metrics.keyEvents),
        deltaPct: fourTool.ga4.deltas.keyEventsPct,
        href: `/sites/${siteId}/detail/where-visitors-come-from?days=${days}`,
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
        href: `/sites/${siteId}/detail/where-visitors-come-from?days=${days}`,
      },
      {
        label: "AI visits",
        source: "ai",
        connected: connections.ga4Connected,
        value: formatCompact(aiVisitorsTotal),
        href: `/sites/${siteId}/detail/ai-assistants?days=${days}`,
      },
      {
        label: "AI bot reads",
        source: "cloudflare",
        connected: connections.cfConnected,
        value: formatCompact(aiBotReads),
        deltaPct: fourTool.cloudflare.deltas.requestsPct,
        href: `/sites/${siteId}/detail/can-bots-open?days=${days}`,
      },
      {
        label: "Bot error rate",
        source: "cloudflare",
        connected: connections.cfConnected,
        value: `${botErrorRatePct}%`,
        href: `/sites/${siteId}/detail/can-bots-open?days=${days}`,
      },
    ];

  // Exact midpoint click change decomposition for "Why it moved" (Google-only)
  const c1 = overview.previous.clicks;
  const c2 = overview.current.clicks;
  const i1 = overview.previous.impressions;
  const i2 = overview.current.impressions;
  const ctr1 = i1 > 0 ? c1 / i1 : 0;
  const ctr2 = i2 > 0 ? c2 / i2 : 0;
  const demandComponent = Math.round((i2 - i1) * ((ctr1 + ctr2) / 2));
  const ctrComponent = Math.round((ctr2 - ctr1) * ((i1 + i2) / 2));
  const totalDelta = c2 - c1;
  const posShift = overview.deltas.positionDelta; // negative = improved rank

  const drivers = [
    { label: "Search demand", value: demandComponent },
    { label: "CTR (SERP)", value: ctrComponent },
  ];
  const maxDriver = Math.max(...drivers.map((d) => Math.abs(d.value ?? 0)), 1);

  const ruleFindings = evaluateSiteRuleLibrary(data);
  const topGrow = ruleFindings.find((f) => f.lane === "Grow");
  const topProtect = ruleFindings.find((f) => f.lane === "Protect");
  const topAi = ruleFindings.find((f) => f.lane === "AI-first");

  const orgSessions = fourTool.ga4.metrics.organicSessions;
  const engagedSessions = Math.min(
    orgSessions,
    Math.round(orgSessions * fourTool.ga4.metrics.engagementRate)
  );
  const trackingRatio =
    overview.current.clicks > 0 ? (orgSessions / overview.current.clicks).toFixed(2) : "—";

  const channelColors: Record<string, string> = {
    "Organic Search": "#3B6FD8",
    Direct: "#141413",
    "Paid Search": "#E07B2C",
    "Organic Social": "#128C84",
    Referral: "#C98A12",
    "AI Assistants": "#7357E8",
  };
  const trafficSlices = fourTool.ga4.channels.slice(0, 5).map((ch) => ({
    label: ch.name,
    value: ch.sessions,
    color: channelColors[ch.name] ?? "#8B8A82",
  }));

  const brandClicks = overview.brandedSplit.branded.clicks;
  const nonBrandClicks = overview.brandedSplit.nonBranded.clicks;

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

  return (
    <div className="space-y-4">
      <ClientTopBar {...topBar} />

      {/* Baseline incomplete banner (<95% synced) */}
      {comparisonHidden && (
        <div className="bg-[#FEF6E6] border border-[#E7D4A8] rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#5C4818]">
          <span>
            <strong>Comparison hidden.</strong> Only {baselinePct}% of the baseline window is
            synced, so period deltas are suppressed until backfill completes.
          </span>
          <Link
            href="/connect"
            className="px-3.5 py-1.5 rounded-full bg-[#141413] text-white text-[12px] font-medium hover:bg-[#2C2B28]"
          >
            Backfill 16 months
          </Link>
        </div>
      )}

      {/* ROW 1 (12): 8-Tile Compact KPI Strip */}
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

      {/* ROW 2 (4 + 8): Takeaways (Dark) + All Search & Site Traffic */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-4">
          <V4TakeawaysCard
            title="Takeaways"
            items={takeaways}
            footerText="Top findings across connected sources"
            href={`/sites/${siteId}/insights?days=${days}`}
          />
        </div>
        <div className="col-span-12 lg:col-span-8 bg-white border border-[#E7E3DA] rounded-[20px] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <Link
              href={`/sites/${siteId}/detail/search-clicks?days=${days}`}
              className="text-[15px] font-semibold text-[#141413] hover:underline"
            >
              All search + site traffic
            </Link>
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono-label text-[#5C5B55]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#3B6FD8]" />
                Google clicks
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-[#E07B2C]" />
                {connections.ga4Connected ? "Organic sessions" : "GA4 · no data"}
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
              sessions: ga4ByDate.has(d.date) ? ga4ByDate.get(d.date) : undefined,
              isProvisional: d.isProvisional,
              eventLabel: overview.annotations.find((a) => a.date === d.date)?.title,
            }))}
          />
        </div>
      </div>

      {/* ROW 3 (4 + 4 + 4): Visibility Scores (Vyuh-only) + Why it moved + Search to conversion (Vyuh-only) */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-4">
          <V4Card
            title="Visibility scores"
            source="combined"
            rightSlot={
              <span className="px-2 py-0.5 rounded-full bg-[#F5F3EE] border border-[#E7E3DA] font-mono-label text-[10px] text-[#5C5B55]">
                Vyuh-only
              </span>
            }
            footerText="Composite: ranks, CTR, index, AI access"
            href={`/sites/${siteId}/detail/visibility-scores?days=${days}`}
          >
            <div className="flex items-center justify-around py-3">
              <ScoreRing label="SEO" score={visibilityScores.seo} color="#3B6FD8" />
              <ScoreRing label="AEO" score={visibilityScores.aeo} color="#7357E8" />
              <ScoreRing label="GEO" score={visibilityScores.geo} color="#128C84" />
            </div>
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-4 bg-white border border-[#E7E3DA] rounded-[20px] p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[14px] font-semibold text-[#141413]">Why it moved</h2>
              <span className="font-mono-label text-[11px] uppercase text-[#6B6A64]">
                GOOGLE: {totalDelta >= 0 ? `+${formatCompact(totalDelta)}` : `-${formatCompact(Math.abs(totalDelta))}`}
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
                          className={`h-full rounded-full ${v >= 0 ? "bg-[#2E9E66]" : "bg-[#D9442B]"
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
              <div className="pt-1 flex items-center justify-between text-[12px] text-[#5C5B55]">
                <span>Avg position shift</span>
                <span
                  className={`font-mono-label tabular-nums font-medium ${posShift <= 0 ? "text-[#17683F]" : "text-[#A3301B]"
                    }`}
                >
                  {posShift === 0
                    ? "0.0 pos"
                    : `${posShift < 0 ? "▲" : "▼"} ${Math.abs(posShift).toFixed(1)} pos`}
                </span>
              </div>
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
          <div className="mt-3 pt-2 border-t border-[#F1EDE4]">
            <Link
              href={`/sites/${siteId}/detail/why-it-moved?days=${days}`}
              className="font-mono-label text-[11px] text-[#3B6FD8] hover:underline"
            >
              Open breakdown →
            </Link>
          </div>
        </div>

        <div className="col-span-12 lg:col-span-4">
          <V4Card
            title="Search to conversion"
            source="combined"
            rightSlot={
              <span className="px-2 py-0.5 rounded-full bg-[#F5F3EE] border border-[#E7E3DA] font-mono-label text-[10px] text-[#5C5B55]">
                Vyuh-only
              </span>
            }
            footerText="GSC + GA4 organic only"
            href={`/sites/${siteId}/detail/search-to-conversion?days=${days}`}
          >
            <V4Funnel
              steps={[
                { label: "Impressions", value: overview.current.impressions, color: "#3B6FD8" },
                { label: "Clicks", value: overview.current.clicks, color: "#7FA3EE" },
                { label: "Org. sessions", value: orgSessions, color: "#E07B2C" },
                { label: "Engaged", value: engagedSessions, color: "#C98A12" },
                { label: keyEventLabel, value: fourTool.ga4.metrics.keyEvents, color: "#141413" },
              ]}
            />
          </V4Card>
        </div>
      </div>

      {/* ROW 4 (4 + 4 + 4): Traffic mix + Engine share + Page groups at a glance (Vyuh-only) */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-4">
          <V4Card
            title="Traffic mix"
            source="ga4"
            footerText="GA4 channels"
            href={`/sites/${siteId}/detail/channel-mix?days=${days}`}
          >
            <V4Donut
              segments={trafficSlices}
              centerLabel={formatCompact(fourTool.ga4.metrics.totalSessions)}
            />
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-4">
          <V4Card
            title="Engine share"
            source="bing"
            footerText="Google vs Bing vs AI visits"
            href={`/sites/${siteId}/detail/google-vs-bing?days=${days}`}
          >
            <div className="space-y-4 py-2">
              <V4SplitBar
                segments={[
                  { label: "Google", value: overview.current.clicks, color: "#3B6FD8" },
                  { label: "Bing", value: fourTool.bing.metrics.clicks, color: "#128C84" },
                  { label: "AI", value: aiVisitorsTotal, color: "#7357E8" },
                ]}
              />
              <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-mono-label text-[#5C5B55]">
                <div>Google: {formatCompact(overview.current.clicks)}</div>
                <div>Bing: {formatCompact(fourTool.bing.metrics.clicks)}</div>
                <div>AI: {formatCompact(aiVisitorsTotal)}</div>
              </div>
            </div>
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-4">
          <V4Card
            title="Page groups at a glance"
            source="combined"
            rightSlot={
              <span className="px-2 py-0.5 rounded-full bg-[#F5F3EE] border border-[#E7E3DA] font-mono-label text-[10px] text-[#5C5B55]">
                Vyuh-only
              </span>
            }
            footerText="GSC clicks × silos"
            href={`/sites/${siteId}/detail/page-groups?days=${days}`}
          >
            <V4RankedBars
              barColor="#3B6FD8"
              rows={topics.slice(0, 5).map((t) => ({
                label: t.label,
                value: t.clicks,
                displayValue: `${formatCompact(t.clicks)} (${t.deltaPct !== null ? `${t.deltaPct >= 0 ? "+" : ""}${t.deltaPct.toFixed(0)}%` : "—"})`,
              }))}
            />
          </V4Card>
        </div>
      </div>

      {/* ROW 5 (3 × 4): Top 3 Plays (Vyuh-only) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {[
          {
            badge: "SEO · GROW",
            badgeCls: "bg-[#E4F3EA] text-[#17683F]",
            item: topGrow,
            fallbackTitle: "Explore striking-distance queries",
            fallbackHref: `/sites/${siteId}/keywords?days=${days}`,
          },
          {
            badge: "TECH · PROTECT",
            badgeCls: "bg-[#FBE8E3] text-[#A3301B]",
            item: topProtect,
            fallbackTitle: "Check pages losing clicks",
            fallbackHref: `/sites/${siteId}/gsc?days=${days}`,
          },
          {
            badge: "AEO · AI-FIRST",
            badgeCls: "bg-[#EDE9FE] text-[#5B21B6]",
            item: topAi,
            fallbackTitle: "Inspect AI crawler & referral traffic",
            fallbackHref: `/sites/${siteId}/ai?days=${days}`,
          },
        ].map((card) => {
          const rawHref = card.item?.href ?? card.fallbackHref;
          const cardHref = rawHref.includes("days=")
            ? rawHref
            : `${rawHref}${rawHref.includes("?") ? "&" : "?"}days=${days}`;
          return (
            <Link
              key={card.badge}
              href={cardHref}
              className="bg-white border border-[#E7E3DA] hover:border-[#CFC9BC] rounded-[20px] p-4 flex flex-col justify-between transition-colors"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-block font-mono-label text-[10px] uppercase px-2.5 py-0.5 rounded-full ${card.badgeCls}`}
                  >
                    {card.badge}
                  </span>
                  <span className="font-mono-label text-[10px] text-[#6B6A64]">Vyuh-only</span>
                </div>
                <h3 className="mt-2.5 text-[14px] font-semibold text-[#141413]">
                  {card.item?.title ?? card.fallbackTitle}
                </h3>
              </div>
              <div className="mt-3">
                <div className="font-doto text-[26px] font-black leading-none text-[#141413]">
                  {card.item ? formatCompact(card.item.metricValue) : "—"}
                </div>
                <div className="mt-1.5 font-mono-label text-[11px] text-[#6B6A64]">
                  {card.item ? `${card.item.metricLabel} · ${card.item.effort}` : "Open tab →"}
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* ROW 6 (6 + 6): Bot access heatmap + AI at a glance */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="Bot access"
            source="cloudflare"
            footerText="Green = 200 OK · Amber = partial errors · Red = blocked"
            href={`/sites/${siteId}/detail/can-bots-open?days=${days}`}
          >
            <V4Heatmap
              rows={botMatrix.rows}
              columns={botMatrix.columns}
              cells={botMatrix.cells}
            />
          </V4Card>
        </div>
        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="AI at a glance"
            source="ai"
            footerText="GA4 AI referrals + Cloudflare bot reads + Bing AI"
            href={`/sites/${siteId}/detail/ai-assistants?days=${days}`}
          >
            <V4RankedBars
              barColor="#7357E8"
              rows={[
                ...aiAssistants.slice(0, 4).map((a) => ({
                  label: a.assistant,
                  value: a.sessions,
                  displayValue: `${formatCompact(a.sessions)} visits`,
                })),
                {
                  label: "AI bot reads (Cloudflare)",
                  value: aiBotReads,
                  displayValue: `${formatCompact(aiBotReads)} hits`,
                },
                {
                  label: "Bing AI / Copilot views",
                  value: aiVis.funnel.totalAiViews,
                  displayValue: `${formatCompact(aiVis.funnel.totalAiViews)} views`,
                },
              ]}
            />
          </V4Card>
        </div>
      </div>

      {/* ROW 7 (6 + 6): Brand vs non-brand + Coming up (Vyuh-only) */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="Brand vs non-brand"
            source="gsc"
            footerText="Share of Google Search clicks"
            href={`/sites/${siteId}/detail/brand-vs-non-brand?days=${days}`}
          >
            <V4SplitBar
              segments={[
                { label: "Brand", value: brandClicks, color: "#141413" },
                { label: "Non-brand", value: nonBrandClicks, color: "#3B6FD8" },
              ]}
            />
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="Coming up"
            source="combined"
            rightSlot={
              <span className="px-2 py-0.5 rounded-full bg-[#F5F3EE] border border-[#E7E3DA] font-mono-label text-[10px] text-[#5C5B55]">
                Vyuh-only
              </span>
            }
            footerText="Recent annotations & seasonal refresh window"
            href={`/sites/${siteId}/detail/coming-up?days=${days}`}
          >
            {overview.annotations.length > 0 ? (
              <div className="space-y-2 text-[12px]">
                {overview.annotations.slice(0, 3).map((an) => (
                  <div key={an.id} className="flex items-center justify-between gap-2">
                    <span className="text-[#141413] truncate">◆ {an.title}</span>
                    <span className="font-mono-label text-[11px] text-[#6B6A64] shrink-0">
                      {an.date}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[12px] text-[#6B6A64]">
                Refresh high-impression seasonal pages 2 weeks before peak demand. Add release notes in Settings.
              </div>
            )}
          </V4Card>
        </div>
      </div>

      {/* ROW 7.5: Unified 4-Source Cross-Intelligence */}
      <CrossSourceIntelligenceSection data={unified} />

      {/* ROW 8 (12): Bottom Health Strip */}
      <Link
        href="/data-checks"
        className="bg-white border border-[#E7E3DA] hover:border-[#CFC9BC] rounded-2xl px-4 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] font-mono-label text-[#5C5B55] transition-colors"
      >
        <strong className="text-[#141413]">HEALTH {healthScore}</strong>
        <span>● GSC {connections.gscConnected ? "Connected" : "Connect"}</span>
        <span>● Tracking ratio {trackingRatio}×</span>
        <span>● 5xx {connections.cfConnected ? `${botErrors} URLs` : "no data"}</span>
        <span>
          ● AI bot access{" "}
          {connections.cfConnected ? `${formatCompact(aiBotReads)} hits` : "no data"}
        </span>
        <span className="ml-auto text-[#3B6FD8]">Data checks →</span>
      </Link>
    </div>
  );
}
