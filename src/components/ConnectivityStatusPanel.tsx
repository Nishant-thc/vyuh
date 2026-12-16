"use client";

import { useEffect, useState, useTransition } from "react";
import { checkConnectivityAction } from "@/app/actions";
import type {
  ConnectivityMode,
  ConnectivityReport,
  ConnectivityStatus,
} from "@/lib/connectivity";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Database,
  FlaskConical,
  KeyRound,
  Loader2,
  RefreshCw,
  Server,
  ShieldAlert,
  WifiOff,
} from "lucide-react";

function statusMeta(status: ConnectivityStatus) {
  switch (status) {
    case "connected":
      return {
        label: "Connected",
        pill: "bg-emerald-50 text-emerald-700 border-emerald-200",
        dot: "bg-emerald-500",
        Icon: CheckCircle2,
      };
    case "demo_mode":
      return {
        label: "Demo Mode",
        pill: "bg-indigo-50 text-indigo-700 border-indigo-200",
        dot: "bg-indigo-500",
        Icon: FlaskConical,
      };
    case "degraded":
      return {
        label: "Degraded",
        pill: "bg-amber-50 text-amber-800 border-amber-200",
        dot: "bg-amber-500",
        Icon: AlertTriangle,
      };
    case "misconfigured":
      return {
        label: "Misconfigured",
        pill: "bg-rose-50 text-rose-800 border-rose-200",
        dot: "bg-rose-500",
        Icon: ShieldAlert,
      };
    case "unreachable":
      return {
        label: "Unreachable",
        pill: "bg-rose-100 text-rose-900 border-rose-300",
        dot: "bg-rose-600",
        Icon: WifiOff,
      };
  }
}

function modeBadge(mode: ConnectivityMode) {
  switch (mode) {
    case "live":
      return { label: "LIVE", cls: "bg-teal-50 text-teal-700 border-teal-200" };
    case "demo":
      return { label: "DEMO", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" };
    case "local":
      return { label: "LOCAL", cls: "bg-slate-100 text-slate-700 border-slate-200" };
    case "unconfigured":
      return {
        label: "UNCONFIGURED",
        cls: "bg-amber-50 text-amber-800 border-amber-200",
      };
  }
}

function categoryIcon(category: string) {
  switch (category) {
    case "database":
      return Database;
    case "security":
      return KeyRound;
    case "mcp":
      return Server;
    default:
      return Cloud;
  }
}

export function ConnectivityStatusPanel({
  userEmail,
  userRole,
  userStatus,
  initialReport,
}: {
  userEmail: string;
  userRole: string;
  userStatus: string;
  initialReport: ConnectivityReport | null;
}) {
  const [report, setReport] = useState<ConnectivityReport | null>(initialReport);
  const [liveProbed, setLiveProbed] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setReport(initialReport);
    setLiveProbed(false);
    setErrorMsg(null);
  }, [userEmail, userRole, userStatus, initialReport]);

  function runCheck() {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await checkConnectivityAction({ scope: "auto" });
      if (res.ok) {
        setReport(res.data);
        setLiveProbed(true);
      } else {
        setErrorMsg(`HTTP ${res.statusCode} — ${res.error}`);
      }
    });
  }

  const overall = report ? statusMeta(report.overallStatus) : null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-teal-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Bing &amp; Cloud Connectivity Health
            </h2>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
              {userRole === "OWNER"
                ? "OWNER · Full System & Cloud Scope"
                : `${userRole} · Authorized Client Scope`}
            </span>
            {overall && (
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${overall.pill}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${overall.dot}`} />
                {overall.label}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {userRole === "OWNER"
              ? "Verifies Bing Webmaster Tools, operational database, Google OAuth, SERP/CrUX, KMS encryption key, and Remote MCP HTTPS/OAuth metadata."
              : "Scoped strictly to your assigned clients' source connections. Full cloud & infrastructure diagnostics require OWNER role."}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {report && (
            <span className="text-[11px] text-slate-400 tabular-nums">
              {liveProbed ? "Live probe" : "Config snapshot"} · {report.totalLatencyMs}ms
            </span>
          )}
          <button
            type="button"
            disabled={isPending}
            onClick={runCheck}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-teal-600 text-white hover:bg-teal-700 cursor-pointer disabled:opacity-50"
          >
            {isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {isPending ? "Checking..." : "Run Connectivity Check"}
          </button>
        </div>
      </div>

      {/* Error / Revoked State */}
      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {userStatus !== "ACTIVE" && !errorMsg && (
        <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>
            Connectivity diagnostics are blocked for revoked accounts (HTTP 401). Click
            &ldquo;Run Connectivity Check&rdquo; to verify server-side enforcement.
          </span>
        </div>
      )}

      {/* Service Cards Grid */}
      {report && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {report.checks.map((c) => {
              const sm = statusMeta(c.status);
              const mb = modeBadge(c.mode);
              const CatIcon = categoryIcon(c.category);
              const StatusIcon = sm.Icon;

              return (
                <div
                  key={c.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/40 p-3.5 flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <CatIcon className="h-4 w-4 text-slate-500 shrink-0" />
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {c.name}
                        </span>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${sm.pill}`}
                      >
                        <StatusIcon className="h-3 w-3" />
                        {sm.label}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-700 leading-relaxed">
                      {c.summary}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                      <span
                        className={`px-1.5 py-0.5 rounded border font-semibold ${mb.cls}`}
                      >
                        {mb.label}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 tabular-nums">
                        {c.latencyMs}ms
                      </span>
                      {Object.entries(c.details)
                        .filter(([, v]) => v !== null && v !== undefined)
                        .slice(0, 3)
                        .map(([k, v]) => (
                          <span
                            key={k}
                            className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-500 truncate max-w-[170px]"
                            title={`${k}: ${String(v)}`}
                          >
                            {k}: <strong className="text-slate-700">{String(v)}</strong>
                          </span>
                        ))}
                    </div>
                  </div>

                  {c.remediation.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/70 space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                        Remediation
                      </div>
                      <ul className="text-[11px] text-slate-600 space-y-0.5 list-disc pl-3.5">
                        {c.remediation.map((r, idx) => (
                          <li key={idx} className="leading-snug">
                            {r}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Authorized Client Sites Sync Health Table */}
          {report.clientSites && report.clientSites.length > 0 && (
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">
                  Authorized Client Sites &amp; Connectors ({report.clientSites.length})
                </span>
                <span className="text-[11px] text-slate-400">
                  Checked {new Date(report.checkedAt).toLocaleTimeString()}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 text-[10px] uppercase tracking-wider text-slate-500 bg-white">
                      <th className="py-2 px-4">Client / Hostname</th>
                      <th className="py-2 px-3">Mode</th>
                      <th className="py-2 px-3">Sync</th>
                      <th className="py-2 px-3">GSC</th>
                      <th className="py-2 px-3">GA4</th>
                      <th className="py-2 px-3">Bing</th>
                      <th className="py-2 px-3">Logs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {report.clientSites.map((s) => (
                      <tr key={s.siteId}>
                        <td className="py-2 px-4">
                          <div className="font-semibold text-slate-900">{s.clientName}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {s.hostname}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                              s.isDemo
                                ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                : "bg-teal-50 text-teal-700 border-teal-200"
                            }`}
                          >
                            {s.isDemo ? "DEMO" : "LIVE"}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-700">
                          {s.syncStatus}
                        </td>
                        <td className="py-2 px-3 text-[11px] text-slate-600">
                          {s.sources.gsc}
                        </td>
                        <td className="py-2 px-3 text-[11px] text-slate-600">
                          {s.sources.ga4}
                        </td>
                        <td className="py-2 px-3 text-[11px] text-slate-600">
                          {s.sources.bing}
                        </td>
                        <td className="py-2 px-3 text-[11px] text-slate-600">
                          {s.sources.logs}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
