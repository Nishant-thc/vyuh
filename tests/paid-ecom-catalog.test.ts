import { describe, expect, it } from "vitest";
import {
  DEFAULT_VISIBLE_SLUGS,
  INSIGHT_CATALOG,
  getCatalogInsight,
  getHowInsightWorks,
  isValidCatalogSlug,
} from "@/lib/semantic/insight-catalog";
import { computeDateWindowFromAnchor } from "@/lib/semantic/queries";
import { evaluatePaidCannibalization } from "@/lib/semantic/paid-ecommerce-insights";
import {
  AI_PLATFORM_SLUGS,
  parseUrlPlatformBreakdown,
} from "@/lib/semantic/ai-platforms";

describe("54-Insight Library & Default 12 Focus Guardrail", () => {
  it("contains 50+ curated insights with strictly 12 visible by default", () => {
    expect(INSIGHT_CATALOG.length).toBeGreaterThanOrEqual(50);
    expect(DEFAULT_VISIBLE_SLUGS).toHaveLength(12);
    expect(isValidCatalogSlug("ecom-products-pricing")).toBe(true);
    expect(isValidCatalogSlug("ecom-faceted-bloat")).toBe(true);
    expect(isValidCatalogSlug("paid-cannibalization")).toBe(true);
    expect(isValidCatalogSlug("ga4-events-impact")).toBe(true);
    expect(isValidCatalogSlug("seasonal-festive")).toBe(true);
  });

  it("has unique slugs across the entire 54-card catalog", () => {
    const unique = new Set(INSIGHT_CATALOG.map((c) => c.slug));
    expect(unique.size).toBe(INSIGHT_CATALOG.length);
  });
});

describe("Paid vs Organic Branded Cannibalization Detector", () => {
  it("flags HIGH risk and estimates displaced clicks when Paid Search surges while Organic Branded CTR drops", () => {
    const res = evaluatePaidCannibalization({
      paidSessionsCurrent: 1200,
      paidSessionsPrevious: 600, // +100% paid surge
      brandedClicksCurrent: 3500,
      brandedClicksPrevious: 4400, // -20.5% branded drop
      brandedCtrCurrent: 0.35,
      brandedCtrPrevious: 0.44, // -9 pts CTR drop
      brandedImpressionsCurrent: 10000,
    });

    expect(res.riskLevel).toBe("HIGH");
    expect(res.estimatedDisplacedClicks).toBe(900);
    expect(res.diagnosis).toContain("absorbing organic branded clicks");
  });

  it("reports NO_PAID_DATA transparently when Paid Search is inactive", () => {
    const res = evaluatePaidCannibalization({
      paidSessionsCurrent: 0,
      paidSessionsPrevious: 0,
      brandedClicksCurrent: 2000,
      brandedClicksPrevious: 1900,
      brandedCtrCurrent: 0.4,
      brandedCtrPrevious: 0.39,
      brandedImpressionsCurrent: 5000,
    });
    expect(res.riskLevel).toBe("NO_PAID_DATA");
    expect(res.estimatedDisplacedClicks).toBe(0);
  });
});

describe("AI Crawlers Catalog, Hover Info & Custom Date Comparisons", () => {
  it("includes 60 insights with AI Crawler cards and plain-English hover explanations", () => {
    expect(INSIGHT_CATALOG.length).toBeGreaterThanOrEqual(60);
    const aiCard = getCatalogInsight("ai-crawler-visibility");
    expect(aiCard).toBeDefined();
    expect(getHowInsightWorks(aiCard!).length).toBeGreaterThan(30);
  });

  it("computes DoD, WoW, MoM, and custom timeframe-to-timeframe comparison windows", () => {
    const dod = computeDateWindowFromAnchor("2026-11-20", { compare: "dod" });
    expect(dod.currentStart).toBe("2026-11-20");
    expect(dod.previousStart).toBe("2026-11-19");

    const wow = computeDateWindowFromAnchor("2026-11-20", { compare: "wow" });
    expect(wow.currentStart).toBe("2026-11-14");
    expect(wow.previousStart).toBe("2026-11-07");
    expect(wow.previousEnd).toBe("2026-11-13");

    const custom = computeDateWindowFromAnchor("2026-11-20", {
      start: "2026-11-01",
      end: "2026-11-10",
      compare: "custom",
      compareStart: "2026-10-01",
      compareEnd: "2026-10-10",
    });
    expect(custom.currentStart).toBe("2026-11-01");
    expect(custom.currentEnd).toBe("2026-11-10");
    expect(custom.previousStart).toBe("2026-10-01");
    expect(custom.previousEnd).toBe("2026-10-10");
  });

  it("maps per-page bot breakdown JSON into 5 AI platform counts", () => {
    expect(AI_PLATFORM_SLUGS).toHaveLength(5);
    const counts = parseUrlPlatformBreakdown(
      JSON.stringify({
        GPTBot: 40,
        "ChatGPT-User": 15,
        ClaudeBot: 22,
        PerplexityBot: 18,
        Googlebot: 120,
        Bingbot: 30,
      }),
      245
    );
    expect(counts.chatgpt).toBe(55);
    expect(counts.claude).toBe(22);
    expect(counts.perplexity).toBe(18);
    expect(counts.gemini).toBe(120);
    expect(counts.copilot).toBe(30);
  });
});
