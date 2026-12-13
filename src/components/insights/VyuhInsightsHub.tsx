"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Bot,
  Building2,
  Compass,
  FileUp,
  Layers,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Zap,
} from "lucide-react";
import { Insights12Grid } from "@/components/Insights12Grid";
import type { getSiteAll12Insights } from "@/lib/semantic/insights";
import type { ScoreBreakdown } from "@/lib/semantic/opportunity-engine";

type SiteAll12Insights = Awaited<ReturnType<typeof getSiteAll12Insights>>;

export interface OpportunityItem {
  id: string;
  title: string;
  bucket: string;
  opportunityType: string;
  priorityScore: number;
  scoreBreakdown: ScoreBreakdown;
  severity: string;
  effort: string;
  confidence: string;
  context: Record<string, unknown>;
  evidence: Record<string, unknown>;
  explanation: string;
  recommendedActions: string[];
  potentialImpact: string;
  verificationPlan: string;
  status: string;
  dueDate: string | null;
  notes: string | null;
  dismissReason: string | null;
}

export interface ClassifiedQueryItem {
  id: string;
  query: string;
  brandClassification: string;
  competitorName: string | null;
  primaryIntent: string;
  funnelStage: string;
  queryArchetypes: string[];
  topicCategory: string;
  audiencePersona: string;
  businessRelevance: string;
  commercialPriority: string;
  geoIntent: string;
  geoEntity: string | null;
  problemJourney: string;
  querySpecificity: string;
  modifiers: string[];
  recommendedFormat: string;
  lifecycleStage: string;
  confidence: number;
  manuallyVerified: boolean;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface PromptItem {
  id: string;
  promptText: string;
  sourceQueries: string[];
  sourceOfDiscovery: string;
  brandClassification: string;
  competitorAssociated: boolean;
  primaryIntent: string;
  funnelStage: string;
  queryArchetype: string;
  topic: string;
  country: string | null;
  totalImpressions: number;
  totalClicks: number;
  avgPosition: number;
  mappedUrl: string | null;
  suggestedGroundingQuery: string | null;
  status: string;
  notes: string | null;
}

export interface VyuhInsightsHubProps {
  siteId: string;
  clientName: string;
  hostname: string;
  insights12: SiteAll12Insights;
  opportunities: {
    dateRange: string;
    comparisonRange: string;
    total: number;
    buckets: Record<string, OpportunityItem[]>;
    all: OpportunityItem[];
  };
  aiVisibility: {
    measurementBoundaryNotice: string;
    accessibility: {
      hasData: boolean;
      totalBotRequests: number;
      totalAiBotRequests: number;
      totalAiErrors: number;
      byPurpose: Array<{ purpose: string; requests: number; status2xx: number; status4xx5xx: number }>;
      byBot: Array<{ provider: string; botName: string; purpose: string; requests: number; verified: boolean; errorRatePct: number }>;
    };
    platformVisibility: {
      googleGenerativeAi: {
        available: boolean;
        note: string;
        clicks: number;
        impressions: number;
        ctr: number;
      };
      bingAiPerformance: {
        available: boolean;
        sampledNote: string;
        totalCitations: number;
        citedPagesCount: number;
        topGroundingQueries: Array<{ id: string; groundingQuery: string; citationCount: number; intent: string | null; topic: string | null }>;
        topCitedPages: Array<{ id: string; pageUrl: string; citationCount: number }>;
      };
    };
    businessOutcomes: {
      hasData: boolean;
      aiReferralSessions: number;
      aiReferralKeyEvents: number;
      referrers: Array<{ sourceMedium: string; sessions: number; keyEvents: number; deltaPct: number }>;
      note: string;
    };
    discrepancies: Array<{ code: string; title: string; severity: string; explanation: string; recommendation: string }>;
  };
  agency: {
    authorizedSiteCount: number;
    totalActiveOpportunities: number;
    crossClientPatterns: Array<{
      patternType: string;
      title: string;
      affectedSiteCount: number;
      affectedClients: string[];
      summary: string;
      recommendedAgencyPlaybook: string;
    }>;
    peerBenchmarks: Array<{
      cohortName: string;
      siteCount: number;
      eligible: boolean;
      note: string;
      medianCtrPct?: number;
      medianPosition?: number;
      medianClicksDeltaPct?: number;
    }>;
    accountHealthSummary: Array<{
      siteId: string;
      clientName: string;
      hostname: string;
      clicks: number;
      clicksDeltaPct: number;
      openAlertsCount: number;
      contentGapPrompts: number;
      crawlerErrors: number;
      syncStatus: string;
    }>;
  };
}

type HubTab = "overview" | "explore" | "ai" | "agency";
type SignalFilter = "all" | "positive" | "negative";

function isPositiveOpportunity(opp: OpportunityItem): boolean {
  return (
    opp.bucket === "RECENTLY_IMPROVED" ||
    opp.bucket === "GROWTH" ||
    opp.opportunityType === "GROWTH_WIN" ||
    opp.opportunityType === "STRIKING_DISTANCE"
  );
}

export function VyuhInsightsHub(props: VyuhInsightsHubProps) {
  const router = useRouter();
  const [tab, setTab] = useState<HubTab>("overview");
  const [signalFilter, setSignalFilter] = useState<SignalFilter>("all");
  const [bingImportStatus, setBingImportStatus] = useState<string | null>(null);
  const [bingImporting, setBingImporting] = useState(false);

  const visibleOpportunities = useMemo(() => {
    const active = props.opportunities.all.filter((o) => o.status !== "DISMISSED");
    if (signalFilter === "positive") return active.filter(isPositiveOpportunity);
    if (signalFilter === "negative") return active.filter((o) => !isPositiveOpportunity(o));
    return active;
  }, [props.opportunities.all, signalFilter]);

  async function handleBingCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBingImporting(true);
    setBingImportStatus(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetch("/api/ai-visibility/bing-import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            siteId: props.siteId,
            filename: file.name,
            csvContent: String(reader.result ?? ""),
          }),
        });
        const json = (await res.json()) as { ok?: boolean; rowCount?: number; error?: string };
        if (json.ok) {
          setBingImportStatus(`Imported ${json.rowCount ?? 0} Bing AI Performance row(s) from ${file.name}.`);
          router.refresh();
        } else {
          setBingImportStatus(json.error ?? "Import failed.");
        }
      } finally {
        setBingImporting(false);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  return (
    <div className="space-y-5">
      {/* Consistent Top Quick-Filtration Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "overview", label: `Priority Opportunities (${props.opportunities.total})`, icon: Zap },
              { id: "explore", label: "Explore Insights (60+)", icon: Compass },
              { id: "ai", label: "AI Visibility", icon: Bot },
              { id: "agency", label: `Agency Intelligence (${props.agency.authorizedSiteCount})`, icon: Building2 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "bg-slate-900 text-white"
                    : "bg-white border border-slate-200 text-slate-700 hover:border-teal-500 hover:text-teal-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* All / Positive / Negative Signal Filter */}
        {tab === "overview" && (
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            {(
              [
                { id: "all", label: "All" },
                { id: "positive", label: "Positive" },
                { id: "negative", label: "Negative" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSignalFilter(f.id)}
                className={`px-3 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  signalFilter === f.id
                    ? f.id === "positive"
                      ? "bg-emerald-600 text-white"
                      : f.id === "negative"
                        ? "bg-rose-600 text-white"
                        : "bg-teal-600 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* TAB 1: PRIORITY OPPORTUNITIES — CONSISTENT 3-COL CARD GRID */}
      {tab === "overview" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleOpportunities.length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3 bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              No {signalFilter === "all" ? "" : `${signalFilter} `}opportunities matched in this window.
            </div>
          ) : (
            visibleOpportunities.map((opp) => {
              const positive = isPositiveOpportunity(opp);
              return (
                <Link
                  key={opp.id}
                  href={`/sites/${props.siteId}/insights/opportunity/${opp.id}`}
                  className="group bg-white border border-slate-200 hover:border-teal-500 rounded-xl p-5 shadow-2xs transition-all flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                          positive
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : "bg-rose-50 text-rose-800 border-rose-200"
                        }`}
                      >
                        {positive ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : (
                          <TrendingDown className="h-3 w-3" />
                        )}
                        {positive ? "Positive / Growth" : "Negative / Risk"}
                      </span>
                      <span className="text-[11px] font-bold tabular-nums text-teal-700">
                        {opp.priorityScore}/100
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-slate-900 group-hover:text-teal-800 leading-snug">
                      {opp.title}
                    </h3>
                    <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                      {opp.explanation}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-600 truncate font-medium">
                      {opp.potentialImpact}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-teal-700 shrink-0">
                      Full Report <ArrowRight className="h-3 w-3" />
                    </span>
                  </div>
                </Link>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: EXPLORE INSIGHTS (60+ EXISTING CARDS PRESERVED) */}
      {tab === "explore" && <Insights12Grid data={props.insights12} />}

      {/* TAB 3: AI VISIBILITY (STRICT 3-LAYER CARD VIEW) */}
      {tab === "ai" && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
            <span>{props.aiVisibility.measurementBoundaryNotice}</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">1. Accessibility (Cloudflare)</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600">Bot Access</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <div className="text-[10px] text-slate-500">AI Bot Requests</div>
                  <div className="text-lg font-bold tabular-nums">{props.aiVisibility.accessibility.totalAiBotRequests.toLocaleString()}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <div className="text-[10px] text-slate-500">4xx / 5xx Errors</div>
                  <div className="text-lg font-bold tabular-nums text-rose-700">{props.aiVisibility.accessibility.totalAiErrors.toLocaleString()}</div>
                </div>
              </div>
              <div className="space-y-1 text-[11px]">
                {props.aiVisibility.accessibility.byPurpose.length === 0 ? (
                  <p className="text-slate-500">Connect Cloudflare logs to inspect AI Training vs Search Discovery vs User Retrieval bots.</p>
                ) : (
                  props.aiVisibility.accessibility.byPurpose.map((p) => (
                    <div key={p.purpose} className="flex justify-between">
                      <span className="text-slate-700">{p.purpose.replace(/_/g, " ")}</span>
                      <span className="font-semibold tabular-nums">{p.requests.toLocaleString()}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">2. Platform Visibility</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-teal-50 text-teal-800">GSC + Bing AI</span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 text-xs space-y-1">
                <div className="font-semibold text-slate-800">Google Generative AI Search</div>
                <div className="text-[11px] text-slate-600">
                  {props.aiVisibility.platformVisibility.googleGenerativeAi.available
                    ? `${props.aiVisibility.platformVisibility.googleGenerativeAi.clicks} clicks · ${props.aiVisibility.platformVisibility.googleGenerativeAi.impressions.toLocaleString()} impressions`
                    : props.aiVisibility.platformVisibility.googleGenerativeAi.note}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-50 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">Bing AI Performance</span>
                  <span className="font-bold tabular-nums text-teal-700">
                    {props.aiVisibility.platformVisibility.bingAiPerformance.totalCitations.toLocaleString()} citations
                  </span>
                </div>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-teal-600 text-white text-[11px] font-semibold hover:bg-teal-700 cursor-pointer">
                  <FileUp className="h-3.5 w-3.5" />
                  {bingImporting ? "Importing…" : "Import Bing AI CSV"}
                  <input type="file" accept=".csv,.tsv" onChange={handleBingCsvUpload} className="hidden" />
                </label>
                {bingImportStatus && <div className="text-[11px] text-teal-800">{bingImportStatus}</div>}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">3. Business Outcomes (GA4)</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">AI Referrals</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <div className="text-[10px] text-slate-500">AI Referral Sessions</div>
                  <div className="text-lg font-bold tabular-nums text-emerald-700">{props.aiVisibility.businessOutcomes.aiReferralSessions.toLocaleString()}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <div className="text-[10px] text-slate-500">AI Key Events</div>
                  <div className="text-lg font-bold tabular-nums">{props.aiVisibility.businessOutcomes.aiReferralKeyEvents.toLocaleString()}</div>
                </div>
              </div>
              <p className="text-[10px] text-slate-500">{props.aiVisibility.businessOutcomes.note}</p>
            </div>
          </div>

          {props.aiVisibility.discrepancies.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {props.aiVisibility.discrepancies.map((d) => (
                <div key={d.code} className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs text-xs space-y-1.5">
                  <div className="font-semibold text-slate-900">{d.title}</div>
                  <p className="text-slate-600">{d.explanation}</p>
                  <p className="text-teal-800 font-medium">Recommendation: {d.recommendation}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: AGENCY INTELLIGENCE */}
      {tab === "agency" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Layers className="h-4 w-4 text-teal-600" /> Cross-Client Recurring Patterns
              </h2>
              {props.agency.crossClientPatterns.length === 0 ? (
                <p className="text-xs text-slate-500">No recurring cross-client patterns detected yet.</p>
              ) : (
                props.agency.crossClientPatterns.map((pat) => (
                  <div key={pat.patternType} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1">
                    <div className="font-semibold text-slate-900">{pat.title}</div>
                    <div className="text-[11px] text-slate-500">Accounts: {pat.affectedClients.join(", ")}</div>
                    <p className="text-teal-800 font-medium">Playbook: {pat.recommendedAgencyPlaybook}</p>
                  </div>
                ))
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <TrendingUp className="h-4 w-4 text-teal-600" /> Peer Cohort Benchmarking (Min 5 Sites)
              </h2>
              {props.agency.peerBenchmarks.map((b) => (
                <div key={b.cohortName} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                  <div className="font-semibold text-slate-900">{b.cohortName} ({b.siteCount} sites)</div>
                  <p className="text-slate-600 text-[11px]">{b.note}</p>
                  {b.eligible && (
                    <div className="grid grid-cols-3 gap-2 pt-1 tabular-nums">
                      <div><span className="text-[10px] text-slate-500 block">Median CTR</span><strong>{b.medianCtrPct}%</strong></div>
                      <div><span className="text-[10px] text-slate-500 block">Median Pos</span><strong>{b.medianPosition}</strong></div>
                      <div><span className="text-[10px] text-slate-500 block">Median Delta</span><strong>{b.medianClicksDeltaPct}%</strong></div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 text-[11px]">
                  <th className="py-2.5 px-3">Authorised Client</th>
                  <th className="py-2.5 px-3 text-right">Clicks (28d)</th>
                  <th className="py-2.5 px-3 text-right">Delta</th>
                  <th className="py-2.5 px-3 text-right">Open Alerts</th>
                  <th className="py-2.5 px-3 text-right">Prompt Gaps</th>
                  <th className="py-2.5 px-3 text-right">Crawler Errors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {props.agency.accountHealthSummary.map((acc) => (
                  <tr key={acc.siteId} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3">
                      <Link href={`/sites/${acc.siteId}/insights`} className="font-semibold text-teal-700 hover:underline">
                        {acc.clientName}
                      </Link>
                      <div className="text-[10px] text-slate-400">{acc.hostname}</div>
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold">{acc.clicks.toLocaleString()}</td>
                    <td className={`py-2 px-3 text-right tabular-nums font-semibold ${acc.clicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                      {acc.clicksDeltaPct >= 0 ? "+" : ""}{acc.clicksDeltaPct}%
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">{acc.openAlertsCount}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{acc.contentGapPrompts}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{acc.crawlerErrors}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
