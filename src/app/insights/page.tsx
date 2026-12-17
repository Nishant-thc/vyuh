import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getAgencyIntelligence } from "@/lib/semantic/agency-intelligence";
import { getAlertsAndChanges } from "@/lib/semantic/queries";
import { formatCompact } from "@/components/v4/format";
import { DeltaChip, V4Card, V4KpiTile, V4TakeawaysCard } from "@/components/v4/primitives";
import { V4RankedBars } from "@/components/v4/charts";

export const dynamic = "force-dynamic";

export default async function AgencyInsightsPage() {
  const user = await getCurrentUser();
  const [agency, alertsData] = await Promise.all([
    getAgencyIntelligence(user, 28),
    getAlertsAndChanges(user, { limit: 20 }),
  ]);

  const growingClientsCount = agency.accountHealthSummary.filter(
    (a) => a.clicksDeltaPct >= 1
  ).length;
  const decliningClientsCount = agency.accountHealthSummary.filter(
    (a) => a.clicksDeltaPct <= -1
  ).length;
  const openAlertsCount = alertsData.alerts.filter((a) => a.status === "OPEN").length;

  const takeaways: Array<{ type: "good" | "problem" | "decline"; text: string }> = [];
  if (growingClientsCount > 0) {
    takeaways.push({
      type: "good",
      text: `${growingClientsCount} client site(s) grew clicks this period.`,
    });
  }
  if (decliningClientsCount > 0) {
    takeaways.push({
      type: "decline",
      text: `${decliningClientsCount} client site(s) declined and need review.`,
    });
  }
  if (agency.totalActiveOpportunities > 0) {
    takeaways.push({
      type: "good",
      text: `${agency.totalActiveOpportunities} verified opportunities prioritized across your portfolio.`,
    });
  }
  if (takeaways.length === 0) {
    takeaways.push({
      type: "good",
      text: "Sync client sites to populate cross-portfolio insights.",
    });
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
          AGENCY · {agency.authorizedSiteCount} SITES
        </div>
        <h1 className="font-serif-display text-[34px] leading-tight text-[#141413]">
          Insights &amp; Google changes
        </h1>
        <p className="text-[14px] text-[#5C5B55] mt-0.5">
          Portfolio-wide patterns, recurring opportunities, and correlated client movements.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <V4KpiTile label="Authorized sites" value={String(agency.authorizedSiteCount)} source="combined" />
        <V4KpiTile label="Active opportunities" value={String(agency.totalActiveOpportunities)} source="gsc" />
        <V4KpiTile label="Growing clients" value={String(growingClientsCount)} source="gsc" />
        <V4KpiTile label="Declining clients" value={String(decliningClientsCount)} source="cloudflare" />
      </div>

      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-5">
          <V4TakeawaysCard
            title="Takeaways this month"
            items={takeaways}
            footerText="Cross-client synthesis · Last 28 days"
          />
        </div>

        <div className="col-span-12 lg:col-span-7">
          <V4Card title="Recurring patterns across clients" source="combined">
            {agency.crossClientPatterns.length > 0 ? (
              <V4RankedBars
                barColor="#3B6FD8"
                rows={agency.crossClientPatterns.slice(0, 6).map((p) => ({
                  label: p.title,
                  value: p.affectedSiteCount,
                  displayValue: `${p.affectedSiteCount} site(s)`,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                No cross-client patterns flagged yet.
              </div>
            )}
          </V4Card>
        </div>
      </div>

      {/* Top Opportunities Table */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E7E3DA] flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[#141413]">
            Top portfolio opportunities
          </h2>
          <span className="font-mono-label text-[11px] text-[#6B6A64]">
            {agency.topOpportunities.length} shown
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[11px] uppercase text-[#6B6A64]">
              <tr>
                <th className="py-2.5 px-4 text-left">Client</th>
                <th className="py-2.5 px-4 text-left">Opportunity</th>
                <th className="py-2.5 px-4 text-left">Lane</th>
                <th className="py-2.5 px-4 text-right">Score</th>
                <th className="py-2.5 px-4 text-right">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EDE4]">
              {agency.topOpportunities.map((o) => (
                <tr key={o.id} className="hover:bg-[#FAF9F5]">
                  <td className="py-2.5 px-4 font-medium text-[#141413]">{o.clientName}</td>
                  <td className="py-2.5 px-4 text-[#141413]">{o.title}</td>
                  <td className="py-2.5 px-4 font-mono-label text-[11px] text-[#5C5B55]">{o.bucket}</td>
                  <td className="py-2.5 px-4 text-right font-mono-label font-semibold tabular-nums">
                    {Math.round(o.priorityScore)}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <Link
                      href={`/sites/${o.siteId}/insights/opportunity/${o.id}`}
                      className="font-mono-label text-[11px] text-[#3B6FD8] hover:underline"
                    >
                      View →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Client Movement Summary */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E7E3DA] flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[#141413]">
            Client movement &amp; crawler health
          </h2>
          <span className="font-mono-label text-[11px] text-[#6B6A64]">
            {openAlertsCount} open {openAlertsCount === 1 ? "alert" : "alerts"}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[11px] uppercase text-[#6B6A64]">
              <tr>
                <th className="py-2.5 px-4 text-left">Client</th>
                <th className="py-2.5 px-4 text-right">Clicks</th>
                <th className="py-2.5 px-4 text-right">Change</th>
                <th className="py-2.5 px-4 text-right">Prompt gaps</th>
                <th className="py-2.5 px-4 text-right">Crawler errors</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EDE4]">
              {agency.accountHealthSummary.map((a) => (
                <tr key={a.siteId} className="hover:bg-[#FAF9F5]">
                  <td className="py-2.5 px-4 font-medium text-[#141413]">
                    <Link href={`/sites/${a.siteId}`} className="hover:underline">
                      {a.clientName}
                    </Link>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-label tabular-nums">
                    {formatCompact(a.clicks)}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <DeltaChip deltaPct={a.clicksDeltaPct} />
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums text-[#5C5B55]">
                    {a.contentGapPrompts}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums text-[#5C5B55]">
                    {a.crawlerErrors}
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
