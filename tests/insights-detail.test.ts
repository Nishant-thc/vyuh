import { describe, expect, it } from "vitest";
import {
  INSIGHT_META,
  INSIGHT_SLUGS,
  isValidInsightSlug,
} from "@/lib/semantic/insight-slugs";
import {
  buildSiteCtrCurve,
  computeHeatmapCells,
  computeStrikingDistanceWithClimb,
} from "@/lib/semantic/insights-detail";

describe("Dedicated 13 Insights — Slugs & Pure Calculations", () => {
  it("registers all 13 insight slugs with metadata and export datasets", () => {
    expect(INSIGHT_SLUGS).toHaveLength(13);
    for (const slug of INSIGHT_SLUGS) {
      expect(isValidInsightSlug(slug)).toBe(true);
      expect(INSIGHT_META[slug].title.length).toBeGreaterThan(2);
      expect(INSIGHT_META[slug].exportDataset.length).toBeGreaterThan(2);
    }
    expect(isValidInsightSlug("unknown-slug")).toBe(false);
  });

  it("computes striking distance with custom climb steps and branded filter", () => {
    const rows = computeStrikingDistanceWithClimb(
      [
        {
          query: "brand name login",
          clicks: 50,
          impressions: 1000,
          positionSum: 6000, // pos 6.0
          isBranded: true,
          bucketName: "Brand",
        },
        {
          query: "enterprise seo platform",
          clicks: 25,
          impressions: 2000,
          positionSum: 14000, // pos 7.0
          isBranded: false,
          bucketName: "Commercial",
        },
      ],
      { minPosition: 4, maxPosition: 20, minImpressions: 100, climbSteps: 3, excludeBranded: true, days: 30 }
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].query).toBe("enterprise seo platform");
    expect(rows[0].weightedPosition).toBeCloseTo(7.0, 2);
    expect(rows[0].afterClimbPosition).toBeCloseTo(4.0, 2);
    expect(rows[0].estExtraMonthly).toBeGreaterThan(100);
  });

  it("builds empirical site CTR curve when sufficient impressions exist", () => {
    const { curve, hasEmpiricalData } = buildSiteCtrCurve([
      { clicks: 300, impressions: 1000, positionSum: 1000 }, // pos 1 -> 30%
      { clicks: 180, impressions: 1000, positionSum: 2000 }, // pos 2 -> 18%
      { clicks: 120, impressions: 1000, positionSum: 3000 }, // pos 3 -> 12%
    ]);
    expect(hasEmpiricalData).toBe(true);
    expect(curve.get(1)).toBeCloseTo(0.3, 3);
    expect(curve.get(2)).toBeCloseTo(0.18, 3);
    expect(curve.get(3)).toBeCloseTo(0.12, 3);
  });

  it("computes calendar heatmap levels, weekday breakdown, and best single day", () => {
    const res = computeHeatmapCells(
      [
        { date: "2026-11-02", clicks: 100, impressions: 2000, positionSum: 10000 },
        { date: "2026-11-03", clicks: 400, impressions: 5000, positionSum: 20000 },
        { date: "2026-11-04", clicks: 250, impressions: 3500, positionSum: 15000 },
      ],
      "clicks"
    );
    expect(res.cells).toHaveLength(3);
    expect(res.bestSingleDay?.date).toBe("2026-11-03");
    expect(res.cells[1].level).toBe(4);
    expect(res.weekdays).toHaveLength(7);
  });
});
