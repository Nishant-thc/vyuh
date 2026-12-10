import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getKeywordIntelligence, getSiteOverview } from "@/lib/semantic/queries";
import { SiteSubNav } from "@/components/SiteSubNav";
import { KeywordFilterTable } from "@/components/KeywordFilterTable";
import { formatPosition } from "@/lib/utils";

export default async function SiteKeywordsPage({
  params,
}: {
  params: Promise<{ siteId: string }>;
}) {
  const { siteId } = await params;
  const user = await getCurrentUser();

  let overview;
  let keywords;
  try {
    [overview, keywords] = await Promise.all([
      getSiteOverview(user, siteId, { days: 28 }),
      getKeywordIntelligence(user, siteId, { days: 28, limit: 50 }),
    ]);
  } catch {
    notFound();
  }

  const top3 = keywords.rows.filter((k) => k.weightedPosition <= 3.5).length;
  const p4to10 = keywords.rows.filter(
    (k) => k.weightedPosition > 3.5 && k.weightedPosition <= 10.5
  ).length;
  const p11to20 = keywords.rows.filter(
    (k) => k.weightedPosition > 10.5 && k.weightedPosition <= 20.5
  ).length;
  const p21 = keywords.rows.filter((k) => k.weightedPosition > 20.5).length;
  const total = Math.max(1, keywords.rows.length);

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={overview.site.clientName}
        hostname={overview.site.hostname}
        gscProperty={overview.site.gscProperty}
        openAlertsCount={overview.openAlerts.length}
        activeTab="keywords"
      />

      {/* Position Summary Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        <div className="lg:col-span-4 grid grid-cols-3 gap-3">
          <div>
            <div className="text-2xl font-semibold tabular-nums text-slate-900">
              {keywords.totalCount}
            </div>
            <div className="text-xs text-slate-500">Tracked queries</div>
          </div>
          <div>
            <div className="text-2xl font-semibold tabular-nums text-teal-700">
              {formatPosition(overview.current.weightedPosition)}
            </div>
            <div className="text-xs text-slate-500">GSC wtd. pos</div>
          </div>
          <div>
            <div className="text-2xl font-semibold tabular-nums text-emerald-700">
              {top3}
            </div>
            <div className="text-xs text-slate-500">In top 3</div>
          </div>
        </div>

        <div className="lg:col-span-8 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-medium text-slate-700">
              GSC Average Position Distribution (not live SERP rank)
            </span>
            <span>{keywords.dateRange}</span>
          </div>
          <div className="h-4 w-full rounded-lg overflow-hidden flex bg-slate-100">
            <div
              className="bg-emerald-500"
              style={{ width: `${(top3 / total) * 100}%` }}
              title={`Top 3: ${top3}`}
            />
            <div
              className="bg-teal-500"
              style={{ width: `${(p4to10 / total) * 100}%` }}
              title={`4-10: ${p4to10}`}
            />
            <div
              className="bg-amber-400"
              style={{ width: `${(p11to20 / total) * 100}%` }}
              title={`11-20: ${p11to20}`}
            />
            <div
              className="bg-slate-400"
              style={{ width: `${(p21 / total) * 100}%` }}
              title={`21+: ${p21}`}
            />
          </div>
          <div className="flex flex-wrap gap-4 text-[11px] text-slate-600">
            <span>
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 mr-1" />
              Top 3: <strong>{top3}</strong>
            </span>
            <span>
              <span className="inline-block h-2 w-2 rounded-full bg-teal-500 mr-1" />
              Pos 4–10: <strong>{p4to10}</strong>
            </span>
            <span>
              <span className="inline-block h-2 w-2 rounded-full bg-amber-400 mr-1" />
              Pos 11–20: <strong>{p11to20}</strong>
            </span>
            <span>
              <span className="inline-block h-2 w-2 rounded-full bg-slate-400 mr-1" />
              Pos 21+: <strong>{p21}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Composable 5-Condition Filtered Keywords Table */}
      <KeywordFilterTable rows={keywords.rows} />
    </div>
  );
}
