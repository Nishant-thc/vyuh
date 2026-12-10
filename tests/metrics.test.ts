import { describe, expect, it } from "vitest";
import {
  aggregateMetrics,
  assignKeywordBucket,
  classifyBrandedQuery,
  computeHiddenQueryGap,
  computeWeightedPosition,
  detectContentDecay,
  detectStrikingDistance,
  reconcileTotals,
} from "@/lib/semantic/metrics";

describe("O+ Canonical Metric Engine (PRD §4.3, §4.5, §7)", () => {
  it("computes impression-weighted average position rather than averaging averages", () => {
    // Row 1: 100 impressions at pos 2.0 (positionSum = 200)
    // Row 2: 900 impressions at pos 10.0 (positionSum = 9000)
    // Naive average of averages would be 6.0; true weighted average is 9200 / 1000 = 9.2
    const agg = aggregateMetrics([
      { clicks: 30, impressions: 100, positionSum: 200 },
      { clicks: 20, impressions: 900, positionSum: 9000 },
    ]);
    expect(agg.weightedPosition).toBeCloseTo(9.2, 5);
    expect(computeWeightedPosition(9200, 1000)).toBeCloseTo(9.2, 5);
    expect(agg.ctr).toBeCloseTo(0.05, 5);
  });

  it("excludes provisional days when includeProvisional is false", () => {
    const agg = aggregateMetrics(
      [
        { clicks: 100, impressions: 1000, positionSum: 3000, isProvisional: false },
        { clicks: 50, impressions: 500, positionSum: 2000, isProvisional: true },
      ],
      { includeProvisional: false }
    );
    expect(agg.clicks).toBe(100);
    expect(agg.impressions).toBe(1000);
    expect(agg.finalizedRows).toBe(1);
    expect(agg.provisionalRows).toBe(1);
  });

  it("exposes hidden/anonymised query gap between authoritative totals and visible queries", () => {
    const gap = computeHiddenQueryGap(
      { clicks: 1000, impressions: 15000 },
      { clicks: 820, impressions: 11000 }
    );
    expect(gap.hiddenClicks).toBe(180);
    expect(gap.hiddenClicksShare).toBeCloseTo(0.18, 4);
    expect(gap.hiddenImpressions).toBe(4000);
  });

  it("classifies branded queries and enforces first-match-wins keyword buckets", () => {
    expect(classifyBrandedQuery("Nayara Petrol Pump Near Me", ["nayara", "essar"])).toBe(
      true
    );
    expect(classifyBrandedQuery("petrol pump franchise cost", ["nayara"])).toBe(false);

    const buckets = [
      { name: "Franchise", priority: 1, patterns: ["franchise", "petrol pump"] },
      {
        name: "Locator",
        priority: 2,
        patterns: ["petrol pump", "near me"],
        exclusions: ["franchise"],
      },
    ];
    // Matches both, priority 1 wins (no double counting)
    expect(assignKeywordBucket("petrol pump near me", buckets)).toBe("Franchise");
    expect(assignKeywordBucket("ev station near me", buckets)).toBe("Locator");
    expect(assignKeywordBucket("unrelated query", buckets)).toBeNull();
  });

  it("detects striking distance opportunities and estimates incremental clicks", () => {
    const results = detectStrikingDistance(
      [
        {
          query: "how to open petrol pump",
          clicks: 80,
          impressions: 4000,
          positionSum: 4000 * 7.5,
          isBranded: false,
          bucketName: "Franchise",
        },
        {
          query: "brand nav query",
          clicks: 500,
          impressions: 1000,
          positionSum: 1000 * 1.2, // Already top 3 -> excluded
          isBranded: true,
          bucketName: null,
        },
      ],
      { minPosition: 4, maxPosition: 20, minImpressions: 250, siteTop3Ctr: 0.12 }
    );
    expect(results).toHaveLength(1);
    expect(results[0].query).toBe("how to open petrol pump");
    expect(results[0].ctrCurveSource).toBe("SITE_CTR_CURVE");
    expect(results[0].estimatedIncrementalClicks).toBe(400); // 4000 * 0.12 - 80
  });

  it("detects content decay sorted by lost clicks", () => {
    const decay = detectContentDecay([
      {
        pageUrl: "https://example.com/a",
        pageType: "Editorial",
        peakPeriodClicks: 500,
        recentPeriodClicks: 300,
        recentImpressions: 9000,
        recentPositionSum: 9000 * 8.1,
      },
      {
        pageUrl: "https://example.com/b",
        pageType: "Commercial",
        peakPeriodClicks: 200,
        recentPeriodClicks: 220, // Growing -> excluded
        recentImpressions: 5000,
        recentPositionSum: 5000 * 4.0,
      },
    ]);
    expect(decay).toHaveLength(1);
    expect(decay[0].lostClicks).toBe(200);
    expect(decay[0].decayPercent).toBeCloseTo(40, 2);
  });

  it("enforces Release Gate 1 reconciliation within 1% tolerance", () => {
    const pass = reconcileTotals(
      { clicks: 10050, impressions: 150200 },
      { clicks: 10000, impressions: 150000 },
      1.0
    );
    expect(pass.passed).toBe(true);

    const fail = reconcileTotals(
      { clicks: 9700, impressions: 150000 },
      { clicks: 10000, impressions: 150000 },
      1.0
    );
    expect(fail.passed).toBe(false);
    expect(fail.clicksVariancePct).toBeCloseTo(3.0, 2);
  });
});
