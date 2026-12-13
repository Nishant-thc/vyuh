import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { getGa4Analytics } from "@/lib/semantic/analytics";

/**
 * Configurable AI & Search Bot Taxonomy (Section 8.1)
 * Strictly separates AI Training, AI Search Discovery, User-Triggered Retrieval,
 * and General Search Crawlers — and NEVER classifies Google-Extended as a separate crawler UA.
 */
export const BOT_TAXONOMY: Array<{
  pattern: RegExp;
  provider: string;
  botName: string;
  purpose:
    | "AI_TRAINING"
    | "AI_SEARCH_DISCOVERY"
    | "AI_USER_RETRIEVAL"
    | "SEARCH_CRAWLER"
    | "OTHER_BOT";
}> = [
  { pattern: /gptbot/i, provider: "OpenAI", botName: "GPTBot", purpose: "AI_TRAINING" },
  { pattern: /oai-searchbot/i, provider: "OpenAI", botName: "OAI-SearchBot", purpose: "AI_SEARCH_DISCOVERY" },
  { pattern: /chatgpt-user/i, provider: "OpenAI", botName: "ChatGPT-User", purpose: "AI_USER_RETRIEVAL" },
  { pattern: /claudebot|anthropic-ai/i, provider: "Anthropic", botName: "ClaudeBot", purpose: "AI_TRAINING" },
  { pattern: /claude-searchbot/i, provider: "Anthropic", botName: "Claude-SearchBot", purpose: "AI_SEARCH_DISCOVERY" },
  { pattern: /claude-user/i, provider: "Anthropic", botName: "Claude-User", purpose: "AI_USER_RETRIEVAL" },
  { pattern: /perplexitybot/i, provider: "Perplexity", botName: "PerplexityBot", purpose: "AI_SEARCH_DISCOVERY" },
  { pattern: /perplexity-user/i, provider: "Perplexity", botName: "Perplexity-User", purpose: "AI_USER_RETRIEVAL" },
  { pattern: /googlebot/i, provider: "Google", botName: "Googlebot", purpose: "SEARCH_CRAWLER" },
  { pattern: /bingbot/i, provider: "Microsoft", botName: "Bingbot", purpose: "SEARCH_CRAWLER" },
  { pattern: /applebot/i, provider: "Apple", botName: "Applebot", purpose: "SEARCH_CRAWLER" },
];

export function classifyBotIdentity(rawBotOrUa: string) {
  for (const def of BOT_TAXONOMY) {
    if (def.pattern.test(rawBotOrUa)) return def;
  }
  return {
    provider: "Other",
    botName: rawBotOrUa || "Unknown",
    purpose: "OTHER_BOT" as const,
  };
}

export interface AiDiscrepancyFinding {
  code: string;
  title: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  explanation: string;
  recommendation: string;
}

/**
 * Strict 3-Layer Cross-Source AI Visibility Intelligence (Sections 8, 9, 10, 11, 12):
 * Layer 1 — Accessibility (Cloudflare / Server Crawler Logs — NOT citations!)
 * Layer 2 — Platform-Reported Visibility (GSC Generative AI + Bing AI Performance CSV/XLSX Imports)
 * Layer 3 — Business Outcomes (GA4 Identifiable AI Referral Traffic — never reassigning Direct!)
 */
export async function getCrossSourceAiVisibility(
  user: AuthContext,
  siteId: string,
  days = 28
) {
  await assertSiteAccess(user, siteId, "view_analytics");

  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - days);
  const cutoffIso = cutoff.toISOString().slice(0, 10);

  const [
    crawlerSummaries,
    crawlerUrlDaily,
    gscGenAi,
    bingBatches,
    bingCitationsDaily,
    bingGroundings,
    bingPageCitations,
    ga4,
  ] = await Promise.all([
    prisma.crawlerLogSummary.findMany({
      where: { siteId, date: { gte: cutoffIso } },
      orderBy: { date: "asc" },
    }),
    prisma.crawlerUrlDailyFact.findMany({
      where: { siteId, date: { gte: cutoffIso } },
      orderBy: { totalRequests: "desc" },
      take: 200,
    }),
    prisma.gscGenerativeAiDailyFact.findMany({
      where: { siteId, date: { gte: cutoffIso } },
      orderBy: { date: "asc" },
    }),
    prisma.bingAiImportBatch.findMany({
      where: { siteId },
      orderBy: { importedAt: "desc" },
      take: 10,
    }),
    prisma.bingAiCitationDailyFact.findMany({
      where: { siteId },
      orderBy: { date: "asc" },
      take: 180,
    }),
    prisma.bingAiGroundingQueryFact.findMany({
      where: { siteId },
      orderBy: { citationCount: "desc" },
      take: 100,
    }),
    prisma.bingAiPageCitationFact.findMany({
      where: { siteId },
      orderBy: { citationCount: "desc" },
      take: 100,
    }),
    getGa4Analytics(user, siteId, { days }).catch(() => null),
  ]);

  // Layer 1: Accessibility (Bot Taxonomy & Purpose Breakdown)
  const byPurpose = new Map<string, { requests: number; status2xx: number; status4xx5xx: number }>();
  const byProvider = new Map<string, { provider: string; botName: string; purpose: string; requests: number; verified: boolean; errorRatePct: number }>();

  let totalBotRequests = 0;
  let totalAiBotRequests = 0;
  let totalAiErrors = 0;

  for (const row of crawlerSummaries) {
    const info = classifyBotIdentity(row.botFamily);
    totalBotRequests += row.requests;
    const isAi = info.purpose.startsWith("AI_");
    if (isAi) {
      totalAiBotRequests += row.requests;
      totalAiErrors += row.status4xx + row.status5xx;
    }

    const pCur = byPurpose.get(info.purpose) ?? { requests: 0, status2xx: 0, status4xx5xx: 0 };
    pCur.requests += row.requests;
    pCur.status2xx += row.status2xx;
    pCur.status4xx5xx += row.status4xx + row.status5xx;
    byPurpose.set(info.purpose, pCur);

    const bKey = `${info.provider}:${info.botName}`;
    const bCur = byProvider.get(bKey) ?? {
      provider: info.provider,
      botName: info.botName,
      purpose: info.purpose,
      requests: 0,
      verified: row.verified,
      errorRatePct: 0,
    };
    bCur.requests += row.requests;
    bCur.errorRatePct =
      bCur.requests > 0 ? Number((((row.status4xx + row.status5xx) / bCur.requests) * 100).toFixed(1)) : 0;
    byProvider.set(bKey, bCur);
  }

  // Layer 2A: Google Generative AI Search Performance (scope=generativeAi)
  const gscGenAiClicks = gscGenAi.reduce((s, r) => s + r.clicks, 0);
  const gscGenAiImpressions = gscGenAi.reduce((s, r) => s + r.impressions, 0);
  const gscGenAiCtr = gscGenAiImpressions > 0 ? gscGenAiClicks / gscGenAiImpressions : 0;

  // Layer 2B: Bing AI Performance (CSV/XLSX Imported — sampled & aggregated)
  const bingTotalCitations = bingCitationsDaily.reduce((s, r) => s + r.citationCount, 0) ||
    bingPageCitations.reduce((s, r) => s + r.citationCount, 0);

  // Layer 3: GA4 Identifiable AI Referral Business Outcomes
  const aiReferrals = ga4?.aiReferrals ?? [];
  const aiReferralSessions = ga4?.aiReferralSessions ?? 0;
  const aiReferralKeyEvents = aiReferrals.reduce((s, r) => s + r.keyEvents, 0);

  // Cross-Source Discrepancy Detectors (Section 12.1)
  const discrepancies: AiDiscrepancyFinding[] = [];

  if (totalAiBotRequests > 200 && gscGenAiImpressions === 0 && bingTotalCitations === 0) {
    discrepancies.push({
      code: "HIGH_CRAWL_LOW_REPORTED_VISIBILITY",
      title: "High AI crawler activity with no platform-reported AI visibility yet",
      severity: "MEDIUM",
      explanation: `${totalAiBotRequests.toLocaleString()} AI bot requests were observed, while Google Generative AI Search and Bing AI Performance currently show 0 reported impressions/citations.`,
      recommendation:
        "Investigate topical authority, structured answers, and ensure Bing AI Performance CSV is imported. Note: crawler requests do NOT prove or disprove citations.",
    });
  }

  if (totalAiErrors > 10 && totalAiBotRequests > 0) {
    discrepancies.push({
      code: "AI_CRAWLER_ACCESS_ERRORS",
      title: "AI search & retrieval bots encountering 4xx/5xx errors",
      severity: "HIGH",
      explanation: `${totalAiErrors.toLocaleString()} AI crawler requests received HTTP 4xx/5xx responses.`,
      recommendation:
        "Check Cloudflare WAF rules, rate limiting, and broken URLs so AI Search Discovery bots (OAI-SearchBot, Claude-SearchBot, PerplexityBot) receive HTTP 200 on core content.",
    });
  }

  if ((gscGenAiClicks > 20 || bingTotalCitations > 20) && aiReferralSessions === 0) {
    discrepancies.push({
      code: "HIGH_AI_VISIBILITY_LOW_REFERRALS",
      title: "Platform-reported AI visibility with minimal identifiable GA4 AI referrals",
      severity: "MEDIUM",
      explanation: `Platform AI visibility is active (${bingTotalCitations} Bing citations, ${gscGenAiClicks} Google Gen-AI clicks), but GA4 recorded 0 identifiable AI referral sessions.`,
      recommendation:
        "AI answers may be satisfying users without clicks, or visits may be arriving as Direct/unattributed traffic. Strengthen unique data, tools, and clear value propositions to earn click-throughs.",
    });
  }

  if (aiReferralSessions >= 20 && aiReferralKeyEvents === 0) {
    discrepancies.push({
      code: "HIGH_AI_REFERRALS_LOW_CONVERSIONS",
      title: "AI-referred visitors arriving without converting",
      severity: "MEDIUM",
      explanation: `${aiReferralSessions.toLocaleString()} identifiable AI referral sessions arrived in GA4 with 0 key events recorded.`,
      recommendation:
        "Inspect the landing pages receiving AI referrals and add clearer mid-funnel CTAs, comparison tables, or lead-capture offers.",
    });
  }

  if (bingPageCitations.length >= 3) {
    const top2 = bingPageCitations.slice(0, 2).reduce((s, p) => s + p.citationCount, 0);
    if (bingTotalCitations > 0 && top2 / bingTotalCitations > 0.7) {
      discrepancies.push({
        code: "CITATION_CONCENTRATION",
        title: "Reported Bing AI citations heavily concentrated on 2 pages",
        severity: "LOW",
        explanation: `Over ${Math.round((top2 / bingTotalCitations) * 100)}% of imported Bing AI citations come from just 2 URLs.`,
        recommendation:
          "Expand answer-ready coverage across commercial product/service pages using the Prompt Opportunity Library.",
      });
    }
  }

  return {
    measurementBoundaryNotice:
      "Measurement Boundary: AI bot requests (Cloudflare) measure accessibility only — NEVER citations. Platform-reported visibility comes strictly from Google GSC Generative AI and Bing AI Performance imports. GA4 measures identifiable AI referral traffic only.",
    accessibility: {
      hasData: crawlerSummaries.length > 0 || crawlerUrlDaily.length > 0,
      totalBotRequests,
      totalAiBotRequests,
      totalAiErrors,
      byPurpose: Array.from(byPurpose.entries()).map(([purpose, v]) => ({ purpose, ...v })),
      byBot: Array.from(byProvider.values()).sort((a, b) => b.requests - a.requests),
      topUrls: crawlerUrlDaily.slice(0, 25),
    },
    platformVisibility: {
      googleGenerativeAi: {
        available: gscGenAi.length > 0,
        note:
          gscGenAi.length > 0
            ? "Official Google Search Console scope=generativeAi reporting (page/country/device level; no query or position breakdown)."
            : "GSC scope=generativeAi has not returned rows for this property yet (requires property eligibility & sync).",
        clicks: gscGenAiClicks,
        impressions: gscGenAiImpressions,
        ctr: gscGenAiCtr,
        daily: gscGenAi,
      },
      bingAiPerformance: {
        available: bingBatches.length > 0,
        sampledNote: "Bing AI Performance data is sampled and aggregated — not a complete log of all AI answers.",
        totalCitations: bingTotalCitations,
        citedPagesCount: bingPageCitations.length,
        batches: bingBatches,
        daily: bingCitationsDaily,
        topGroundingQueries: bingGroundings.slice(0, 30),
        topCitedPages: bingPageCitations.slice(0, 30),
      },
    },
    businessOutcomes: {
      hasData: Boolean(ga4),
      aiReferralSessions,
      aiReferralKeyEvents,
      referrers: aiReferrals,
      note: "GA4 tracks identifiable AI referral domains (chatgpt.com, perplexity.ai, claude.ai, copilot.microsoft.com, gemini.google.com). Direct/unattributed traffic is never reassigned.",
    },
    discrepancies,
  };
}
