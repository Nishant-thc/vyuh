import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import {
  getAlertsAndChanges,
  getContentDecayReport,
  getSiteOverview,
  getTechnicalSeoSummary,
} from "@/lib/semantic/queries";
import { updateAlertStatusAction } from "@/app/actions";
import { SiteSubNav } from "@/components/SiteSubNav";
import { InvestigateWithAiButton } from "@/components/InvestigateWithAiButton";
import { getMultiHorizonAnomalyRadar } from "@/lib/semantic/multi-horizon-radar";
import { formatDeltaPercent, formatNumber, formatRelativeTime } from "@/lib/utils";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  Sparkles,
} from "lucide-react";

export default async function SiteAlertsPage({
  params,
}: {
  params: Promise<{ siteId: string }>;
}) {
  const { siteId } = await params;
  const user = await getCurrentUser();

  let overview;
  let alertsData;
  let decay;
  let technical;

  try {
    // Internally run multi-horizon 7d/28d/90d detection so any new early-warning alerts
    // are persisted directly into the native Alerts feed (no separate Radar UI section).
    await getMultiHorizonAnomalyRadar(user, siteId).catch(() => null);
    [overview, alertsData, decay, technical] = await Promise.all([
      getSiteOverview(user, siteId, { days: 28 }),
      getAlertsAndChanges(user, { siteId, limit: 30 }),
      getContentDecayReport(user, siteId, { limit: 4 }),
      getTechnicalSeoSummary(user, siteId),
    ]);
  } catch {
    notFound();
  }

  const canManage = user.permissions.has("manage_alerts");
  const openCount = alertsData.alerts.filter((a) => a.status === "OPEN").length;
  const resolvedCount = alertsData.alerts.filter((a) => a.status === "RESOLVED").length;
  const dismissedCount = alertsData.alerts.filter((a) => a.status === "DISMISSED").length;

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={overview.site.clientName}
        hostname={overview.site.hostname}
        gscProperty={overview.site.gscProperty}
        openAlertsCount={openCount}
        activeTab="alerts"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            SEO Alerts — {overview.site.clientName}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Actionable alerts with live evidence panels (triggered on finalised GSC data
            only).
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-semibold">
            Open {openCount}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-600">
            Resolved {resolvedCount}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-600">
            Dismissed {dismissedCount}
          </span>
        </div>
      </div>

      {/* Rich Visual Alert Cards */}
      <div className="space-y-4">
        {alertsData.alerts.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            No alerts triggered for this site.
          </div>
        ) : (
          alertsData.alerts.map((a) => {
            const deltaPct =
              a.baselineValue > 0
                ? ((a.currentValue - a.baselineValue) / a.baselineValue) * 100
                : 0;
            const isIndexing = a.type === "INDEXING_DROP";
            const isDrop = a.type === "CLICKS_DROP" || a.type === "CONTENT_DECAY";

            return (
              <div
                key={a.id}
                className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden grid grid-cols-1 lg:grid-cols-12"
              >
                {/* Left Narrative + Actions */}
                <div className="lg:col-span-6 p-5 flex flex-col justify-between gap-4 border-b lg:border-b-0 lg:border-r border-slate-100">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-medium text-slate-500">
                          {a.type.replace("_", " ")}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            a.category === "GOOD_NEWS"
                              ? "bg-emerald-100 text-emerald-800"
                              : a.category === "WATCH"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {a.category === "GOOD_NEWS" ? (
                            <Sparkles className="h-3 w-3" />
                          ) : a.category === "WATCH" ? (
                            <Eye className="h-3 w-3" />
                          ) : (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          {a.category === "GOOD_NEWS"
                            ? "Good news"
                            : a.category === "WATCH"
                              ? "Watch"
                              : "Needs a look"}
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          {a.status}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {formatRelativeTime(a.detectedAt)}
                      </span>
                    </div>

                    <h2 className="text-base font-semibold text-slate-900">{a.title}</h2>
                    <p className="text-xs text-slate-600 leading-relaxed">{a.summary}</p>

                    <div className="flex items-center gap-6 pt-2 text-xs tabular-nums">
                      <div>
                        <div className="text-slate-400">Baseline ({a.metricKey})</div>
                        <div className="font-semibold text-slate-800 text-sm">
                          {formatNumber(a.baselineValue)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Current</div>
                        <div className="font-semibold text-slate-900 text-sm">
                          {formatNumber(a.currentValue)}{" "}
                          <span
                            className={`text-xs ${
                              deltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                            }`}
                          >
                            ({formatDeltaPercent(deltaPct)})
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                    <div className="flex items-center gap-2">
                      <Link
                        href={
                          isIndexing
                            ? `/sites/${siteId}/indexing`
                            : `/sites/${siteId}/insights`
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 text-slate-800 hover:bg-slate-200"
                      >
                        {isIndexing ? "Open Indexing" : "Open Insights"}{" "}
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                      <InvestigateWithAiButton
                        siteId={siteId}
                        alertId={a.id}
                        moduleContext="alerts"
                        label="Investigate with AI"
                        question={`Investigate this Radar alert: "${a.title}". Test hypotheses, check platform health, and explain the root cause.`}
                      />
                      {canManage && a.status === "OPEN" && (
                        <>
                          <form
                            action={async () => {
                              "use server";
                              await updateAlertStatusAction(a.id, "RESOLVED");
                            }}
                          >
                            <button
                              type="submit"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-teal-700 hover:bg-teal-50 cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Resolve
                            </button>
                          </form>
                          <form
                            action={async () => {
                              "use server";
                              await updateAlertStatusAction(a.id, "DISMISSED");
                            }}
                          >
                            <button
                              type="submit"
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:bg-slate-100 cursor-pointer"
                            >
                              Dismiss
                            </button>
                          </form>
                        </>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-400">
                      Finalised GSC data
                    </span>
                  </div>
                </div>

                {/* Right Visual Evidence Panel */}
                <div className="lg:col-span-6 p-5 bg-slate-50/70 space-y-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Supporting Evidence
                  </div>

                  {isIndexing ? (
                    <div className="space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600">
                          Inspected URLs indexed:{" "}
                          <strong>
                            {technical.summary.indexed}/{technical.summary.totalChecked}
                          </strong>
                        </span>
                        <span className="text-rose-700 font-semibold">
                          {technical.summary.canonicalMismatches} canonical mismatch(es)
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {technical.inspections
                          .filter((u) => u.verdict !== "PASS")
                          .map((u) => (
                            <div
                              key={u.id}
                              className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2"
                            >
                              <span className="font-mono text-[11px] text-slate-800 truncate">
                                {u.url.replace(/^https?:\/\/[^/]+/, "") || "/"}
                              </span>
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-rose-50 text-rose-700 shrink-0">
                                {u.coverageState}
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  ) : isDrop && decay.candidates.length > 0 ? (
                    <div className="space-y-2 text-xs">
                      <div className="text-slate-600">
                        Top affected URLs driving the decline:
                      </div>
                      {decay.candidates.slice(0, 3).map((p) => (
                        <div
                          key={p.pageUrl}
                          className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2"
                        >
                          <div className="truncate">
                            <div className="font-medium text-slate-800 truncate">
                              {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {p.pageType} · {formatNumber(p.recentPeriodClicks)} recent
                              clicks
                            </div>
                          </div>
                          <span className="tabular-nums font-semibold text-rose-700 shrink-0">
                            -{formatNumber(p.lostClicks)} (-{p.decayPercent.toFixed(0)}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-600 space-y-1">
                      <div className="font-medium text-slate-800">
                        Metric shift verified on finalised daily snapshots
                      </div>
                      <div>
                        Compare period-over-period drivers in the{" "}
                        <Link
                          href={`/sites/${siteId}/insights`}
                          className="text-teal-700 font-medium hover:underline"
                        >
                          12 Insights dashboard
                        </Link>{" "}
                        or investigate directly via Claude + O+ Remote MCP.
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
