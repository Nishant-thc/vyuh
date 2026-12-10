import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  FileText,
  KeyRound,
  Sparkles,
  Zap,
} from "lucide-react";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteOverview } from "@/lib/semantic/queries";
import { getTrackedGroupDetail } from "@/lib/semantic/tracked-groups";
import { SiteSubNav } from "@/components/SiteSubNav";
import { CardExportButtons } from "@/components/CardExportButtons";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";

export default async function SiteTrackedGroupDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; groupId: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const { siteId, groupId } = await params;
  const sp = await searchParams;
  const days = [7, 28, 60, 90].includes(Number(sp.days)) ? Number(sp.days) : 28;
  const user = await getCurrentUser();

  let overview;
  let detail;
  try {
    [overview, detail] = await Promise.all([
      getSiteOverview(user, siteId, { days: 28 }),
      getTrackedGroupDetail(user, siteId, groupId, days),
    ]);
  } catch {
    notFound();
  }

  const maxDaily = Math.max(1, ...detail.dailySeries.map((d) => d.clicks));

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={overview.site.clientName}
        hostname={overview.site.hostname}
        gscProperty={overview.site.gscProperty}
        openAlertsCount={overview.openAlerts.length}
        activeTab="groups"
      />

      {/* Breadcrumb + Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Link
            href={`/sites/${siteId}/groups`}
            className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> All Tracked Silos
          </Link>
          <span>/</span>
          <span className="font-semibold text-slate-800">{detail.group.name}</span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
            {[7, 28, 60, 90].map((d) => (
              <Link
                key={d}
                href={`/sites/${siteId}/groups/${groupId}?days=${d}`}
                className={`px-2 py-1 rounded font-medium ${
                  d === days ? "bg-teal-600 text-white" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {d}d
              </Link>
            ))}
          </div>
          <CardExportButtons
            siteId={siteId}
            dataset="tracked_group"
            days={days}
            extraQuery={`groupId=${encodeURIComponent(groupId)}`}
          />
        </div>
      </div>

      {/* Silo Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                detail.group.groupType === "KEYWORD_GROUP"
                  ? "bg-teal-50 text-teal-800 border border-teal-200"
                  : "bg-indigo-50 text-indigo-800 border border-indigo-200"
              }`}
            >
              {detail.group.groupType === "KEYWORD_GROUP" ? (
                <KeyRound className="h-3 w-3" />
              ) : (
                <FileText className="h-3 w-3" />
              )}
              {detail.group.groupType === "KEYWORD_GROUP" ? "Keyword Silo" : "Page Silo"} ·{" "}
              {detail.group.matchMode} match
            </span>
            {detail.group.tags.map((t) => (
              <span
                key={t}
                className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium"
              >
                {t}
              </span>
            ))}
            <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
              Focus: {detail.group.targetCountry} · {detail.group.targetDevice} · KPI: {detail.group.primaryMetric}
            </span>
          </div>
          <h1 className="text-xl font-semibold text-slate-900 mt-1.5">
            {detail.group.name}
          </h1>
          {detail.group.description && (
            <p className="text-xs text-slate-500 mt-0.5">{detail.group.description}</p>
          )}
        </div>
        <div className="text-xs text-slate-500 text-right">
          <div>Window: {detail.dateRange}</div>
          <div>
            {detail.group.matchedCount} of {detail.group.configuredItems.length} configured targets matched
          </div>
        </div>
      </div>

      {/* 4 Silo KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Silo Clicks ({days}d)</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatNumber(detail.kpis.clicks)}
          </div>
          <div
            className={`text-xs font-semibold tabular-nums mt-0.5 ${
              detail.kpis.clicksPct >= 0 ? "text-emerald-700" : "text-rose-700"
            }`}
          >
            {formatDeltaPercent(detail.kpis.clicksPct)} vs prior {days}d ({formatNumber(detail.kpis.previousClicks)})
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Silo Impressions</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatNumber(detail.kpis.impressions)}
          </div>
          <div className="text-xs text-slate-500 tabular-nums mt-0.5">
            CTR: {formatPercent(detail.kpis.ctr, 2)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Weighted Avg Position</div>
          <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">
            {detail.kpis.weightedPosition > 0
              ? formatPosition(detail.kpis.weightedPosition)
              : "—"}
          </div>
          <div className="text-xs text-slate-500 tabular-nums mt-0.5">
            {detail.kpis.positionDelta !== 0
              ? `${detail.kpis.positionDelta < 0 ? "Improved" : "Slipped"} ${Math.abs(detail.kpis.positionDelta).toFixed(1)} spots`
              : "Steady position"}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Quick Wins Inside Silo</div>
          <div className="text-2xl font-semibold tabular-nums text-emerald-700 mt-1">
            {detail.kpis.quickWinsCount}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            Items ranking pos 4–20 with ≥50 impr
          </div>
        </div>
      </div>

      {/* Launch Impact + Early Alerts */}
      {(detail.launchImpact || detail.earlyAlerts.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {detail.launchImpact && (
            <div className="bg-teal-50/70 border border-teal-200 rounded-xl p-4 text-xs space-y-1.5">
              <div className="font-semibold text-teal-900 flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-teal-600" />
                Agency Effort Impact Since {detail.launchImpact.launchDate}
              </div>
              <div className="flex items-baseline gap-3 tabular-nums">
                <span className="text-xl font-semibold text-teal-800">
                  {formatDeltaPercent(detail.launchImpact.deltaPct)}
                </span>
                <span className="text-slate-600">
                  Pre-launch: {formatNumber(detail.launchImpact.preLaunchClicks)} clicks → Post-launch:{" "}
                  <strong className="text-slate-900">
                    {formatNumber(detail.launchImpact.postLaunchClicks)} clicks
                  </strong>
                </span>
              </div>
            </div>
          )}

          {detail.earlyAlerts.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <div className="font-semibold text-slate-800">Silo Early Alerts & Highlights</div>
              {detail.earlyAlerts.map((a, i) => (
                <div
                  key={i}
                  className={`px-3 py-2 rounded-lg flex items-start gap-2 ${
                    a.severity === "HIGH"
                      ? "bg-rose-50 text-rose-800 border border-rose-200"
                      : a.severity === "GOOD_NEWS"
                        ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                        : "bg-amber-50 text-amber-800 border border-amber-200"
                  }`}
                >
                  {a.severity === "GOOD_NEWS" ? (
                    <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-semibold">{a.title}</div>
                    <div className="text-[11px] opacity-90">{a.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Daily Silo Clicks Trend */}
      {detail.dailySeries.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800">
              Daily Clicks Strictly Inside &ldquo;{detail.group.name}&rdquo;
            </span>
            <span className="text-slate-500 tabular-nums">
              Peak day: {formatNumber(maxDaily)} clicks
            </span>
          </div>
          <div className="h-24 flex items-end gap-1 border-b border-slate-200 pt-2">
            {detail.dailySeries.map((d) => (
              <div
                key={d.date}
                title={`${d.date}: ${formatNumber(d.clicks)} clicks · ${formatNumber(d.impressions)} impr`}
                className="flex-1 h-full flex flex-col justify-end group"
              >
                <div
                  className="w-full rounded-t-xs bg-teal-600 group-hover:bg-teal-700 transition-colors"
                  style={{ height: `${Math.max(6, Math.round((d.clicks / maxDaily) * 100))}%` }}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[10px] text-slate-400 tabular-nums">
            <span>{detail.dailySeries[0]?.date}</span>
            <span>{detail.dailySeries[detail.dailySeries.length - 1]?.date}</span>
          </div>
        </div>
      )}

      {/* Quick Wins Strip */}
      {detail.quickWins.length > 0 && (
        <div className="bg-white border border-teal-200 rounded-xl p-4 shadow-2xs space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-900">
            <Zap className="h-4 w-4 text-teal-600" />
            Quick Wins in this Silo (Position 4–20 — Closest to Top 3)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
            {detail.quickWins.slice(0, 6).map((q) => (
              <div
                key={q.label}
                className="px-3 py-2 rounded-lg bg-teal-50/50 border border-teal-100 flex items-center justify-between gap-2"
              >
                <span className="truncate font-medium text-slate-900" title={q.label}>
                  {q.label.replace(/^https?:\/\/[^/]+/, "") || q.label}
                </span>
                <span className="tabular-nums text-[11px] font-semibold text-teal-800 shrink-0">
                  Pos {formatPosition(q.weightedPosition)} · {formatNumber(q.impressions)} impr
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Full Per-Item Silo Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800">
            Matched {detail.group.groupType === "KEYWORD_GROUP" ? "Keywords" : "Pages"} ({detail.rows.length})
          </span>
          <span className="text-slate-500">Sorted by clicks</span>
        </div>
        <div className="overflow-x-auto">
          {detail.rows.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              None of the configured items matched finalized GSC data in this window. Try switching match mode to &ldquo;Contains&rdquo; or widening the date range.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">
                    {detail.group.groupType === "KEYWORD_GROUP" ? "Keyword" : "Page URL"}
                  </th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Clicks</th>
                  <th className="py-2.5 px-3 text-right">Prior</th>
                  <th className="py-2.5 px-3 text-right">Change</th>
                  <th className="py-2.5 px-3 text-right">Impr.</th>
                  <th className="py-2.5 px-3 text-right">CTR</th>
                  <th className="py-2.5 px-4 text-right">Wtd. Pos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {detail.rows.map((r) => (
                  <tr key={r.label} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-medium text-slate-900 max-w-[320px] truncate" title={r.label}>
                      {detail.group.groupType === "PAGE_GROUP"
                        ? r.label.replace(/^https?:\/\/[^/]+/, "") || "/"
                        : r.label}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          r.status === "QUICK_WIN"
                            ? "bg-teal-100 text-teal-800"
                            : r.status === "WINNING"
                              ? "bg-emerald-100 text-emerald-800"
                              : r.status === "NEEDS_ATTENTION"
                                ? "bg-rose-100 text-rose-800"
                                : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {r.status.replace("_", " ")}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {formatNumber(r.clicks)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-500">
                      {formatNumber(r.previousClicks)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                        r.clicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatDeltaPercent(r.clicksDeltaPct)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatNumber(r.impressions)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatPercent(r.ctr, 1)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {formatPosition(r.weightedPosition)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Unmatched Targets */}
      {detail.group.unmatchedConfigured.length > 0 && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs space-y-2">
          <div className="font-semibold text-slate-700">
            Configured targets with 0 GSC impressions in this window ({detail.group.unmatchedConfigured.length})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {detail.group.unmatchedConfigured.slice(0, 40).map((u) => (
              <span
                key={u}
                className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-mono text-slate-600"
              >
                {u}
              </span>
            ))}
            {detail.group.unmatchedConfigured.length > 40 && (
              <span className="text-[11px] text-slate-500">
                +{detail.group.unmatchedConfigured.length - 40} more
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
