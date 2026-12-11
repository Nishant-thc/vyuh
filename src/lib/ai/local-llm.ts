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
  runSiteAnomalyDiagnosis,
  type SiteAnomalyDiagnosis,
} from "@/lib/semantic/anomaly-engine";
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
  diagnosis: SiteAnomalyDiagnosis;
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
    getKeywordIntelligence(user, siteId, { days: effectiveDays, limit: 80 }).catch(() => null),
    getPageIntelligence(user, siteId, { days: effectiveDays, limit: 80 }).catch(() => null),
    getGa4Analytics(user, siteId, { days: effectiveDays }).catch(() => null),
    getBingAnalytics(user, siteId, { days: effectiveDays }).catch(() => null),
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

  // Run Unified 6-Pattern SERP & SEO Anomaly Diagnosis + Live Internet RCA in parallel
  const [diagnosis, webRca] = await Promise.all([
    runSiteAnomalyDiagnosis({
      user,
      siteId,
      days: effectiveDays,
      overview,
      queries: keywords?.rows ?? [],
      pages: pages?.topPages ?? [],
      technical,
      ga4,
      bing,
      persistAlerts: Boolean(options?.question),
    }),
    planFlags.wantsRca && options?.question
      ? fetchInternetRcaEvidence({
          question: options.question,
          hostname: overview.site.hostname,
          clientName: overview.site.clientName,
          days: effectiveDays,
          siloHint: trackedSilos.groups[0]?.name,
        })
      : Promise.resolve(null),
  ]);

  executionPlan.push({
    step: "6-Pattern SERP & SEO Anomaly Engine",
    source: "Cross-Source RCA (GSC × GA4 × Bing × Indexing)",
    status: "ok",
    detail: `Primary diagnosis: ${diagnosis.anomalies[0]?.title ?? "Healthy"} (${diagnosis.anomalies.length} pattern(s) evaluated${
      diagnosis.alertsAutoCreated > 0 ? ` · ${diagnosis.alertsAutoCreated} alert(s) auto-created` : ""
    })`,
  });

  if (webRca) {
    executionPlan.push({
      step: "Live Internet RCA (Google Search Status + Google News + Web)",
      source: "status.search.google.com + news.google.com",
      status: "ok",
      detail: `${webRca.googleIncidents.length} Google Search incident(s) · ${webRca.googleNewsEvents.length} Google News headline(s) · ${webRca.webSnippets.length} web RCA snippet(s)`,
    });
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
    anomalyDiagnosis: diagnosis,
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
    diagnosis,
  };
}

function buildDeterministicFallbackAnswer(
  question: string,
  bundle: Awaited<ReturnType<typeof buildSiteEvidenceBundle>>
): string {
  const { overview, diagnosis, striking, decay, ga4, bing, aiVis, populatedTable } = bundle;
  const q = question.toLowerCase();
  const primary = diagnosis.anomalies[0];

  // 1. Specific Question: Pages that fell completely (to 0) and/or need content refresh
  if (/fall|fell|zero|0 click|refresh|decay|losing|drop.*page|page.*drop|update.*content|content.*refresh/.test(q)) {
    const allDeclining = diagnosis.topDecliningPages;
    const fellCompletely = allDeclining.filter((p) => p.previousClicks > 0 && p.clicks === 0);
    const partialDeclines = allDeclining.filter((p) => p.clicks > 0);
    const refreshList =
      decay.candidates.length > 0
        ? decay.candidates.slice(0, 6).map((d) => ({
            url: d.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
            prev: d.peakPeriodClicks,
            curr: d.recentPeriodClicks,
            lost: d.lostClicks,
            pct: -Math.round(d.decayPercent),
            pos: Number(d.recentWeightedPosition.toFixed(1)),
          }))
        : partialDeclines.slice(0, 6).map((p) => ({
            url: p.pageUrl,
            prev: p.previousClicks,
            curr: p.clicks,
            lost: p.lostClicks,
            pct: Math.round(p.deltaPct),
            pos: p.position,
          }));

    const lines: string[] = [
      `### Direct Answer — ${overview.site.clientName} (${overview.provenance.dateRange})`,
      ``,
      `#### 1. Pages That Fell Completely (Dropped to 0 Clicks)`,
    ];

    if (fellCompletely.length > 0) {
      for (const p of fellCompletely) {
        const why =
          p.position <= 12
            ? `Still on Page 1 (pos **${p.position}**) — likely SERP feature/AI Overview or weak title CTR; rewrite title/meta & check live SERP.`
            : `Slipped to pos **${p.position}** — check indexing, internal links, and competitor freshness.`;
        lines.push(
          `- \`${p.pageUrl}\`: **${p.previousClicks} → 0 clicks (-100%)** · Avg Pos **${p.position}** — ${why}`
        );
      }
    } else {
      lines.push(`- No active pages dropped all the way to 0 clicks in this window.`);
    }

    lines.push(``, `#### 2. Pages That Urgently Need a Content Refresh`);
    if (refreshList.length > 0) {
      for (const r of refreshList) {
        const action =
          r.pos <= 15
            ? `High-leverage refresh: update stats/year, tighten H1/title for CTR, and add FAQ schema (currently pos **${r.pos}**).`
            : `Deep content refresh: expand topical coverage, update outdated sections, and add internal links from top-performing pages (slipped to pos **${r.pos}**).`;
        lines.push(
          `- \`${r.url}\`: **${r.prev} → ${r.curr} clicks (${r.pct}%, -${r.lost} lost)** — ${action}`
        );
      }
    } else {
      lines.push(`- No pages showed material click decay in this period.`);
    }

    if (diagnosis.topDecliningQueries.length > 0) {
      lines.push(
        ``,
        `#### 3. Specific Queries Lost on These Pages`,
        ...diagnosis.topDecliningQueries.slice(0, 5).map(
          (dq) =>
            `- \`${dq.query}\`: **${dq.previousClicks} → ${dq.clicks} clicks** (${dq.deltaPct}%, pos **${dq.position}**, ${dq.impressions} impressions)`
        )
      );
    }

    return lines.join("\n");
  }

  // 2. Specific Question: Striking distance / quick wins / opportunities
  if (/striking|quick win|low hanging|opportunit|rank.*top|improve.*keyword/.test(q)) {
    const lines = [
      `### Top Low-Hanging Keyword Opportunities — ${overview.site.clientName} (${overview.provenance.dateRange})`,
      ``,
      ...(striking.candidates.length > 0
        ? striking.candidates.slice(0, 8).map(
            (s, i) =>
              `${i + 1}. \`${s.query}\` — Pos **${formatPosition(s.weightedPosition)}** · **${formatNumber(s.impressions)}** impressions · **${s.clicks}** clicks → est. **+${s.estimatedIncrementalClicks} additional clicks** in Top 3`
          )
        : [`- No queries currently sit in striking distance (positions 4–15) above the impressions threshold.`]),
    ];
    return lines.join("\n");
  }

  // 3. Specific Question: GA4 / 404 / Channels / Conversions
  if (/404|not found|ga4|session|channel|landing page|conversion|key event/.test(q) && ga4) {
    const lines = [
      `### Google Analytics 4 Breakdown — ${overview.site.clientName} (${ga4.dateRange})`,
      `- **Sessions:** ${formatNumber(ga4.current.sessions)} (${formatDeltaPercent(ga4.deltas.sessionsPct)}) · **Active users:** ${formatNumber(ga4.current.users)} · **Key events:** ${formatNumber(ga4.current.keyEvents)}`,
      ``,
      `#### Top Channels`,
      ...ga4.channels.slice(0, 5).map(
        (c) => `- **${c.name}:** ${formatNumber(c.sessions)} sessions (${formatDeltaPercent(c.deltaPct)}) · ${c.keyEvents} key events`
      ),
    ];
    if (ga4.notFoundPages.length > 0) {
      lines.push(
        ``,
        `#### Top 404 / Not-Found Landing Pages (${ga4.notFoundPages.length} total)`,
        ...ga4.notFoundPages.slice(0, 6).map(
          (nf) => `- \`${nf.pagePath}\`: **${nf.sessions} sessions** — add a 301 redirect to the closest live page.`
        )
      );
    }
    return lines.join("\n");
  }

  // 4. Specific Question: AI Crawlers / ChatGPT / Perplexity / Claude
  if (/ai|llm|chatgpt|claude|perplexity|gemini|crawler|bot/.test(q) && aiVis) {
    return [
      `### AI Crawler & LLM Visibility — ${overview.site.clientName} (${aiVis.dateRange})`,
      `- **AI Crawler Hits:** ${formatNumber(aiVis.funnel.aiCrawlerHits)} (${formatDeltaPercent(aiVis.funnel.aiCrawlerDeltaPct)})`,
      `- **AI-Referred Sessions (GA4):** ${formatNumber(aiVis.funnel.aiReferralSessions)} (${formatDeltaPercent(aiVis.funnel.aiReferralDeltaPct)})`,
      `- **AI Key Events:** ${formatNumber(aiVis.funnel.aiKeyEvents)}`,
      ``,
      aiVis.citedPageGroups.length > 0
        ? `#### Most Cited Page Groups\n` +
          aiVis.citedPageGroups
            .slice(0, 5)
            .map((g) => `- **${g.groupName}:** ${formatNumber(g.botRequests)} AI bot hits · ${formatNumber(g.aiViews)} AI views`)
            .join("\n")
        : `- Connect Cloudflare read-only server logs in Connect Sources to see exact per-page AI bot crawl frequency.`,
    ].join("\n");
  }

  // 5. Specific Question: Bing
  if (/bing/.test(q) && bing) {
    return [
      `### Bing Webmaster Performance — ${overview.site.clientName} (${bing.dateRange})`,
      `- **Clicks:** ${formatNumber(bing.current.clicks)} (${formatDeltaPercent(bing.deltas.clicksPct)}) · **Impressions:** ${formatNumber(bing.current.impressions)}`,
      `- **Pages in Bing Index:** ${formatNumber(bing.current.inIndex)} · **Crawl Errors:** ${bing.current.crawlErrors} · **Inbound Links:** ${formatNumber(bing.current.inboundLinks)}`,
    ].join("\n");
  }

  // 6. Broad RCA / Overview fallback
  const lines = [
    `### Root Cause Diagnosis — ${overview.site.clientName} (${overview.site.hostname})`,
    `**Primary Finding:** ${primary.title} (${primary.confidence} confidence)`,
    ``,
    `**What Changed:** ${primary.whatChanged}`,
    ``,
    `**Why It Happened:** ${primary.whyItHappened}`,
    ``,
    `**Cross-Platform Corroboration:** ${diagnosis.corroboration.interpretation}`,
  ];

  if (diagnosis.topDecliningPages.length > 0) {
    lines.push(
      ``,
      `#### Primary URL Drivers`,
      ...diagnosis.topDecliningPages.slice(0, 4).map(
        (p) =>
          `- \`${p.pageUrl}\`: **${p.previousClicks} → ${p.clicks} clicks** (${p.deltaPct}%, ${p.shareOfDropPct}% of total drop, pos ${p.position})`
      )
    );
  }

  if (primary.recommendedActions.length > 0) {
    lines.push(
      ``,
      `#### Recommended Next Actions`,
      ...primary.recommendedActions.map((a, i) => `${i + 1}. ${a}`)
    );
  }

  if (populatedTable) {
    lines.push(
      ``,
      `#### Template Populated`,
      `- ${populatedTable.notes} (${populatedTable.rows.length} rows ready to export via CSV or Google Sheets below.)`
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
        )}${bundle.populatedTable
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
      diagnosis: bundle.diagnosis,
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
    diagnosis: bundle.diagnosis,
  };
}
