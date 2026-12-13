import { describe, expect, it } from "vitest";
import { classifyQueryDeterministic } from "@/lib/semantic/query-classifier";
import { computeOpportunityScore } from "@/lib/semantic/opportunity-engine";
import { transformQueryToCustomerPrompt } from "@/lib/semantic/prompt-library";
import { classifyBotIdentity } from "@/lib/semantic/ai-visibility-v2";
import { runHypothesisTestedRca } from "@/lib/ai/insights-radar-tools";

describe("VYUH Master Query Tagging Taxonomy (22 Dimensions)", () => {
  it("classifies comparison, city-wise, pricing, and competitor queries accurately", () => {
    const comp = classifyQueryDeterministic({
      query: "thehubcontent vs semrush pricing 2026",
      brandedTerms: ["thehubcontent", "the hub content"],
      competitors: ["semrush", "ahrefs"],
    });
    expect(comp.brandClassification).toBe("Brand + Comparison");
    expect(comp.competitorName).toBe("semrush");
    expect(comp.queryArchetypes).toContain("Comparison");
    expect(comp.queryArchetypes).toContain("Pricing");
    expect(comp.modifiers).toContain("Recency");
    expect(comp.commercialPriority).toBe("Very High");

    const local = classifyQueryDeterministic({
      query: "best ecommerce seo agency in mumbai",
      brandedTerms: ["thehubcontent"],
      competitors: [],
    });
    expect(local.brandClassification).toBe("Non-branded");
    expect(local.geoIntent).toBe("City");
    expect(local.geoEntity).toBe("Mumbai");
    expect(local.queryArchetypes).toContain("Best-of");
    expect(local.queryArchetypes).toContain("Location");
    expect(local.primaryIntent).toBe("Transactional");
  });

  it("prevents false substring brand matches using word boundaries and preserves Unknown for ambiguous single words", () => {
    const nonBrand = classifyQueryDeterministic({
      query: "skincare routine",
      brandedTerms: ["car"], // must NOT match "skincare"!
    });
    expect(nonBrand.brandClassification).toBe("Non-branded");

    const ambiguous = classifyQueryDeterministic({
      query: "widgets",
      brandedTerms: ["acme"],
    });
    expect(ambiguous.primaryIntent).toBe("Unclassified");
    expect(ambiguous.funnelStage).toBe("Unknown");
  });
});

describe("VYUH Opportunity Scoring (Transparent 0-100 Formula)", () => {
  it("computes exact weighted base score with effort adjustment", () => {
    const lowEffort = computeOpportunityScore({
      businessImpact: 80,
      magnitude: 80,
      confidence: 80,
      urgency: 80,
      strategicRelevance: 80,
      effort: "LOW",
    });
    expect(lowEffort.effortAdjustment).toBe(6);
    expect(lowEffort.finalScore).toBe(86);

    const highEffort = computeOpportunityScore({
      businessImpact: 80,
      magnitude: 80,
      confidence: 80,
      urgency: 80,
      strategicRelevance: 80,
      effort: "HIGH",
    });
    expect(highEffort.effortAdjustment).toBe(-6);
    expect(highEffort.finalScore).toBe(74);
  });
});

describe("VYUH Deterministic Prompt Opportunity Library", () => {
  it("transforms real queries into traceable customer questions without running AI tests", () => {
    expect(
      transformQueryToCustomerPrompt("best ecommerce seo agency", ["Best-of"], "Commercial Investigation")
    ).toBe("What are the best ecommerce seo agency options right now?");

    expect(
      transformQueryToCustomerPrompt("shopify seo pricing", ["Pricing"], "Transactional")
    ).toContain("How much does");

    expect(
      transformQueryToCustomerPrompt("semrush alternatives", ["Alternatives"], "Comparison")
    ).toBe("What are the best semrush alternatives to consider?");
  });
});

describe("VYUH AI Bot Taxonomy (Strict Accessibility vs Citation Boundary)", () => {
  it("distinguishes AI training, AI search discovery, user retrieval, and general search bots", () => {
    expect(classifyBotIdentity("GPTBot").purpose).toBe("AI_TRAINING");
    expect(classifyBotIdentity("OAI-SearchBot").purpose).toBe("AI_SEARCH_DISCOVERY");
    expect(classifyBotIdentity("ChatGPT-User").purpose).toBe("AI_USER_RETRIEVAL");
    expect(classifyBotIdentity("ClaudeBot").purpose).toBe("AI_TRAINING");
    expect(classifyBotIdentity("PerplexityBot").purpose).toBe("AI_SEARCH_DISCOVERY");
    expect(classifyBotIdentity("Googlebot").purpose).toBe("SEARCH_CRAWLER");
    expect(classifyBotIdentity("Bingbot").purpose).toBe("SEARCH_CRAWLER");
    expect(classifyBotIdentity("RandomScraper/1.0").purpose).toBe("OTHER_BOT");
  });
});

describe("VYUH AI Hypothesis-Tested RCA Engine (Zero Duplicate Detection)", () => {
  it("prioritizes platform sync failure over SEO drop when sync telemetry is unhealthy", async () => {
    const rca = await runHypothesisTestedRca({
      subject: "Site clicks dropped -45%",
      days: 28,
      platformHealth: {
        healthy: false,
        issues: [
          {
            code: "SYNC_STATUS_ERROR",
            severity: "CRITICAL",
            summary: "Site sync status is ERROR",
            detail: "GSC token expired.",
          },
        ],
        syncStatus: "ERROR",
        lastSyncAt: null,
        recentSyncRows: { gscDays: 2, ga4Days: 28, bingDays: 0 },
        disconnectedProviders: ["GOOGLE_GSC"],
      },
      existingAlerts: [],
      existingInsights: [],
      gsc: {
        clicksDeltaPct: -45,
        impressionsDeltaPct: -40,
        ctrDeltaPct: -5,
        positionDelta: 0.1,
        currentPosition: 12.1,
        previousPosition: 12.0,
      },
      ga4SessionsDeltaPct: 3.2,
      bingClicksDeltaPct: 1.0,
      technical: { notIndexed: 0, canonicalMismatches: 0, notFound404s: 0 },
    });

    const syncHyp = rca.hypotheses.find((h) => h.category === "PLATFORM_SYNC_ISSUE");
    expect(syncHyp?.verdict).toBe("SUPPORTED");
    expect(rca.isInconclusive).toBe(false);
    expect(rca.platformIssueRuledOut).toBe(false);
    expect(rca.strongestExplanation).toContain("VYUH Platform Sync");
  });

  it("supports CTR compression and allows inconclusive outcome when metrics are stable", async () => {
    const healthyPlatform = {
      healthy: true,
      issues: [],
      syncStatus: "READY",
      lastSyncAt: new Date().toISOString(),
      recentSyncRows: { gscDays: 28, ga4Days: 28, bingDays: 28 },
      disconnectedProviders: [],
    };

    const ctrRca = await runHypothesisTestedRca({
      subject: "CTR compression check",
      days: 28,
      platformHealth: healthyPlatform,
      existingAlerts: [],
      existingInsights: [],
      gsc: {
        clicksDeltaPct: -32,
        impressionsDeltaPct: 12,
        ctrDeltaPct: -39,
        positionDelta: -0.4,
        currentPosition: 8.2,
        previousPosition: 8.6,
      },
      ga4SessionsDeltaPct: 4.5,
      bingClicksDeltaPct: 0,
      technical: { notIndexed: 0, canonicalMismatches: 0, notFound404s: 0 },
    });

    expect(
      ctrRca.hypotheses.find((h) => h.category === "CTR_SERP_COMPRESSION")?.verdict
    ).toBe("SUPPORTED");
    expect(
      ctrRca.hypotheses.find((h) => h.category === "PLATFORM_SYNC_ISSUE")?.verdict
    ).toBe("REFUTED");

    const flatRca = await runHypothesisTestedRca({
      subject: "Normal week",
      days: 28,
      platformHealth: healthyPlatform,
      existingAlerts: [],
      existingInsights: [],
      gsc: {
        clicksDeltaPct: -2.1,
        impressionsDeltaPct: 1.5,
        ctrDeltaPct: -1.8,
        positionDelta: 0.1,
        currentPosition: 10.1,
        previousPosition: 10.0,
      },
      ga4SessionsDeltaPct: 1.0,
      bingClicksDeltaPct: 0.5,
      technical: { notIndexed: 0, canonicalMismatches: 0, notFound404s: 0 },
    });

    expect(flatRca.isInconclusive).toBe(true);
  });
});
