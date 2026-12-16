import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getAlertsAndChanges } from "@/lib/semantic/queries";
import { updateAlertStatusAction } from "@/app/actions";
import { AlertRuleBuilder } from "@/components/AlertRuleBuilder";
import { AlertExplainWhyButton } from "@/components/MetricReasoningPanel";
import { AlertEvidencePanel } from "@/components/AlertEvidencePanel";
import { formatNumber, formatRelativeTime } from "@/lib/utils";
import { AlertTriangle, CheckCircle2, Eye, Sparkles } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AlertsPage() {
  const user = await getCurrentUser();
  const [{ alerts }, authorizedSites, rules] = await Promise.all([
    getAlertsAndChanges(user, { limit: 40 }),
    prisma.site.findMany({
      where: { clientId: { in: user.authorizedClientIds } },
      include: { client: true },
      orderBy: { hostname: "asc" },
    }),
    prisma.alertRule.findMany({
      where: { site: { clientId: { in: user.authorizedClientIds } } },
      include: { site: { include: { client: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const canManage = user.permissions.has("manage_alerts");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Alerts & Custom Rules
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Standard performance alerts fire on finalised GSC data only, with two-sided reasoning
          (why each alert is valid vs. false-positive risks). Scoped to your{" "}
          {user.authorizedClientIds.length} authorized client(s).
        </p>
      </div>

      {/* Custom Alert Builder */}
      <AlertRuleBuilder
        canManage={canManage}
        sites={authorizedSites.map((s) => ({
          siteId: s.id,
          label: `${s.client.name} (${s.hostname})`,
        }))}
        rules={rules.map((r) => ({
          id: r.id,
          siteId: r.siteId,
          siteName: r.site.client.name,
          name: r.name,
          metricKey: r.metricKey,
          direction: r.direction,
          thresholdPct: r.thresholdPct,
          windowDays: r.windowDays,
          deliveryChannel: r.deliveryChannel,
          enabled: r.enabled,
        }))}
      />

      {/* Alert Triage Queue */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">
          Active & Historical Alerts ({alerts.length})
        </h2>
        {alerts.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            No alerts found for your authorized clients.
          </div>
        ) : (
          alerts.map((a) => (
            <div
              key={a.id}
              className={`bg-white border rounded-xl p-5 flex flex-col md:flex-row md:items-start justify-between gap-4 ${
                a.status === "OPEN" && a.severity === "CRITICAL"
                  ? "border-rose-200"
                  : "border-slate-200"
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                      a.category === "GOOD_NEWS"
                        ? "bg-emerald-50 text-emerald-700"
                        : a.severity === "CRITICAL"
                          ? "bg-rose-100 text-rose-800"
                          : a.severity === "HIGH"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {a.category === "GOOD_NEWS" ? (
                      <Sparkles className="h-3 w-3" />
                    ) : a.category === "WATCH" ? (
                      <Eye className="h-3 w-3" />
                    ) : (
                      <AlertTriangle className="h-3 w-3" />
                    )}
                    {a.severity} · {a.category}
                  </span>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                      a.status === "OPEN"
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {a.status}
                  </span>
                  <Link
                    href={`/sites/${a.siteId}/alerts`}
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    {a.site.client.name} ({a.site.hostname})
                  </Link>
                  <span className="text-xs text-slate-400">
                    Detected {formatRelativeTime(a.detectedAt)}
                  </span>
                </div>

                <h3 className="text-sm font-semibold text-slate-900">{a.title}</h3>
                <p className="text-xs text-slate-600 max-w-3xl leading-relaxed">
                  {a.summary}
                </p>

                <div className="flex items-center gap-4 pt-1 text-xs text-slate-500 tabular-nums">
                  <span>
                    Baseline ({a.metricKey}):{" "}
                    <strong className="text-slate-700">
                      {formatNumber(a.baselineValue)}
                    </strong>
                  </span>
                  <span>
                    Current:{" "}
                    <strong className="text-slate-900">
                      {formatNumber(a.currentValue)}
                    </strong>
                  </span>
                </div>

                <div className="pt-2 space-y-2">
                  <AlertEvidencePanel
                    evidence={a.supportingEvidence}
                    occurrenceCount={a.occurrenceCount}
                    defaultExpanded={
                      a.status === "OPEN" &&
                      (a.severity === "CRITICAL" || a.severity === "HIGH")
                    }
                  />
                  <AlertExplainWhyButton siteId={a.siteId} metricKey={a.metricKey} />
                </div>
              </div>

              {canManage && (
                <div className="flex items-center gap-2 shrink-0">
                  {a.status === "OPEN" ? (
                    <>
                      <form
                        action={async () => {
                          "use server";
                          await updateAlertStatusAction(a.id, "RESOLVED");
                        }}
                      >
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-teal-600 text-white hover:bg-teal-700 cursor-pointer"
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
                          className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </form>
                    </>
                  ) : (
                    <form
                      action={async () => {
                        "use server";
                        await updateAlertStatusAction(a.id, "OPEN");
                      }}
                    >
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Reopen
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
