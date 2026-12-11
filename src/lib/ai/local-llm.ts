import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import {
  getContentDecayReport,
  getKeywordIntelligence,
  getPageIntelligence,
  getSiteOverview,
  getStrikingDistanceReport,
  getTechnicalSeoSummary,
} from "@/lib/semantic/queries";
import { getBingAnalytics, getGa4Analytics } from "@/lib/semantic/analytics";
import { getSiteAiVisibilityReport } from "@/lib/semantic/ai-visibility";
import { getSeasonalFestiveIntelligence } from "@/lib/semantic/seasonal-festive";
import { listSiteTrackedGroups } from "@/lib/semantic/tracked-groups";
import { fetchInternetRcaEvidence, type InternetRcaResult } from "@/lib/ai/web-rca";
import {
  detectAndAlertSiloIntentShifts,
  type DetectedIntentShift,
} from "@/lib/semantic/intent-shift-detector";
import {
  populateUploadedTemplate,
  type PopulatedTemplateTable,
  type UploadedTemplate,
} from "@/lib/ai/template-filler";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";

export interface EvidenceCitation {
  source: string;
  dateRange: string;
  metric: string;
  value: string;
}

export interface ExecutionStep {
  step: string;
  source: string;
  status: "ok" | "skipped";
  detail: string;
}

export interface LocalAiAnswer {
  answer: string;
  mode: "LOCAL_LLM" | "DATA_FIRST_FALLBACK";
  model: string;
  endpoint: string;
  citations: EvidenceCitation[];
  evidenceSummary: Record<string, unknown>;
  executionPlan: ExecutionStep[];
  webRca: InternetRcaResult | null;
  populatedTable: PopulatedTemplateTable | null;
}

/**
 * Reverse-engineers any natural-language user question into:
 * - resolved time window (days)
 * - exact APIs, DB tables, and live Internet RCA sources to invoke
 */
export function reverseEngineerQuestion(question: string, defaultDays = 28) {
  const q = question.toLowerCase();

  let days = defaultDays;
  const dayMatch = /(\d+)\s*(day|days|d)\b/.exec(q);
  if (dayMatch) {
    days = Math.min(480, Math.max(7, Number(dayMatch[1]) || defaultDays));
  } else if (/last week|past week|7d/.test(q)) {
    days = 7;
  } else if (/quarter|90\s*days|3\s*months/.test(q)) {
    days = 90;
  } else if (/6\s*months|180\s*days/.test(q)) {
    days = 180;
  } else if (/year|12\s*months|yoy|365/.test(q)) {
    days = 365;
  }

  const wantsRca =
    /rca|root cause|why|drop|declin|fall|crash|down|lost|update|algorithm|core|spam|google|outage|volatil|dip|spike|competitor|news|internet|web/.test(
      q
    );
  const wantsGa4 =
    /ga4|analytics|session|user|channel|landing|revenue|conversion|event|404|traffic|drop|rca|template|report|overview|summary/.test(
      q
    );
  const wantsBing =
    /bing|webmaster|crawl|backlink|inbound|index|all|overview|summary|template|report/.test(q);
  const wantsAiCrawlers =
    /ai|llm|chatgpt|gptbot|claude|perplexity|gemini|copilot|bot|crawler|citation|cloudflare/.test(
      q
    );
  const wantsQueriesPages =
    /query|queries|keyword|page|url|rank|position|ctr|click|impression|decay|striking|cannibal|drop|rca|template|report/.test(
      q
    );

  return {
    days,
    wantsRca,
    wantsGa4,
    wantsBing,
    wantsAiCrawlers,
    wantsQueriesPages,
  };
}

/**
 * Builds a comprehensive, strictly authoritative multi-API evidence bundle from our
 * canonical Supabase semantic layer + optional live Internet RCA for a single authorized site.
 */
export async function buildSiteEvidenceBundle(
  user: AuthContext,
  siteId: string,
  days = 28,
  options?: {
    question?: string;
    templateFile?: UploadedTemplate | null;
  }
) {
  await assertSiteAccess(user, siteId, "use_ai_mcp");

  const planFlags = reverseEngineerQuestion(options?.question ?? "", days);
  const effectiveDays = planFlags.days;
  const executionPlan: ExecutionStep[] = [];

  const [
    overview,
    striking,
    decay,
    technical,
    seasonal,
    trackedSilos,
    keywords,
    pages,
    ga4,
    bing,
    aiVis,
  ] = await Promise.all([
    getSiteOverview(user, siteId, { days: effectiveDays, includeProvisional: false }),
    getStrikingDistanceReport(user, siteId, { days: effectiveDays, limit: 15 }),
    getContentDecayReport(user, siteId, { limit: 15 }),
    getTechnicalSeoSummary(user, siteId),
    getSeasonalFestiveIntelligence(user, siteId),
    listSiteTrackedGroups(user, siteId, effectiveDays),
    planFlags.wantsQueriesPages || options?.templateFile
      ? getKeywordIntelligence(user, siteId, { days: effectiveDays, limit: 60 }).catch(() => null)
      : Promise.resolve(null),
    planFlags.wantsQueriesPages || options?.templateFile
      ? getPageIntelligence(user, siteId, { days: effectiveDays, limit: 60 }).catch(() => null)
      : Promise.resolve(null),
    planFlags.wantsGa4 || options?.templateFile
      ? getGa4Analytics(user, siteId, { days: effectiveDays }).catch(() => null)
      : Promise.resolve(null),
    planFlags.wantsBing || options?.templateFile
      ? getBingAnalytics(user, siteId, { days: effectiveDays }).catch(() => null)
      : Promise.resolve(null),
    planFlags.wantsAiCrawlers
      ? getSiteAiVisibilityReport(user, siteId, { days: effectiveDays }).catch(() => null)
      : Promise.resolve(null),
  ]);

  executionPlan.push({
    step: "GSC Search Performance & Insights",
    source: overview.provenance.source,
    status: "ok",
    detail: `${formatNumber(overview.current.clicks)} clicks (${formatDeltaPercent(
      overview.deltas.clicksPct
    )}) across ${effectiveDays}d · ${keywords?.rows.length ?? 0} queries, ${pages?.topPages.length ?? 0} pages`,
  });

  if (ga4) {
    executionPlan.push({
      step: "GA4 Traffic Acquisition & Landing Pages",
      source: "Google Analytics 4",
      status: "ok",
      detail: `${formatNumber(ga4.current.sessions)} sessions (${formatDeltaPercent(
        ga4.deltas.sessionsPct
      )}), ${ga4.channels.length} channels, ${ga4.landingPages.length} landing pages`,
    });
  }

  if (bing) {
    executionPlan.push({
      step: "Bing Webmaster Performance & Crawl Health",
      source: "Bing Webmaster Tools",
      status: "ok",
      detail: `${formatNumber(bing.current.clicks)} clicks, ${formatNumber(
        bing.current.inIndex
      )} pages in index, ${bing.issues.length} crawl issues`,
    });
  }

  if (aiVis) {
    executionPlan.push({
      step: "AI Crawler & LLM Visibility",
      source: "Cloudflare / AI Referrals",
      status: "ok",
      detail: `${formatNumber(aiVis.funnel.aiCrawlerHits)} AI bot requests · ${formatNumber(
        aiVis.funnel.aiReferralSessions
      )} AI-referred sessions`,
    });
  }

  // Live Internet RCA (Google Search Status Dashboard + Google News + Web Search)
  // + Proactive Silo SERP Intent-Shift Detection (Clicks ↓ + Impressions ↑ + Pos dip/regain -> Auto-Alert)
  let webRca: InternetRcaResult | null = null;
  let intentShifts: DetectedIntentShift[] = [];
  if (planFlags.wantsRca && options?.question) {
    const [rcaRes, shiftsRes] = await Promise.all([
      fetchInternetRcaEvidence({
        question: options.question,
        hostname: overview.site.hostname,
        clientName: overview.site.clientName,
        days: effectiveDays,
        siloHint: trackedSilos.groups[0]?.name,
      }),
      detectAndAlertSiloIntentShifts(user, siteId).catch(() => [] as DetectedIntentShift[]),
    ]);
    webRca = rcaRes;
    intentShifts = shiftsRes;

    executionPlan.push({
      step: "Live Internet RCA (Google Search Status + Google News + Web)",
      source: "status.search.google.com + news.google.com",
      status: "ok",
      detail: `${webRca.googleIncidents.length} Google Search incident(s) · ${webRca.googleNewsEvents.length} Google News headline(s) · ${webRca.webSnippets.length} web RCA snippet(s)`,
    });

    if (intentShifts.length > 0) {
      executionPlan.push({
        step: "Proactive Silo SERP Intent-Shift Detector",
        source: "GSC Silo Anomaly + Google News + Project Alerts",
        status: "ok",
        detail: `${intentShifts.length} intent-shift event(s) detected (${intentShifts
          .map((s) => `${s.siloName}: ${s.status}`)
          .join(", ")}) — alerts & notes synced`,
      });
    }
  }

  // Optional Uploaded Template Auto-Fill
  let populatedTable: PopulatedTemplateTable | null = null;
  if (options?.templateFile?.content) {
    populatedTable = populateUploadedTemplate(options.templateFile, {
      clientName: overview.site.clientName,
      hostname: overview.site.hostname,
      dateRange: overview.provenance.dateRange,
      headline: {
        clicks: overview.current.clicks,
        impressions: overview.current.impressions,
        ctrPct: Number((overview.current.ctr * 100).toFixed(2)),
        position: Number(overview.current.weightedPosition.toFixed(2)),
        clicksDeltaPct: Number(overview.deltas.clicksPct.toFixed(1)),
      },
      queries: (keywords?.rows ?? []).map((r) => ({
        query: r.query,
        clicks: r.clicks,
        impressions: r.impressions,
        ctr: r.ctr,
        position: r.weightedPosition,
        clicksDeltaPct: r.clicksDeltaPct,
      })),
      pages: (pages?.topPages ?? []).map((p) => ({
        pageUrl: p.pageUrl,
        clicks: p.clicks,
        impressions: p.impressions,
        ctr: p.ctr,
        position: p.weightedPosition,
        clicksDeltaPct: p.clicksDeltaPct,
      })),
      ga4Channels: (ga4?.sourceMediums ?? []).map((s) => ({
        channel: s.channel,
        sourceMedium: s.sourceMedium,
        sessions: s.sessions,
        keyEvents: s.keyEvents,
        deltaPct: s.deltaPct,
      })),
      ga4LandingPages: (ga4?.landingPages ?? []).map((lp) => ({
        pagePath: lp.pagePath,
        pageTitle: lp.pageTitle,
        sessions: lp.sessions,
        keyEvents: lp.keyEvents,
      })),
      bingSummary: bing
        ? {
            clicks: bing.current.clicks,
            impressions: bing.current.impressions,
            ctrPct: Number((bing.current.ctr * 100).toFixed(2)),
            position: Number(bing.current.weightedPosition.toFixed(1)),
            inIndex: bing.current.inIndex,
          }
        : undefined,
      decayPages: decay.candidates.map((d) => ({
        pageUrl: d.pageUrl,
        peakClicks: d.peakPeriodClicks,
        recentClicks: d.recentPeriodClicks,
        lostClicks: d.lostClicks,
        decayPct: d.decayPercent,
      })),
      strikingQueries: striking.candidates.map((s) => ({
        query: s.query,
        position: s.weightedPosition,
        impressions: s.impressions,
        clicks: s.clicks,
        estGain: s.estimatedIncrementalClicks,
      })),
    });

    executionPlan.push({
      step: `Template Auto-Fill (${options.templateFile.name})`,
      source: "Uploaded Template Parser",
      status: "ok",
      detail: `Populated ${populatedTable.rows.length} rows × ${populatedTable.columns.length} columns`,
    });
  }

  const citations: EvidenceCitation[] = [
    {
      source: overview.provenance.source,
      dateRange: overview.provenance.dateRange,
      metric: "Clicks (vs previous period)",
      value: `${formatNumber(overview.current.clicks)} (${formatDeltaPercent(overview.deltas.clicksPct)})`,
    },
    {
      source: overview.provenance.source,
      dateRange: overview.provenance.dateRange,
      metric: "Impressions, CTR & Average Position",
      value: `${formatNumber(overview.current.impressions)} impr · CTR ${formatPercent(overview.current.ctr, 2)} · Pos ${formatPosition(overview.current.weightedPosition)}`,
    },
    {
      source: "GSC URL Inspection",
      dateRange: "Latest inspection snapshot",
      metric: "Indexing & Canonicals",
      value: `${technical.summary.indexed}/${technical.summary.totalChecked} indexed · ${technical.summary.canonicalMismatches} canonical mismatch(es)`,
    },
    {
      source: "O+ Alerts & Insights Engine",
      dateRange: overview.provenance.dateRange,
      metric: "Open Alerts & Opportunities",
      value: `${overview.openAlerts.length} open alert(s) · ${decay.candidates.length} decaying page(s) · ${striking.candidates.length} striking distance query(ies)`,
    },
  ];

  if (ga4) {
    citations.push({
      source: "Google Analytics 4",
      dateRange: ga4.dateRange,
      metric: "Sessions, Active Users & Key Events",
      value: `${formatNumber(ga4.current.sessions)} sessions (${formatDeltaPercent(ga4.deltas.sessionsPct)}) · ${formatNumber(ga4.current.users)} users · ${formatNumber(ga4.current.keyEvents)} key events`,
    });
  }

  if (bing) {
    citations.push({
      source: "Bing Webmaster Tools",
      dateRange: bing.dateRange,
      metric: "Bing Clicks & Index",
      value: `${formatNumber(bing.current.clicks)} clicks · ${formatNumber(bing.current.impressions)} impr · ${formatNumber(bing.current.inIndex)} in index`,
    });
  }

  if (webRca && webRca.googleIncidents.length > 0) {
    const latestInc = webRca.googleIncidents[0];
    citations.push({
      source: "Google Search Status Dashboard (Live Internet)",
      dateRange: `${latestInc.begin}${latestInc.end ? ` to ${latestInc.end}` : " (ongoing)"}`,
      metric: latestInc.title,
      value: latestInc.statusImpact,
    });
  }

  const evidenceSummary: Record<string, unknown> = {
    client: overview.site.clientName,
    hostname: overview.site.hostname,
    property: overview.site.gscProperty,
    dateRange: overview.provenance.dateRange,
    comparisonRange: overview.provenance.comparisonRange,
    provisionalNote: overview.provenance.provisionalDaysExcludedNote,
    gscHeadline: {
      clicks: overview.current.clicks,
      clicksDeltaPct: Number(overview.deltas.clicksPct.toFixed(1)),
      impressions: overview.current.impressions,
      ctrPct: Number((overview.current.ctr * 100).toFixed(2)),
      position: Number(overview.current.weightedPosition.toFixed(2)),
    },
    topQueries: (keywords?.rows ?? []).slice(0, 12).map((q) => ({
      query: q.query,
      clicks: q.clicks,
      impressions: q.impressions,
      position: Number(q.weightedPosition.toFixed(1)),
      deltaPct: Number(q.clicksDeltaPct.toFixed(1)),
    })),
    topPages: (pages?.topPages ?? []).slice(0, 12).map((p) => ({
      pageUrl: p.pageUrl,
      clicks: p.clicks,
      impressions: p.impressions,
      position: Number(p.weightedPosition.toFixed(1)),
      deltaPct: Number(p.clicksDeltaPct.toFixed(1)),
    })),
    ga4Summary: ga4
      ? {
          sessions: ga4.current.sessions,
          sessionsDeltaPct: Number(ga4.deltas.sessionsPct.toFixed(1)),
          activeUsers: ga4.current.users,
          keyEvents: ga4.current.keyEvents,
          engagementRatePct: Number((ga4.current.engagementRate * 100).toFixed(1)),
          topChannels: ga4.channels.slice(0, 6),
          notFoundCount: ga4.notFoundPages.length,
          aiReferralSessions: ga4.aiReferralSessions,
        }
      : null,
    bingSummary: bing
      ? {
          clicks: bing.current.clicks,
          impressions: bing.current.impressions,
          inIndex: bing.current.inIndex,
          crawlErrors: bing.current.crawlErrors,
          inboundLinks: bing.current.inboundLinks,
        }
      : null,
    aiCrawlerSummary: aiVis ? aiVis.funnel : null,
    topDecayingPages: decay.candidates.slice(0, 6),
    topStrikingDistance: striking.candidates.slice(0, 6),
    technicalSummary: technical.summary,
    openAlerts: overview.openAlerts.slice(0, 6).map((a) => ({
      severity: a.severity,
      title: a.title,
      summary: a.summary,
    })),
    seasonalAndFestive: {
      peakMonth: seasonal.peakMonth,
      troughMonth: seasonal.troughMonth,
      observedFestiveEvents: seasonal.observedEvents.slice(0, 3),
    },
    customTrackedSilos: trackedSilos.groups.slice(0, 6).map((g) => ({
      name: g.name,
      groupType: g.groupType,
      clicks: g.current.clicks,
      clicksDeltaPct: Number(g.deltas.clicksPct.toFixed(1)),
    })),
    liveInternetRca: webRca,
    detectedSiloIntentShifts: intentShifts,
  };

  return {
    citations,
    evidenceSummary,
    overview,
    striking,
    decay,
    technical,
    seasonal,
    trackedSilos,
    ga4,
    bing,
    aiVis,
    executionPlan,
    webRca,
    populatedTable,
  };
}

function buildDeterministicFallbackAnswer(
  question: string,
  bundle: Awaited<ReturnType<typeof buildSiteEvidenceBundle>>
): string {
  const { overview, striking, decay, technical, ga4, bing, webRca, populatedTable } = bundle;
  const topDecay = decay.candidates[0];
  const topStrike = striking.candidates[0];

  const lines = [
    `### Data-First Evidence Briefing — ${overview.site.clientName} (${overview.site.hostname})`,
    `**Question:** ${question}`,
    `**Provenance:** ${overview.provenance.source} · Window: \`${overview.provenance.dateRange}\` (latest 3 provisional days excluded)`,
    ``,
    `#### 1. Google Search Console`,
    `- **Clicks:** ${formatNumber(overview.current.clicks)} (${formatDeltaPercent(overview.deltas.clicksPct)} vs ${overview.provenance.comparisonRange})`,
    `- **Impressions:** ${formatNumber(overview.current.impressions)} · **CTR:** ${formatPercent(overview.current.ctr, 2)} · **Average Position:** ${formatPosition(overview.current.weightedPosition)}`,
  ];

  if (ga4) {
    lines.push(
      ``,
      `#### 2. Google Analytics 4`,
      `- **Sessions:** ${formatNumber(ga4.current.sessions)} (${formatDeltaPercent(ga4.deltas.sessionsPct)}) · **Active Users:** ${formatNumber(ga4.current.users)} · **Key Events:** ${formatNumber(ga4.current.keyEvents)}`,
      `- **Top Channel:** ${ga4.channels[0]?.name ?? "N/A"} (${formatNumber(ga4.channels[0]?.sessions ?? 0)} sessions) · **404 Landing Pages:** ${ga4.notFoundPages.length}`
    );
  }

  if (bing) {
    lines.push(
      ``,
      `#### 3. Bing Webmaster Tools`,
      `- **Bing Clicks:** ${formatNumber(bing.current.clicks)} · **Impressions:** ${formatNumber(bing.current.impressions)} · **Pages in Index:** ${formatNumber(bing.current.inIndex)} · **Crawl Errors:** ${bing.current.crawlErrors}`
    );
  }

  lines.push(
    ``,
    `#### 4. Root Cause Analysis & Technical Blockers`,
    `- **Open Alerts:** ${overview.openAlerts.length} open (${overview.openAlerts.map((a) => `[${a.severity}] ${a.title}`).join("; ") || "None"})`,
    `- **Indexing:** ${technical.summary.indexed}/${technical.summary.totalChecked} inspected URLs indexed; ${technical.summary.canonicalMismatches} canonical mismatch(es).`,
    topDecay
      ? `- **Top Decaying Page:** \`${topDecay.pageUrl}\` lost **${formatNumber(topDecay.lostClicks)} clicks** (-${topDecay.decayPercent.toFixed(1)}%).`
      : `- **Content Decay:** No material page decay detected in this period.`
  );

  if (webRca && webRca.googleIncidents.length > 0) {
    lines.push(
      ``,
      `#### 5. Live Internet RCA (Google Search Status Dashboard)`,
      ...webRca.googleIncidents
        .slice(0, 3)
        .map(
          (inc) =>
            `- **${inc.title}** (${inc.begin}${inc.end ? ` → ${inc.end}` : " · Ongoing"}): ${inc.summary || inc.statusImpact}`
        )
    );
  }

  if (populatedTable) {
    lines.push(
      ``,
      `#### Template Auto-Fill Ready`,
      `- ${populatedTable.notes}`,
      `- Use the **Download Filled CSV** or **Open in Google Sheets** buttons below to export all **${populatedTable.rows.length} rows**.`
    );
  } else if (topStrike) {
    lines.push(
      ``,
      `#### Top Growth Opportunity`,
      `- **Striking Distance Query:** \`${topStrike.query}\` at position **${formatPosition(topStrike.weightedPosition)}** (${formatNumber(topStrike.impressions)} impressions) — estimated **+${formatNumber(topStrike.estimatedIncrementalClicks)} additional clicks** in Top 3.`
    );
  }

  return lines.join("\n");
}

async function callOllamaChat(params: {
  endpoint: string;
  model: string;
  apiKey?: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
}): Promise<string | null> {
  const cleanBase = params.endpoint.replace(/\/+$/, "");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
  };

  // Support both OpenAI-compatible (/v1/chat/completions) and native Ollama (/api/chat)
  const isV1 = cleanBase.endsWith("/v1");
  const url = isV1 ? `${cleanBase}/chat/completions` : `${cleanBase}/api/chat`;
  const payload = isV1
    ? { model: params.model, temperature: 0.2, messages: params.messages }
    : { model: params.model, stream: false, options: { temperature: 0.2 }, messages: params.messages };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      message?: { content?: string };
    };
    return (
      json.choices?.[0]?.message?.content?.trim() ||
      json.message?.content?.trim() ||
      null
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Answers any SEO/Analytics/RCA question using Ollama (native /api/chat or /v1/chat/completions)
 * grounded strictly in our multi-API semantic evidence bundle + live Internet RCA + template parser.
 */
export async function askLocalLlmAnalyst(params: {
  user: AuthContext;
  siteId: string;
  question: string;
  days?: number;
  ollamaUrl?: string;
  ollamaModel?: string;
  ollamaApiKey?: string;
  templateFile?: UploadedTemplate | null;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<LocalAiAnswer> {
  const endpoint =
    params.ollamaUrl?.trim().replace(/\/+$/, "") ||
    process.env.OLLAMA_BASE_URL?.replace(/\/+$/, "") ||
    process.env.LOCAL_LLM_BASE_URL?.replace(/\/+$/, "") ||
    "http://localhost:11434";
  const model =
    params.ollamaModel?.trim() ||
    process.env.OLLAMA_MODEL ||
    process.env.LOCAL_LLM_MODEL ||
    "llama3.1";
  const apiKey =
    params.ollamaApiKey?.trim() ||
    process.env.OLLAMA_API_KEY ||
    process.env.LOCAL_LLM_API_KEY ||
    undefined;

  const bundle = await buildSiteEvidenceBundle(
    params.user,
    params.siteId,
    params.days ?? 28,
    {
      question: params.question,
      templateFile: params.templateFile,
    }
  );

  const systemPrompt = [
    "You are the O+ SEO Intelligence Analyst powered by Ollama.",
    "STRICT DATA-FIRST RULES:",
    "1. Use ONLY the verified numbers, URLs, queries, GA4 metrics, Bing metrics, AI crawler metrics, alerts, and live Google Search Status / Web RCA evidence provided in the JSON bundle.",
    "2. Never invent metrics, traffic numbers, or causes not supported by the evidence.",
    "3. Stick to official GSC terminology (Top queries, Top pages, Clicks, Impressions, CTR, Position) and official GA4 terminology (Sessions, Active users, Key events, Engagement rate).",
    "4. Always cite the exact date window and note if any live Google Search update/incident overlapped with a drop.",
    "5. If the user uploaded a template, confirm the populated rows/columns and highlight the top takeaways.",
  ].join("\n");

  const priorTurns = (params.history ?? []).slice(-6).map((m) => ({
    role: m.role,
    content: m.content.slice(0, 1200),
  }));

  const llmContent = await callOllamaChat({
    endpoint,
    model,
    apiKey,
    messages: [
      { role: "system", content: systemPrompt },
      ...priorTurns,
      {
        role: "user",
        content: `VERIFIED MULTI-API & LIVE INTERNET RCA EVIDENCE:\n${JSON.stringify(
          bundle.evidenceSummary,
          null,
          2
        )}${
          bundle.populatedTable
            ? `\n\nUPLOADED TEMPLATE POPULATED (${bundle.populatedTable.rows.length} rows):\nColumns: ${bundle.populatedTable.columns.join(
                " | "
              )}\nSample Rows:\n${bundle.populatedTable.rows
                .slice(0, 8)
                .map((r) => r.join(" | "))
                .join("\n")}`
            : ""
        }\n\nUSER QUESTION:\n${params.question}`,
      },
    ],
  });

  if (llmContent) {
    return {
      answer: llmContent,
      mode: "LOCAL_LLM",
      model,
      endpoint,
      citations: bundle.citations,
      evidenceSummary: bundle.evidenceSummary,
      executionPlan: bundle.executionPlan,
      webRca: bundle.webRca,
      populatedTable: bundle.populatedTable,
    };
  }

  return {
    answer: buildDeterministicFallbackAnswer(params.question, bundle),
    mode: "DATA_FIRST_FALLBACK",
    model: `${model} (Ollama unreachable — showing verified multi-API evidence engine)`,
    endpoint,
    citations: bundle.citations,
    evidenceSummary: bundle.evidenceSummary,
    executionPlan: bundle.executionPlan,
    webRca: bundle.webRca,
    populatedTable: bundle.populatedTable,
  };
}
