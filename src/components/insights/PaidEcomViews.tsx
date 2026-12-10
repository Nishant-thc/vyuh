"use client";

import type {
  getCatalogInsightDetail,
  getEcommerceInsightDetail,
  getGa4EventsImpactDetail,
  getPaidCannibalizationDetail,
} from "@/lib/semantic/paid-ecommerce-insights";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";
import { AlertTriangle, CheckCircle2, Info, ShoppingBag, Sparkles } from "lucide-react";

/* 1. PAID VS ORGANIC BRANDED CANNIBALIZATION */
export function PaidCannibalizationView({
  data,
}: {
  data: Awaited<ReturnType<typeof getPaidCannibalizationDetail>>;
}) {
  const riskBadge =
    data.kpis.riskLevel === "HIGH"
      ? "bg-rose-100 text-rose-800 border-rose-200"
      : data.kpis.riskLevel === "MEDIUM"
        ? "bg-amber-100 text-amber-800 border-amber-200"
        : data.kpis.riskLevel === "LOW"
          ? "bg-emerald-100 text-emerald-800 border-emerald-200"
          : "bg-slate-100 text-slate-600 border-slate-200";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Paid Search sessions (GA4)</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatNumber(data.kpis.paidSessionsCurrent)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
            {formatDeltaPercent(data.kpis.paidDeltaPct)} vs prior ({formatNumber(data.kpis.paidSessionsPrevious)})
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Organic Branded clicks (GSC)</div>
          <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">
            {formatNumber(data.kpis.brandedClicksCurrent)}
          </div>
          <div
            className={`text-[11px] font-semibold tabular-nums mt-0.5 ${
              data.kpis.brandedClicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
            }`}
          >
            {formatDeltaPercent(data.kpis.brandedClicksDeltaPct)} vs prior period
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Branded CTR shift</div>
          <div
            className={`text-2xl font-semibold tabular-nums mt-1 ${
              data.kpis.brandedCtrDeltaPts < -0.5 ? "text-rose-700" : "text-slate-900"
            }`}
          >
            {data.kpis.brandedCtrDeltaPts >= 0 ? "+" : ""}
            {data.kpis.brandedCtrDeltaPts.toFixed(2)} pts
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
            {formatPercent(data.kpis.brandedCtrCurrent, 1)} vs {formatPercent(data.kpis.brandedCtrPrevious, 1)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Est. organic clicks displaced</div>
          <div className="text-2xl font-semibold tabular-nums text-rose-700 mt-1">
            {formatNumber(data.kpis.estimatedDisplacedClicks)}
          </div>
          <div className="mt-1">
            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${riskBadge}`}>
              Risk: {data.kpis.riskLevel.replace("_", " ")}
            </span>
          </div>
        </div>
      </div>

      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700 flex items-start gap-2.5">
        {data.kpis.riskLevel === "HIGH" ? (
          <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
        ) : (
          <Info className="h-4 w-4 text-teal-600 shrink-0 mt-0.5" />
        )}
        <div>
          <span className="font-semibold text-slate-900">Cross-Channel Visibility Diagnosis:</span>{" "}
          {data.diagnosis}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800">
            Branded Queries — Organic CTR & Click Shifts ({data.affectedBrandedQueries.length})
          </span>
          <span className="text-slate-500">Sorted by steepest CTR drop</span>
        </div>
        <div className="overflow-x-auto">
          {data.affectedBrandedQueries.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No branded queries flagged yet. Configure Branded Terms in Brand & Settings to track branded organic vs paid overlap.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Branded Query</th>
                  <th className="py-2.5 px-3 text-right">Clicks</th>
                  <th className="py-2.5 px-3 text-right">Clicks Δ</th>
                  <th className="py-2.5 px-3 text-right">Current CTR</th>
                  <th className="py-2.5 px-3 text-right">Prior CTR</th>
                  <th className="py-2.5 px-3 text-right">CTR Shift</th>
                  <th className="py-2.5 px-4 text-right">Wtd. Pos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.affectedBrandedQueries.map((q) => (
                  <tr key={q.query} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-medium text-slate-900">{q.query}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {formatNumber(q.clicks)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                        q.clicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatDeltaPercent(q.clicksDeltaPct)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatPercent(q.curCtr, 1)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-500">
                      {formatPercent(q.prevCtr, 1)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                        q.ctrDeltaPts < -1 ? "text-rose-700" : "text-slate-700"
                      }`}
                    >
                      {q.ctrDeltaPts >= 0 ? "+" : ""}
                      {q.ctrDeltaPts.toFixed(2)} pts
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {formatPosition(q.weightedPosition)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/* 2. GA4 KEY EVENTS & CONVERSIONS */
export function Ga4EventsImpactView({
  data,
}: {
  data: Awaited<ReturnType<typeof getGa4EventsImpactDetail>>;
}) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Total GA4 Key Events</div>
          <div className="text-2xl font-semibold tabular-nums text-emerald-700 mt-1">
            {formatNumber(data.kpis.totalKeyEvents)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
            {formatDeltaPercent(data.kpis.eventsDeltaPct)} vs prior period
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Total GA4 Sessions</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatNumber(data.kpis.totalSessions)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">{data.dateRange}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Key Event Rate</div>
          <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">
            {formatPercent(data.kpis.conversionRate, 2)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Key events / sessions</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Attributed Revenue</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            ${formatNumber(Math.round(data.kpis.totalRevenue))}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Where GA4 ecommerce enabled</div>
        </div>
      </div>

      {/* Channels */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
          Key Events by Acquisition Channel (Organic vs Paid vs AI Referrals)
        </div>
        <div className="overflow-x-auto">
          {data.channelRows.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No GA4 channel rows synced yet for this window.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Channel</th>
                  <th className="py-2.5 px-3 text-right">Sessions</th>
                  <th className="py-2.5 px-3 text-right">Key Events</th>
                  <th className="py-2.5 px-3 text-right">Conv. Rate</th>
                  <th className="py-2.5 px-4 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.channelRows.map((c) => (
                  <tr key={c.channel} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {c.channel}
                      {c.isAi && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-semibold">
                          AI
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatNumber(c.sessions)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-emerald-700">
                      {formatNumber(c.keyEvents)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatPercent(c.conversionRate, 2)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      ${formatNumber(Math.round(c.revenue))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Top Converting Landing Pages */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
          Top Landing Pages by GA4 Key Events ({data.pageRows.length})
        </div>
        <div className="overflow-x-auto">
          {data.pageRows.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">No GA4 landing page rows synced yet.</p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Landing Page</th>
                  <th className="py-2.5 px-3 text-right">Sessions</th>
                  <th className="py-2.5 px-3 text-right">Key Events</th>
                  <th className="py-2.5 px-4 text-right">Conv. Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.pageRows.map((p) => (
                  <tr key={p.pagePath} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {p.pagePath}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatNumber(p.sessions)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-emerald-700">
                      {formatNumber(p.keyEvents)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {formatPercent(p.conversionRate, 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/* 3. E-COMMERCE DIAGNOSTICS */
export function EcommerceInsightView({
  data,
}: {
  data: Awaited<ReturnType<typeof getEcommerceInsightDetail>>;
}) {
  const isBloat = data.mode === "ecom-faceted";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">
            {isBloat ? "Unwanted / Faceted URLs" : "Matched E-Com URLs"}
          </div>
          <div
            className={`text-2xl font-semibold tabular-nums mt-1 ${
              isBloat && data.kpis.matchedUrlsCount > 0 ? "text-rose-700" : "text-teal-700"
            }`}
          >
            {formatNumber(data.kpis.matchedUrlsCount)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">{data.dateRange}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Total Clicks</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatNumber(data.kpis.totalClicks)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
            {formatDeltaPercent(data.kpis.clicksDeltaPct)} vs prior
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Total Impressions</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatNumber(data.kpis.totalImpressions)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Average CTR</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatPercent(data.kpis.avgCtr, 2)}
          </div>
        </div>
      </div>

      {isBloat && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-950 flex items-start gap-2.5">
          <ShoppingBag className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">E-Commerce Index Hygiene:</span> Parameterized URLs
            (<code className="px-1 bg-white rounded">?color=</code>,{" "}
            <code className="px-1 bg-white rounded">?sort=</code>,{" "}
            <code className="px-1 bg-white rounded">?filter=</code>,{" "}
            <code className="px-1 bg-white rounded">/cart</code>) dilute crawl budget and split link equity. Add canonical tags or robots directives where non-strategic variants appear below.
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
          Matched URLs ({data.rows.length})
        </div>
        <div className="overflow-x-auto">
          {data.rows.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              {isBloat
                ? "Clean index! No faceted/color/filter parameter bloat URLs detected in GSC."
                : "No URLs matched standard product/collection URL patterns on this site. You can also create a Custom Page Silo in Tracked Silos for bespoke URL structures."}
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">URL</th>
                  <th className="py-2.5 px-3">Type / Status</th>
                  <th className="py-2.5 px-3 text-right">Clicks</th>
                  <th className="py-2.5 px-3 text-right">Change</th>
                  <th className="py-2.5 px-3 text-right">Impr.</th>
                  <th className="py-2.5 px-4 text-right">Wtd. Pos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r) => (
                  <tr key={r.pageUrl} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-900">
                      {r.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500">{r.pageType}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {formatNumber(r.clicks)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                        r.deltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatDeltaPercent(r.deltaPct)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatNumber(r.impressions)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {r.weightedPosition > 0 ? formatPosition(r.weightedPosition) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/* 4. GENERIC CATALOG INSIGHT VIEW (for all 40+ specialized library cards) */
export function GenericCatalogInsightView({
  data,
}: {
  data: Awaited<ReturnType<typeof getCatalogInsightDetail>>;
}) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Matched {data.entityLabel}s</div>
          <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">
            {formatNumber(data.totalMatched)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">{data.dateRange}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Primary Volume (Clicks / Sessions)</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatNumber(data.totalClicks)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Secondary Volume (Impr. / Events)</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {formatNumber(data.totalImpressions)}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-teal-600" />
            {data.entityLabel} Breakdown ({data.rows.length})
          </span>
          <span className="text-slate-500">{data.dateRange}</span>
        </div>
        <div className="overflow-x-auto">
          {data.rows.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">
              No matching records found for this insight criteria in the current date window.
            </p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">{data.entityLabel}</th>
                  <th className="py-2.5 px-3">Category / Signal</th>
                  <th className="py-2.5 px-3 text-right">Clicks / Sessions</th>
                  <th className="py-2.5 px-3 text-right">Impr. / Events</th>
                  <th className="py-2.5 px-3 text-right">Rate / CTR</th>
                  <th className="py-2.5 px-4 text-right">Wtd. Pos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r, i) => (
                  <tr key={`${r.label}-${i}`} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-medium text-slate-900 max-w-[360px] truncate" title={r.label}>
                      {r.label}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500">{r.meta}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {formatNumber(r.clicks)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatNumber(r.impressions)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatPercent(r.ctr, 1)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      {r.position > 0 ? formatPosition(r.position) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
