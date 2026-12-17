import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import {
  getContentDecayReport,
  getKeywordIntelligence,
  getPageIntelligence,
  getPortfolioSummary,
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
  getInsightDetails,
  getPlatformHealthFindings,
  getRadarAlertDetails,
  getRadarAlerts,
  listClientInsights,
  runHypothesisTestedRca,
  type HypothesisRcaReport,
  type PlatformHealthFinding,
} from "@/lib/ai/insights-radar-tools";
import {
  explainMetricChange,
  type MetricChangeExplanation,
} from "@/lib/semantic/metric-reasoning";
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
  hypothesisRca: HypothesisRcaReport;
  platformHealth: PlatformHealthFinding;
  metricReasoning?: MetricChangeExplanation | null;
  suggestedFollowUps: string[];
  isConversationalMeta?: boolean;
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
    /\b(ai|llm|chatgpt|gptbot|claude|perplexity|gemini|copilot|bot|bots|crawler|crawlers|citation|citations|cloudflare)\b/.test(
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
    alertId?: string;
    opportunityId?: string;
    moduleContext?: string;
  }
) {
  await assertSiteAccess(user, siteId, "use_ai_mcp");

  const planFlags = reverseEngineerQuestion(options?.question ?? "", days);
  const effectiveDays = planFlags.days;
  const executionPlan: ExecutionStep[] = [];

  // Consume existing Insights, Radar Alerts, Platform Health, and canonical semantic data
  // (AI NEVER duplicates continuous detection or creates competing alerts!)
  const qLower = (options?.question ?? "").toLowerCase();
  const targetMetric = /impression/.test(qLower)
    ? "impressions"
    : /\bctr\b|click[- ]through/.test(qLower)
      ? "ctr"
      : /position|rank/.test(qLower)
        ? "weightedPosition"
        : /session/.test(qLower)
          ? "sessions"
          : /key event|conversion/.test(qLower)
            ? "keyEvents"
            : /bing/.test(qLower)
              ? "bingClicks"
              : "clicks";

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
    existingInsights,
    existingAlerts,
    platformHealth,
    focusedAlert,
    focusedInsight,
    portfolio,
    metricReasoning,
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
    listClientInsights(user, siteId, 15).catch(() => []),
    getRadarAlerts(user, siteId, 15).catch(() => []),
    getPlatformHealthFindings(user, siteId),
    options?.alertId ? getRadarAlertDetails(user, siteId, options.alertId).catch(() => null) : Promise.resolve(null),
    options?.opportunityId
      ? getInsightDetails(user, siteId, options.opportunityId).catch(() => null)
      : Promise.resolve(null),
    getPortfolioSummary(user, { days: effectiveDays, includeProvisional: false }).catch(() => null),
    explainMetricChange(user, {
      siteId,
      metric: targetMetric,
      days: effectiveDays,
      includeProvisional: false,
      topN: 5,
    }).catch(() => null),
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

  executionPlan.push({
    step: "Consumed Insights & Radar Findings",
    source: "Insights Engine + Radar Alerts + Platform Health",
    status: "ok",
    detail: `${existingInsights.length} existing Insight(s) · ${existingAlerts.length} Radar alert(s) · Platform health: ${
      platformHealth.healthy ? "Healthy" : `${platformHealth.issues.length} issue(s)`
    }`,
  });

  const decliningPages = (pages?.topPages ?? [])
    .filter((p) => p.previousClicks > p.clicks)
    .map((p) => ({
      pageUrl: p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
      clicks: p.clicks,
      previousClicks: p.previousClicks,
      lostClicks: p.previousClicks - p.clicks,
      deltaPct: Number(p.clicksDeltaPct.toFixed(1)),
      position: Number(p.weightedPosition.toFixed(1)),
    }))
    .sort((a, b) => b.lostClicks - a.lostClicks);

  const decliningQueries = (keywords?.rows ?? [])
    .filter((q) => q.previousClicks > q.clicks)
    .map((q) => ({
      query: q.query,
      clicks: q.clicks,
      previousClicks: q.previousClicks,
      lostClicks: q.previousClicks - q.clicks,
      deltaPct: Number(q.clicksDeltaPct.toFixed(1)),
      position: Number(q.weightedPosition.toFixed(1)),
      impressions: q.impressions,
    }))
    .sort((a, b) => b.lostClicks - a.lostClicks);

  const ctrDeltaPct =
    overview.previous.ctr > 0
      ? ((overview.current.ctr - overview.previous.ctr) / overview.previous.ctr) * 100
      : 0;

  // Run Hypothesis-Tested RCA (AI investigation layer — ZERO alert creation!) + optional Live Internet RCA
  const [hypothesisRca, webRca] = await Promise.all([
    runHypothesisTestedRca({
      subject:
        focusedAlert?.title ??
        focusedInsight?.title ??
        `${overview.site.clientName} (${overview.provenance.dateRange})`,
      days: effectiveDays,
      platformHealth,
      existingAlerts: existingAlerts.map((a) => ({
        type: a.type,
        title: a.title,
        summary: a.summary,
        severity: a.severity,
      })),
      existingInsights: existingInsights.map((i) => ({
        title: i.title,
        opportunityType: i.opportunityType,
        bucket: i.bucket,
      })),
      gsc: {
        clicksDeltaPct: overview.deltas.clicksPct,
        impressionsDeltaPct: overview.deltas.impressionsPct,
        ctrDeltaPct,
        positionDelta: overview.current.weightedPosition - overview.previous.weightedPosition,
        currentPosition: overview.current.weightedPosition,
        previousPosition: overview.previous.weightedPosition,
      },
      ga4SessionsDeltaPct: ga4 ? Number(ga4.deltas.sessionsPct.toFixed(1)) : null,
      bingClicksDeltaPct: bing ? Number(bing.deltas.clicksPct.toFixed(1)) : null,
      technical: {
        notIndexed: technical.summary.notIndexed,
        canonicalMismatches: technical.summary.canonicalMismatches,
        notFound404s: ga4?.notFoundPages.length ?? 0,
      },
      topDecliningPageSummary: decliningPages[0]
        ? `Top declining URL: ${decliningPages[0].pageUrl} (${decliningPages[0].previousClicks} → ${decliningPages[0].clicks} clicks, pos ${decliningPages[0].position}).`
        : undefined,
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
    step: "Hypothesis-Tested AI RCA",
    source: "AI Investigation Layer (5 Competing Hypotheses)",
    status: "ok",
    detail: hypothesisRca.isInconclusive
      ? "Inconclusive — no single root-cause hypothesis exceeded threshold"
      : hypothesisRca.strongestExplanation.slice(0, 110),
  });

  if (webRca) {
    executionPlan.push({
      step: "External Web & Google Search Status Check",
      source: "status.search.google.com + news.google.com",
      status: "ok",
      detail: `${webRca.googleIncidents.length} Google Search incident(s) · ${webRca.googleNewsEvents.length} news match(es)`,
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
    platformHealth,
    focusedAlert,
    focusedInsight,
    existingInsights: existingInsights.slice(0, 6).map((i) => ({
      title: i.title,
      bucket: i.bucket,
      priorityScore: i.priorityScore,
      explanation: i.explanation,
    })),
    existingRadarAlerts: existingAlerts.slice(0, 6).map((a) => ({
      type: a.type,
      title: a.title,
      severity: a.severity,
      summary: a.summary,
    })),
    hypothesisRca,
    metricReasoning,
    agencyPortfolio: portfolio
      ? {
          totalAuthorizedSites: portfolio.sites.length,
          totalClicks: portfolio.totals.clicks,
          totalImpressions: portfolio.totals.impressions,
          sites: portfolio.sites.slice(0, 15).map((s) => ({
            clientName: s.clientName,
            hostname: s.hostname,
            clicks: s.current.clicks,
            clicksDeltaPct: Number(s.clicksDeltaPct.toFixed(1)),
            impressions: s.current.impressions,
            position: Number(s.current.weightedPosition.toFixed(1)),
            openAlerts: s.openAlertsCount,
            highestAlertSeverity: s.highestAlertSeverity,
            syncStatus: s.syncStatus,
          })),
        }
      : null,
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
    keywords,
    pages,
    decliningPages,
    decliningQueries,
    existingInsights,
    existingAlerts,
    focusedAlert,
    focusedInsight,
    platformHealth,
    hypothesisRca,
    metricReasoning,
    executionPlan,
    webRca,
    populatedTable,
  };
}

function isConversationalMetaQuestion(question: string): {
  kind: "GREETING" | "HOW_DO_YOU_WORK" | "CLIENT_SUMMARY" | "PRIORITIZE_FIRST" | null;
} {
  const q = question.trim().toLowerCase();
  if (/^(hi|hello|hey|good morning|good afternoon|good evening|yo|sup)\b/.test(q) && q.length < 45) {
    return { kind: "GREETING" };
  }
  if (
    /how do you (diagnose|work|investigate|analyze|detect|find|know)|how does (this|vyuh|the ai|rca) work|what can you do|explain your (process|method|approach)|walk me through how you/.test(
      q
    )
  ) {
    return { kind: "HOW_DO_YOU_WORK" };
  }
  if (
    /draft|client (email|update|summary|report)|slack update|explain (this )?to (the |my )?client|executive summary|write a summary/.test(
      q
    )
  ) {
    return { kind: "CLIENT_SUMMARY" };
  }
  if (
    /what should (we|i) do first|where (should|do) (we|i) start|prioritiz|action plan|what to work on today|top priorities/.test(
      q
    )
  ) {
    return { kind: "PRIORITIZE_FIRST" };
  }
  return { kind: null };
}

function buildSuggestedFollowUps(
  question: string,
  bundle: Awaited<ReturnType<typeof buildSiteEvidenceBundle>>
): string[] {
  const { overview, decliningPages, striking, ga4 } = bundle;
  const q = question.toLowerCase();
  const topDropUrl = decliningPages[0]?.pageUrl;
  const followUps: string[] = [];

  if (isConversationalMetaQuestion(question).kind === "HOW_DO_YOU_WORK") {
    followUps.push(`Walk me through why ${overview.site.clientName}'s traffic moved this month`);
    if (topDropUrl) {
      followUps.push(`Which pages dropped the most and need a content refresh?`);
    }
    followUps.push(`What should we prioritize first this week?`);
    return followUps.slice(0, 3);
  }

  if (!/draft|client|email|slack/.test(q)) {
    followUps.push(`Draft a short client-ready update explaining this`);
  }
  if (!/fall|fell|refresh|decay/.test(q) && decliningPages.length > 0) {
    followUps.push(
      topDropUrl
        ? `Why did ${topDropUrl} lose clicks and how do we fix it?`
        : `Which pages lost the most clicks and need a refresh?`
    );
  }
  if (!/striking|quick win|low hanging/.test(q) && striking.candidates.length > 0) {
    followUps.push(`Show me the fastest quick-win keywords we can push to Top 3`);
  }
  if (!/404|ga4|conversion/.test(q) && ga4 && ga4.notFoundPages.length > 0) {
    followUps.push(`List the active 404 landing pages bleeding sessions in GA4`);
  }
  if (!/first|priorit/.test(q)) {
    followUps.push(`What should our SEO team do first today?`);
  }

  return followUps.slice(0, 3);
}

function buildDeterministicFallbackAnswer(
  question: string,
  bundle: Awaited<ReturnType<typeof buildSiteEvidenceBundle>>
): string {
  const {
    overview,
    decliningPages,
    decliningQueries,
    focusedAlert,
    focusedInsight,
    hypothesisRca,
    platformHealth,
    existingAlerts,
    existingInsights,
    striking,
    decay,
    keywords,
    ga4,
    bing,
    aiVis,
    populatedTable,
  } = bundle;
  const q = question.toLowerCase();
  const meta = isConversationalMetaQuestion(question);
  const siteName = overview.site.clientName;
  const clicksDelta = formatDeltaPercent(overview.deltas.clicksPct);

  // 1. Warm greeting
  if (meta.kind === "GREETING" && !focusedAlert && !focusedInsight) {
    return [
      `Hey! I'm your VYUH SEO Analyst, currently looking at **${siteName}** (\`${overview.site.hostname}\`).`,
      ``,
      `Quick pulse over the last finalised window (${overview.provenance.dateRange}): Google Search clicks are at **${formatNumber(overview.current.clicks)} (${clicksDelta})**, with **${existingAlerts.length}** Radar alert(s) and **${existingInsights.length}** active Insight opportunities on the board.`,
      ``,
      `What would you like to dig into first — a traffic move, pages that need a refresh, quick-win keywords, or a client update?`,
    ].join("\n");
  }

  // 2. Meta / process question ("how do you diagnose why traffic moved", "how does this work", etc.)
  if (meta.kind === "HOW_DO_YOU_WORK" && !focusedAlert && !focusedInsight) {
    const liveTeaser = hypothesisRca.isInconclusive
      ? `For example, on **${siteName}** right now, clicks moved **${clicksDelta}** with no single root-cause threshold breached yet, so I'd keep watching before making drastic changes.`
      : `For example, looking at **${siteName}** right now (${overview.provenance.dateRange}), I already checked your connectors (${platformHealth.healthy ? "all healthy" : "sync issue flagged"}) and tested all 5 hypotheses — the strongest signal is **${hypothesisRca.strongestExplanation.split(":")[0]}** while clicks moved **${clicksDelta}**.`;

    return [
      `Great question — here is how I actually diagnose a traffic move rather than just guessing from one chart:`,
      ``,
      `1. **Rule out tracking or sync bugs first:** Before blaming SEO, I check VYUH's connector health (GSC, GA4, Bing sync freshness and row counts) so we don't chase a broken pipeline.`,
      `2. **Pull existing Radar alerts & Insights:** I don't re-scan from scratch — I start from the anomalies Radar already flagged and connect them with active Insights on the project.`,
      `3. **Test 5 competing hypotheses against live data:** I compare Clicks, Impressions, CTR, and Average Position across GSC, corroborate with GA4 sessions/404s and Bing, and score each hypothesis as **Supported, Partial, Refuted, or Inconclusive**:`,
      `   - Platform/sync issue vs real user drop`,
      `   - CTR compression (AI Overviews, Paid Ads, or SERP features stealing clicks while rankings stay flat)`,
      `   - Ranking displacement (Google Core/Spam updates or competitor gains)`,
      `   - Demand / seasonality shifts`,
      `   - Technical friction (unindexed URLs, canonical mismatches, or active 404 landing pages)`,
      `4. **Pinpoint the exact URLs & queries driving the move:** Instead of site-wide averages, I isolate the specific pages and queries accounting for the bulk of the change.`,
      `5. **Recommend next steps + a verification window:** Every diagnosis ends with prioritized fixes and a 14/28/56-day check to confirm recovery.`,
      ``,
      liveTeaser,
      ``,
      `Want me to walk through the full breakdown for **${siteName}**, or zoom into a specific page or alert?`,
    ].join("\n");
  }

  // 3. Client-ready update / email / Slack summary
  if (meta.kind === "CLIENT_SUMMARY") {
    const topDrop = decliningPages[0];
    const topWin = striking.candidates[0];
    return [
      `Here's a clean, client-ready update you can copy straight into an email or Slack message for **${siteName}**:`,
      ``,
      `**Subject:** SEO Performance Pulse — ${siteName} (${overview.provenance.dateRange})`,
      ``,
      `Hi team,`,
      ``,
      `Over the last finalised period (${overview.provenance.dateRange}), organic search generated **${formatNumber(overview.current.clicks)} clicks (${clicksDelta})** and **${formatNumber(overview.current.impressions)} impressions**${ga4 ? `, while overall site sessions in GA4 reached **${formatNumber(ga4.current.sessions)} (${formatDeltaPercent(ga4.deltas.sessionsPct)})**` : ""}.`,
      ``,
      `**What's driving the movement:** ${hypothesisRca.strongestExplanation}${topDrop ? ` Most of the click dip came from \`${topDrop.pageUrl}\` (${topDrop.previousClicks} → ${topDrop.clicks} clicks).` : ""}`,
      ``,
      `**What we're doing next:**`,
      ...hypothesisRca.recommendedActions.slice(0, 3).map((a) => `- ${a}`),
      ...(topWin
        ? [
            `- Pushing quick-win query \`${topWin.query}\` (currently position ${formatPosition(topWin.weightedPosition)}) into the Top 3 for an estimated +${topWin.estimatedIncrementalClicks} clicks.`,
          ]
        : []),
      ``,
      `We'll review progress again after 14 and 28 finalised days.`,
      ``,
      `Would you like me to make this more technical for an internal SEO standup, or shorter for a quick Slack message?`,
    ].join("\n");
  }

  // 4. "What should we do first / prioritize today?"
  if (meta.kind === "PRIORITIZE_FIRST") {
    const topDrop = decliningPages[0];
    const topQuickWin = striking.candidates[0];
    const notFoundCount = ga4?.notFoundPages.length ?? 0;
    return [
      `If I were sitting with your team on **${siteName}** today, here is the exact order I'd tackle things:`,
      ``,
      `1. **Stop the biggest bleed first:** ${
        topDrop
          ? `\`${topDrop.pageUrl}\` dropped from **${topDrop.previousClicks} → ${topDrop.clicks} clicks** (position ${topDrop.position}). Check the live SERP for AI Overviews or new competitors, refresh the intro/headings, and tighten the title tag for CTR.`
          : hypothesisRca.recommendedActions[0] ?? "Review your highest-priority open Radar alert."
      }`,
      `2. **Grab the easiest quick win:** ${
        topQuickWin
          ? `\`${topQuickWin.query}\` is sitting at position **${formatPosition(topQuickWin.weightedPosition)}** with **${formatNumber(topQuickWin.impressions)} impressions** — small on-page & internal link tweaks here can unlock ~**+${topQuickWin.estimatedIncrementalClicks} clicks**.`
          : "Focus on page-1 queries with high impressions and below-average CTR."
      }`,
      `3. **Clean up technical leakage:** ${
        notFoundCount > 0
          ? `You have **${notFoundCount} active 404 landing pages** still getting sessions in GA4. Adding 301 redirects for the top ones is fast and immediately stops wasted crawl & user drop-off.`
          : "Your indexing and sync health look solid — keep monitoring open Radar alerts."
      }`,
      ``,
      `Want to dive into #1, #2, or #3 first?`,
    ].join("\n");
  }

  // 5. Focused Radar Alert investigation
  if (focusedAlert) {
    return [
      `I dug into the **${focusedAlert.title}** alert for **${siteName}** (${focusedAlert.severity} severity — moved from **${focusedAlert.baselineValue}** to **${focusedAlert.currentValue}**).`,
      ``,
      `**Bottom line:** ${hypothesisRca.strongestExplanation}`,
      ``,
      `Here's how the pieces connect across your data:`,
      ...hypothesisRca.crossInsightConnections.map((c) => `- ${c}`),
      ``,
      `**What I'd do next:**`,
      ...hypothesisRca.recommendedActions.map((a, i) => `${i + 1}. ${a}`),
      ``,
      `*Verification:* ${hypothesisRca.verificationPlan}`,
      ``,
      `Want me to pull the specific queries affected by this alert or draft a note for the client?`,
    ].join("\n");
  }

  // 6. Focused Insight explanation
  if (focusedInsight) {
    return [
      `Here's the plain-English breakdown of **${focusedInsight.title}** (Priority **${focusedInsight.priorityScore}/100**, **${focusedInsight.effort}** effort, **${focusedInsight.confidence}** confidence):`,
      ``,
      `**Why it matters:** ${focusedInsight.explanation}`,
      `**Expected upside:** ${focusedInsight.potentialImpact}`,
      ``,
      `**Recommended next steps:**`,
      ...focusedInsight.recommendedActions.map((a, i) => `${i + 1}. ${a}`),
      ``,
      `*How we'll verify it worked:* ${focusedInsight.verificationPlan}`,
      ``,
      `Would you like to see the other related insights on **${siteName}**, or turn this into a quick task brief for your writer/dev?`,
    ].join("\n");
  }

  // 7. Pages that fell / need content refresh
  if (/fall|fell|zero|0 click|refresh|decay|losing|drop.*page|page.*drop|update.*content|content.*refresh/.test(q)) {
    const fellCompletely = decliningPages.filter((p) => p.previousClicks > 0 && p.clicks === 0);
    const partialDeclines = decliningPages.filter((p) => p.clicks > 0);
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
      `I checked **${siteName}** (${overview.provenance.dateRange}) and separated pages that dropped all the way to zero from pages that are sliding and need a content refresh.`,
      ``,
      `#### Pages that dropped to 0 clicks`,
    ];

    if (fellCompletely.length > 0) {
      for (const p of fellCompletely) {
        const why =
          p.position <= 12
            ? `Still on Page 1 (pos **${p.position}**) — likely getting squeezed by AI Overviews/SERP features; test a sharper title & meta.`
            : `Slipped to pos **${p.position}** — worth checking indexing, internal links, and competitor freshness.`;
        lines.push(
          `- \`${p.pageUrl}\`: **${p.previousClicks} → 0 clicks (-100%)** · Pos **${p.position}** — ${why}`
        );
      }
    } else {
      lines.push(`- Good news: none of your active pages fell all the way to 0 clicks in this window.`);
    }

    lines.push(``, `#### Pages to prioritize for a content refresh`);
    if (refreshList.length > 0) {
      for (const r of refreshList) {
        const action =
          r.pos <= 15
            ? `Quick refresh: update stats/year, sharpen H1 & title for CTR, and add FAQ schema (pos **${r.pos}**).`
            : `Deeper refresh: expand topical coverage, update outdated sections, and add internal links from top pages (pos **${r.pos}**).`;
        lines.push(
          `- \`${r.url}\`: **${r.prev} → ${r.curr} clicks (${r.pct}%, -${r.lost} lost)** — ${action}`
        );
      }
    } else {
      lines.push(`- No pages showed material click decay in this period.`);
    }

    if (decliningQueries.length > 0) {
      lines.push(
        ``,
        `#### Queries losing the most clicks`,
        ...decliningQueries.slice(0, 5).map(
          (dq) =>
            `- \`${dq.query}\`: **${dq.previousClicks} → ${dq.clicks} clicks** (${dq.deltaPct}%, pos **${dq.position}**, ${dq.impressions} impressions)`
        )
      );
    }

    lines.push(``, `Want me to prioritize which of these URLs to refresh first, or draft a client-ready summary?`);
    return lines.join("\n");
  }

  // 8. Query / Keyword Optimization Recommendations (MUST run BEFORE GA4 so "queries ... landing page homepage" never routes to GA4!)
  if (
    (/quer(y|ies)|keyword|optimiz|target.*(term|word|query|keyword)|seo.*(title|h1|meta)/.test(q) ||
      (/homepage|home page/.test(q) && /quer|keyword|optimiz|rank|target/.test(q))) &&
    !/404|ga4|session|channel|conversion|key event/.test(q)
  ) {
    const countMatch = /\b(\d{1,2})\s*(top|best|priority|key)?\s*(quer(y|ies)|keyword|keywords|terms?)\b/.exec(q);
    const requestedCount = Math.min(15, Math.max(3, countMatch ? Number(countMatch[1]) : 5));
    const isHomepage = /homepage|home page|main page|\b\/\b/.test(q);
    const allQueries = keywords?.rows ?? [];

    // Rank queries by optimization leverage: high impressions + room to grow (pos 4–35 or low CTR)
    const scored = allQueries
      .filter((row) => row.impressions > 0)
      .map((row) => {
        const isStriking = row.weightedPosition >= 4 && row.weightedPosition <= 20;
        const isPage2 = row.weightedPosition > 20 && row.weightedPosition <= 45;
        const lowCtr = row.weightedPosition <= 10 && row.ctr < 0.035;
        const nonBrandedBonus = row.isBranded ? 0.65 : 1.35;
        const leverageBonus = isStriking ? 1.6 : lowCtr ? 1.45 : isPage2 ? 1.15 : 1.0;
        const score = row.impressions * nonBrandedBonus * leverageBonus;
        return { ...row, score, isStriking, lowCtr };
      })
      .sort((a, b) => b.score - a.score);

    const picks = scored.slice(0, requestedCount);

    if (picks.length === 0) {
      return [
        `I checked your Google Search Console query data for **${siteName}** (${overview.provenance.dateRange}), and there aren't enough query-level rows synced yet to pick ${requestedCount} verified target queries.`,
        ``,
        `Once GSC query sync finishes, ask me again and I'll rank the exact top queries by impressions, position, and CTR upside.`,
      ].join("\n");
    }

    const intro = isHomepage
      ? `Based on your real Google Search Console data for **${siteName}** (${overview.provenance.dateRange}), here are the **top ${picks.length} queries** with the highest upside to optimize on your **homepage**:`
      : `Based on your real Google Search Console data for **${siteName}** (${overview.provenance.dateRange}), here are the **top ${picks.length} queries** worth optimizing first:`;

    const items = picks.map((p, idx) => {
      let tip: string;
      if (p.lowCtr) {
        tip = `Already on Page 1 (pos **${formatPosition(p.weightedPosition)}**) with **${formatPercent(p.ctr, 2)} CTR** — weave this phrase into the title tag, meta description, and hero value prop to win more clicks immediately.`;
      } else if (p.isStriking) {
        tip = `Striking distance at pos **${formatPosition(p.weightedPosition)}** — feature it cleanly in your H1/subheadings, above-the-fold copy, and internal anchor text to push into the Top 3.`;
      } else {
        tip = `Building visibility at pos **${formatPosition(p.weightedPosition)}** (${formatNumber(p.impressions)} impressions) — add a dedicated homepage section + FAQ/proof block targeting this intent, and link to a deeper service/category page.`;
      }
      return `${idx + 1}. \`${p.query}\` — **${formatNumber(p.impressions)} impressions** · **${p.clicks} clicks** · Pos **${formatPosition(p.weightedPosition)}** · CTR **${formatPercent(p.ctr, 2)}**\n   - *How to optimize:* ${tip}`;
    });

    return [
      intro,
      ``,
      ...items,
      ``,
      isHomepage
        ? `*(Note: Keep your homepage focused on 1–2 core head terms in the \`<title>\` and \`<h1>\`, and use the remaining queries in supporting H2 sections, trust copy, or internal links to dedicated service pages.)*`
        : ``,
      ``,
      `Want me to draft an optimized **Title Tag, Meta Description, and H1** for your homepage using these ${picks.length} queries?`,
    ]
      .filter((line, i, arr) => !(line === "" && arr[i - 1] === ""))
      .join("\n");
  }

  // 8b. Striking distance / quick wins
  if (/striking|quick win|low hanging|opportunit|rank.*top|improve.*keyword/.test(q)) {
    return [
      `Here are the best quick-win keywords for **${siteName}** (${overview.provenance.dateRange}) — queries already close to the Top 3 where small improvements pay off fast:`,
      ``,
      ...(striking.candidates.length > 0
        ? striking.candidates.slice(0, 8).map(
            (s, i) =>
              `${i + 1}. \`${s.query}\` — Pos **${formatPosition(s.weightedPosition)}** · **${formatNumber(s.impressions)}** impressions · **${s.clicks}** clicks → est. **+${s.estimatedIncrementalClicks} clicks** in Top 3`
          )
        : [`- No queries are currently sitting in striking distance (positions 4–15) above the impressions threshold.`]),
      ``,
      `Want to pick one of these keywords and see which landing page needs the on-page update?`,
    ].join("\n");
  }

  // 9. GA4 / 404s / sessions / conversions
  if (/404|not found|ga4|session|channel|landing page|conversion|key event/.test(q) && ga4) {
    const lines = [
      `Looking at **Google Analytics 4** for **${siteName}** (${ga4.dateRange}), sessions are at **${formatNumber(ga4.current.sessions)} (${formatDeltaPercent(ga4.deltas.sessionsPct)})** with **${formatNumber(ga4.current.users)} active users** and **${formatNumber(ga4.current.keyEvents)} key events**.`,
      ``,
      `#### Top channels`,
      ...ga4.channels.slice(0, 5).map(
        (c) => `- **${c.name}:** ${formatNumber(c.sessions)} sessions (${formatDeltaPercent(c.deltaPct)}) · ${c.keyEvents} key events`
      ),
    ];
    if (ga4.notFoundPages.length > 0) {
      const deduped404 = new Map<string, number>();
      for (const nf of ga4.notFoundPages) {
        deduped404.set(nf.pagePath, (deduped404.get(nf.pagePath) ?? 0) + nf.sessions);
      }
      const unique404s = Array.from(deduped404.entries())
        .map(([pagePath, sessions]) => ({ pagePath, sessions }))
        .sort((a, b) => b.sessions - a.sessions);

      lines.push(
        ``,
        `#### Active 404 landing pages to clean up (${unique404s.length} unique URLs)`,
        ...unique404s.slice(0, 6).map(
          (nf) => `- \`${nf.pagePath}\`: **${nf.sessions} sessions** — 301-redirect to the closest live page.`
        )
      );
    }
    lines.push(``, `Want me to compare these GA4 trends against your GSC organic clicks?`);
    return lines.join("\n");
  }

  // 10. AI crawlers & LLM visibility
  if (/\b(ai|llm|chatgpt|claude|perplexity|gemini|crawler|crawlers|bot|bots)\b/.test(q) && aiVis) {
    return [
      `Here is what I see on **AI Crawler & LLM Visibility** for **${siteName}** (${aiVis.dateRange}):`,
      `- **AI Crawler Requests:** ${formatNumber(aiVis.funnel.aiCrawlerHits)} (${formatDeltaPercent(aiVis.funnel.aiCrawlerDeltaPct)})`,
      `- **AI-Referred Sessions (GA4):** ${formatNumber(aiVis.funnel.aiReferralSessions)} (${formatDeltaPercent(aiVis.funnel.aiReferralDeltaPct)})`,
      `- **AI Key Events:** ${formatNumber(aiVis.funnel.aiKeyEvents)}`,
      ``,
      aiVis.citedPageGroups.length > 0
        ? `#### Page groups getting the most AI crawler attention\n` +
          aiVis.citedPageGroups
            .slice(0, 5)
            .map((g) => `- **${g.groupName}:** ${formatNumber(g.botRequests)} AI bot hits · ${formatNumber(g.aiViews)} AI views`)
            .join("\n")
        : `- Tip: Connect Cloudflare read-only logs in **Connect Sources** to see exact per-page AI bot crawl frequency.`,
      ``,
      `Remember: crawler hits show accessibility, while GA4 referrals and Bing/GSC AI data show actual user visibility. Want to inspect which pages are getting crawled most?`,
    ].join("\n");
  }

  // 11. Bing Webmaster
  if (/bing/.test(q) && bing) {
    return [
      `Here's the **Bing Webmaster** snapshot for **${siteName}** (${bing.dateRange}):`,
      `- **Clicks:** ${formatNumber(bing.current.clicks)} (${formatDeltaPercent(bing.deltas.clicksPct)}) · **Impressions:** ${formatNumber(bing.current.impressions)}`,
      `- **Pages in Bing Index:** ${formatNumber(bing.current.inIndex)} · **Crawl Errors:** ${bing.current.crawlErrors} · **Inbound Links:** ${formatNumber(bing.current.inboundLinks)}`,
      ``,
      `Want to compare Bing's trajectory against Google Search Console?`,
    ].join("\n");
  }

  // 12. General traffic / RCA diagnosis — uses shared reconciled metricReasoning engine
  if (bundle.metricReasoning) {
    const mr = bundle.metricReasoning;
    const lines = [
      mr.narrative,
    ];
    if (populatedTable) {
      lines.push(
        ``,
        `#### Template Populated`,
        `- ${populatedTable.notes} (${populatedTable.rows.length} rows ready to export via CSV or Google Sheets below.)`
      );
    }
    lines.push(
      ``,
      `Would you like me to zoom into the top contributing page/query, explain another metric (Impressions, CTR, or Position), or draft a short update for the client?`
    );
    return lines.join("\n");
  }

  const lines = [
    `Here is what stands out for **${siteName}** (\`${overview.site.hostname}\`) over **${overview.provenance.dateRange}**:`,
    ``,
    `**Bottom line:** ${hypothesisRca.strongestExplanation} ${
      hypothesisRca.platformIssueRuledOut
        ? `I also verified VYUH's sync & connectors first — everything is healthy, so this is real search/user behavior rather than a tracking glitch.`
        : `Heads up: I spotted a connector/sync issue first, so fix pipeline health before making SEO edits.`
    }`,
  ];

  if (hypothesisRca.crossInsightConnections.length > 0) {
    lines.push(
      ``,
      `#### What's connecting the dots`,
      ...hypothesisRca.crossInsightConnections.map((c) => `- ${c}`)
    );
  }

  if (decliningPages.length > 0) {
    lines.push(
      ``,
      `#### Top pages behind the drop`,
      ...decliningPages.slice(0, 4).map(
        (p) => `- \`${p.pageUrl}\`: **${p.previousClicks} → ${p.clicks} clicks** (${p.deltaPct}%, pos ${p.position})`
      )
    );
  }

  lines.push(
    ``,
    `#### What I'd focus on next`,
    ...hypothesisRca.recommendedActions.map((a, i) => `${i + 1}. ${a}`),
    ``,
    `*Verification:* ${hypothesisRca.verificationPlan}`
  );

  if (populatedTable) {
    lines.push(
      ``,
      `#### Template Populated`,
      `- ${populatedTable.notes} (${populatedTable.rows.length} rows ready to export via CSV or Google Sheets below.)`
    );
  }

  lines.push(
    ``,
    `Would you like me to zoom into the top declining URL, check quick-win keywords, or draft a short update for the client?`
  );

  return lines.join("\n");
}

async function callOllamaChat(params: {
  endpoint: string;
  model: string;
  apiKey?: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
}): Promise<{ content: string; usedModel: string } | null> {
  const cleanBase = params.endpoint.replace(/\/+$/, "");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
  };

  // Support both OpenAI-compatible (/v1/chat/completions) and native Ollama (/api/chat)
  const isV1 = cleanBase.endsWith("/v1");
  const url = isV1 ? `${cleanBase}/chat/completions` : `${cleanBase}/api/chat`;

  async function tryInvoke(targetModel: string): Promise<{ ok: boolean; status: number; content: string | null }> {
    const payload = isV1
      ? { model: targetModel, temperature: 0.35, messages: params.messages }
      : {
          model: targetModel,
          stream: false,
          keep_alive: "15m",
          options: { temperature: 0.35, num_ctx: 4096, num_predict: 450 },
          messages: params.messages,
        };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 75_000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify(payload),
      });
      if (!res.ok) return { ok: false, status: res.status, content: null };
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        message?: { content?: string };
      };
      const text =
        json.choices?.[0]?.message?.content?.trim() ||
        json.message?.content?.trim() ||
        null;
      return { ok: Boolean(text), status: res.status, content: text };
    } catch {
      return { ok: false, status: 0, content: null };
    } finally {
      clearTimeout(timer);
    }
  }

  const first = await tryInvoke(params.model);
  if (first.ok && first.content) {
    return { content: first.content, usedModel: params.model };
  }

  // If native Ollama returned 404 (requested model not pulled locally), auto-discover first installed model
  if (!isV1 && first.status === 404) {
    try {
      const tagsRes = await fetch(`${cleanBase}/api/tags`, { signal: AbortSignal.timeout(3000) });
      if (tagsRes.ok) {
        const tagsJson = (await tagsRes.json()) as { models?: Array<{ name?: string }> };
        const fallbackModel = tagsJson.models?.[0]?.name;
        if (fallbackModel && fallbackModel !== params.model) {
          const second = await tryInvoke(fallbackModel);
          if (second.ok && second.content) {
            return { content: second.content, usedModel: fallbackModel };
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

async function callGeminiChat(params: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  userPrompt: string;
}): Promise<{ content: string; usedModel: string } | null> {
  const modelsToTry = [params.model, "gemini-2.5-flash", "gemini-2.0-flash"].filter(
    (m, i, arr) => Boolean(m) && arr.indexOf(m) === i
  );

  const contents = [
    ...params.history.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    { role: "user", parts: [{ text: params.userPrompt }] },
  ];

  for (const targetModel of modelsToTry) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        targetModel
      )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemPrompt }] },
          contents,
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 1200,
          },
        }),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = json.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim();
      if (text) return { content: text, usedModel: targetModel };
    } catch {
      // try next model
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/**
 * Answers any SEO/Analytics/RCA question using Google Gemini (production cloud, works on Vercel & localhost),
 * OpenRouter/Groq/Ollama OpenAI-compatible endpoints, or the deterministic data-first engine.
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
  alertId?: string;
  opportunityId?: string;
  moduleContext?: string;
}): Promise<LocalAiAnswer> {
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
  const geminiModel = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const hasGroqKey = Boolean(process.env.GROQ_API_KEY?.trim());
  const isForcedOfflineTest = params.ollamaUrl === "http://127.0.0.1:1";

  const endpoint =
    params.ollamaUrl?.trim().replace(/\/+$/, "") ||
    process.env.OLLAMA_BASE_URL?.replace(/\/+$/, "") ||
    process.env.LOCAL_LLM_BASE_URL?.replace(/\/+$/, "") ||
    (openRouterKey
      ? "https://openrouter.ai/api/v1"
      : hasGroqKey
        ? "https://api.groq.com/openai/v1"
        : "http://localhost:11434");
  const model =
    params.ollamaModel?.trim() ||
    process.env.OLLAMA_MODEL ||
    process.env.LOCAL_LLM_MODEL ||
    (openRouterKey
      ? "meta-llama/llama-3.3-70b-instruct:free"
      : hasGroqKey
        ? "llama-3.3-70b-versatile"
        : "qwen2.5:3b");
  const apiKey =
    params.ollamaApiKey?.trim() ||
    process.env.OLLAMA_API_KEY ||
    process.env.LOCAL_LLM_API_KEY ||
    openRouterKey ||
    process.env.GROQ_API_KEY?.trim() ||
    undefined;

  const bundle = await buildSiteEvidenceBundle(
    params.user,
    params.siteId,
    params.days ?? 28,
    {
      question: params.question,
      templateFile: params.templateFile,
      alertId: params.alertId,
      opportunityId: params.opportunityId,
      moduleContext: params.moduleContext,
    }
  );

  const systemPrompt = [
    "You are VYUH's Senior SEO Strategist & Intelligence Analyst — talk like a sharp, approachable human teammate, NOT a rigid report generator.",
    "CONVERSATIONAL STYLE:",
    "- Answer the user's exact question directly first. If they ask a process/how-to question (e.g., 'how do you diagnose traffic moves?'), explain your methodology clearly in plain English first, then offer a brief live example from their site.",
    "- Lead with a 1-2 sentence plain-English takeaway before listing supporting numbers.",
    "- Keep responses concise, natural, and scannable — avoid robotic boilerplate headers.",
    "- End with 1 brief, helpful follow-up question to keep the conversation moving.",
    "STRICT DATA-FIRST RULES:",
    "1. Whenever a metric increases or decreases, NEVER just report the delta — always provide clear, evidence-backed reasoning structured as: What changed → Why it changed (quantified factor breakdown & ranked drivers from metricReasoning) → Evidence & caveats (correlated alerts/annotations, confidence score, and data caveats) → Recommended next checks.",
    "2. Use ONLY the verified numbers, URLs, queries, GA4 metrics, Bing metrics, AI crawler metrics, alerts, and live Google Search Status / Web RCA evidence provided in the JSON bundle.",
    "3. Never invent metrics, traffic numbers, or causes not supported by the evidence.",
    "4. Stick to official GSC terminology (Top queries, Top pages, Clicks, Impressions, CTR, Position) and official GA4 terminology (Sessions, Active users, Key events, Engagement rate).",
    "5. Always cite the exact date window and note if any live Google Search update/incident overlapped with a drop.",
    "6. If the user uploaded a template, confirm the populated rows/columns and highlight the top takeaways.",
  ].join("\n");

  const priorTurns = (params.history ?? []).slice(-6).map((m) => ({
    role: m.role,
    content: m.content.slice(0, 1200),
  }));

  const suggestedFollowUps = buildSuggestedFollowUps(params.question, bundle);
  const metaKind = isConversationalMetaQuestion(params.question).kind;
  const isConversationalMeta = metaKind === "GREETING" || metaKind === "HOW_DO_YOU_WORK";

  const compactLlmEvidence = {
    activeProject: {
      client: bundle.overview.site.clientName,
      hostname: bundle.overview.site.hostname,
      dateRange: bundle.overview.provenance.dateRange,
      gsc: {
        clicks: bundle.overview.current.clicks,
        clicksDeltaPct: Number(bundle.overview.deltas.clicksPct.toFixed(1)),
        impressions: bundle.overview.current.impressions,
        impressionsDeltaPct: Number(bundle.overview.deltas.impressionsPct.toFixed(1)),
        ctrPct: Number((bundle.overview.current.ctr * 100).toFixed(2)),
        position: Number(bundle.overview.current.weightedPosition.toFixed(1)),
      },
      topQueries: (bundle.keywords?.rows ?? []).slice(0, 10).map((r) => ({
        query: r.query,
        clicks: r.clicks,
        impressions: r.impressions,
        ctrPct: Number((r.ctr * 100).toFixed(2)),
        position: Number(r.weightedPosition.toFixed(1)),
        deltaPct: Number(r.clicksDeltaPct.toFixed(1)),
        branded: r.isBranded,
      })),
      topPages: (bundle.pages?.topPages ?? []).slice(0, 8).map((p) => ({
        url: p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
        clicks: p.clicks,
        impressions: p.impressions,
        position: Number(p.weightedPosition.toFixed(1)),
        deltaPct: Number(p.clicksDeltaPct.toFixed(1)),
      })),
      decliningPages: bundle.decliningPages.slice(0, 5),
      strikingDistance: bundle.striking.candidates.slice(0, 5).map((s) => ({
        query: s.query,
        position: Number(s.weightedPosition.toFixed(1)),
        impressions: s.impressions,
        clicks: s.clicks,
        estGain: s.estimatedIncrementalClicks,
      })),
      ga4: bundle.ga4
        ? {
            sessions: bundle.ga4.current.sessions,
            sessionsDeltaPct: Number(bundle.ga4.deltas.sessionsPct.toFixed(1)),
            activeUsers: bundle.ga4.current.users,
            keyEvents: bundle.ga4.current.keyEvents,
            topChannels: bundle.ga4.channels.slice(0, 5),
            unique404Count: new Set(bundle.ga4.notFoundPages.map((n) => n.pagePath)).size,
          }
        : null,
      bing: bundle.bing
        ? {
            clicks: bundle.bing.current.clicks,
            impressions: bundle.bing.current.impressions,
            inIndex: bundle.bing.current.inIndex,
            crawlErrors: bundle.bing.current.crawlErrors,
          }
        : null,
      platformHealth: {
        healthy: bundle.platformHealth.healthy,
        syncStatus: bundle.platformHealth.syncStatus,
        issues: bundle.platformHealth.issues.map((i) => i.summary),
      },
      existingInsights: bundle.existingInsights.slice(0, 6).map((i) => ({
        title: i.title,
        priority: i.priorityScore,
        bucket: i.bucket,
      })),
      radarAlerts: bundle.existingAlerts.slice(0, 6).map((a) => ({
        severity: a.severity,
        title: a.title,
        summary: a.summary,
      })),
      hypothesisRcaSummary: {
        strongestExplanation: bundle.hypothesisRca.strongestExplanation,
        platformIssueRuledOut: bundle.hypothesisRca.platformIssueRuledOut,
        recommendedActions: bundle.hypothesisRca.recommendedActions,
      },
      metricReasoning: bundle.metricReasoning
        ? {
            metric: bundle.metricReasoning.metric,
            summary: bundle.metricReasoning.summary,
            direction: bundle.metricReasoning.direction,
            delta: bundle.metricReasoning.delta,
            pct_change: bundle.metricReasoning.pct_change,
            confidence: bundle.metricReasoning.confidence,
            factor_breakdown: bundle.metricReasoning.factor_breakdown,
            primary_drivers: bundle.metricReasoning.primary_drivers.slice(0, 6),
            offsetting_drivers: bundle.metricReasoning.offsetting_drivers.slice(0, 3),
            correlated_events: bundle.metricReasoning.correlated_events.slice(0, 4),
            caveats: bundle.metricReasoning.caveats,
            next_steps: bundle.metricReasoning.next_steps,
          }
        : null,
      focusedAlert: bundle.focusedAlert,
      focusedInsight: bundle.focusedInsight,
    },
    agencyPortfolio: bundle.evidenceSummary.agencyPortfolio,
  };

  const userPromptPayload = `VERIFIED PROJECT & AGENCY DATA:\n${JSON.stringify(
    compactLlmEvidence
  )}${
    bundle.populatedTable
      ? `\n\nUPLOADED TEMPLATE POPULATED (${bundle.populatedTable.rows.length} rows):\nColumns: ${bundle.populatedTable.columns.join(
          " | "
        )}\nSample Rows:\n${bundle.populatedTable.rows
          .slice(0, 8)
          .map((r) => r.join(" | "))
          .join("\n")}`
      : ""
  }\n\nUSER QUESTION:\n${params.question}`;

  // 1. Prefer production Cloud LLM (Google Gemini) whenever GEMINI_API_KEY is configured — works on Vercel & localhost
  if (geminiApiKey && !isForcedOfflineTest) {
    const geminiResult = await callGeminiChat({
      apiKey: geminiApiKey,
      model: geminiModel,
      systemPrompt,
      history: priorTurns,
      userPrompt: userPromptPayload,
    });
    if (geminiResult) {
      return {
        answer: geminiResult.content,
        mode: "LOCAL_LLM",
        model: `Gemini ${geminiResult.usedModel}`,
        endpoint: "https://generativelanguage.googleapis.com",
        citations: bundle.citations,
        evidenceSummary: bundle.evidenceSummary,
        executionPlan: bundle.executionPlan,
        webRca: bundle.webRca,
        populatedTable: bundle.populatedTable,
        hypothesisRca: bundle.hypothesisRca,
        platformHealth: bundle.platformHealth,
        metricReasoning: bundle.metricReasoning,
        suggestedFollowUps,
        isConversationalMeta,
      };
    }
  }

  // 2. Otherwise try configured OpenAI-compatible cloud (OpenRouter/Groq) or local Ollama
  const llmResult = await callOllamaChat({
    endpoint,
    model,
    apiKey,
    messages: [
      { role: "system", content: systemPrompt },
      ...priorTurns,
      {
        role: "user",
        content: userPromptPayload,
      },
    ],
  });

  if (llmResult) {
    return {
      answer: llmResult.content,
      mode: "LOCAL_LLM",
      model: llmResult.usedModel,
      endpoint,
      citations: bundle.citations,
      evidenceSummary: bundle.evidenceSummary,
      executionPlan: bundle.executionPlan,
      webRca: bundle.webRca,
      populatedTable: bundle.populatedTable,
      hypothesisRca: bundle.hypothesisRca,
      platformHealth: bundle.platformHealth,
      suggestedFollowUps,
      isConversationalMeta,
    };
  }

  return {
    answer: buildDeterministicFallbackAnswer(params.question, bundle),
    mode: "DATA_FIRST_FALLBACK",
    model: `${model} (Ollama unreachable — showing verified AI investigation engine)`,
    endpoint,
    citations: bundle.citations,
    evidenceSummary: bundle.evidenceSummary,
    executionPlan: bundle.executionPlan,
    webRca: bundle.webRca,
    populatedTable: bundle.populatedTable,
    hypothesisRca: bundle.hypothesisRca,
    platformHealth: bundle.platformHealth,
    suggestedFollowUps,
    isConversationalMeta,
  };
}
