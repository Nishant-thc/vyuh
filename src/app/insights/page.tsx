import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getPortfolioSummary } from "@/lib/semantic/queries";
import { getSiteAll12Insights } from "@/lib/semantic/insights";
import { getMultiHorizonAnomalyRadar } from "@/lib/semantic/multi-horizon-radar";
import { Insights12Grid } from "@/components/Insights12Grid";
import { MultiHorizonAnomalyRadar } from "@/components/insights/MultiHorizonAnomalyRadar";

export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<{ siteId?: string }>;
}) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  const portfolio = await getPortfolioSummary(user, { days: 28 });

  const selectedSite =
    portfolio.sites.find((s) => s.siteId === sp.siteId) ?? portfolio.sites[0];

  if (!selectedSite) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
        No authorized sites available for insights.
      </div>
    );
  }

  const [insights, radar] = await Promise.all([
    getSiteAll12Insights(user, selectedSite.siteId),
    getMultiHorizonAnomalyRadar(user, selectedSite.siteId),
  ]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            SEO Insights &amp; Multi-Timeframe Radar
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Proactively monitors 7d, 28d, and 90d horizons across GSC, GA4 &amp; Bing to
            catch drops early, explain why they happened, and highlight quick wins.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {portfolio.sites.map((s) => (
            <Link
              key={s.siteId}
              href={`/insights?siteId=${s.siteId}`}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                s.siteId === selectedSite.siteId
                  ? "bg-teal-600 text-white border-teal-600"
                  : "bg-white text-slate-700 border-slate-200 hover:border-teal-400"
              }`}
            >
              {s.clientName}
            </Link>
          ))}
        </div>
      </div>

      <MultiHorizonAnomalyRadar data={radar} />

      <Insights12Grid data={insights} />
    </div>
  );
}
