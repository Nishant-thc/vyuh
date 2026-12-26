import { prisma } from "@/lib/db";
import { recordAuditEvent } from "@/lib/audit";
import { resolvePermissions, type AuthContext } from "@/lib/auth/rbac";
import {
  getContentDecayReport,
  getSiteOverview,
  getStrikingDistanceReport,
  getTechnicalSeoSummary,
} from "@/lib/semantic/queries";
import { buildProjectReport } from "@/lib/semantic/project-report";
import { buildReportTimeline, toGscScope } from "@/lib/semantic/report-timeline";
import { ReportWorkspace } from "@/components/report/ReportWorkspace";
import { PrintButton } from "@/components/PrintButton";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";
import { Lock, ShieldAlert } from "lucide-react";

/**
 * Isolated Read-Only Client Portal (PRD §10.1 & §11)
 * - Strictly scoped to ONE client snapshot via revocable share token
 * - Zero cross-client navigation, zero agency MCP/admin exposure
 * - Audits every share-link access
 */
export default async function ClientPortalSharePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const link = await prisma.shareLink.findUnique({
    where: { token },
    include: {
      report: {
        include: { client: true, site: true },
      },
    },
  });

  if (
    !link ||
    link.revokedAt ||
    (link.expiresAt && link.expiresAt < new Date())
  ) {
    return (
      <div className="max-w-lg mx-auto mt-16 bg-white border border-rose-200 rounded-xl p-6 text-center space-y-2">
        <ShieldAlert className="h-8 w-8 text-rose-600 mx-auto" />
        <h1 className="text-lg font-semibold text-slate-900">
          Share Link Unavailable
        </h1>
        <p className="text-xs text-slate-500">
          This client portal link is invalid, expired, or has been revoked by the
          agency.
        </p>
      </div>
    );
  }

  // Record access & audit log
  await prisma.shareLink.update({
    where: { id: link.id },
    data: {
      accessCount: { increment: 1 },
      lastAccessedAt: new Date(),
    },
  });

  await recordAuditEvent({
    orgId: link.report.client.orgId,
    clientId: link.clientId,
    channel: "UI",
    action: "SHARE_LINK_ACCESSED",
    target: link.id,
    metadata: { reportId: link.reportId, tokenPrefix: token.slice(0, 8) },
  });

  // Synthetic strictly-scoped CLIENT_VIEWER context for this single client ONLY
  const scopedClientViewer: AuthContext = {
    id: `share_${link.id}`,
    orgId: link.report.client.orgId,
    email: "client-portal@read-only",
    name: link.label,
    title: "Client Viewer",
    role: "CLIENT_VIEWER",
    status: "ACTIVE",
    permissions: resolvePermissions("CLIENT_VIEWER"),
    authorizedClientIds: [link.clientId],
  };

  const parsedModules = JSON.parse(link.report.modulesJson) as unknown;
  const isCustomReport =
    !Array.isArray(parsedModules) ||
    link.report.reportType === "CUSTOM_SHEET" ||
    link.report.reportType === "SILO_TRACKER" ||
    link.report.reportType === "QUERY_COHORT" ||
    link.report.reportType === "PAGE_COHORT";

  if (isCustomReport && !link.report.deletedAt) {
    const timeline = await buildReportTimeline(link.report.id, { days: 125 });
    const { scope } = timeline.report;
    const project = await buildProjectReport({
      siteId: link.report.siteId,
      reportId: link.report.id,
      scope: toGscScope(scope),
      activeCards: scope.cards,
      projectStart: scope.projectStart,
      audience: "client",
      showImpactToClient: scope.showImpactToClient,
    });
    return (
      <div className="mx-auto max-w-6xl px-4 pb-12 pt-6">
        <ReportWorkspace
          report={timeline.report}
          project={project}
          customCards={timeline.evaluatedCustomCards}
          weekBuckets={timeline.weekBuckets}
          monthBuckets={timeline.monthBuckets}
          ga4HasData={timeline.ga4HasData}
          bingHasData={timeline.bingHasData}
          trackedPages={timeline.cardData.trackedPages}
          ads={null}
          isClientShare
        />
        <p className="mt-6 text-[12px] text-[#6B6A64]">Prepared by O Positive. Updates by itself as new data arrives.</p>
      </div>
    );
  }

  const modules = Array.isArray(parsedModules) ? (parsedModules as string[]) : [];
  const branding = JSON.parse(link.report.client.brandingJson) as {
    primaryColor?: string;
    reportHeader?: string;
  };
  const accent = branding.primaryColor ?? "#0f766e";

  const [overview, striking, decay, technical] = await Promise.all([
    getSiteOverview(scopedClientViewer, link.report.siteId, {
      days: link.report.dateRangeDays,
      includeProvisional: false,
    }),
    modules.includes("striking_distance")
      ? getStrikingDistanceReport(scopedClientViewer, link.report.siteId, {
        days: link.report.dateRangeDays,
        limit: 8,
      })
      : null,
    modules.includes("content_decay")
      ? getContentDecayReport(scopedClientViewer, link.report.siteId, { limit: 6 })
      : null,
    modules.includes("indexing")
      ? getTechnicalSeoSummary(scopedClientViewer, link.report.siteId)
      : null,
  ]);

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Client-Branded Header Banner */}
      <div
        className="rounded-xl p-6 text-white shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        style={{ backgroundColor: accent }}
      >
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-white/80 font-semibold">
            <Lock className="h-3 w-3" /> Read-Only Client Portal ·{" "}
            {branding.reportHeader ?? link.report.client.name}
          </div>
          <h1 className="text-2xl font-semibold mt-1">{link.report.title}</h1>
          <p className="text-xs text-white/85 mt-1">
            Property: {overview.site.hostname} · Window: {overview.provenance.dateRange} ·
            Latest 3 provisional GSC days excluded
          </p>
        </div>
        <PrintButton />
      </div>

      {/* Executive Narrative */}
      {link.report.narrative && (
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
            Executive Summary
          </h2>
          <p className="text-sm text-slate-700 leading-relaxed">
            {link.report.narrative}
          </p>
        </div>
      )}

      {/* Executive GSC KPIs */}
      {modules.includes("gsc_kpis") && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Finalised Clicks</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-semibold tabular-nums">
                {formatNumber(overview.current.clicks)}
              </span>
              <span
                className={`text-xs font-semibold ${overview.deltas.clicksPct >= 0 ? "text-emerald-700" : "text-rose-700"
                  }`}
              >
                {formatDeltaPercent(overview.deltas.clicksPct)}
              </span>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Impressions</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {formatNumber(overview.current.impressions)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Average CTR</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {formatPercent(overview.current.ctr, 2)}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Weighted Avg Pos (GSC)</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">
              {formatPosition(overview.current.weightedPosition)}
            </div>
          </div>
        </div>
      )}

      {/* Branded Split & Hidden Gap */}
      {modules.includes("branded_split") && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 text-xs space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Branded vs Non-Branded Clicks
            </h2>
            <div className="flex justify-between">
              <span className="text-slate-600">Branded Queries</span>
              <span className="font-semibold tabular-nums">
                {formatNumber(overview.brandedSplit.branded.clicks)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Non-Branded Queries</span>
              <span className="font-semibold tabular-nums">
                {formatNumber(overview.brandedSplit.nonBranded.clicks)}
              </span>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5 text-xs space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Data Provenance & Anonymised Queries
            </h2>
            <div className="flex justify-between">
              <span className="text-slate-600">Authoritative Property Total</span>
              <span className="font-semibold tabular-nums">
                {formatNumber(overview.hiddenTermGap.authoritativeClicks)} clicks
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-amber-800">Hidden / Anonymised Query Gap</span>
              <span className="font-semibold text-amber-800 tabular-nums">
                {formatNumber(overview.hiddenTermGap.hiddenClicks)} (
                {formatPercent(overview.hiddenTermGap.hiddenClicksShare)})
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Striking Distance */}
      {striking && striking.candidates.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Top Striking Distance Opportunities
          </h2>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase">
                <th className="py-2 pr-4">Query</th>
                <th className="py-2 px-3 text-right">Pos</th>
                <th className="py-2 px-3 text-right">Impressions</th>
                <th className="py-2 pl-3 text-right">Est. +Clicks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {striking.candidates.map((c) => (
                <tr key={c.query}>
                  <td className="py-2 pr-4 font-medium text-slate-800">{c.query}</td>
                  <td className="py-2 px-3 text-right tabular-nums">
                    {formatPosition(c.weightedPosition)}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums">
                    {formatNumber(c.impressions)}
                  </td>
                  <td className="py-2 pl-3 text-right tabular-nums font-semibold text-teal-700">
                    +{formatNumber(c.estimatedIncrementalClicks)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Content Decay */}
      {decay && decay.candidates.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Content Decay Priority Queue
          </h2>
          <div className="divide-y divide-slate-100 text-xs">
            {decay.candidates.map((p) => (
              <div key={p.pageUrl} className="py-2 flex justify-between">
                <span className="font-medium text-slate-800">
                  {p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                </span>
                <span className="tabular-nums font-semibold text-rose-700">
                  -{formatNumber(p.lostClicks)} clicks (-{p.decayPercent.toFixed(1)}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Technical Indexing */}
      {technical && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 text-xs space-y-1.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Technical Indexing Summary
          </h2>
          <p className="text-slate-600">
            <strong>{technical.summary.indexed}</strong> of{" "}
            <strong>{technical.summary.totalChecked}</strong> inspected URLs indexed ·{" "}
            <strong className="text-rose-700">
              {technical.summary.canonicalMismatches}
            </strong>{" "}
            canonical mismatch(es).
          </p>
        </div>
      )}

      <footer className="text-[11px] text-slate-400 text-center pt-4 border-t border-slate-200">
        Prepared by O Positive · Source: {overview.provenance.source} ·{" "}
        {overview.provenance.provisionalDaysExcludedNote}
      </footer>
    </div>
  );
}
