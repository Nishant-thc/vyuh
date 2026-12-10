import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import {
  getContentDecayReport,
  getSiteOverview,
  getStrikingDistanceReport,
  getTechnicalSeoSummary,
} from "@/lib/semantic/queries";
import { getSeasonalFestiveIntelligence } from "@/lib/semantic/seasonal-festive";
import { listSiteTrackedGroups } from "@/lib/semantic/tracked-groups";
import { formatDeltaPercent, formatNumber, formatPercent, formatPosition } from "@/lib/utils";

export interface EvidenceCitation {
  source: string;
  dateRange: string;
  metric: string;
  value: string;
}

export interface LocalAiAnswer {
  answer: string;
  mode: "LOCAL_LLM" | "DATA_FIRST_FALLBACK";
  model: string;
  endpoint: string;
  citations: EvidenceCitation[];
  evidenceSummary: Record<string, unknown>;
}

/**
 * Builds a compact, strictly authoritative evidence bundle from our canonical
 * Supabase semantic layer for a single authorized site.
 */
export async function buildSiteEvidenceBundle(
  user: AuthContext,
  siteId: string,
  days = 28
) {
  await assertSiteAccess(user, siteId, "use_ai_mcp");

  const [overview, striking, decay, technical, seasonal, trackedSilos] =
    await Promise.all([
      getSiteOverview(user, siteId, { days, includeProvisional: false }),
      getStrikingDistanceReport(user, siteId, { days, limit: 8 }),
      getContentDecayReport(user, siteId, { limit: 8 }),
      getTechnicalSeoSummary(user, siteId),
      getSeasonalFestiveIntelligence(user, siteId),
      listSiteTrackedGroups(user, siteId, days),
    ]);

  const citations: EvidenceCitation[] = [
    {
      source: overview.provenance.source,
      dateRange: overview.provenance.dateRange,
      metric: "Finalised Clicks (vs previous period)",
      value: `${formatNumber(overview.current.clicks)} (${formatDeltaPercent(overview.deltas.clicksPct)})`,
    },
    {
      source: overview.provenance.source,
      dateRange: overview.provenance.dateRange,
      metric: "Impressions & Weighted Avg Position",
      value: `${formatNumber(overview.current.impressions)} impr · Pos ${formatPosition(overview.current.weightedPosition)} · CTR ${formatPercent(overview.current.ctr, 2)}`,
    },
    {
      source: "GSC Query Grain (Branded Split)",
      dateRange: overview.provenance.dateRange,
      metric: "Branded vs Non-Branded Clicks",
      value: `Branded ${formatNumber(overview.brandedSplit.branded.clicks)} · Non-Branded ${formatNumber(overview.brandedSplit.nonBranded.clicks)} · Hidden gap ${formatPercent(overview.hiddenTermGap.hiddenClicksShare)}`,
    },
    {
      source: "GSC URL Inspection",
      dateRange: "Latest inspection snapshot",
      metric: "Indexing & Canonicals",
      value: `${technical.summary.indexed}/${technical.summary.totalChecked} indexed · ${technical.summary.canonicalMismatches} canonical mismatch(es)`,
    },
  ];

  const evidenceSummary = {
    client: overview.site.clientName,
    hostname: overview.site.hostname,
    property: overview.site.gscProperty,
    dateRange: overview.provenance.dateRange,
    comparisonRange: overview.provenance.comparisonRange,
    provisionalNote: overview.provenance.provisionalDaysExcludedNote,
    headline: {
      clicks: overview.current.clicks,
      clicksDeltaPct: Number(overview.deltas.clicksPct.toFixed(1)),
      impressions: overview.current.impressions,
      ctrPct: Number((overview.current.ctr * 100).toFixed(2)),
      weightedPosition: Number(overview.current.weightedPosition.toFixed(2)),
    },
    brandedSplit: {
      brandedClicks: overview.brandedSplit.branded.clicks,
      nonBrandedClicks: overview.brandedSplit.nonBranded.clicks,
      hiddenClicksSharePct: Number((overview.hiddenTermGap.hiddenClicksShare * 100).toFixed(1)),
    },
    topBuckets: overview.buckets.slice(0, 5),
    topDecayingPages: decay.candidates.slice(0, 5),
    topStrikingDistance: striking.candidates.slice(0, 5),
    technicalSummary: technical.summary,
    openAlerts: overview.openAlerts.slice(0, 5).map((a) => ({
      severity: a.severity,
      title: a.title,
      summary: a.summary,
    })),
    seasonalAndFestive: {
      peakMonth: seasonal.peakMonth,
      troughMonth: seasonal.troughMonth,
      observedFestiveEvents: seasonal.observedEvents.slice(0, 4).map((e) => ({
        name: e.name,
        liftPct: Number(e.liftPct.toFixed(1)),
        verdict: e.verdict,
        aiInterpretation: e.aiInterpretation,
      })),
      upcomingEvents: seasonal.upcomingEvents.slice(0, 3),
    },
    customTrackedSilos: trackedSilos.groups.slice(0, 8).map((g) => ({
      name: g.name,
      groupType: g.groupType,
      clicks: g.current.clicks,
      clicksDeltaPct: Number(g.deltas.clicksPct.toFixed(1)),
      weightedPosition: Number(g.current.weightedPosition.toFixed(1)),
      quickWinsCount: g.quickWinsCount,
      earlyAlerts: g.earlyAlerts.map((a) => a.title),
    })),
  };

  return { citations, evidenceSummary, overview, striking, decay, technical, seasonal, trackedSilos };
}

function buildDeterministicFallbackAnswer(
  question: string,
  bundle: Awaited<ReturnType<typeof buildSiteEvidenceBundle>>
): string {
  const { overview, striking, decay, technical } = bundle;
  const topDecay = decay.candidates[0];
  const topStrike = striking.candidates[0];

  const lines = [
    `### Data-First Evidence Briefing — ${overview.site.clientName} (${overview.site.hostname})`,
    `**Question:** ${question}`,
    `**Provenance:** ${overview.provenance.source} · Window: \`${overview.provenance.dateRange}\` (latest 3 provisional days excluded)`,
    ``,
    `#### 1. Search Performance`,
    `- **Clicks:** ${formatNumber(overview.current.clicks)} (${formatDeltaPercent(overview.deltas.clicksPct)} vs ${overview.provenance.comparisonRange})`,
    `- **Impressions:** ${formatNumber(overview.current.impressions)} · **CTR:** ${formatPercent(overview.current.ctr, 2)} · **Weighted Avg Position:** ${formatPosition(overview.current.weightedPosition)}`,
    `- **Branded vs Non-Branded:** Branded ${formatNumber(overview.brandedSplit.branded.clicks)} clicks vs Non-Branded ${formatNumber(overview.brandedSplit.nonBranded.clicks)} clicks (Hidden/anonymised query gap: ${formatPercent(overview.hiddenTermGap.hiddenClicksShare)})`,
    ``,
    `#### 2. Key Risks & Technical Blockers`,
    `- **Open Alerts:** ${overview.openAlerts.length} open (${overview.openAlerts.map((a) => `[${a.severity}] ${a.title}`).join("; ") || "None"})`,
    `- **Indexing:** ${technical.summary.indexed}/${technical.summary.totalChecked} inspected URLs indexed; ${technical.summary.canonicalMismatches} canonical mismatch(es).`,
    topDecay
      ? `- **Top Decaying Page:** \`${topDecay.pageUrl}\` lost **${formatNumber(topDecay.lostClicks)} clicks** (-${topDecay.decayPercent.toFixed(1)}%).`
      : `- **Content Decay:** No material page decay detected in this period.`,
    ``,
    `#### 3. Top Growth Opportunity`,
    topStrike
      ? `- **Top Striking Distance Query:** \`${topStrike.query}\` at weighted pos **${formatPosition(topStrike.weightedPosition)}** (${formatNumber(topStrike.impressions)} impr) — estimated **+${formatNumber(topStrike.estimatedIncrementalClicks)} incremental clicks** if moved into Top 3.`
      : `- No striking distance queries met the impressions threshold.`,
  ];

  return lines.join("\n");
}

/**
 * Answers a user question using a Local LLM (Ollama / LM Studio / vLLM via OpenAI-compatible API)
 * strictly grounded in the Supabase semantic evidence bundle. Falls back gracefully to a
 * deterministic evidence briefing if the local LLM daemon is offline.
 */
export async function askLocalLlmAnalyst(params: {
  user: AuthContext;
  siteId: string;
  question: string;
  days?: number;
}): Promise<LocalAiAnswer> {
  const endpoint =
    process.env.LOCAL_LLM_BASE_URL?.replace(/\/$/, "") || "http://localhost:11434/v1";
  const model = process.env.LOCAL_LLM_MODEL || "llama3.1";

  const bundle = await buildSiteEvidenceBundle(
    params.user,
    params.siteId,
    params.days ?? 28
  );

  const systemPrompt = [
    "You are the O+ SEO Intelligence Analyst running on a private local LLM.",
    "STRICT DATA-FIRST RULES:",
    "1. Use ONLY the numbers, URLs, queries, and alerts provided in the JSON evidence bundle.",
    "2. Never invent metrics, traffic numbers, or causes not supported by the evidence.",
    "3. Always cite the exact date window and note that provisional GSC days are excluded.",
    "4. Structure your answer clearly with Executive Summary, Supporting Evidence, and Priority Actions.",
  ].join("\n");

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);

    const res = await fetch(`${endpoint}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.LOCAL_LLM_API_KEY
          ? { Authorization: `Bearer ${process.env.LOCAL_LLM_API_KEY}` }
          : {}),
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `EVIDENCE BUNDLE:\n${JSON.stringify(bundle.evidenceSummary, null, 2)}\n\nUSER QUESTION:\n${params.question}`,
          },
        ],
      }),
    });
    clearTimeout(timer);

    if (res.ok) {
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content?.trim();
      if (content) {
        return {
          answer: content,
          mode: "LOCAL_LLM",
          model,
          endpoint,
          citations: bundle.citations,
          evidenceSummary: bundle.evidenceSummary,
        };
      }
    }
  } catch {
    // Local LLM daemon not running locally -> serve deterministic data-first briefing
  }

  return {
    answer: buildDeterministicFallbackAnswer(params.question, bundle),
    mode: "DATA_FIRST_FALLBACK",
    model: `${model} (offline — showing verified evidence engine)`,
    endpoint,
    citations: bundle.citations,
    evidenceSummary: bundle.evidenceSummary,
  };
}
