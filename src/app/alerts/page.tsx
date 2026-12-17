import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getAlertsAndChanges } from "@/lib/semantic/queries";
import { updateAlertStatusAction } from "@/app/actions";
import { formatRelativeTime } from "@/lib/utils";
import { formatCompact } from "@/components/v4/format";

export const dynamic = "force-dynamic";

export default async function AlertsPage() {
  const user = await getCurrentUser();
  const [{ alerts }] = await Promise.all([
    getAlertsAndChanges(user, { limit: 60 }),
    prisma.site.findMany({
      where: { clientId: { in: user.authorizedClientIds } },
      select: { id: true },
    }),
  ]);
  const canManage = user.permissions.has("manage_alerts");

  // Deduplicate open alerts by site + metric + type so 7d/28d/range don't show 3x
  const seenIncidentKeys = new Set<string>();
  const dedupedOpenAlerts = alerts
    .filter((a) => a.status === "OPEN")
    .filter((a) => {
      const key = `${a.siteId}:${a.metricKey}:${a.type}`;
      if (seenIncidentKeys.has(key)) return false;
      seenIncidentKeys.add(key);
      return true;
    });

  const isDataProblem = (a: (typeof dedupedOpenAlerts)[number]) =>
    /sync|stale|tracking|coverage|connector|data_quality/i.test(
      `${a.type} ${a.metricKey} ${a.title}`
    );

  const dataProblems = dedupedOpenAlerts.filter(isDataProblem);
  const needsAttention = dedupedOpenAlerts.filter(
    (a) =>
      !isDataProblem(a) &&
      a.category !== "GOOD_NEWS" &&
      (a.severity === "CRITICAL" || a.severity === "HIGH")
  );
  const quickWins = dedupedOpenAlerts.filter(
    (a) =>
      !isDataProblem(a) &&
      (a.category === "GOOD_NEWS" || (a.severity !== "CRITICAL" && a.severity !== "HIGH"))
  );
  const resolvedOrSnoozed = alerts.filter((a) => a.status !== "OPEN");

  const formatMetricUnit = (metricKey: string) => {
    const k = metricKey.toLowerCase();
    if (k.includes("404")) return "404 pages: ";
    if (k.includes("click")) return "Clicks: ";
    if (k.includes("impression")) return "Impressions: ";
    if (k.includes("session")) return "Sessions: ";
    if (k.includes("ctr")) return "CTR: ";
    if (k.includes("position")) return "Pos: ";
    return "";
  };

  const sevChip = (sev: string) => {
    if (sev === "CRITICAL") return "bg-[#FBE8E3] text-[#A3301B]";
    if (sev === "HIGH") return "bg-[#FEF3C7] text-[#92400E]";
    return "bg-[#F5F3EE] text-[#3D3C38]";
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
          AGENCY · {user.authorizedClientIds.length} CLIENTS
        </div>
        <h1 className="font-serif-display text-[34px] leading-tight text-[#141413]">
          Alerts
        </h1>
        <p className="text-[14px] text-[#5C5B55] mt-0.5">
          Only urgent problems and quick wins, deduplicated and verified. Click any incident to open its Investigation.
        </p>
      </div>

      {/* Section 1: Needs attention */}
      <section className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E7E3DA] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#D9442B]" />
            <h2 className="text-[14px] font-semibold text-[#141413]">
              Needs attention
            </h2>
          </div>
          <span className="font-mono-label text-[11px] text-[#6B6A64]">
            {needsAttention.length} open
          </span>
        </div>

        {needsAttention.length === 0 ? (
          <div className="p-6 text-[13px] text-[#17683F]">
            No urgent problems open across your authorized clients.
          </div>
        ) : (
          <div className="divide-y divide-[#F1EDE4]">
            {needsAttention.map((a) => (
              <div
                key={a.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FAF9F5] transition-colors"
              >
                <Link
                  href={`/alerts/${a.id}`}
                  className="flex-1 min-w-[260px] flex items-center gap-3 group"
                >
                  <span className={`font-mono-label text-[10px] uppercase px-2.5 py-0.5 rounded-full shrink-0 ${sevChip(a.severity)}`}>
                    {a.severity}
                  </span>
                  <span className="text-[12px] font-mono-label text-[#5C5B55] shrink-0">
                    {a.site.client.name}
                  </span>
                  <span className="text-[14px] font-semibold text-[#141413] group-hover:underline decoration-[#D97757]/60 underline-offset-4 truncate">
                    {a.title}
                  </span>
                </Link>

                <div className="flex items-center gap-3 text-[12px]">
                  <span className="font-mono-label text-[#5C5B55] tabular-nums">
                    {formatMetricUnit(a.metricKey)}
                    {formatCompact(a.baselineValue)} → {formatCompact(a.currentValue)}
                  </span>
                  <span className="font-mono-label text-[#6B6A64] text-[11px]">
                    {formatRelativeTime(a.detectedAt)}
                  </span>
                  {canManage && (
                    <>
                      <form action={updateAlertStatusAction.bind(null, a.id, "DISMISSED")} className="inline">
                        <button
                          type="submit"
                          className="px-3 py-1 rounded-full border border-[#E7E3DA] bg-white text-[11px] font-medium text-[#5C5B55] hover:bg-[#F5F3EE] cursor-pointer"
                        >
                          Snooze
                        </button>
                      </form>
                      <form action={updateAlertStatusAction.bind(null, a.id, "RESOLVED")} className="inline">
                        <button
                          type="submit"
                          className="px-3 py-1 rounded-full border border-[#E7E3DA] bg-white text-[11px] font-medium text-[#141413] hover:bg-[#141413] hover:text-white cursor-pointer"
                        >
                          Resolve
                        </button>
                      </form>
                    </>
                  )}
                  <Link
                    href={`/alerts/${a.id}`}
                    className="px-3 py-1 rounded-full bg-[#141413] text-white text-[11px] font-medium hover:bg-[#2C2B28]"
                  >
                    Investigate →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Data problems */}
      {dataProblems.length > 0 && (
        <section className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E7E3DA] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#C98A12]" />
              <h2 className="text-[14px] font-semibold text-[#141413]">Data problems</h2>
            </div>
            <span className="font-mono-label text-[11px] text-[#6B6A64]">
              {dataProblems.length} open
            </span>
          </div>
          <div className="divide-y divide-[#F1EDE4]">
            {dataProblems.map((a) => (
              <div
                key={a.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FAF9F5] transition-colors"
              >
                <Link href={`/alerts/${a.id}`} className="flex-1 min-w-[260px] flex items-center gap-3 group">
                  <span className="font-mono-label text-[10px] uppercase px-2.5 py-0.5 rounded-full shrink-0 bg-[#FEF3C7] text-[#92400E]">
                    DATA
                  </span>
                  <span className="text-[12px] font-mono-label text-[#5C5B55] shrink-0">
                    {a.site.client.name}
                  </span>
                  <span className="text-[14px] font-semibold text-[#141413] group-hover:underline truncate">
                    {a.title}
                  </span>
                </Link>
                <Link
                  href="/connect"
                  className="px-3 py-1 rounded-full bg-[#141413] text-white text-[11px] font-medium hover:bg-[#2C2B28]"
                >
                  Check sync →
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Section 3: Quick wins */}
      <section className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E7E3DA] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#2E9E66]" />
            <h2 className="text-[14px] font-semibold text-[#141413]">Quick wins</h2>
          </div>
          <span className="font-mono-label text-[11px] text-[#6B6A64]">
            {quickWins.length} items
          </span>
        </div>

        {quickWins.length === 0 ? (
          <div className="p-6 text-[13px] text-[#6B6A64]">
            No quick-win alerts queued right now.
          </div>
        ) : (
          <div className="divide-y divide-[#F1EDE4]">
            {quickWins.map((a) => (
              <Link
                key={a.id}
                href={`/alerts/${a.id}`}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FAF9F5] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono-label text-[11px] text-[#5C5B55] shrink-0">
                    {a.site.client.name}
                  </span>
                  <span className="text-[13px] font-medium text-[#141413] truncate">
                    {a.title}
                  </span>
                </div>
                <span className="font-mono-label text-[11px] text-[#17683F] shrink-0">
                  Open detail →
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Snoozed / resolved */}
      {resolvedOrSnoozed.length > 0 && (
        <details className="bg-white border border-[#E7E3DA] rounded-[22px] p-4">
          <summary className="cursor-pointer text-[13px] font-semibold text-[#3D3C38]">
            Snoozed &amp; resolved ({resolvedOrSnoozed.length})
          </summary>
          <div className="mt-3 divide-y divide-[#F1EDE4]">
            {resolvedOrSnoozed.slice(0, 15).map((a) => (
              <div key={a.id} className="py-2 flex items-center justify-between text-[12px]">
                <span className="text-[#5C5B55]">
                  <strong>{a.site.client.name}</strong> · {a.title}
                </span>
                <span className="font-mono-label text-[11px] text-[#6B6A64]">{a.status}</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
