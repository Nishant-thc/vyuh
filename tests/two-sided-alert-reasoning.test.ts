import { describe, expect, it } from "vitest";
import { AuthorizationError, buildAuthContextForUserId } from "@/lib/auth/rbac";
import { authenticateMcpBearerToken } from "@/lib/mcp/auth";
import {
  executeMcpTool,
  MCP_PROMPTS,
  MCP_TOOLS,
  renderMcpPrompt,
} from "@/lib/mcp/registry";
import { POST as mcpPost } from "@/app/api/mcp/route";
import { getAlertsAndChanges } from "@/lib/semantic/queries";
import {
  evaluateTwoSidedAlertReasoning,
  parseAlertSupportingEvidence,
  type AlertSupportingEvidence,
} from "@/lib/semantic/alert-evidence";
import type { MetricChangeExplanation } from "@/lib/semantic/metric-reasoning";

function makeMockExplanation(
  overrides: Partial<MetricChangeExplanation> = {}
): MetricChangeExplanation {
  return {
    metric: "clicks",
    metric_label: "Organic Clicks",
    scope: "site",
    target: {
      siteId: "site_nayara",
      clientId: "client_nayara",
      clientName: "Nayara Energy",
      hostname: "nayaraenergy.com",
    },
    direction: "decrease",
    performance_direction: "declined",
    baseline_value: 2400,
    current_value: 1800,
    delta: -600,
    pct_change: -25,
    summary: "Organic Clicks decreased by -600 (-25.0%).",
    narrative: "Organic Clicks declined primarily due to non-brand ranking drops.",
    factor_breakdown: [
      {
        factor: "demand_impressions_effect",
        label: "Search Demand / Impressions Effect",
        contribution: -250,
        share_of_change_pct: 41.7,
        interpretation: "Impressions fell alongside clicks.",
      },
      {
        factor: "serp_ctr_effect",
        label: "CTR & Ranking Efficiency Effect",
        contribution: -350,
        share_of_change_pct: 58.3,
        interpretation: "Lower average position and CTR amplified the decline.",
      },
    ],
    primary_drivers: [
      {
        dimension: "query",
        entity: "petrol pump dealership india",
        baseline: 900,
        current: 520,
        delta: -380,
        pct_change: -42.2,
        share_of_change_pct: 63.3,
        direction: "decrease",
        context: "Non-branded · Dealership · Pos #4.2 → #7.8",
      },
      {
        dimension: "page",
        entity: "https://nayaraenergy.com/fuel-retail/dealership",
        baseline: 950,
        current: 580,
        delta: -370,
        pct_change: -38.9,
        share_of_change_pct: 61.7,
        direction: "decrease",
        context: "Money page",
      },
    ],
    offsetting_drivers: [],
    dimension_breakdowns: {
      branded_segments: [
        {
          dimension: "branded_segment",
          entity: "Non-branded queries",
          baseline: 1800,
          current: 1300,
          delta: -500,
          pct_change: -27.8,
          share_of_change_pct: 83.3,
          direction: "decrease",
        },
        {
          dimension: "branded_segment",
          entity: "Branded queries",
          baseline: 600,
          current: 500,
          delta: -100,
          pct_change: -16.7,
          share_of_change_pct: 16.7,
          direction: "decrease",
        },
      ],
    },
    historical_trend: {
      days_analyzed: 28,
      expected_days: 28,
      days_above_baseline: 4,
      days_below_baseline: 24,
      first_half_avg: 74,
      second_half_avg: 55,
      peak_day: { date: "2026-11-18", value: 92 },
      trough_day: { date: "2026-12-08", value: 44 },
      pattern: "STEP_CHANGE",
      summary: "Sustained step-change drop across the second half of the window.",
    },
    correlated_events: [
      {
        type: "ANNOTATION",
        date: "2026-12-02",
        title: "Template header navigation update deployed",
        detail: "Header link restructure deployed to production.",
        correlation_note: "Occurred within the active comparison window.",
      },
      {
        type: "CROSS_SOURCE",
        date: "2026-12-13",
        title: "Bing Webmaster Tools",
        detail: "Bing organic clicks also declined -26.2% (420 → 310) over the same window.",
        correlation_note: "Independent search engine confirms downward movement.",
      },
    ],
    reconciliation: {
      factor_sum: -600,
      actual_delta: -600,
      residual: 0,
      reconciled: true,
      visible_query_coverage_pct: 92,
      hidden_query_delta: -48,
    },
    confidence: "HIGH",
    confidence_score: 88,
    confidence_reasons: ["Full 28/28 finalized snapshot days analyzed."],
    caveats: [],
    next_steps: ["Verify priority non-brand queries and landing pages."],
    provenance: {
      source: "Google Search Console (Web)",
      dateRange: "2026-11-16 to 2026-12-13",
      comparisonRange: "2026-10-19 to 2026-11-15",
      includeProvisional: false,
      provisionalDaysExcludedNote: "Latest 3 provisional GSC days excluded.",
      lastSyncAt: "2026-12-16T08:00:00.000Z",
      isDemo: true,
    },
    ...overrides,
  };
}

describe("Two-Sided Alert Reasoning (Unit & Edge Cases)", () => {
  it("produces high-confidence valid signals and balanced counter-checks for a sustained high-volume drop", () => {
    const exp = makeMockExplanation();
    const res = evaluateTwoSidedAlertReasoning({
      alertType: "CLICKS_DROP",
      metricKey: "clicks",
      baselineValue: 2400,
      currentValue: 1800,
      pctChange: -25,
      explanation: exp,
      syncStatus: "HEALTHY",
      daysAnalyzed: 28,
      expectedDays: 28,
      includeProvisional: false,
    });

    const validCodes = res.validReasoning.signals.map((s) => s.code);
    expect(validCodes).toContain("SUFFICIENT_VOLUME_FINALIZED");
    expect(validCodes).toContain("SUSTAINED_MULTIDAY_MOVEMENT");
    expect(validCodes).toContain("CONCENTRATED_PRIORITY_DRIVERS");
    expect(validCodes).toContain("ALIGNED_MULTI_FACTOR_SIGNAL");
    expect(validCodes).toContain("CROSS_SOURCE_CORROBORATION");
    expect(validCodes).toContain("CORRELATED_SITE_OR_SERP_EVENT");

    expect(res.incorrectReasoning.signals.length).toBeGreaterThanOrEqual(1);
    expect(res.validityAssessment.confidence).toBe("high");
    expect(res.validityAssessment.confidenceScore).toBeGreaterThanOrEqual(75);
    expect(res.validityAssessment.verificationSteps.length).toBeGreaterThanOrEqual(1);
    expect(res.validityAssessment.verificationSteps.length).toBeLessThanOrEqual(3);
  });

  it("flags SMALL_SAMPLE_SIZE and reduces confidence when sample volume is too low", () => {
    const lowVolExp = makeMockExplanation({
      baseline_value: 28,
      current_value: 14,
      delta: -14,
      pct_change: -50,
      primary_drivers: [],
      correlated_events: [],
      historical_trend: {
        days_analyzed: 28,
        expected_days: 28,
        days_above_baseline: 12,
        days_below_baseline: 16,
        first_half_avg: 0.6,
        second_half_avg: 0.4,
        peak_day: { date: "2026-11-20", value: 2 },
        trough_day: { date: "2026-12-09", value: 0 },
        pattern: "VOLATILE",
        summary: "High day-to-day volatility on very low volume.",
      },
    });

    const res = evaluateTwoSidedAlertReasoning({
      alertType: "CLICKS_DROP",
      metricKey: "clicks",
      baselineValue: 28,
      currentValue: 14,
      pctChange: -50,
      explanation: lowVolExp,
      syncStatus: "HEALTHY",
    });

    const falseCodes = res.incorrectReasoning.signals.map((s) => s.code);
    expect(falseCodes).toContain("SMALL_SAMPLE_SIZE");
    expect(falseCodes).toContain("HIGH_DAILY_VOLATILITY");
    const smallSampleSignal = res.incorrectReasoning.signals.find(
      (s) => s.code === "SMALL_SAMPLE_SIZE"
    );
    expect(smallSampleSignal?.strength).toBe("strong");
    expect(res.validityAssessment.confidence).not.toBe("high");
  });

  it("flags PARTIAL_OR_STALE_SYNC and drops confidence to low when sync is incomplete or stale", () => {
    const partialExp = makeMockExplanation({
      primary_drivers: [],
      correlated_events: [],
      historical_trend: {
        days_analyzed: 10,
        expected_days: 28,
        days_above_baseline: 3,
        days_below_baseline: 7,
        first_half_avg: 65,
        second_half_avg: 52,
        peak_day: { date: "2026-12-01", value: 80 },
        trough_day: { date: "2026-12-10", value: 40 },
        pattern: "INSUFFICIENT_DATA",
        summary: "Incomplete daily snapshot window.",
      },
    });

    const res = evaluateTwoSidedAlertReasoning({
      alertType: "CLICKS_DROP",
      metricKey: "clicks",
      baselineValue: 1200,
      currentValue: 850,
      pctChange: -29.2,
      explanation: partialExp,
      syncStatus: "STALE",
      syncError: "OAuth refresh token expired",
      daysAnalyzed: 10,
      expectedDays: 28,
      includeProvisional: true,
    });

    const falseCodes = res.incorrectReasoning.signals.map((s) => s.code);
    expect(falseCodes).toContain("PARTIAL_OR_STALE_SYNC");
    expect(falseCodes).toContain("PROVISIONAL_DATA_VOLATILITY");
    expect(res.validityAssessment.confidence).toBe("low");
    expect(
      res.validityAssessment.verificationSteps.some((s) =>
        s.toLowerCase().includes("sync")
      )
    ).toBe(true);
  });

  it("surfaces seasonality, canonical/URL shift, branded demand dip, SERP layout, cross-source divergence, and hidden-query caveats", () => {
    const brandedAndSeasonalExp = makeMockExplanation({
      dimension_breakdowns: {
        branded_segments: [
          {
            dimension: "branded_segment",
            entity: "Branded queries",
            baseline: 1200,
            current: 850,
            delta: -350,
            pct_change: -29.2,
            share_of_change_pct: 58.3,
            direction: "decrease",
          },
          {
            dimension: "branded_segment",
            entity: "Non-branded queries",
            baseline: 1200,
            current: 950,
            delta: -250,
            pct_change: -20.8,
            share_of_change_pct: 41.7,
            direction: "decrease",
          },
        ],
      },
      offsetting_drivers: [
        {
          dimension: "page",
          entity: "https://nayaraenergy.com/new-page",
          baseline: 50,
          current: 320,
          delta: 270,
          pct_change: 540,
          share_of_change_pct: -45,
          direction: "increase",
        },
      ],
      correlated_events: [
        {
          type: "SEASONAL_WINDOW",
          date: "2026-11-28",
          title: "Diwali Festive Window",
          detail: "Historical seasonal baseline fluctuation.",
          correlation_note: "Overlaps seasonal baseline window.",
        },
        {
          type: "CROSS_SOURCE",
          date: "2026-12-13",
          title: "Bing Webmaster Tools",
          detail: "Bing organic clicks increased +11.3% (400 → 445) over the same window.",
          correlation_note: "Diverges from Google Search Console clicks.",
        },
      ],
      reconciliation: {
        factor_sum: -600,
        actual_delta: -600,
        residual: 0,
        reconciled: true,
        visible_query_coverage_pct: 72,
        hidden_query_delta: -168,
      },
    });

    const res1 = evaluateTwoSidedAlertReasoning({
      alertType: "CLICKS_DROP",
      metricKey: "clicks",
      baselineValue: 2400,
      currentValue: 1800,
      pctChange: -25,
      explanation: brandedAndSeasonalExp,
      syncStatus: "HEALTHY",
    });

    const falseCodes1 = res1.incorrectReasoning.signals.map((s) => s.code);
    expect(falseCodes1).toContain("SEASONAL_BASELINE_DISTORTION");
    expect(falseCodes1).toContain("CANONICAL_OR_URL_SHIFT");
    expect(falseCodes1).toContain("BRAND_DEMAND_VS_SEO_RANKING");
    expect(falseCodes1).toContain("CROSS_SOURCE_DIVERGENCE");
    expect(falseCodes1).toContain("ANONYMISED_QUERY_GAP");

    // Non-branded CTR/SERP compression scenario triggers SERP_LAYOUT_OR_AIO_SHIFT
    const serpCtrExp = makeMockExplanation({
      factor_breakdown: [
        {
          factor: "demand_impressions_effect",
          label: "Search Demand / Impressions Effect",
          contribution: 120,
          share_of_change_pct: -20,
          interpretation: "Impressions rose while clicks dropped.",
        },
        {
          factor: "serp_ctr_effect",
          label: "SERP / CTR Compression Effect",
          contribution: -720,
          share_of_change_pct: 120,
          interpretation: "CTR fell sharply while impressions grew.",
        },
      ],
    });
    const res2 = evaluateTwoSidedAlertReasoning({
      alertType: "CLICKS_DROP",
      metricKey: "clicks",
      baselineValue: 2400,
      currentValue: 1800,
      pctChange: -25,
      explanation: serpCtrExp,
      syncStatus: "HEALTHY",
    });
    expect(res2.incorrectReasoning.signals.map((s) => s.code)).toContain(
      "SERP_LAYOUT_OR_AIO_SHIFT"
    );
  });

  it("generates domain-specific two-sided reasoning for INDEXING_DROP and SYNC_FAILURE alerts and upgrades legacy JSON", () => {
    const idxRes = evaluateTwoSidedAlertReasoning({
      alertType: "INDEXING_DROP",
      metricKey: "indexed_urls",
      baselineValue: 5,
      currentValue: 4,
      pctChange: -20,
      technicalMeta: {
        totalChecked: 5,
        indexed: 4,
        notIndexed: 1,
        canonicalMismatches: 1,
      },
    });
    expect(idxRes.validReasoning.signals.map((s) => s.code)).toContain(
      "VERIFIED_URL_INSPECTION_FAILURE"
    );
    expect(idxRes.validReasoning.signals.map((s) => s.code)).toContain(
      "CANONICAL_EQUITY_CONFLICT"
    );
    expect(idxRes.incorrectReasoning.signals.map((s) => s.code)).toContain(
      "CANONICAL_OR_URL_SHIFT"
    );

    const syncRes = evaluateTwoSidedAlertReasoning({
      alertType: "SYNC_FAILURE",
      metricKey: "sync_age_hours",
      baselineValue: 4,
      currentValue: 26,
      pctChange: 550,
      syncStatus: "ERROR",
      syncError: "OAuth refresh token expired",
    });
    expect(syncRes.validReasoning.signals.map((s) => s.code)).toContain(
      "VERIFIED_SYNC_SLA_BREACH"
    );
    expect(syncRes.incorrectReasoning.signals.map((s) => s.code)).toContain(
      "TRANSIENT_QUOTA_BACKOFF"
    );

    // Legacy v1 JSON without two-sided fields auto-upgrades cleanly
    const upgraded = parseAlertSupportingEvidence(
      JSON.stringify({ legacyNote: "Old alert payload" }),
      {
        type: "CLICKS_DROP",
        title: "Legacy drop alert",
        summary: "Legacy summary",
        metricKey: "clicks",
        baselineValue: 500,
        currentValue: 380,
      }
    );
    expect(upgraded.validReasoning.signals.length).toBeGreaterThanOrEqual(1);
    expect(upgraded.incorrectReasoning.signals.length).toBeGreaterThanOrEqual(1);
    expect(["high", "medium", "low"]).toContain(upgraded.validityAssessment.confidence);
    expect(upgraded.validityAssessment.verificationSteps.length).toBeGreaterThanOrEqual(1);
  });
});

describe("Two-Sided Alert Reasoning — Seeded Data, UI/MCP Parity & RBAC Isolation", () => {
  it("populates two-sided reasoning on all seeded demo alerts and reconciles 100% between UI semantic layer and MCP tools", async () => {
    const owner = await buildAuthContextForUserId("user_owner_aarav");
    expect(owner).not.toBeNull();

    const uiData = await getAlertsAndChanges(owner!, { limit: 20 });
    expect(uiData.alerts.length).toBeGreaterThanOrEqual(4);

    for (const alert of uiData.alerts) {
      expect(alert.supportingEvidence.validReasoning.summary.length).toBeGreaterThan(10);
      expect(alert.supportingEvidence.validReasoning.signals.length).toBeGreaterThanOrEqual(1);
      expect(alert.supportingEvidence.incorrectReasoning.summary.length).toBeGreaterThan(10);
      expect(
        alert.supportingEvidence.incorrectReasoning.signals.length
      ).toBeGreaterThanOrEqual(1);
      expect(["high", "medium", "low"]).toContain(
        alert.supportingEvidence.validityAssessment.confidence
      );
      expect(
        alert.supportingEvidence.validityAssessment.verificationSteps.length
      ).toBeGreaterThanOrEqual(1);

      // Top-level convenience fields match supportingEvidence identically
      expect(alert.validReasoning).toEqual(alert.supportingEvidence.validReasoning);
      expect(alert.incorrectReasoning).toEqual(alert.supportingEvidence.incorrectReasoning);
      expect(alert.validityAssessment).toEqual(alert.supportingEvidence.validityAssessment);
    }

    // Reconcile UI semantic call vs executeMcpTool("get_alerts_and_changes") vs POST /api/mcp
    const [uiNayara, mcpAlertsRes] = await Promise.all([
      getAlertsAndChanges(owner!, { siteId: "site_nayara", limit: 10 }),
      executeMcpTool(
        owner!,
        "get_alerts_and_changes",
        { siteId: "site_nayara", limit: 10 },
        "TestSuite"
      ) as Promise<{
        alerts: Array<{
          id: string;
          supportingEvidence: AlertSupportingEvidence;
          validReasoning: AlertSupportingEvidence["validReasoning"];
          incorrectReasoning: AlertSupportingEvidence["incorrectReasoning"];
          validityAssessment: AlertSupportingEvidence["validityAssessment"];
        }>;
      }>,
    ]);

    const uiClicks = uiNayara.alerts.find((a) => a.id === "alert_nayara_clicks");
    const mcpClicks = mcpAlertsRes.alerts.find((a) => a.id === "alert_nayara_clicks");
    expect(uiClicks).toBeDefined();
    expect(mcpClicks).toBeDefined();
    expect(mcpClicks!.validReasoning).toEqual(uiClicks!.validReasoning);
    expect(mcpClicks!.incorrectReasoning).toEqual(uiClicks!.incorrectReasoning);
    expect(mcpClicks!.validityAssessment).toEqual(uiClicks!.validityAssessment);

    // Also reconcile get_radar_alerts and get_radar_alert_details
    const radarAlerts = (await executeMcpTool(
      owner!,
      "get_radar_alerts",
      { siteId: "site_nayara", limit: 10 },
      "TestSuite"
    )) as Array<{
      id: string;
      validReasoning: AlertSupportingEvidence["validReasoning"];
      incorrectReasoning: AlertSupportingEvidence["incorrectReasoning"];
      validityAssessment: AlertSupportingEvidence["validityAssessment"];
    }>;
    const radarClicks = radarAlerts.find((a) => a.id === "alert_nayara_clicks");
    expect(radarClicks).toBeDefined();
    expect(radarClicks!.validReasoning).toEqual(uiClicks!.validReasoning);
    expect(radarClicks!.incorrectReasoning).toEqual(uiClicks!.incorrectReasoning);

    const radarDetail = (await executeMcpTool(
      owner!,
      "get_radar_alert_details",
      { siteId: "site_nayara", alertId: "alert_nayara_canonical" },
      "TestSuite"
    )) as {
      id: string;
      validReasoning: AlertSupportingEvidence["validReasoning"];
      incorrectReasoning: AlertSupportingEvidence["incorrectReasoning"];
      validityAssessment: AlertSupportingEvidence["validityAssessment"];
    };
    expect(radarDetail.id).toBe("alert_nayara_canonical");
    expect(radarDetail.validReasoning.signals.map((s) => s.code)).toContain(
      "VERIFIED_URL_INSPECTION_FAILURE"
    );
    expect(radarDetail.incorrectReasoning.signals.length).toBeGreaterThanOrEqual(1);

    // Live POST /api/mcp parity check
    const httpReq = new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer oplus_mcp_demo_owner_aarav",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 501,
        method: "tools/call",
        params: {
          name: "get_alerts_and_changes",
          arguments: { siteId: "site_nayara", limit: 10 },
        },
      }),
    });
    const httpRes = await mcpPost(httpReq);
    expect(httpRes.status).toBe(200);
    const rpcPayload = await httpRes.json();
    const parsed = JSON.parse(rpcPayload.result.content[0].text) as {
      alerts: Array<{
        id: string;
        validReasoning: AlertSupportingEvidence["validReasoning"];
        incorrectReasoning: AlertSupportingEvidence["incorrectReasoning"];
        validityAssessment: AlertSupportingEvidence["validityAssessment"];
      }>;
    };
    const httpClicks = parsed.alerts.find((a) => a.id === "alert_nayara_clicks");
    expect(httpClicks?.validReasoning).toEqual(uiClicks!.validReasoning);
    expect(httpClicks?.incorrectReasoning).toEqual(uiClicks!.incorrectReasoning);
    expect(httpClicks?.validityAssessment).toEqual(uiClicks!.validityAssessment);
  });

  it("documents two-sided reasoning in MCP tool descriptions and triage_seo_alerts prompt", () => {
    const alertsTool = MCP_TOOLS.find((t) => t.name === "get_alerts_and_changes");
    expect(alertsTool?.description).toContain("validReasoning");
    expect(alertsTool?.description).toContain("incorrectReasoning");
    expect(alertsTool?.description).toContain("validityAssessment");

    const radarTool = MCP_TOOLS.find((t) => t.name === "get_radar_alerts");
    expect(radarTool?.description).toContain("validReasoning");
    expect(radarTool?.description).toContain("incorrectReasoning");

    expect(MCP_PROMPTS.some((p) => p.name === "triage_seo_alerts")).toBe(true);
    const rendered = renderMcpPrompt("triage_seo_alerts", { siteId: "site_nayara" });
    expect(rendered.messages[0].content.text).toContain("Why the alert is valid");
    expect(rendered.messages[0].content.text).toContain("Why the alert may be wrong");
  });

  it("enforces strict RBAC & client isolation on alerts and two-sided reasoning (Priya, Rohan, and 401 for revoked Vikram)", async () => {
    // 1. Priya -> ONLY Nayara Energy
    const priyaAuth = await authenticateMcpBearerToken("oplus_mcp_demo_priya_nayara");
    expect(priyaAuth.user.email).toBe("priya@opositive.io");

    const priyaRes = (await executeMcpTool(
      priyaAuth.user,
      "get_alerts_and_changes",
      { limit: 30 },
      "TestSuite"
    )) as {
      alerts: Array<{
        siteId: string;
        validReasoning: AlertSupportingEvidence["validReasoning"];
        incorrectReasoning: AlertSupportingEvidence["incorrectReasoning"];
        validityAssessment: AlertSupportingEvidence["validityAssessment"];
      }>;
    };
    expect(priyaRes.alerts.length).toBeGreaterThanOrEqual(1);
    expect(priyaRes.alerts.every((a) => a.siteId === "site_nayara")).toBe(true);
    const priyaSerialized = JSON.stringify(priyaRes.alerts).toLowerCase();
    expect(priyaSerialized).not.toContain("kestrel");
    expect(priyaSerialized).not.toContain("aurelia");
    expect(priyaSerialized).not.toContain("site_veda");
    expect(priyaSerialized).not.toContain("veda wellness");

    await expect(
      executeMcpTool(
        priyaAuth.user,
        "get_radar_alert_details",
        { siteId: "site_aurelia", alertId: "alert_aurelia_growth" },
        "TestSuite"
      )
    ).rejects.toBeInstanceOf(AuthorizationError);

    // 2. Rohan -> ONLY Aurelia & Veda
    const rohan = await buildAuthContextForUserId("user_local_rohan");
    expect(rohan?.email).toBe("rohan@opositive.io");

    const rohanRes = (await executeMcpTool(
      rohan!,
      "get_alerts_and_changes",
      { limit: 30 },
      "TestSuite"
    )) as { alerts: Array<{ siteId: string }> };
    expect(rohanRes.alerts.length).toBeGreaterThanOrEqual(1);
    expect(
      rohanRes.alerts.every(
        (a) => a.siteId === "site_aurelia" || a.siteId === "site_veda"
      )
    ).toBe(true);
    const rohanSerialized = JSON.stringify(rohanRes.alerts).toLowerCase();
    expect(rohanSerialized).not.toContain("nayara");
    expect(rohanSerialized).not.toContain("kestrel");

    // 3. Revoked Vikram -> immediate HTTP 401 rejection on /api/mcp
    const revokedReq = new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer oplus_mcp_demo_revoked",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 999,
        method: "tools/call",
        params: {
          name: "get_alerts_and_changes",
          arguments: { limit: 10 },
        },
      }),
    });
    const revokedRes = await mcpPost(revokedReq);
    expect(revokedRes.status).toBe(401);
  });
});
