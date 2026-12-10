import { describe, expect, it } from "vitest";
import { analyzeSeasonalAndFestive } from "@/lib/semantic/seasonal-festive";
import {
  matchKeywordToSilo,
  matchPageToSilo,
} from "@/lib/semantic/tracked-groups";

describe("Seasonal & Festive Change Intelligence", () => {
  it("detects Diwali festive surge and separates post-festive normalization from SEO penalty", () => {
    const dailyTotals: Array<{ date: string; clicks: number; impressions: number }> = [];
    // Pre-Diwali baseline (Oct 21 – Nov 3, 2026): ~100 clicks/day
    for (let d = 21; d <= 31; d++) {
      dailyTotals.push({
        date: `2026-10-${String(d).padStart(2, "0")}`,
        clicks: 100,
        impressions: 2000,
      });
    }
    for (let d = 1; d <= 3; d++) {
      dailyTotals.push({
        date: `2026-11-${String(d).padStart(2, "0")}`,
        clicks: 100,
        impressions: 2000,
      });
    }
    // Diwali peak window (Nov 4 – Nov 14, 2026): ~165 clicks/day (+65%)
    for (let d = 4; d <= 14; d++) {
      dailyTotals.push({
        date: `2026-11-${String(d).padStart(2, "0")}`,
        clicks: 165,
        impressions: 3400,
      });
    }
    // Post-Diwali cool-down (Nov 15 – Nov 22, 2026): ~105 clicks/day
    for (let d = 15; d <= 22; d++) {
      dailyTotals.push({
        date: `2026-11-${String(d).padStart(2, "0")}`,
        clicks: 105,
        impressions: 2100,
      });
    }

    const result = analyzeSeasonalAndFestive(dailyTotals, "2026-11-22");
    const diwali = result.observedEvents.find((e) => e.id === "diwali-2026");

    expect(diwali).toBeDefined();
    expect(diwali?.verdict).toBe("FESTIVE_SURGE");
    expect(diwali?.liftPct).toBeCloseTo(65, 0);
    expect(diwali?.aiInterpretation).toContain("normalization");
    expect(result.upcomingEvents.some((u) => u.id === "bfcm-2026")).toBe(true);
  });
});

describe("Custom Tracked Silos — Keyword & Page Matching", () => {
  it("matches exact and contains keywords cleanly for silos like MG Windsor", () => {
    const items = ["mg windsor", "mg windsor ev price", "mg windsor range"];
    expect(matchKeywordToSilo("MG Windsor EV Price in India", items, "CONTAINS")).toBe("mg windsor");
    expect(matchKeywordToSilo("mg windsor range", items, "EXACT")).toBe("mg windsor range");
    expect(matchKeywordToSilo("mg windsor range test", items, "EXACT")).toBeNull();
    expect(matchKeywordToSilo("tata nexxon ev", items, "CONTAINS")).toBeNull();
  });

  it("matches full URLs and relative paths cleanly for agency-published blog page silos", () => {
    const pages = [
      "/blog/ai-visibility-guide",
      "https://thehubcontent.com/blog/technical-seo-checklist/",
    ];
    expect(
      matchPageToSilo(
        "https://thehubcontent.com/blog/ai-visibility-guide",
        pages,
        "EXACT"
      )
    ).toBe("/blog/ai-visibility-guide");
    expect(
      matchPageToSilo(
        "https://thehubcontent.com/blog/technical-seo-checklist",
        pages,
        "EXACT"
      )
    ).toBe("https://thehubcontent.com/blog/technical-seo-checklist/");
    expect(
      matchPageToSilo(
        "https://thehubcontent.com/pricing",
        pages,
        "CONTAINS"
      )
    ).toBeNull();
  });
});
