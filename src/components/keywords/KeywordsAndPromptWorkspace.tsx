"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  HelpCircle,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
} from "lucide-react";
import { KeywordFilterTable } from "@/components/KeywordFilterTable";
import type { getKeywordIntelligence } from "@/lib/semantic/queries";
import type {
  ClassifiedQueryItem,
  PromptItem,
} from "@/components/insights/VyuhInsightsHub";

type KeywordIntelRow = Awaited<ReturnType<typeof getKeywordIntelligence>>["rows"][number];

export function KeywordsAndPromptWorkspace({
  siteId,
  keywordRows,
  queryTags,
  promptLibrary,
}: {
  siteId: string;
  keywordRows: KeywordIntelRow[];
  queryTags: {
    totalQueries: number;
    ruleVersion: string;
    byBrand: Array<{ label: string; count: number; clicks: number; impressions: number }>;
    byIntent: Array<{ label: string; count: number; clicks: number; impressions: number }>;
    byFunnel: Array<{ label: string; count: number; clicks: number; impressions: number }>;
    items: ClassifiedQueryItem[];
  };
  promptLibrary: {
    total: number;
    counts: {
      informational: number;
      commercial: number;
      transactional: number;
      branded: number;
      competitor: number;
      contentGaps: number;
      covered: number;
    };
    items: PromptItem[];
  };
}) {
  const router = useRouter();
  const [subTab, setSubTab] = useState<"positions" | "intelligence" | "prompts">("positions");

  // Query Intelligence filters
  const [qSearch, setQSearch] = useState("");
  const [qBrand, setQBrand] = useState("ALL");
  const [qIntent, setQIntent] = useState("ALL");
  const [qArchetype, setQArchetype] = useState("ALL");
  const [qGeo, setQGeo] = useState("ALL");
  const [reclassifying, setReclassifying] = useState(false);

  // Prompt Library filters
  const [promptFilter, setPromptFilter] = useState("all");
  const [generatingPrompts, setGeneratingPrompts] = useState(false);

  const filteredQueries = useMemo(() => {
    const s = qSearch.trim().toLowerCase();
    return queryTags.items.filter((it) => {
      if (qBrand !== "ALL" && it.brandClassification !== qBrand) return false;
      if (qIntent !== "ALL" && it.primaryIntent !== qIntent) return false;
      if (qArchetype !== "ALL" && !it.queryArchetypes.includes(qArchetype)) return false;
      if (qGeo === "LOCAL_ONLY" && it.geoIntent === "Global") return false;
      if (s && !it.query.toLowerCase().includes(s) && !(it.geoEntity ?? "").toLowerCase().includes(s)) {
        return false;
      }
      return true;
    });
  }, [queryTags.items, qSearch, qBrand, qIntent, qArchetype, qGeo]);

  const filteredPrompts = useMemo(() => {
    return promptLibrary.items.filter((p) => {
      if (promptFilter === "informational") return p.primaryIntent === "Informational" || p.primaryIntent === "Research";
      if (promptFilter === "commercial") return p.primaryIntent === "Commercial Investigation" || p.primaryIntent === "Comparison";
      if (promptFilter === "transactional") return p.primaryIntent === "Transactional" || p.primaryIntent === "Local";
      if (promptFilter === "branded") return p.brandClassification.startsWith("Brand") || p.primaryIntent === "Navigational";
      if (promptFilter === "competitor") return p.competitorAssociated;
      if (promptFilter === "gaps") return p.status === "CONTENT_GAP" || !p.mappedUrl;
      if (promptFilter === "covered") return Boolean(p.mappedUrl) && p.status !== "DISMISSED";
      return p.status !== "DISMISSED";
    });
  }, [promptLibrary.items, promptFilter]);

  async function runReclassify() {
    setReclassifying(true);
    try {
      await fetch("/api/classify/queries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteId, days: 90 }),
      });
      router.refresh();
    } finally {
      setReclassifying(false);
    }
  }

  async function regeneratePrompts() {
    setGeneratingPrompts(true);
    try {
      await fetch("/api/prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteId, action: "generate" }),
      });
      router.refresh();
    } finally {
      setGeneratingPrompts(false);
    }
  }

  async function updatePromptStatus(id: string, status: string) {
    await fetch("/api/prompts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {/* Sub-tab Switcher inside Keywords & Prompt */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: "positions", label: `Keywords & Positions (${keywordRows.length})`, icon: KeyRound },
            { id: "intelligence", label: `Query Intelligence (${queryTags.totalQueries})`, icon: Tag },
            { id: "prompts", label: `Prompt Library (${promptLibrary.total})`, icon: HelpCircle },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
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

      {/* Sub-tab 1: Keywords & Positions */}
      {subTab === "positions" && <KeywordFilterTable rows={keywordRows} />}

      {/* Sub-tab 2: Query Intelligence (22-Dim Tagging) */}
      {subTab === "intelligence" && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Multi-Dimensional Query Intelligence ({queryTags.totalQueries} tagged queries · {queryTags.ruleVersion})
              </h2>
              <p className="text-xs text-slate-500">
                Deterministic tagging across Brand, Intent, Funnel Stage, Query Type (Comparison, Best-of, Pricing, City/Geo, How-to), Topic &amp; Commercial Priority.
              </p>
            </div>
            <button
              type="button"
              onClick={runReclassify}
              disabled={reclassifying}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              {reclassifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Refresh Tags
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1.5">
              <div className="text-[10px] font-semibold uppercase text-slate-400">By Brand Association</div>
              {queryTags.byBrand.slice(0, 5).map((b) => (
                <div key={b.label} className="flex justify-between">
                  <span className="text-slate-700">{b.label}</span>
                  <span className="tabular-nums font-semibold text-slate-900">{b.count} ({b.clicks} clicks)</span>
                </div>
              ))}
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1.5">
              <div className="text-[10px] font-semibold uppercase text-slate-400">By Search Intent</div>
              {queryTags.byIntent.slice(0, 5).map((b) => (
                <div key={b.label} className="flex justify-between">
                  <span className="text-slate-700">{b.label}</span>
                  <span className="tabular-nums font-semibold text-slate-900">{b.count} ({b.impressions.toLocaleString()} impr)</span>
                </div>
              ))}
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-1.5">
              <div className="text-[10px] font-semibold uppercase text-slate-400">By Funnel Stage</div>
              {queryTags.byFunnel.slice(0, 5).map((b) => (
                <div key={b.label} className="flex justify-between">
                  <span className="text-slate-700">{b.label}</span>
                  <span className="tabular-nums font-semibold text-slate-900">{b.count} queries</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={qSearch}
                onChange={(e) => setQSearch(e.target.value)}
                placeholder="Search query or city..."
                className="pl-8 pr-3 py-1 rounded-lg border border-slate-200 text-xs w-48"
              />
            </div>
            <select value={qBrand} onChange={(e) => setQBrand(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1">
              <option value="ALL">All Brand Types</option>
              {queryTags.byBrand.map((b) => (
                <option key={b.label} value={b.label}>{b.label} ({b.count})</option>
              ))}
            </select>
            <select value={qIntent} onChange={(e) => setQIntent(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1">
              <option value="ALL">All Intents</option>
              {queryTags.byIntent.map((b) => (
                <option key={b.label} value={b.label}>{b.label} ({b.count})</option>
              ))}
            </select>
            <select value={qArchetype} onChange={(e) => setQArchetype(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1">
              <option value="ALL">All Query Types</option>
              {["Comparison", "Best-of", "Top-list", "Pricing", "Cost", "Review", "Alternatives", "Location", "How-to", "Statistics", "Trends", "Templates", "Guide"].map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
            <select value={qGeo} onChange={(e) => setQGeo(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1">
              <option value="ALL">All Geographies</option>
              <option value="LOCAL_ONLY">City / Country / Near Me Only</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 text-[11px]">
                  <th className="py-2.5 px-3">Top queries</th>
                  <th className="py-2.5 px-2.5">Brand</th>
                  <th className="py-2.5 px-2.5">Intent &amp; Funnel</th>
                  <th className="py-2.5 px-2.5">Query Type</th>
                  <th className="py-2.5 px-2.5">Geo / Format</th>
                  <th className="py-2.5 px-2.5">Priority</th>
                  <th className="py-2.5 px-2.5 text-right">Clicks</th>
                  <th className="py-2.5 px-2.5 text-right">Impressions</th>
                  <th className="py-2.5 px-3 text-right">Position</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredQueries.slice(0, 80).map((it) => (
                  <tr key={it.id} className="hover:bg-slate-50/70">
                    <td className="py-2 px-3 font-medium text-slate-900 max-w-[220px] truncate" title={it.query}>
                      {it.query}
                    </td>
                    <td className="py-2 px-2.5">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-medium">
                        {it.brandClassification}
                      </span>
                    </td>
                    <td className="py-2 px-2.5">
                      <div className="font-medium text-teal-800">{it.primaryIntent}</div>
                      <div className="text-[10px] text-slate-400">{it.funnelStage}</div>
                    </td>
                    <td className="py-2 px-2.5">
                      <div className="flex flex-wrap gap-1">
                        {it.queryArchetypes.slice(0, 2).map((a) => (
                          <span key={a} className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px]">
                            {a}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-2 px-2.5">
                      <div className="text-slate-700">{it.geoEntity ? `${it.geoIntent}: ${it.geoEntity}` : "Global"}</div>
                      <div className="text-[10px] text-slate-400">{it.recommendedFormat}</div>
                    </td>
                    <td className="py-2 px-2.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          it.commercialPriority === "Very High"
                            ? "bg-emerald-50 text-emerald-800"
                            : it.commercialPriority === "High"
                              ? "bg-teal-50 text-teal-800"
                              : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {it.commercialPriority}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 text-right tabular-nums font-semibold">{it.clicks}</td>
                    <td className="py-2 px-2.5 text-right tabular-nums text-slate-600">{it.impressions.toLocaleString()}</td>
                    <td className="py-2 px-3 text-right tabular-nums text-slate-600">
                      {it.position > 0 ? it.position.toFixed(1) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 3: Prompt Opportunity Library */}
      {subTab === "prompts" && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Prompt Opportunity Library ({promptLibrary.total} customer questions)
              </h2>
              <p className="text-xs text-slate-500">
                Research &amp; planning library derived deterministically from real client GSC queries. Does not run automated prompts against external AI platforms.
              </p>
            </div>
            <button
              type="button"
              onClick={regeneratePrompts}
              disabled={generatingPrompts}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              {generatingPrompts ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Generate from GSC Queries
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 text-xs">
            {[
              { id: "all", label: `All (${promptLibrary.total})` },
              { id: "gaps", label: `Content Gaps (${promptLibrary.counts.contentGaps})` },
              { id: "covered", label: `Covered (${promptLibrary.counts.covered})` },
              { id: "commercial", label: `Commercial (${promptLibrary.counts.commercial})` },
              { id: "transactional", label: `Transactional (${promptLibrary.counts.transactional})` },
              { id: "informational", label: `Informational (${promptLibrary.counts.informational})` },
              { id: "branded", label: `Branded (${promptLibrary.counts.branded})` },
              { id: "competitor", label: `Competitor (${promptLibrary.counts.competitor})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setPromptFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                  promptFilter === f.id
                    ? "bg-teal-600 text-white border-teal-600"
                    : "bg-white text-slate-700 border-slate-200 hover:border-teal-400"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 text-[11px]">
                  <th className="py-2.5 px-3">Customer Question / Prompt</th>
                  <th className="py-2.5 px-2.5">Intent &amp; Funnel</th>
                  <th className="py-2.5 px-2.5">Mapped URL / Coverage</th>
                  <th className="py-2.5 px-2.5 text-right">Impressions</th>
                  <th className="py-2.5 px-3 text-right">Workflow</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPrompts.slice(0, 80).map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 max-w-[340px]">
                      <div className="font-medium text-slate-900">{p.promptText}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Source query: {p.sourceQueries.join(", ") || p.sourceOfDiscovery}
                        {p.suggestedGroundingQuery && (
                          <span className="ml-2 text-indigo-600">
                            · Suggested Bing grounding match: &ldquo;{p.suggestedGroundingQuery}&rdquo;
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5">
                      <div className="font-medium text-teal-800">{p.primaryIntent}</div>
                      <div className="text-[10px] text-slate-400">{p.funnelStage} · {p.queryArchetype}</div>
                    </td>
                    <td className="py-2.5 px-2.5 max-w-[200px]">
                      {p.mappedUrl ? (
                        <span className="font-mono text-[11px] text-emerald-700 truncate block" title={p.mappedUrl}>
                          {p.mappedUrl.replace(/^https?:\/\/[^/]+/, "") || "/"}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 text-[10px] font-semibold">
                          Content Gap
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums font-semibold">
                      {p.totalImpressions.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <select
                        value={p.status}
                        onChange={(e) => updatePromptStatus(p.id, e.target.value)}
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px]"
                      >
                        {["SUGGESTED", "NEEDS_REVIEW", "APPROVED", "MAPPED", "CONTENT_GAP", "IN_PROGRESS", "COVERED", "DISMISSED"].map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                    </td>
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
