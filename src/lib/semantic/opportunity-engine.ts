import { prisma } from "@/lib/db";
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
import { getSiteQueryClassifications } from "@/lib/semantic/query-classifier";
import { getCrossSourceAiVisibility } from "@/lib/semantic/ai-visibility-v2";

export type OpportunityBucket =
  | "IMMEDIATE_ATTENTION"
  | "QUICK_WINS"
  | "GROWTH"
  | "BUSINESS"
  | "RECENTLY_IMPROVED";

export interface ScoreBreakdown {
  businessImpact: number; // 0-100 (weight 30%)
  magnitude: number; // 0-100 (weight 20%)
  confidence: number; // 0-100 (weight 20%)
  urgency: number; // 0-100 (weight 15%)
  strategicRelevance: number; // 0-100 (weight 15%)
  effortAdjustment: number; // +6 LOW, 0 MEDIUM, -6 HIGH
  finalScore: number; // 0-100 clamped
}

/**
 * Transparent 0–100 Opportunity Prioritisation Formula (Section 15):
 * Base = 30% Business Impact + 20% Magnitude + 20% Confidence + 15% Urgency + 15% Strategic Relevance
 * Plus transparent effort adjustment (+6 Low, 0 Medium, -6 High).
 */
export function computeOpportunityScore(params: {
  businessImpact: number;
  magnitude: number;
  confidence: number;
  urgency: number;
  strategicRelevance: number;
  effort: "LOW" | "MEDIUM" | "HIGH";
}): ScoreBreakdown {
  const base =
    params.businessImpact * 0.3 +
    params.magnitude * 0.2 +
    params.confidence * 0.2 +
    params.urgency * 0.15 +
    params.strategicRelevance * 0.15;
  const effortAdjustment = params.effort === "LOW" ? 6 : params.effort === "HIGH" ? -6 : 0;
  const finalScore = Math.max(0, Math.min(100, Math.round(base + effortAdjustment)));
  return {
    businessImpact: Math.round(params.businessImpact),
    magnitude: Math.round(params.magnitude),
    confidence: Math.round(params.confidence),
    urgency: Math.round(params.urgency),
    strategicRelevance: Math.round(params.strategicRelevance),
    effortAdjustment,
    finalScore,
  };
}

/**
 * Runs all opportunity detectors for a site using live Supabase facts across
 * GSC, GA4, Bing, Technical Indexing, Query Classifications, and AI Visibility,
 * deduplicates by `dedupeKey`, preserves existing workflow statuses/assignments,
 * and returns the prioritised 5-bucket Insights Overview.
 */
export async function detectAndPersistSiteOpportunities(
  user: AuthContext,
  siteId: string,
  days = 28
) {
  await assertSiteAccess(user, siteId, "view_analytics");

  const [overview, striking, decay, technical, keywords, pages, ga4, bing, classified, aiVis] =
    await Promise.all([
      getSiteOverview(user, siteId, { days, includeProvisional: false }),
      getStrikingDistanceReport(user, siteId, { days, limit: 20 }),
      getContentDecayReport(user, siteId, { limit: 15 }),
      getTechnicalSeoSummary(user, siteId),
      getKeywordIntelligence(user, siteId, { days, limit: 100 }),
      getPageIntelligence(user, siteId, { days, limit: 100 }),
      getGa4Analytics(user, siteId, { days }).catch(() => null),
      getBingAnalytics(user, siteId, { days }).catch(() => null),
      getSiteQueryClassifications(user, siteId, days).catch(() => null),
      getCrossSourceAiVisibility(user, siteId, days).catch(() => null),
    ]);

  const classMap = new Map(
    (classified?.items ?? []).map((c) => [c.query.toLowerCase(), c])
  );

  const candidates: Array<{
    dedupeKey: string;
    title: string;
    bucket: OpportunityBucket;
    opportunityType: string;
    severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
    effort: "LOW" | "MEDIUM" | "HIGH";
    confidence: "HIGH" | "MEDIUM" | "LOW";
    score: ScoreBreakdown;
    context: Record<string, unknown>;
    evidence: Record<string, unknown>;
    explanation: string;
    recommendedActions: string[];
    potentialImpact: string;
    verificationPlan: string;
  }> = [];

  // 1. IMMEDIATE ATTENTION — Steep Site-Wide or Page-Level Click Deterioration
  if (overview.deltas.clicksPct <= -15) {
    const decliningPages = pages.topPages
      .filter((p) => p.previousClicks > p.clicks)
      .sort((a, b) => (b.previousClicks - b.clicks) - (a.previousClicks - a.clicks))
      .slice(0, 5);
    const score = computeOpportunityScore({
      businessImpact: 92,
      magnitude: Math.min(100, Math.abs(overview.deltas.clicksPct) * 2),
      confidence: 90,
      urgency: 95,
      strategicRelevance: 90,
      effort: "MEDIUM",
    });
    candidates.push({
      dedupeKey: `immediate:clicks-drop:${days}d`,
      title: `Organic clicks declined ${overview.deltas.clicksPct.toFixed(1)}% in the last ${days} days`,
      bucket: "IMMEDIATE_ATTENTION",
      opportunityType: "CONTENT_RECOVERY",
      severity: overview.deltas.clicksPct <= -25 ? "CRITICAL" : "HIGH",
      effort: "MEDIUM",
      confidence: "HIGH",
      score,
      context: { timeframe: `${days}d`, source: "GSC + GA4", brandSplit: "All" },
      evidence: {
        dateRange: overview.provenance.dateRange,
        comparisonRange: overview.provenance.comparisonRange,
        metrics: {
          currentClicks: overview.current.clicks,
          previousClicks: overview.previous.clicks,
          deltaPct: Number(overview.deltas.clicksPct.toFixed(1)),
          ga4SessionsDeltaPct: ga4 ? Number(ga4.deltas.sessionsPct.toFixed(1)) : null,
        },
        affectedUrls: decliningPages.map((p) => ({
          url: p.pageUrl,
          prev: p.previousClicks,
          curr: p.clicks,
          position: Number(p.weightedPosition.toFixed(1)),
        })),
      },
      explanation: `Finalised GSC clicks dropped from ${overview.previous.clicks.toLocaleString()} to ${overview.current.clicks.toLocaleString()} (${overview.deltas.clicksPct.toFixed(1)}%). Top affected URLs account for the bulk of the drop.`,
      recommendedActions: [
        "Inspect the top affected URLs below against live SERPs for AI Overviews, competitor refreshes, or ranking drops.",
        "Refresh outdated headings, statistics, and title/meta tags on the top 3 declining pages.",
        "Check if any recent site deployment changed canonical tags or internal links.",
      ],
      potentialImpact: `Recover up to ${Math.max(0, overview.previous.clicks - overview.current.clicks).toLocaleString()} lost clicks per ${days}d period`,
      verificationPlan: "Compare finalised Clicks, CTR, and Position on affected URLs at 14, 28, and 56 days.",
    });
  }

  // 2. IMMEDIATE ATTENTION — GA4 404 Landing Pages or Canonical Mismatches
  const notFoundCount = ga4?.notFoundPages.length ?? 0;
  if (notFoundCount > 0 || technical.summary.canonicalMismatches > 0) {
    const nfSessions = (ga4?.notFoundPages ?? []).reduce((s, p) => s + p.sessions, 0);
    const score = computeOpportunityScore({
      businessImpact: 82,
      magnitude: Math.min(100, (notFoundCount + technical.summary.canonicalMismatches) * 8),
      confidence: 95,
      urgency: 88,
      strategicRelevance: 80,
      effort: "LOW",
    });
    candidates.push({
      dedupeKey: `immediate:technical-404-canonical`,
      title: `${notFoundCount} active 404 landing page(s) & ${technical.summary.canonicalMismatches} canonical mismatch(es)`,
      bucket: "IMMEDIATE_ATTENTION",
      opportunityType: "TECHNICAL_RISK",
      severity: "HIGH",
      effort: "LOW",
      confidence: "HIGH",
      score,
      context: { timeframe: `${days}d`, source: "GA4 + GSC URL Inspection" },
      evidence: {
        dateRange: ga4?.dateRange ?? overview.provenance.dateRange,
        metrics: { notFoundPages: notFoundCount, wastedSessions: nfSessions, canonicalMismatches: technical.summary.canonicalMismatches },
        affectedUrls: (ga4?.notFoundPages ?? []).slice(0, 6).map((p) => ({
          url: p.pagePath,
          sessions: p.sessions,
        })),
      },
      explanation: `Real visitors are landing on ${notFoundCount} broken (404) URLs (${nfSessions} sessions), wasting crawl equity and losing conversions.`,
      recommendedActions: [
        "Implement 301 redirects from every active 404 landing URL to its closest relevant live page.",
        "Update internal links and XML sitemaps to remove broken or non-canonical URLs.",
      ],
      potentialImpact: `Reclaim ${nfSessions.toLocaleString()} wasted landing sessions and protect crawl budget`,
      verificationPlan: "Verify HTTP 301/200 status and 404 session count dropping to 0 within 14 days.",
    });
  }

  // 3. QUICK WINS — High-Value Striking Distance Keywords (Commercial Boosted!)
  if (striking.candidates.length > 0) {
    const commercialStriking = striking.candidates.filter((s) => {
      const c = classMap.get(s.query.toLowerCase());
      return c && (c.commercialPriority === "Very High" || c.commercialPriority === "High");
    });
    const topList = (commercialStriking.length >= 3 ? commercialStriking : striking.candidates).slice(0, 8);
    const estClicks = topList.reduce((s, x) => s + x.estimatedIncrementalClicks, 0);
    const score = computeOpportunityScore({
      businessImpact: commercialStriking.length > 0 ? 88 : 74,
      magnitude: Math.min(100, topList.length * 12),
      confidence: 88,
      urgency: 70,
      strategicRelevance: 85,
      effort: "LOW",
    });
    candidates.push({
      dedupeKey: `quickwin:striking-distance`,
      title: `${topList.length} striking-distance queries (pos 4–15) ready for Top 3 push`,
      bucket: "QUICK_WINS",
      opportunityType: "STRIKING_DISTANCE",
      severity: "HIGH",
      effort: "LOW",
      confidence: "HIGH",
      score,
      context: {
        timeframe: `${days}d`,
        commercialCount: commercialStriking.length,
        source: "GSC Query Grain + Query Classifier",
      },
      evidence: {
        dateRange: overview.provenance.dateRange,
        affectedQueries: topList.map((q) => ({
          query: q.query,
          position: Number(q.weightedPosition.toFixed(1)),
          impressions: q.impressions,
          clicks: q.clicks,
          estGain: q.estimatedIncrementalClicks,
          intent: classMap.get(q.query.toLowerCase())?.primaryIntent ?? "Unclassified",
        })),
      },
      explanation: `These queries already rank on page 1 or top of page 2 with real impressions. Moving them into positions 1–3 requires targeted on-page optimization rather than net-new content.`,
      recommendedActions: [
        "Strengthen H1/H2 relevance and add concise direct-answer sections for the top 5 queries.",
        "Add 3–5 internal links using descriptive anchor text from your highest-authority pages.",
      ],
      potentialImpact: `Estimated +${estClicks.toLocaleString()} incremental clicks if moved into Top 3 (range based on site CTR curve)`,
      verificationPlan: "Track Average Position & Clicks on these queries at 14 and 28 days.",
    });
  }

  // 4. QUICK WINS — High-Impression, Low-CTR Queries
  const lowCtrQueries = keywords.rows
    .filter((q) => q.impressions >= 100 && q.weightedPosition <= 12 && q.ctr < 0.025)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 8);
  if (lowCtrQueries.length > 0) {
    const potential = lowCtrQueries.reduce(
      (s, q) => s + Math.max(0, Math.round(q.impressions * (0.045 - q.ctr))),
      0
    );
    const score = computeOpportunityScore({
      businessImpact: 78,
      magnitude: Math.min(100, lowCtrQueries.length * 12),
      confidence: 84,
      urgency: 65,
      strategicRelevance: 80,
      effort: "LOW",
    });
    candidates.push({
      dedupeKey: `quickwin:low-ctr-high-impr`,
      title: `${lowCtrQueries.length} high-impression queries underperforming expected CTR`,
      bucket: "QUICK_WINS",
      opportunityType: "LOW_CTR",
      severity: "MEDIUM",
      effort: "LOW",
      confidence: "HIGH",
      score,
      context: { timeframe: `${days}d`, source: "GSC Search Analytics" },
      evidence: {
        dateRange: overview.provenance.dateRange,
        affectedQueries: lowCtrQueries.map((q) => ({
          query: q.query,
          impressions: q.impressions,
          clicks: q.clicks,
          ctrPct: Number((q.ctr * 100).toFixed(2)),
          position: Number(q.weightedPosition.toFixed(1)),
        })),
      },
      explanation: `These queries already achieve strong page-1 visibility (pos ≤ 12) but earn below 2.5% CTR — signaling weak title tags, missing rich snippets, or SERP crowding.`,
      recommendedActions: [
        "Rewrite title tags and meta descriptions with clear value propositions, current year, and concrete proof.",
        "Test FAQ / Review / Product schema where eligible to expand SERP real estate.",
      ],
      potentialImpact: `Estimated +${potential.toLocaleString()} additional clicks at 4.5% target CTR`,
      verificationPlan: "Monitor CTR and Clicks on updated URLs across 14 and 28 days.",
    });
  }

  // 5. QUICK WINS — Content Recovery (Decaying Pages)
  if (decay.candidates.length > 0) {
    const lostSum = decay.candidates.slice(0, 5).reduce((s, d) => s + d.lostClicks, 0);
    const score = computeOpportunityScore({
      businessImpact: 84,
      magnitude: Math.min(100, decay.candidates.length * 10),
      confidence: 85,
      urgency: 78,
      strategicRelevance: 82,
      effort: "MEDIUM",
    });
    candidates.push({
      dedupeKey: `quickwin:content-decay-recovery`,
      title: `${decay.candidates.length} pages losing clicks vs their prior peak (-${lostSum.toLocaleString()} clicks)`,
      bucket: "QUICK_WINS",
      opportunityType: "CONTENT_RECOVERY",
      severity: "HIGH",
      effort: "MEDIUM",
      confidence: "HIGH",
      score,
      context: { timeframe: `${days}d`, source: "GSC Page History" },
      evidence: {
        dateRange: overview.provenance.dateRange,
        affectedUrls: decay.candidates.slice(0, 6).map((d) => ({
          url: d.pageUrl,
          peakClicks: d.peakPeriodClicks,
          recentClicks: d.recentPeriodClicks,
          lostClicks: d.lostClicks,
          decayPct: Number(d.decayPercent.toFixed(1)),
        })),
      },
      explanation: `Pages with proven historical ranking authority have lost clicks compared to their peak window. Refreshing existing winners converts faster than publishing from scratch.`,
      recommendedActions: [
        "Refresh outdated statistics, examples, and year references on the top 5 decaying URLs.",
        "Audit newly ranking competitors to identify subtopics or FAQs missing from your pages.",
      ],
      potentialImpact: `Recover a meaningful share of ${lostSum.toLocaleString()} lost clicks`,
      verificationPlan: "Measure clicks & weighted position recovery at 28 and 56 days post-refresh.",
    });
  }

  // 6. GROWTH — Untapped Commercial & Comparison Query Opportunities (from 22-Dim Classifier!)
  const commercialUncovered = (classified?.items ?? []).filter(
    (c) =>
      (c.primaryIntent === "Commercial Investigation" ||
        c.primaryIntent === "Comparison" ||
        c.primaryIntent === "Transactional") &&
      c.position > 10 &&
      c.impressions >= 20
  );
  if (commercialUncovered.length > 0) {
    const score = computeOpportunityScore({
      businessImpact: 90,
      magnitude: Math.min(100, commercialUncovered.length * 8),
      confidence: 80,
      urgency: 60,
      strategicRelevance: 92,
      effort: "HIGH",
    });
    candidates.push({
      dedupeKey: `growth:commercial-comparison-gap`,
      title: `${commercialUncovered.length} high-intent commercial/comparison queries ranking outside Top 10`,
      bucket: "GROWTH",
      opportunityType: "COMMERCIAL_GAP",
      severity: "MEDIUM",
      effort: "HIGH",
      confidence: "MEDIUM",
      score,
      context: {
        timeframe: `${days}d`,
        intents: ["Commercial Investigation", "Comparison", "Transactional"],
        source: "GSC + 22-Dim Query Classifier",
      },
      evidence: {
        dateRange: overview.provenance.dateRange,
        affectedQueries: commercialUncovered.slice(0, 8).map((c) => ({
          query: c.query,
          intent: c.primaryIntent,
          format: c.recommendedFormat,
          impressions: c.impressions,
          position: Number(c.position.toFixed(1)),
        })),
      },
      explanation: `Your site is already earning impressions for commercial and comparison searches, but ranking beyond page 1 — indicating missing dedicated comparison, pricing, or service landing pages.`,
      recommendedActions: [
        "Create dedicated comparison, alternatives, or commercial service pages matching the recommended content format for each cluster.",
        "Link these commercial pages from related high-traffic informational guides.",
      ],
      potentialImpact: "High commercial & lead-generation upside (qualitative — depends on landing page conversion rate)",
      verificationPlan: "Track new landing page indexation, Top-10 entry, and GA4 key events at 28/56 days.",
    });
  }

  // 7. BUSINESS — Cross-Source GA4 High-Traffic, Low-Conversion Pages
  if (ga4 && ga4.landingPages.length > 0) {
    const lpAgg = new Map<string, { sessions: number; keyEvents: number }>();
    for (const lp of ga4.landingPages) {
      const cur = lpAgg.get(lp.pagePath) ?? { sessions: 0, keyEvents: 0 };
      cur.sessions += lp.sessions;
      cur.keyEvents += lp.keyEvents;
      lpAgg.set(lp.pagePath, cur);
    }
    const siteHasKeyEvents = Array.from(lpAgg.values()).some((v) => v.keyEvents > 0);
    const lowConvPages = siteHasKeyEvents
      ? Array.from(lpAgg.entries())
          .map(([path, v]) => ({ path, ...v }))
          .filter((p) => p.sessions >= 25 && p.keyEvents === 0)
          .sort((a, b) => b.sessions - a.sessions)
          .slice(0, 6)
      : [];

    if (lowConvPages.length > 0) {
      const totalSess = lowConvPages.reduce((s, p) => s + p.sessions, 0);
      const score = computeOpportunityScore({
        businessImpact: 86,
        magnitude: Math.min(100, lowConvPages.length * 14),
        confidence: 82,
        urgency: 62,
        strategicRelevance: 88,
        effort: "MEDIUM",
      });
      candidates.push({
        dedupeKey: `business:ga4-high-traffic-zero-conv`,
        title: `${lowConvPages.length} high-traffic GA4 landing pages generating 0 key events (${totalSess} sessions)`,
        bucket: "BUSINESS",
        opportunityType: "CROSS_SOURCE",
        severity: "MEDIUM",
        effort: "MEDIUM",
        confidence: "HIGH",
        score,
        context: { timeframe: `${days}d`, source: "GA4 Landing Pages" },
        evidence: {
          dateRange: ga4.dateRange,
          affectedUrls: lowConvPages.map((p) => ({
            url: p.path,
            sessions: p.sessions,
            keyEvents: p.keyEvents,
          })),
        },
        explanation: `These landing pages attract real audience volume (${totalSess} sessions) but produce zero recorded GA4 conversions — indicating either missing CTAs/lead magnets or unconfigured GA4 key event tracking.`,
        recommendedActions: [
          "Verify GA4 Key Events are configured for form submits, demo requests, and checkout events.",
          "Add contextual mid-article CTAs or comparison links guiding readers toward commercial service pages.",
        ],
        potentialImpact: "Conversion rate optimization opportunity across active organic traffic",
        verificationPlan: "Track GA4 Key Events & conversion rate on these landing pages over 28 days.",
      });
    }
  }

  // 8. GROWTH / AI VISIBILITY — Cross-Source AI Discrepancies
  if (aiVis && aiVis.discrepancies.length > 0) {
    const topDisc = aiVis.discrepancies[0];
    const score = computeOpportunityScore({
      businessImpact: 72,
      magnitude: 65,
      confidence: 78,
      urgency: topDisc.severity === "HIGH" ? 80 : 55,
      strategicRelevance: 85,
      effort: "MEDIUM",
    });
    candidates.push({
      dedupeKey: `growth:ai-discrepancy:${topDisc.code}`,
      title: topDisc.title,
      bucket: topDisc.severity === "HIGH" ? "IMMEDIATE_ATTENTION" : "GROWTH",
      opportunityType: "AI_VISIBILITY",
      severity: topDisc.severity,
      effort: "MEDIUM",
      confidence: "MEDIUM",
      score,
      context: { timeframe: `${days}d`, source: "Cloudflare + GSC Gen-AI + Bing AI + GA4" },
      evidence: {
        dateRange: overview.provenance.dateRange,
        metrics: {
          aiBotRequests: aiVis.accessibility.totalAiBotRequests,
          gscGenAiClicks: aiVis.platformVisibility.googleGenerativeAi.clicks,
          bingAiCitations: aiVis.platformVisibility.bingAiPerformance.totalCitations,
          ga4AiReferrals: aiVis.businessOutcomes.aiReferralSessions,
        },
      },
      explanation: topDisc.explanation,
      recommendedActions: [topDisc.recommendation],
      potentialImpact: "Improve AI search accessibility and capture identifiable AI referral outcomes",
      verificationPlan: "Re-evaluate Cloudflare bot 2xx rates, Bing AI imports, and GA4 AI referrals at 28 days.",
    });
  }

  // 9. RECENTLY IMPROVED — Breakout / Rising Pages
  const risingPages = pages.topPages
    .filter((p) => p.clicks > p.previousClicks && p.clicks >= 5 && p.clicksDeltaPct >= 20)
    .sort((a, b) => (b.clicks - b.previousClicks) - (a.clicks - a.previousClicks))
    .slice(0, 6);
  if (risingPages.length > 0) {
    const gained = risingPages.reduce((s, p) => s + (p.clicks - p.previousClicks), 0);
    const score = computeOpportunityScore({
      businessImpact: 70,
      magnitude: Math.min(100, risingPages.length * 14),
      confidence: 92,
      urgency: 40,
      strategicRelevance: 75,
      effort: "LOW",
    });
    candidates.push({
      dedupeKey: `improved:rising-pages:${days}d`,
      title: `${risingPages.length} pages gaining organic visibility (+${gained.toLocaleString()} clicks)`,
      bucket: "RECENTLY_IMPROVED",
      opportunityType: "GROWTH_WIN",
      severity: "LOW",
      effort: "LOW",
      confidence: "HIGH",
      score,
      context: { timeframe: `${days}d`, source: "GSC Page Performance" },
      evidence: {
        dateRange: overview.provenance.dateRange,
        affectedUrls: risingPages.map((p) => ({
          url: p.pageUrl,
          prev: p.previousClicks,
          curr: p.clicks,
          deltaPct: Number(p.clicksDeltaPct.toFixed(1)),
        })),
      },
      explanation: `These pages outperformed their prior period by ≥20%, signaling strong content-market fit worth replicating across adjacent topics.`,
      recommendedActions: [
        "Replicate the structure, depth, and internal linking of these winning pages on related commercial topics.",
        "Add conversion CTAs to capture business value from the new traffic wave.",
      ],
      potentialImpact: `+${gained.toLocaleString()} clicks already realized; strong template for scaling`,
      verificationPlan: "Confirm sustained click retention and GA4 conversion lift over the next 28 days.",
    });
  }

  // Deduplicated upsert into Opportunity table (preserving user status/assignment/notes!)
  for (const c of candidates) {
    await prisma.opportunity.upsert({
      where: { siteId_dedupeKey: { siteId, dedupeKey: c.dedupeKey } },
      update: {
        title: c.title,
        bucket: c.bucket,
        opportunityType: c.opportunityType,
        priorityScore: c.score.finalScore,
        scoreBreakdownJson: JSON.stringify(c.score),
        severity: c.severity,
        effort: c.effort,
        confidence: c.confidence,
        contextJson: JSON.stringify(c.context),
        evidenceJson: JSON.stringify(c.evidence),
        explanation: c.explanation,
        recommendedActionsJson: JSON.stringify(c.recommendedActions),
        potentialImpact: c.potentialImpact,
        verificationPlan: c.verificationPlan,
      },
      create: {
        siteId,
        dedupeKey: c.dedupeKey,
        title: c.title,
        bucket: c.bucket,
        opportunityType: c.opportunityType,
        priorityScore: c.score.finalScore,
        scoreBreakdownJson: JSON.stringify(c.score),
        severity: c.severity,
        effort: c.effort,
        confidence: c.confidence,
        contextJson: JSON.stringify(c.context),
        evidenceJson: JSON.stringify(c.evidence),
        explanation: c.explanation,
        recommendedActionsJson: JSON.stringify(c.recommendedActions),
        potentialImpact: c.potentialImpact,
        verificationPlan: c.verificationPlan,
        status: "DETECTED",
      },
    });
  }

  const stored = await prisma.opportunity.findMany({
    where: { siteId },
    orderBy: [{ priorityScore: "desc" }, { updatedAt: "desc" }],
  });

  const parsed = stored.map((o) => ({
    ...o,
    scoreBreakdown: safeJson<ScoreBreakdown>(o.scoreBreakdownJson, {
      businessImpact: 50,
      magnitude: 50,
      confidence: 50,
      urgency: 50,
      strategicRelevance: 50,
      effortAdjustment: 0,
      finalScore: o.priorityScore,
    }),
    context: safeJson<Record<string, unknown>>(o.contextJson, {}),
    evidence: safeJson<Record<string, unknown>>(o.evidenceJson, {}),
    recommendedActions: safeJson<string[]>(o.recommendedActionsJson, []),
  }));

  return {
    siteId,
    dateRange: overview.provenance.dateRange,
    comparisonRange: overview.provenance.comparisonRange,
    total: parsed.length,
    buckets: {
      IMMEDIATE_ATTENTION: parsed.filter((o) => o.bucket === "IMMEDIATE_ATTENTION" && o.status !== "DISMISSED"),
      QUICK_WINS: parsed.filter((o) => o.bucket === "QUICK_WINS" && o.status !== "DISMISSED"),
      GROWTH: parsed.filter((o) => o.bucket === "GROWTH" && o.status !== "DISMISSED"),
      BUSINESS: parsed.filter((o) => o.bucket === "BUSINESS" && o.status !== "DISMISSED"),
      RECENTLY_IMPROVED: parsed.filter((o) => o.bucket === "RECENTLY_IMPROVED" && o.status !== "DISMISSED"),
    },
    all: parsed,
    bingAvailable: Boolean(bing && bing.current.impressions > 0),
  };
}

function safeJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
