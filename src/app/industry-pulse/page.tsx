import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getIndustryAndCrossClientPulse } from "@/lib/semantic/industry-intelligence";

export const dynamic = "force-dynamic";
import {
  formatDeltaPercent,
  formatNumber,
  formatPosition,
} from "@/lib/utils";
import {
  Activity,
  CheckCircle2,
  Database,
  TrendingDown,
  TrendingUp,
  XCircle,
} from "lucide-react";

export default async function IndustryPulsePage() {
  const user = await getCurrentUser();
  const pulse = await getIndustryAndCrossClientPulse(user);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 flex items-center gap-2">
            <Activity className="h-6 w-6 text-teal-600" />
            Industry &amp; Cross-Client Pulse
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Collective intelligence computed from the common platform database before
            scoping into individual client workspaces.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium bg-teal-50 text-teal-800 border border-teal-200 px-3 py-1.5 rounded-lg">
          <Database className="h-3.5 w-3.5" />
          Common Platform Store (Supabase PostgreSQL Ready)
        </span>
      </div>

      {/* Synchronized Cross-Client Events */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Synchronized Multi-Client Events ({pulse.synchronizedEvents.length})
            </h2>
            <p className="text-xs text-slate-500">
              Detects dates where 2+ properties experience simultaneous traffic shifts
              (catching unannounced Google updates or industry-wide demand waves).
            </p>
          </div>
        </div>
        <div className="divide-y divide-slate-100 text-xs">
          {pulse.synchronizedEvents.length === 0 ? (
            <div className="p-6 text-center text-slate-400">
              No synchronized multi-client anomalies detected across your authorized
              portfolio.
            </div>
          ) : (
            pulse.synchronizedEvents.map((ev) => (
              <div
                key={`${ev.date}_${ev.direction}`}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        ev.direction === "DROP"
                          ? "bg-rose-100 text-rose-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {ev.direction === "DROP" ? (
                        <TrendingDown className="h-3 w-3" />
                      ) : (
                        <TrendingUp className="h-3 w-3" />
                      )}
                      {ev.direction}
                    </span>
                    <span className="font-mono text-slate-500">{ev.date}</span>
                    <span className="font-semibold text-slate-900">{ev.headline}</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Industries impacted: {ev.affectedIndustries.join(", ")}
                  </div>
                </div>
                <span
                  className={`font-semibold tabular-nums ${
                    ev.avgShiftPct >= 0 ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  {formatDeltaPercent(ev.avgShiftPct)} avg
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Industry Cohort Benchmarks */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Industry Cohort Performance (28d Finalised)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                <th className="py-2.5 px-4">Industry Vertical</th>
                <th className="py-2.5 px-3 text-right">Properties</th>
                <th className="py-2.5 px-3 text-right">Clicks (28d)</th>
                <th className="py-2.5 px-3 text-right">MoM Delta</th>
                <th className="py-2.5 px-3 text-right">Wtd. Avg Pos</th>
                <th className="py-2.5 px-4 text-right">Cohort Trend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pulse.cohorts.map((c) => (
                <tr key={c.industry} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-semibold text-slate-900">
                    {c.industry}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums">{c.siteCount}</td>
                  <td className="py-3 px-3 text-right tabular-nums font-semibold">
                    {formatNumber(c.currentClicks)}
                  </td>
                  <td
                    className={`py-3 px-3 text-right tabular-nums font-semibold ${
                      c.clicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                    }`}
                  >
                    {formatDeltaPercent(c.clicksDeltaPct)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums">
                    {formatPosition(c.weightedPosition)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        c.status === "Expanding"
                          ? "bg-emerald-50 text-emerald-700"
                          : c.status === "Contracting"
                            ? "bg-rose-50 text-rose-700"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Per-Project Connected Accounts Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Per-Project Connected Accounts Alignment Matrix
            </h2>
            <p className="text-xs text-slate-500">
              Verify that every client project has its matching GSC, GA4, Bing, CrUX,
              and Server/Cloudflare accounts linked together.
            </p>
          </div>
          <Link
            href="/connect"
            className="text-xs font-medium text-teal-700 hover:underline"
          >
            Connect missing sources →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                <th className="py-2.5 px-4">Project / Hostname</th>
                <th className="py-2.5 px-3 text-center">GSC</th>
                <th className="py-2.5 px-3 text-center">GA4</th>
                <th className="py-2.5 px-3 text-center">Bing</th>
                <th className="py-2.5 px-3 text-center">CrUX</th>
                <th className="py-2.5 px-4 text-center">Server / Cloudflare</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pulse.projectAccountMatrix.map((row) => (
                <tr key={row.siteId} className="hover:bg-slate-50">
                  <td className="py-3 px-4">
                    <Link
                      href={`/sites/${row.siteId}`}
                      className="font-semibold text-slate-900 hover:text-teal-700"
                    >
                      {row.clientName}
                    </Link>
                    <div className="text-[11px] text-slate-400">
                      {row.hostname} · {row.industry}
                    </div>
                  </td>
                  {[
                    row.gscConnected,
                    row.ga4Connected,
                    row.bingConnected,
                    row.cruxConnected,
                  ].map((ok, i) => (
                    <td key={i} className="py-3 px-3 text-center">
                      {ok ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 mx-auto" />
                      ) : (
                        <XCircle className="h-4 w-4 text-slate-300 mx-auto" />
                      )}
                    </td>
                  ))}
                  <td className="py-3 px-4 text-center">
                    {row.serverLogsConnected ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                        <CheckCircle2 className="h-3 w-3" /> {row.logServerType}
                      </span>
                    ) : (
                      <XCircle className="h-4 w-4 text-slate-300 mx-auto" />
                    )}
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
