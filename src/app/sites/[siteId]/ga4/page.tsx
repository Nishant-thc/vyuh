import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import {
  V4Card,
  V4KpiTile,
  V4UnavailableCard,
} from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";
import { V4Donut,
  V4RankedBars,
  V4Scatter,
} from "@/components/v4/charts";

export const dynamic = "force-dynamic";

export default async function ClientAnalyticsPage({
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
  const { topBar, connections, fourTool, aiAssistants, overview } = data;

  if (!connections.ga4Connected) {
    return (
      <div className="space-y-4">
        <ClientTopBar {...topBar} />
        <V4UnavailableCard title="Google Analytics 4" source="ga4" />
      </div>
    );
  }

  const ga4 = fourTool.ga4;
  const keyEventLabel = /nayara/i.test(data.site.client.name)
    ? "Dealer enquiries"
    : "Conversions";
  const isIndianClient = /\.in\b|nayara|mgmotor/i.test(
    `${data.site.hostname} ${data.site.client.name}`
  );
  const currencySymbol = isIndianClient ? "₹" : "$";
  const revPerClick =
    overview.current.clicks > 0 ? ga4.metrics.revenue / overview.current.clicks : 0;
  const engagedRate = (ga4.metrics.engagementRate * 100).toFixed(1);
  const signupRate =
    ga4.metrics.totalSessions > 0
      ? ((ga4.metrics.keyEvents / ga4.metrics.totalSessions) * 100).toFixed(2)
      : "—";

  const channelColors: Record<string, string> = {
    "Organic Search": "#3B6FD8",
    Direct: "#141413",
    "Paid Search": "#E07B2C",
    "Organic Social": "#128C84",
    Referral: "#C98A12",
    "AI Assistants": "#7357E8",
  };

  const convertsWell = [...ga4.topLandingPages]
    .filter((p) => p.sessions >= 10 && p.sessions < 1000 && p.pagePath !== "/" && p.keyEvents > 0)
    .sort((a, b) => b.keyEvents / b.sessions - a.keyEvents / a.sessions)
    .slice(0, 5);

  const lotsVisitorsFewSignups = [...ga4.topLandingPages]
    .filter((p) => p.sessions >= 20 && p.keyEvents === 0)
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 5);

  const organicSessions =
    ga4.channels.find((c) => c.name === "Organic Search")?.sessions ?? ga4.metrics.organicSessions;
  const clickToSessionRatio =
    overview.current.clicks > 0 ? (organicSessions / overview.current.clicks).toFixed(2) : "—";

  return (
    <div className="space-y-4">
      <ClientTopBar {...topBar} />

      {/* 6 KPI Tiles */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <V4KpiTile
          label="Visitors"
          value={formatCompact(ga4.metrics.totalSessions)}
          deltaPct={ga4.deltas.sessionsPct}
          source="ga4"
          href={`/sites/${siteId}/detail/where-visitors-come-from?days=${days}`}
        />
        <V4KpiTile
          label="Engaged"
          value={`${engagedRate}%`}
          deltaPct={ga4.deltas.usersPct}
          source="ga4"
          subtitle={`${formatCompact(ga4.metrics.users)} users`}
          href={`/sites/${siteId}/detail/where-visitors-come-from?days=${days}`}
        />
        <V4KpiTile
          label={keyEventLabel}
          value={formatCompact(ga4.metrics.keyEvents)}
          deltaPct={ga4.deltas.keyEventsPct}
          source="ga4"
          href={`/sites/${siteId}/detail/where-visitors-come-from?days=${days}`}
        />
        <V4KpiTile
          label="Conversion rate"
          value={`${signupRate}%`}
          source="ga4"
          href={`/sites/${siteId}/detail/where-visitors-come-from?days=${days}`}
        />
        <V4KpiTile
          label="Revenue"
          value={ga4.metrics.revenue > 0 ? `${currencySymbol}${formatCompact(ga4.metrics.revenue)}` : "—"}
          deltaPct={ga4.deltas.revenuePct}
          source="ga4"
          href={`/sites/${siteId}/detail/where-visitors-come-from?days=${days}`}
        />
        <V4KpiTile
          label="AI visitors"
          value={formatCompact(aiAssistants.reduce((s, a) => s + a.sessions, 0))}
          source="ai"
          href={`/sites/${siteId}/detail/ai-assistants?days=${days}`}
        />
      </div>

      {/* Traffic sources donut + Landing pages 4-quadrant scatter */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-5">
          <V4Card
            title="Traffic sources"
            source="ga4"
            href={`/sites/${siteId}/detail/where-visitors-come-from?days=${days}`}
            footerText={`${ga4.channels.length} channels`}
          >
            <V4Donut
              centerLabel="Visitors"
              segments={ga4.channels.slice(0, 6).map((c) => ({
                label: c.name,
                value: c.sessions,
                color: channelColors[c.name] ?? "#A8A69E",
              }))}
            />
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-7">
          <V4Card
            title="Landing pages: visitors vs sign-up rate"
            source="ga4"
            href={`/sites/${siteId}/detail/where-visitors-come-from?days=${days}`}
            footerText="Top 100 landing pages"
          >
            <V4Scatter
              xLabel="Visitors"
              yLabel="Sign-up rate %"
              source="ga4"
              points={ga4.topLandingPages.slice(0, 100).map((p) => {
                const rate = p.sessions > 0 ? Number(((p.keyEvents / p.sessions) * 100).toFixed(2)) : 0;
                return {
                  label: p.pagePath,
                  x: p.sessions,
                  y: rate,
                  flag: rate >= 2 ? "good" : p.sessions >= 30 && rate === 0 ? "bad" : undefined,
                };
              })}
            />
          </V4Card>
        </div>
      </div>

      {/* Converts well + Lots of visitors, few sign-ups + Tracking check */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 md:col-span-4">
          <V4Card
            title="Converts well, few visitors"
            source="ga4"
            href={`/sites/${siteId}/detail/where-visitors-come-from?days=${days}`}
            footerText="High conversion rate"
          >
            {convertsWell.length > 0 ? (
              <V4RankedBars
                barColor="#2E9E66"
                rows={convertsWell.map((p) => ({
                  label: p.pagePath,
                  value: Math.round((p.keyEvents / p.sessions) * 1000) / 10,
                  displayValue: `${((p.keyEvents / p.sessions) * 100).toFixed(1)}% (${p.sessions})`,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                Configure GA4 key events to surface high-converting pages.
              </div>
            )}
          </V4Card>
        </div>

        <div className="col-span-12 md:col-span-4">
          <V4Card
            title="Lots of visitors, few sign-ups"
            source="ga4"
            href={`/sites/${siteId}/detail/where-visitors-come-from?days=${days}`}
            footerText="Pages needing CRO review"
          >
            {lotsVisitorsFewSignups.length > 0 ? (
              <V4RankedBars
                barColor="#E07B2C"
                rows={lotsVisitorsFewSignups.map((p) => ({
                  label: p.pagePath,
                  value: p.sessions,
                  displayValue: `${p.sessions} visits · 0 sign-ups`,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                No zero-conversion high-traffic pages detected.
              </div>
            )}
          </V4Card>
        </div>

        <div className="col-span-12 md:col-span-4">
          <V4Card
            title="Tracking check"
            source="ga4"
            href={`/sites/${siteId}/detail/where-visitors-come-from?days=${days}`}
            footerText="Visitors per Google search click"
          >
            <div className="py-2 space-y-3">
              <div className="font-doto text-[36px] font-black leading-none text-[#141413]">
                {clickToSessionRatio}x
              </div>
              <p className="text-[12px] text-[#5C5B55]">
                Organic sessions ({formatCompact(organicSessions)}) vs Google clicks (
                {formatCompact(overview.current.clicks)}). Healthy tracking normally sits between
                0.7x and 1.3x.
              </p>
            </div>
          </V4Card>
        </div>
      </div>

      {/* Vyuh-only Analytics Row: Revenue per search click + Organic vs AI vs Paid + Tracking health */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-4">
          <V4Card
            title="Revenue per search click"
            source="combined"
            rightSlot={<span className="font-mono-label text-[10px] text-[#6B6A64]">Vyuh-only</span>}
            footerText="GA4 revenue ÷ GSC clicks"
          >
            <div className="py-2 space-y-2">
              <div className="font-doto text-[30px] font-black leading-none text-[#141413]">
                {ga4.metrics.revenue > 0 ? `${currencySymbol}${revPerClick.toFixed(2)}` : "—"}
              </div>
              <p className="text-[12px] text-[#5C5B55]">
                {ga4.metrics.revenue > 0
                  ? `${currencySymbol}${formatCompact(ga4.metrics.revenue)} total revenue across ${formatCompact(overview.current.clicks)} Google clicks.`
                  : "Enable GA4 ecommerce revenue to compute value per organic click."}
              </p>
            </div>
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-4">
          <V4Card
            title="Organic vs AI vs Paid behaviour"
            source="combined"
            rightSlot={<span className="font-mono-label text-[10px] text-[#6B6A64]">Vyuh-only</span>}
            footerText="Conversion rate by acquisition group"
          >
            <V4RankedBars
              barColor="#E07B2C"
              rows={[
                ...(ga4.channels.slice(0, 4).map((c) => ({
                  label: c.name,
                  value: c.sessions > 0 ? Math.round((c.keyEvents / c.sessions) * 1000) / 10 : 0,
                  displayValue: `${c.sessions > 0 ? ((c.keyEvents / c.sessions) * 100).toFixed(1) : "0.0"}% conv (${formatCompact(c.sessions)})`,
                }))),
              ]}
            />
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-4">
          <V4Card title="Tracking health" source="ga4" footerText="Automated GA4 checks">
            <ul className="space-y-2 text-[12px]">
              <li className="flex items-center justify-between">
                <span>Key events firing</span>
                <span className={ga4.metrics.keyEvents > 0 ? "text-[#17683F] font-semibold" : "text-[#A3301B] font-semibold"}>
                  {ga4.metrics.keyEvents > 0 ? "OK" : "0 events"}
                </span>
              </li>
              <li className="flex items-center justify-between">
                <span>Search-to-session ratio</span>
                <span className="font-mono-label text-[#141413]">{clickToSessionRatio}× (target 0.7–1.3×)</span>
              </li>
              <li className="flex items-center justify-between">
                <span>404 landing pages</span>
                <span className={ga4.notFoundPagesCount > 0 ? "text-[#92400E] font-semibold" : "text-[#17683F] font-semibold"}>
                  {ga4.notFoundPagesCount} active
                </span>
              </li>
            </ul>
          </V4Card>
        </div>
      </div>
    </div>
  );
}
