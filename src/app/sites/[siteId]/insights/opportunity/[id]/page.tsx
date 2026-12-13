import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  ExternalLink,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import {
  getKeywordIntelligence,
  getPageIntelligence,
  getSiteOverview,
  getTechnicalSeoSummary,
} from "@/lib/semantic/queries";
import { getBingAnalytics, getGa4Analytics } from "@/lib/semantic/analytics";
import { runSiteAnomalyDiagnosis } from "@/lib/semantic/anomaly-engine";
import { SiteSubNav } from "@/components/SiteSubNav";
import { TrendChart } from "@/components/TrendChart";
import {
  DataExplorerTable,
  type ExplorerColumn,
  type ExplorerRow,
} from "@/components/DataExplorerTable";
import { OpportunityWorkflowBar } from "@/components/insights/OpportunityWorkflowBar";
import { InvestigateWithAiButton } from "@/components/InvestigateWithAiButton";
import type { ScoreBreakdown } from "@/lib/semantic/opportunity-engine";

function safeJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default async function OpportunityDetailPage({
  params,
}: {
  params: Promise<{ siteId: string; id: string }>;
}) {
  const { siteId, id } = await params;
  const user = await getCurrentUser();

  let opp;
  let overview;
  let keywords;
  let pages;
  let technical;
  let ga4;
  let bing;

  try {
    await assertSiteAccess(user, siteId, "view_analytics");
    opp = await prisma.opportunity.findFirst({ where: { id, siteId } });
    if (!opp) notFound();

    [overview, keywords, pages, technical, ga4, bing] = await Promise.all([
      getSiteOverview(user, siteId, { days: 28, includeProvisional: false }),
      getKeywordIntelligence(user, siteId, { days: 28, limit: 60 }),
      getPageIntelligence(user, siteId, { days: 28, limit: 60 }),
      getTechnicalSeoSummary(user, siteId),
      getGa4Analytics(user, siteId, { days: 28 }).catch(() => null),
      getBingAnalytics(user, siteId, { days: 28 }).catch(() => null),
    ]);
  } catch {
    notFound();
  }

  const rca = await runSiteAnomalyDiagnosis({
    user,
    siteId,
    days: 28,
    overview,
    queries: keywords.rows,
    pages: pages.topPages,
    technical,
    ga4,
    bing,
    persistAlerts: false,
  });

  const score = safeJson<ScoreBreakdown>(opp.scoreBreakdownJson, {
    businessImpact: 50,
    magnitude: 50,
    confidence: 50,
    urgency: 50,
    strategicRelevance: 50,
    effortAdjustment: 0,
    finalScore: opp.priorityScore,
  });
  const evidence = safeJson<Record<string, unknown>>(opp.evidenceJson, {});
  const actions = safeJson<string[]>(opp.recommendedActionsJson, []);

  // Build clean table rows from affectedUrls or affectedQueries in evidence
  const affectedUrls = Array.isArray(evidence.affectedUrls)
    ? (evidence.affectedUrls as Array<Record<string, unknown>>)
    : [];
  const affectedQueries = Array.isArray(evidence.affectedQueries)
    ? (evidence.affectedQueries as Array<Record<string, unknown>>)
    : [];

  let tableTitle = "Affected Data Breakdown";
  let tableColumns: ExplorerColumn[] = [];
  let tableRows: ExplorerRow[] = [];

  if (affectedQueries.length > 0) {
    tableTitle = `Affected Queries (${affectedQueries.length})`;
    tableColumns = [
      { key: "query", label: "Top queries", align: "left" },
      { key: "clicks", label: "Clicks", align: "right", format: "number" },
      { key: "impressions", label: "Impressions", align: "right", format: "number" },
      { key: "position", label: "Position", align: "right", format: "position" },
      { key: "extra", label: "Context / Upside", align: "left" },
    ];
    tableRows = affectedQueries.map((q) => ({
      query: String(q.query ?? ""),
      clicks: Number(q.clicks ?? 0),
      impressions: Number(q.impressions ?? 0),
      position: Number(q.position ?? 0),
      extra:
        q.estGain !== undefined
          ? `+${q.estGain} est. clicks (${q.intent ?? "Query"})`
          : q.ctrPct !== undefined
            ? `CTR ${q.ctrPct}%`
            : String(q.format ?? q.intent ?? "—"),
    }));
  } else if (affectedUrls.length > 0) {
    tableTitle = `Affected Pages (${affectedUrls.length})`;
    tableColumns = [
      { key: "url", label: "Top pages", align: "left", format: "mono" },
      { key: "previous", label: "Previous", align: "right", format: "number" },
      { key: "current", label: "Current", align: "right", format: "number" },
      { key: "position", label: "Position", align: "right", format: "position" },
    ];
    tableRows = affectedUrls.map((u) => ({
      url: String(u.url ?? ""),
      previous: Number(u.prev ?? u.peakClicks ?? 0),
      current: Number(u.curr ?? u.recentClicks ?? u.sessions ?? 0),
      position: Number(u.position ?? 0),
    }));
  } else {
    tableTitle = "Top Pages Snapshot (28d)";
    tableColumns = [
      { key: "url", label: "Top pages", align: "left", format: "mono" },
      { key: "clicks", label: "Clicks", align: "right", format: "number" },
      { key: "impressions", label: "Impressions", align: "right", format: "number" },
      { key: "position", label: "Position", align: "right", format: "position" },
    ];
    tableRows = pages.topPages.slice(0, 20).map((p) => ({
      url: p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
      clicks: p.clicks,
      impressions: p.impressions,
      position: Number(p.weightedPosition.toFixed(1)),
    }));
  }

  const isPositive = opp.bucket === "RECENTLY_IMPROVED" || opp.opportunityType === "GROWTH_WIN";

  return (
    <div className="space-y-6">
      <SiteSubNav
        siteId={siteId}
        clientName={overview.site.clientName}
        hostname={overview.site.hostname}
        gscProperty={overview.site.gscProperty}
        openAlertsCount={overview.openAlerts.length}
        activeTab="insights"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href={`/sites/${siteId}/insights`}
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Insights
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-slate-900">{opp.title}</h1>
            <span
              className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                isPositive
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-amber-50 text-amber-900 border-amber-200"
              }`}
            >
              Score {opp.priorityScore}/100 · {opp.severity}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            {overview.provenance.dateRange} vs {overview.provenance.comparisonRange} ·{" "}
            {opp.potentialImpact}
          </p>
        </div>
        <InvestigateWithAiButton
          siteId={siteId}
          opportunityId={opp.id}
          moduleContext="insights"
          label="Explain & Investigate with AI"
          question={`Explain this insight "${opp.title}", test root cause hypotheses, and tell us what to prioritize first.`}
        />
      </div>

      {/* SECTION 1 (TOP): VISUAL TREND & ANOMALY HIGHLIGHT */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              1. Performance Trend &amp; Anomaly Highlight
            </h2>
            <p className="text-xs text-slate-500">
              Finalised daily trend comparing current window against prior baseline (provisional days excluded).
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs tabular-nums">
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold ${
                overview.deltas.clicksPct >= 0
                  ? "bg-emerald-50 text-emerald-800"
                  : "bg-rose-50 text-rose-800"
              }`}
            >
              {overview.deltas.clicksPct >= 0 ? (
                <TrendingUp className="h-3.5 w-3.5" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5" />
              )}
              GSC Clicks {overview.deltas.clicksPct >= 0 ? "+" : ""}
              {overview.deltas.clicksPct.toFixed(1)}%
            </span>
            {rca.corroboration.ga4SessionsDeltaPct !== null && (
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                GA4 Sessions {rca.corroboration.ga4SessionsDeltaPct >= 0 ? "+" : ""}
                {rca.corroboration.ga4SessionsDeltaPct}%
              </span>
            )}
          </div>
        </div>

        <TrendChart data={overview.dailySeries} />

        {/* Transparent Priority Score Breakdown */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-2 border-t border-slate-100 text-[11px] tabular-nums">
          <div className="p-2 rounded-lg bg-slate-50">
            <div className="text-slate-500">Business Impact (30%)</div>
            <div className="font-bold text-slate-900">{score.businessImpact}</div>
          </div>
          <div className="p-2 rounded-lg bg-slate-50">
            <div className="text-slate-500">Magnitude (20%)</div>
            <div className="font-bold text-slate-900">{score.magnitude}</div>
          </div>
          <div className="p-2 rounded-lg bg-slate-50">
            <div className="text-slate-500">Confidence (20%)</div>
            <div className="font-bold text-slate-900">{score.confidence}</div>
          </div>
          <div className="p-2 rounded-lg bg-slate-50">
            <div className="text-slate-500">Urgency (15%)</div>
            <div className="font-bold text-slate-900">{score.urgency}</div>
          </div>
          <div className="p-2 rounded-lg bg-slate-50">
            <div className="text-slate-500">Relevance (15%)</div>
            <div className="font-bold text-slate-900">{score.strategicRelevance}</div>
          </div>
          <div className="p-2 rounded-lg bg-teal-50">
            <div className="text-teal-700">Effort ({opp.effort})</div>
            <div className="font-bold text-teal-900">
              {score.effortAdjustment >= 0 ? "+" : ""}
              {score.effortAdjustment}
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2 (MIDDLE): DATA BREAKDOWN TABLE */}
      <div className="space-y-2">
        <h2 className="text-sm font-bold text-slate-900">
          2. Data Breakdown — What the Data Is Showing
        </h2>
        <DataExplorerTable
          title={tableTitle}
          siteId={siteId}
          days={28}
          columns={tableColumns}
          rows={tableRows}
          exportFilename={`vyuh-opportunity-${opp.opportunityType.toLowerCase()}.csv`}
        />
      </div>

      {/* SECTION 3 (BOTTOM): AI ROOT CAUSE ANALYSIS (RCA) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Bot className="h-4 w-4 text-teal-600" />
            3. AI Root Cause Analysis (Why This Happened)
          </h2>
          <span className="text-[11px] text-slate-500">
            Cross-checked across GSC · GA4 · Bing · Google Search Status
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <div className="text-[10px] font-semibold uppercase text-slate-400">
              Observed Pattern
            </div>
            <p className="text-slate-800 leading-relaxed">{opp.explanation}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200 space-y-1">
            <div className="text-[10px] font-semibold uppercase text-teal-700">
              Root Cause Diagnosis &amp; Cross-Platform Corroboration
            </div>
            <p className="text-slate-900 leading-relaxed">
              {rca.anomalies[0]?.whyItHappened ?? rca.corroboration.interpretation}
            </p>
            <p className="text-[11px] text-teal-800 pt-1">
              {rca.corroboration.interpretation}
            </p>
          </div>
        </div>

        {rca.anomalies.some((a) => a.externalContext && a.externalContext.length > 0) && (
          <div className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-200 space-y-1 text-xs">
            <div className="text-[10px] font-semibold uppercase text-indigo-800 flex items-center gap-1">
              <AlertTriangle className="h-3 w-3" /> External SERP / Google Update Context
            </div>
            {rca.anomalies
              .flatMap((a) => a.externalContext ?? [])
              .slice(0, 3)
              .map((ext, i) => (
                <a
                  key={i}
                  href={ext.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-indigo-800 hover:underline mr-4"
                >
                  <ExternalLink className="h-3 w-3" /> [{ext.source}] {ext.title}
                </a>
              ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-xs">
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900">Recommended Next Steps</div>
            {actions.map((a, i) => (
              <div key={i} className="flex items-start gap-2 text-slate-700">
                <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 mt-0.5 shrink-0" />
                <span>{a}</span>
              </div>
            ))}
          </div>
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-900">Verification Plan</div>
            <p className="text-slate-600 leading-relaxed">{opp.verificationPlan}</p>
          </div>
        </div>
      </div>

      {/* Interactive Workflow Bar */}
      <OpportunityWorkflowBar
        opportunityId={opp.id}
        initialStatus={opp.status}
        initialNotes={opp.notes}
      />
    </div>
  );
}
