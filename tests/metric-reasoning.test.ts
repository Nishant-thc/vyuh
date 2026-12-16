import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { AuthorizationError, buildAuthContextForUserId } from "@/lib/auth/rbac";
import { authenticateMcpBearerToken } from "@/lib/mcp/auth";
import {
  executeMcpTool,
  MCP_PROMPTS,
  MCP_TOOLS,
  renderMcpPrompt,
} from "@/lib/mcp/registry";
import { POST as mcpPost } from "@/app/api/mcp/route";
import {
  analyzeHistoricalTrend,
  buildMetricReasoningNarrative,
  classifyMetricDirection,
  decomposeAdditiveSegments,
  decomposeClicksChange,
  evaluateConfidenceAndCaveats,
  explainMetricChange,
  rankDimensionDrivers,
  type MetricChangeExplanation,
} from "@/lib/semantic/metric-reasoning";

describe("AI Metric Reasoning — Pure Attribution, Factor Reconciliation & Caveats", () => {
  it("reconciles Clicks = Impressions × CTR exactly (zero residual) for both declines and increases", () => {
    // Decline scenario: impressions fell AND CTR fell alongside worsening position
    const decline = decomposeClicksChange(
      { clicks: 1000, impressions: 20000, ctr: 0.05, weightedPosition: 5.0 },
      { clicks: 600, impressions: 15000, ctr: 0.04, weightedPosition: 7.2 }
    );
    expect(decline.reconciliation.actual_delta).toBe(-400);
    expect(decline.reconciliation.factor_sum).toBeCloseTo(-400, 2);
    expect(decline.reconciliation.residual).toBeCloseTo(0, 2);
    expect(decline.reconciliation.reconciled).toBe(true);

    const demandFactor = decline.factors.find(
      (f) => f.factor === "demand_impressions_effect"
    );
    const rankCtrFactor = decline.factors.find(
      (f) => f.factor === "ranking_ctr_effect"
    );
    expect(demandFactor).toBeDefined();
    expect(rankCtrFactor).toBeDefined();
    // Exact Shapley values:
    // Demand: (15000 - 20000) * (0.05 + 0.04)/2 = -5000 * 0.045 = -225
    // CTR:    (0.04 - 0.05) * (20000 + 15000)/2 = -0.01 * 17500 = -175
    expect(demandFactor!.contribution).toBeCloseTo(-225, 2);
    expect(rankCtrFactor!.contribution).toBeCloseTo(-175, 2);

    // Increase scenario: steady position, CTR improved (SERP snippet / click-share gain)
    const increase = decomposeClicksChange(
      { clicks: 500, impressions: 10000, ctr: 0.05, weightedPosition: 4.5 },
      { clicks: 720, impressions: 12000, ctr: 0.06, weightedPosition: 4.4 }
    );
    expect(increase.reconciliation.actual_delta).toBe(220);
    expect(increase.reconciliation.factor_sum).toBeCloseTo(220, 2);
    expect(increase.reconciliation.reconciled).toBe(true);
    expect(
      increase.factors.some((f) => f.factor === "serp_ctr_effect")
    ).toBe(true);
  });

  it("reconciles additive segments (Branded + Non-Branded + Hidden) to 100% of total change", () => {
    const res = decomposeAdditiveSegments(-300, [
      { factor: "branded", label: "Branded", baseline: 500, current: 450 },
      { factor: "non_branded", label: "Non-Branded", baseline: 800, current: 600 },
      { factor: "hidden", label: "Hidden", baseline: 200, current: 150 },
    ]);
    expect(res.reconciliation.reconciled).toBe(true);
    expect(res.reconciliation.factor_sum).toBe(-300);
    expect(res.reconciliation.residual).toBe(0);
    expect(res.factors[0].factor).toBe("non_branded");
    expect(res.factors[0].share_of_change_pct).toBeCloseTo(66.7, 1);
  });

  it("ranks same-direction primary drivers by impact and separates offsetting drivers", () => {
    const ranked = rankDimensionDrivers(
      "page",
      [
        { entity: "/dealership", baseline: 500, current: 300 }, // -200 (primary #1)
        { entity: "/blog/guide", baseline: 400, current: 250 }, // -150 (primary #2)
        { entity: "/pricing", baseline: 100, current: 150 }, // +50 (offsetting)
      ],
      -300
    );

    expect(ranked.primary).toHaveLength(2);
    expect(ranked.primary[0].entity).toBe("/dealership");
    expect(ranked.primary[0].delta).toBe(-200);
    expect(ranked.primary[0].share_of_change_pct).toBeCloseTo(66.7, 1);
    expect(ranked.primary[1].entity).toBe("/blog/guide");
    expect(ranked.offsetting).toHaveLength(1);
    expect(ranked.offsetting[0].entity).toBe("/pricing");
    expect(ranked.offsetting[0].delta).toBe(50);
  });

  it("correctly distinguishes numeric direction vs performance direction for weightedPosition", () => {
    // Rank improved from #8.0 to #5.0 => numeric delta = -3.0 (decrease), performance = improved
    const improved = classifyMetricDirection("weightedPosition", -3.0, -37.5);
    expect(improved.direction).toBe("decrease");
    expect(improved.performance_direction).toBe("improved");

    // Rank worsened from #5.0 to #8.0 => numeric delta = +3.0 (increase), performance = declined
    const declined = classifyMetricDirection("weightedPosition", 3.0, 60.0);
    expect(declined.direction).toBe("increase");
    expect(declined.performance_direction).toBe("declined");
  });

  it("detects historical snapshot trend patterns (STEP_CHANGE vs INSUFFICIENT_DATA)", () => {
    const step = analyzeHistoricalTrend(
      [
        { date: "2026-11-01", value: 100 },
        { date: "2026-11-02", value: 102 },
        { date: "2026-11-03", value: 98 },
        { date: "2026-11-04", value: 60 },
        { date: "2026-11-05", value: 58 },
        { date: "2026-11-06", value: 62 },
      ],
      [
        { date: "2026-10-25", value: 100 },
        { date: "2026-10-26", value: 100 },
        { date: "2026-10-27", value: 100 },
        { date: "2026-10-28", value: 100 },
        { date: "2026-10-29", value: 100 },
        { date: "2026-10-30", value: 100 },
      ],
      6
    );
    expect(step.pattern).toBe("STEP_CHANGE");
    expect(step.days_below_baseline).toBe(4);

    const sparse = analyzeHistoricalTrend(
      [{ date: "2026-11-01", value: 100 }],
      [],
      28
    );
    expect(sparse.pattern).toBe("INSUFFICIENT_DATA");
  });

  it("emits explicit caveats and lowers confidence for partial syncs, small samples, and hidden query gaps", () => {
    const lowConf = evaluateConfidenceAndCaveats({
      metric: "clicks",
      baselineValue: 40,
      currentValue: 25,
      daysAnalyzed: 10,
      expectedDays: 28,
      syncStatus: "STALE",
      syncError: "Quota limit reached",
      includeProvisional: true,
      hiddenQueryShare: 0.42,
    });
    expect(lowConf.confidence).toBe("LOW");
    expect(lowConf.caveats.some((c) => c.includes("Partial sync coverage"))).toBe(true);
    expect(lowConf.caveats.some((c) => c.includes("Small sample size"))).toBe(true);
    expect(lowConf.caveats.some((c) => c.includes("anonymised/hidden"))).toBe(true);
    expect(lowConf.caveats.some((c) => c.includes("STALE"))).toBe(true);
  });

  it("formats narrative with What changed → Why it changed → Evidence & caveats → Recommended next checks", () => {
    const base: Omit<MetricChangeExplanation, "narrative"> = {
      metric: "clicks",
      metric_label: "GSC Clicks",
      scope: "site",
      target: { siteId: "site_x", clientName: "Acme", hostname: "acme.test" },
      summary: "Clicks fell 20% due to CTR drop.",
      direction: "decrease",
      performance_direction: "declined",
      baseline_value: 1000,
      current_value: 800,
      delta: -200,
      pct_change: -20,
      confidence: "HIGH",
      confidence_score: 88,
      confidence_reasons: ["Healthy sync"],
      factor_breakdown: [
        {
          factor: "serp_ctr_effect",
          label: "CTR / SERP Click-Share Effect",
          contribution: -200,
          share_of_change_pct: 100,
          interpretation: "CTR fell while impressions were steady.",
        },
      ],
      reconciliation: {
        factor_sum: -200,
        actual_delta: -200,
        residual: 0,
        reconciled: true,
        visible_query_coverage_pct: 85,
        hidden_query_delta: -20,
      },
      primary_drivers: [
        {
          dimension: "page",
          entity: "/guide",
          baseline: 400,
          current: 250,
          delta: -150,
          pct_change: -37.5,
          share_of_change_pct: 75,
          direction: "decrease",
        },
      ],
      offsetting_drivers: [],
      dimension_breakdowns: {},
      correlated_events: [],
      historical_trend: {
        pattern: "GRADUAL_TREND",
        days_analyzed: 28,
        expected_days: 28,
        days_above_baseline: 5,
        days_below_baseline: 23,
        first_half_avg: 32,
        second_half_avg: 25,
        peak_day: { date: "2026-11-01", value: 40 },
        trough_day: { date: "2026-11-26", value: 20 },
        summary: "Gradual downward slope.",
      },
      caveats: ["Latest 3 provisional days excluded."],
      next_steps: ["Audit live SERPs for /guide."],
      provenance: {
        source: "Google Search Console (WEB)",
        dateRange: "2026-11-01 to 2026-11-28",
        comparisonRange: "2026-10-04 to 2026-10-31",
        includeProvisional: false,
        provisionalDaysExcludedNote: "Excluded",
        lastSyncAt: null,
        isDemo: true,
      },
    };
    const narrative = buildMetricReasoningNarrative(base);
    expect(narrative).toContain("### What changed");
    expect(narrative).toContain("### Why it changed (quantified drivers)");
    expect(narrative).toContain("### Evidence & caveats");
    expect(narrative).toContain("### Recommended next checks");
  });
});

describe("AI Metric Reasoning — Remote MCP Registration, Parity & RBAC Isolation", () => {
  it("registers explain_metric_change in MCP_TOOLS and updates prompts for structured reasoning", () => {
    const tool = MCP_TOOLS.find((t) => t.name === "explain_metric_change");
    expect(tool).toBeDefined();
    expect(tool?.accessMode).toBe("READ_ONLY");
    expect(tool?.description).toContain("What changed");
    expect(tool?.description).toContain("Why it changed");

    const prompt = MCP_PROMPTS.find((p) => p.name === "explain_metric_change");
    expect(prompt).toBeDefined();

    const rendered = renderMcpPrompt("seo_performance_review", {
      clientName: "Nayara Energy",
      days: "28",
    });
    const text = rendered.messages[0].content.text;
    expect(text).toContain("explain_metric_change");
    expect(text).toContain("What changed");
    expect(text).toContain("Why it changed");
    expect(text).toContain("Evidence & caveats");
    expect(text).toContain("Recommended next checks");
  });

  it("returns identical reconciled reasoning from Shared Semantic Layer and Remote MCP for Priya on Nayara Energy", async () => {
    const priyaAuth = await authenticateMcpBearerToken("oplus_mcp_demo_priya_nayara");

    const direct = await explainMetricChange(priyaAuth.user, {
      siteId: "site_nayara",
      metric: "clicks",
      days: 28,
    });
    const viaMcp = (await executeMcpTool(
      priyaAuth.user,
      "explain_metric_change",
      { siteId: "site_nayara", metric: "clicks", days: 28 },
      "Vitest"
    )) as MetricChangeExplanation;

    // Exact UI <-> MCP reconciliation parity
    expect(viaMcp.summary).toBe(direct.summary);
    expect(viaMcp.direction).toBe(direct.direction);
    expect(viaMcp.delta).toBe(direct.delta);
    expect(viaMcp.pct_change).toBe(direct.pct_change);
    expect(viaMcp.factor_breakdown).toEqual(direct.factor_breakdown);
    expect(viaMcp.primary_drivers).toEqual(direct.primary_drivers);
    expect(viaMcp.caveats).toEqual(direct.caveats);
    expect(viaMcp.next_steps).toEqual(direct.next_steps);

    // Structured fields & reconciliation guarantees
    expect(viaMcp.reconciliation.reconciled).toBe(true);
    expect(viaMcp.factor_breakdown.length).toBeGreaterThanOrEqual(2);
    expect(viaMcp.primary_drivers.length).toBeGreaterThanOrEqual(1);
    expect(viaMcp.correlated_events.length).toBeGreaterThanOrEqual(1);
    expect(viaMcp.caveats.length).toBeGreaterThanOrEqual(1);
    expect(viaMcp.next_steps.length).toBeGreaterThanOrEqual(1);
    expect(viaMcp.narrative).toContain("### What changed");
    expect(viaMcp.narrative).toContain("### Why it changed (quantified drivers)");

    // Also verify other metrics reconcile cleanly
    for (const m of ["impressions", "ctr", "weightedPosition", "sessions"] as const) {
      const mExp = await explainMetricChange(priyaAuth.user, {
        siteId: "site_nayara",
        metric: m,
        days: 28,
      });
      expect(mExp.metric).toBe(m);
      expect(mExp.reconciliation.reconciled).toBe(true);
      expect(mExp.caveats.length).toBeGreaterThan(0);
    }
  });

  it("enforces strict per-user RBAC scoping (Priya=Nayara only, Rohan=Aurelia & Veda, Aarav=All) and 401 for Vikram", async () => {
    const priyaAuth = await authenticateMcpBearerToken("oplus_mcp_demo_priya_nayara");
    const rohan = await buildAuthContextForUserId("user_local_rohan");
    const ownerAuth = await authenticateMcpBearerToken("oplus_mcp_demo_owner_aarav");
    expect(rohan).not.toBeNull();

    // Priya: blocked from unauthorized clients
    await expect(
      executeMcpTool(
        priyaAuth.user,
        "explain_metric_change",
        { siteId: "site_kestrel", metric: "clicks", days: 28 },
        "Vitest"
      )
    ).rejects.toThrow(AuthorizationError);

    // Priya portfolio scope includes ONLY Nayara (1 site)
    const priyaPortfolio = (await executeMcpTool(
      priyaAuth.user,
      "explain_metric_change",
      { metric: "clicks", days: 28 },
      "Vitest"
    )) as MetricChangeExplanation;
    expect(priyaPortfolio.scope).toBe("portfolio");
    expect(priyaPortfolio.target.siteCount).toBe(1);

    // Rohan: authorized on Aurelia & Veda, blocked on Nayara & Kestrel
    const rohanSites = await prisma.site.findMany({
      where: { clientId: { in: rohan!.authorizedClientIds } },
    });
    expect(rohanSites.length).toBe(2);
    const rohanOk = await explainMetricChange(rohan!, {
      siteId: rohanSites[0].id,
      metric: "clicks",
      days: 28,
    });
    expect(rohanOk.scope).toBe("site");
    expect(rohanOk.reconciliation.reconciled).toBe(true);

    const rohanPortfolio = await explainMetricChange(rohan!, {
      metric: "clicks",
      days: 28,
    });
    expect(rohanPortfolio.target.siteCount).toBe(2);

    await expect(
      explainMetricChange(rohan!, { siteId: "site_nayara", metric: "clicks", days: 28 })
    ).rejects.toThrow(AuthorizationError);
    await expect(
      explainMetricChange(rohan!, { siteId: "site_kestrel", metric: "clicks", days: 28 })
    ).rejects.toThrow(AuthorizationError);

    // Aarav (Owner): full portfolio access
    const ownerPortfolio = (await executeMcpTool(
      ownerAuth.user,
      "explain_metric_change",
      { metric: "clicks", days: 28 },
      "Vitest"
    )) as MetricChangeExplanation;
    expect(ownerPortfolio.target.siteCount).toBeGreaterThanOrEqual(4);

    // HTTP POST /api/mcp: Revoked user Vikram MUST be rejected with HTTP 401
    const revokedReq = new Request("http://localhost:3005/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer oplus_mcp_demo_revoked",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "explain_metric_change",
          arguments: { siteId: "site_nayara", metric: "clicks", days: 28 },
        },
      }),
    });
    const revokedRes = await mcpPost(revokedReq);
    expect(revokedRes.status).toBe(401);

    // HTTP POST /api/mcp: Priya calling authorized site succeeds with 200 and writes AuditLog
    const priyaReq = new Request("http://localhost:3005/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer oplus_mcp_demo_priya_nayara",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "explain_metric_change",
          arguments: { siteId: "site_nayara", metric: "clicks", days: 28 },
        },
      }),
    });
    const priyaRes = await mcpPost(priyaReq);
    expect(priyaRes.status).toBe(200);
    const priyaJson = (await priyaRes.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(priyaJson.result.isError).toBe(false);
    const parsed = JSON.parse(priyaJson.result.content[0].text) as MetricChangeExplanation;
    expect(parsed.summary).toContain("Nayara Energy");
    expect(parsed.reconciliation.reconciled).toBe(true);

    // HTTP POST /api/mcp: Priya calling unauthorized site returns tool error
    const unauthReq = new Request("http://localhost:3005/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer oplus_mcp_demo_priya_nayara",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "explain_metric_change",
          arguments: { siteId: "site_kestrel", metric: "clicks", days: 28 },
        },
      }),
    });
    const unauthRes = await mcpPost(unauthReq);
    const unauthJson = (await unauthRes.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(unauthJson.result.isError).toBe(true);
    expect(unauthJson.result.content[0].text).toContain("Access denied");

    // Verify audit trail logged explain_metric_change
    const audit = await prisma.auditLog.findFirst({
      where: {
        userId: priyaAuth.user.id,
        channel: "MCP",
        toolName: "explain_metric_change",
      },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).not.toBeNull();
    expect(audit?.clientId).toBe("client_nayara");
  });
});
