import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getPortfolioSummary } from "@/lib/semantic/queries";
import {
  fetchGoogleSearchIncidents,
  searchGoogleNewsForEvent,
} from "@/lib/ai/web-rca";
import { DeltaChip, V4Card } from "@/components/v4/primitives";
import { formatCompact, formatGscPropertyInfo } from "@/components/v4/format";
import { V4RankedBars } from "@/components/v4/charts";

export const dynamic = "force-dynamic";

export default async function ClientsDirectoryPage() {
  const user = await getCurrentUser();
  const [portfolio, clientsMeta, incidents, seoNews] = await Promise.all([
    getPortfolioSummary(user, { days: 28, includeProvisional: true }),
    prisma.client.findMany({
      where: { id: { in: user.authorizedClientIds } },
      select: { id: true, industry: true },
    }),
    fetchGoogleSearchIncidents(90).catch(() => []),
    searchGoogleNewsForEvent("Google Search SEO AI Overviews update", {
      limit: 4,
    }).catch(() => []),
  ]);

  const industryMap = new Map(
    clientsMeta.map((c) => [c.id, c.industry?.trim() || "General / Agency"])
  );

  // Aggregate by industry: client count, current clicks, previous clicks
  const industryAgg = new Map<
    string,
    { clients: Set<string>; clicks: number; prevClicks: number }
  >();
  for (const s of portfolio.sites) {
    const ind = industryMap.get(s.clientId) ?? "General / Agency";
    const cur = industryAgg.get(ind) ?? {
      clients: new Set<string>(),
      clicks: 0,
      prevClicks: 0,
    };
    cur.clients.add(s.clientId);
    cur.clicks += s.current.clicks;
    cur.prevClicks += s.previous.clicks;
    industryAgg.set(ind, cur);
  }

  const industries = Array.from(industryAgg.entries())
    .map(([industry, v]) => ({
      industry,
      clientCount: v.clients.size,
      clicks: v.clicks,
      deltaPct:
        v.prevClicks > 0 ? ((v.clicks - v.prevClicks) / v.prevClicks) * 100 : null,
    }))
    .sort((a, b) => b.clicks - a.clicks);

  const growingIndustries = [...industries]
    .filter((i) => i.deltaPct !== null)
    .sort((a, b) => (b.deltaPct ?? -999) - (a.deltaPct ?? -999));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
            AGENCY · {portfolio.totals.clientCount} CLIENTS · {industries.length} INDUSTRIES
          </div>
          <h1 className="font-serif-display text-[34px] leading-tight text-[#141413]">
            Clients
          </h1>
        </div>
        <Link
          href="/connect"
          className="px-4 py-2 rounded-full bg-[#141413] text-white text-[13px] font-medium hover:bg-[#2C2B28]"
        >
          + Connect client
        </Link>
      </div>

      {/* Agency Intelligence Strip: Industries + Growing Industries + SEO/AEO News */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 md:col-span-4">
          <V4Card
            title="Clients by industry"
            source="combined"
            footerText={`${portfolio.totals.clientCount} active clients`}
          >
            <V4RankedBars
              barColor="#3B6FD8"
              rows={industries.map((i) => ({
                label: `${i.industry} (${i.clientCount})`,
                value: i.clicks || i.clientCount,
                displayValue: `${formatCompact(i.clicks)} clicks`,
                deltaPct: i.deltaPct,
              }))}
            />
          </V4Card>
        </div>

        <div className="col-span-12 md:col-span-4">
          <V4Card
            title="Which industry is growing"
            source="gsc"
            footerText="28-day search click growth by industry"
          >
            {growingIndustries.length > 0 ? (
              <div className="space-y-2.5">
                {growingIndustries.slice(0, 5).map((ind) => (
                  <div
                    key={ind.industry}
                    className="flex items-center justify-between gap-2 text-[13px] py-1 border-b border-[#F1EDE4] last:border-none"
                  >
                    <span className="font-medium text-[#141413] truncate">
                      {ind.industry}
                    </span>
                    <DeltaChip deltaPct={ind.deltaPct} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                Add industry tags in Client Settings and sync 28d history to rank industry growth.
              </div>
            )}
          </V4Card>
        </div>

        <div className="col-span-12 md:col-span-4">
          <div className="bg-[#141413] text-[#F5F3EE] rounded-[22px] p-[18px] flex flex-col justify-between h-full">
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#A8A69E]">
                  SEO &amp; AEO news
                </span>
                <span className="h-1.5 w-1.5 rounded-full bg-[#D97757]" />
              </div>

              <div className="space-y-2.5">
                {incidents.slice(0, 2).map((inc) => (
                  <a
                    key={inc.id}
                    href={inc.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-[12px] hover:underline text-[#F5F3EE]"
                  >
                    <span className="font-mono-label text-[10px] text-[#E8A33A] mr-1.5">
                      GOOGLE {inc.begin.slice(0, 10)}
                    </span>
                    {inc.title}
                  </a>
                ))}
                {seoNews.slice(0, 3).map((n, idx) => (
                  <a
                    key={idx}
                    href={n.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-start justify-between gap-2 text-[12px] text-[#D4D1C7] hover:text-white"
                  >
                    <span className="line-clamp-2">{n.title}</span>
                    <ExternalLink className="h-3 w-3 shrink-0 mt-0.5 text-[#A8A69E]" />
                  </a>
                ))}
                {incidents.length === 0 && seoNews.length === 0 && (
                  <div className="text-[12px] text-[#A8A69E]">
                    No recent Google Search Status incidents or news alerts.
                  </div>
                )}
              </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-[#2C2B28] font-mono-label text-[10px] text-[#A8A69E]">
              Live Google Search Status &amp; News RSS
            </div>
          </div>
        </div>
      </div>

      {/* All Client Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {portfolio.sites.map((s) => {
          const healthColor =
            s.highestAlertSeverity === "CRITICAL"
              ? "bg-[#D9442B]"
              : s.openAlertsCount > 0
                ? "bg-[#C98A12]"
                : "bg-[#2E9E66]";
          const ind = industryMap.get(s.clientId) ?? "General";

          return (
            <Link
              key={s.siteId}
              href={`/sites/${s.siteId}`}
              className="bg-white border border-[#E7E3DA] hover:border-[#CFC9BC] rounded-[22px] p-[18px] flex flex-col justify-between transition-colors group"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${healthColor}`} />
                    <h2 className="text-[15px] font-semibold text-[#141413] truncate group-hover:underline decoration-[#D97757]/60 underline-offset-4">
                      {s.clientName}
                    </h2>
                  </div>
                  <DeltaChip deltaPct={s.clicksDeltaPct} />
                </div>
                <div className="font-mono-label text-[11px] text-[#6B6A64] truncate">
                  {ind} · {s.hostname}
                </div>
                {s.gscProperty && (() => {
                  const propInfo = formatGscPropertyInfo(s.gscProperty);
                  return (
                    <div className="mt-1.5 flex items-center gap-1.5 min-w-0">
                      <span
                        className={`px-2 py-0.5 rounded-full font-mono-label text-[10px] shrink-0 border ${
                          propInfo.isDomain
                            ? "bg-[#EDF2FC] text-[#3B6FD8] border-[#C7D7F5]"
                            : "bg-[#FAF9F5] text-[#5C5B55] border-[#E7E3DA]"
                        }`}
                      >
                        {propInfo.kind}
                      </span>
                      <span className="font-mono-label text-[11px] text-[#5C5B55] truncate">
                        {propInfo.label}
                      </span>
                    </div>
                  );
                })()}

                <div className="mt-4 flex items-baseline justify-between">
                  <div>
                    <div className="font-doto text-[28px] font-black leading-none text-[#141413]">
                      {formatCompact(s.current.clicks)}
                    </div>
                    <div className="mt-1 text-[11px] text-[#5C5B55]">
                      Google clicks · {formatCompact(s.current.impressions)} impressions
                    </div>
                  </div>
                  <div className="text-right font-mono-label text-[11px] text-[#5C5B55]">
                    Pos {s.current.weightedPosition > 0 ? s.current.weightedPosition.toFixed(1) : "—"}
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-2.5 border-t border-[#F1EDE4] flex items-center justify-between text-[11px] font-mono-label text-[#6B6A64]">
                <span>
                  {s.openAlertsCount > 0 ? `${s.openAlertsCount} open alerts` : "All checks clear"}
                </span>
                <span className="text-[#141413]">Open →</span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
