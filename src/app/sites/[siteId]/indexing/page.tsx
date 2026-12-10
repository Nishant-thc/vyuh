import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteOverview, getTechnicalSeoSummary } from "@/lib/semantic/queries";
import { SiteSubNav } from "@/components/SiteSubNav";
import { formatRelativeTime } from "@/lib/utils";
import { AlertTriangle, CheckCircle2, FileWarning } from "lucide-react";

export default async function SiteIndexingPage({
  params,
}: {
  params: Promise<{ siteId: string }>;
}) {
  const { siteId } = await params;
  const user = await getCurrentUser();

  let overview;
  let technical;
  try {
    [overview, technical] = await Promise.all([
      getSiteOverview(user, siteId, { days: 28 }),
      getTechnicalSeoSummary(user, siteId),
    ]);
  } catch {
    notFound();
  }

  const total = Math.max(1, technical.summary.totalChecked);
  const indexedPct = Math.round((technical.summary.indexed / total) * 100);

  const reasonCounts = new Map<string, number>();
  for (const i of technical.inspections) {
    reasonCounts.set(i.coverageState, (reasonCounts.get(i.coverageState) ?? 0) + 1);
  }

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={overview.site.clientName}
        hostname={overview.site.hostname}
        gscProperty={overview.site.gscProperty}
        openAlertsCount={overview.openAlerts.length}
        activeTab="indexing"
      />

      {/* Coverage Header Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <div className="text-xs text-slate-500">Indexed Coverage</div>
            <div className="text-2xl font-semibold text-slate-900 tabular-nums mt-0.5">
              {indexedPct}%
            </div>
            <div className="text-xs text-slate-500">
              {technical.summary.indexed} of {technical.summary.totalChecked} inspected
              URLs
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Not Indexed / Neutral</div>
            <div className="text-2xl font-semibold text-rose-700 tabular-nums mt-0.5">
              {technical.summary.notIndexed}
            </div>
            <div className="text-xs text-slate-500">Requires technical review</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Canonical Mismatches</div>
            <div className="text-2xl font-semibold text-amber-700 tabular-nums mt-0.5">
              {technical.summary.canonicalMismatches}
            </div>
            <div className="text-xs text-slate-500">
              Google chose different canonical
            </div>
          </div>
        </div>

        {/* Coverage Bar */}
        <div className="space-y-1.5">
          <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
            <div className="bg-emerald-500 h-full" style={{ width: `${indexedPct}%` }} />
            <div className="bg-rose-500 h-full flex-1" />
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {Array.from(reasonCounts.entries()).map(([reason, count]) => (
              <span
                key={reason}
                className="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700"
              >
                {reason}: <strong>{count}</strong>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* URL Inspection Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Inspected URLs ({technical.inspections.length})
          </h2>
          <span className="text-xs text-slate-500">
            GSC URL Inspection API · Quota-throttled queue
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                <th className="py-2.5 px-4">URL</th>
                <th className="py-2.5 px-3">Verdict</th>
                <th className="py-2.5 px-3">Coverage State</th>
                <th className="py-2.5 px-3">Canonical Status</th>
                <th className="py-2.5 px-4 text-right">Last Checked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {technical.inspections.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    No URL inspections queued for this property yet.
                  </td>
                </tr>
              ) : (
                technical.inspections.map((u) => {
                  const mismatch =
                    u.declaredCanonical &&
                    u.googleCanonical &&
                    u.declaredCanonical !== u.googleCanonical;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-slate-800">
                        {u.url.replace(/^https?:\/\/[^/]+/, "") || "/"}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            u.verdict === "PASS"
                              ? "bg-emerald-100 text-emerald-800"
                              : u.verdict === "FAIL"
                                ? "bg-rose-100 text-rose-800"
                                : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {u.verdict === "PASS" ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : u.verdict === "FAIL" ? (
                            <FileWarning className="h-3 w-3" />
                          ) : (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          {u.verdict}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-700">{u.coverageState}</td>
                      <td className="py-3 px-3">
                        {mismatch ? (
                          <span className="text-rose-700 font-medium">
                            Mismatch →{" "}
                            {u.googleCanonical?.replace(/^https?:\/\/[^/]+/, "")}
                          </span>
                        ) : (
                          <span className="text-emerald-700">Aligned</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-400">
                        {formatRelativeTime(u.lastCheckedAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
