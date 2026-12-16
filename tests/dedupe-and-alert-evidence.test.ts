import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { AuthorizationError, buildAuthContextForUserId } from "@/lib/auth/rbac";
import { authenticateMcpBearerToken } from "@/lib/mcp/auth";
import { executeMcpTool } from "@/lib/mcp/registry";
import { POST as mcpPost } from "@/app/api/mcp/route";
import {
  buildAlertDedupeKey,
  buildAlertSupportingEvidence,
  deriveLegacyAlertDedupeKey,
  parseAlertSupportingEvidence,
  upsertCanonicalAlert,
  type AlertSupportingEvidence,
} from "@/lib/semantic/alert-evidence";
import { explainMetricChange } from "@/lib/semantic/metric-reasoning";
import { dedupeDatabaseRecords } from "@/lib/services/dedupe";
import { ingestParsedCrawlerLogs } from "@/lib/connectors/log-parser";

describe("Duplicate Prevention & Cleanup (Alerts, Crawler Logs, Annotations)", () => {
  it("generates deterministic dedupe keys and normalizes legacy date-range titles", () => {
    const k1 = buildAlertDedupeKey({
      type: "CLICKS_DROP",
      metricKey: "clicks",
      entity: "site",
      windowTag: "28d",
    });
    const k2 = buildAlertDedupeKey({
      type: " clicks_drop ",
      metricKey: "CLICKS",
      entity: "SITE",
      windowTag: "28D",
    });
    expect(k1).toBe(k2);
    expect(k1).toBe("clicks_drop:clicks:site:28d");

    const leg1 = deriveLegacyAlertDedupeKey({
      dedupeKey: null,
      type: "RANKING_DISPLACEMENT",
      metricKey: "clicks",
      title: "Organic Ranking Displacement (2026-11-01 to 2026-11-28)",
    });
    const leg2 = deriveLegacyAlertDedupeKey({
      dedupeKey: null,
      type: "RANKING_DISPLACEMENT",
      metricKey: "clicks",
      title: "Organic Ranking Displacement (2026-11-02 to 2026-11-29)",
    });
    expect(leg1).toBe(leg2);
  });

  it("upserts canonical alerts idempotently on repeated runs and respects DISMISSED suppression", async () => {
    const owner = await buildAuthContextForUserId("user_owner_aarav");
    expect(owner).not.toBeNull();

    const testKey = "test_dedupe_clicks:clicks:site:28d";
    await prisma.alert.deleteMany({
      where: { siteId: "site_nayara", dedupeKey: testKey },
    });

    const evidence = await buildAlertSupportingEvidence(owner!, {
      siteId: "site_nayara",
      alertType: "CLICKS_DROP",
      metricKey: "clicks",
      baselineValue: 1000,
      currentValue: 800,
      ruleName: "Idempotency Test Rule",
      days: 28,
    });

    // Run 1 -> created
    const r1 = await upsertCanonicalAlert({
      siteId: "site_nayara",
      dedupeKey: testKey,
      type: "CLICKS_DROP",
      category: "NEEDS_ATTENTION",
      severity: "HIGH",
      title: "Idempotency Test Alert",
      summary: "First detection",
      metricKey: "clicks",
      baselineValue: evidence.quantified_comparison.baseline_value,
      currentValue: evidence.quantified_comparison.current_value,
      evidence,
    });
    expect(r1.action).toBe("created");

    // Run 2 -> updated (NO duplicate created!)
    const r2 = await upsertCanonicalAlert({
      siteId: "site_nayara",
      dedupeKey: testKey,
      type: "CLICKS_DROP",
      category: "NEEDS_ATTENTION",
      severity: "CRITICAL",
      title: "Idempotency Test Alert",
      summary: "Second detection",
      metricKey: "clicks",
      baselineValue: evidence.quantified_comparison.baseline_value,
      currentValue: evidence.quantified_comparison.current_value,
      evidence,
    });
    expect(r2.action).toBe("updated");
    expect(r2.alertId).toBe(r1.alertId);

    const rows = await prisma.alert.findMany({
      where: { siteId: "site_nayara", dedupeKey: testKey },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].occurrenceCount).toBe(2);
    expect(rows[0].severity).toBe("CRITICAL");

    // Dismiss alert -> Run 3 stays suppressed as DISMISSED
    await prisma.alert.update({
      where: { id: r1.alertId },
      data: { status: "DISMISSED" },
    });
    const r3 = await upsertCanonicalAlert({
      siteId: "site_nayara",
      dedupeKey: testKey,
      type: "CLICKS_DROP",
      category: "NEEDS_ATTENTION",
      severity: "CRITICAL",
      title: "Idempotency Test Alert",
      summary: "Third detection while dismissed",
      metricKey: "clicks",
      baselineValue: evidence.quantified_comparison.baseline_value,
      currentValue: evidence.quantified_comparison.current_value,
      evidence,
    });
    expect(r3.action).toBe("suppressed_dismissed");

    const dismissedRow = await prisma.alert.findUnique({ where: { id: r1.alertId } });
    expect(dismissedRow?.status).toBe("DISMISSED");
    expect(dismissedRow?.occurrenceCount).toBe(3);

    // Clean up test alert
    await prisma.alert.delete({ where: { id: r1.alertId } });
  });

  it("prevents duplicate CrawlerLogSummary rows when ingesting overlapping log batches", async () => {
    const sampleDate = "2026-12-15";
    await prisma.crawlerLogSummary.deleteMany({
      where: { siteId: "site_nayara", date: sampleDate },
    });

    const payload = JSON.stringify([
      {
        EdgeStartTimestamp: `${sampleDate}T10:00:00Z`,
        ClientRequestURI: "/fuel-retail/dealership",
        EdgeResponseStatus: 200,
        ClientRequestUserAgent: "GPTBot/1.0",
      },
    ]);

    await ingestParsedCrawlerLogs({
      siteId: "site_nayara",
      format: "CLOUDFLARE",
      rawPayload: payload,
    });
    await ingestParsedCrawlerLogs({
      siteId: "site_nayara",
      format: "CLOUDFLARE",
      rawPayload: payload,
    });

    const rows = await prisma.crawlerLogSummary.findMany({
      where: { siteId: "site_nayara", date: sampleDate, botFamily: "GPTBot" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].requests).toBe(2);

    // Clean up test log rows
    await prisma.crawlerLogSummary.deleteMany({
      where: { siteId: "site_nayara", date: sampleDate },
    });
    await prisma.crawlerUrlStat.deleteMany({
      where: { siteId: "site_nayara", url: "/fuel-retail/dealership" },
    });
  });

  it("detects and safely removes existing duplicate alerts & annotations while preserving canonical records", async () => {
    // Seed 2 legacy duplicate alerts (dedupeKey: null, rolling date titles) and 2 duplicate annotations
    const a1 = await prisma.alert.create({
      data: {
        siteId: "site_nayara",
        dedupeKey: null,
        type: "CONTENT_DECAY",
        category: "NEEDS_ATTENTION",
        severity: "HIGH",
        status: "OPEN",
        title: "Test Legacy Decay (2026-11-01 to 2026-11-28)",
        summary: "Legacy alert 1",
        metricKey: "clicks",
        baselineValue: 500,
        currentValue: 300,
        evidenceJson: JSON.stringify({ version: "v2", rich: true }),
      },
    });
    const a2 = await prisma.alert.create({
      data: {
        siteId: "site_nayara",
        dedupeKey: null,
        type: "CONTENT_DECAY",
        category: "NEEDS_ATTENTION",
        severity: "HIGH",
        status: "OPEN",
        title: "Test Legacy Decay (2026-11-02 to 2026-11-29)",
        summary: "Legacy alert 2 duplicate",
        metricKey: "clicks",
        baselineValue: 500,
        currentValue: 295,
        evidenceJson: "{}",
      },
    });
    const n1 = await prisma.annotation.create({
      data: {
        siteId: "site_nayara",
        date: "2026-11-25",
        title: "Duplicate Test Annotation",
        category: "NOTE",
      },
    });
    const n2 = await prisma.annotation.create({
      data: {
        siteId: "site_nayara",
        date: "2026-11-25",
        title: "Duplicate Test Annotation",
        category: "NOTE",
      },
    });

    // Dry run reports duplicates without modifying DB
    const drySummary = await dedupeDatabaseRecords({
      dryRun: true,
      siteId: "site_nayara",
    });
    expect(drySummary.tables.alerts.duplicatesRemoved).toBeGreaterThanOrEqual(1);
    expect(drySummary.tables.annotations.duplicatesRemoved).toBeGreaterThanOrEqual(1);

    // Apply cleanup
    const applied = await dedupeDatabaseRecords({
      dryRun: false,
      siteId: "site_nayara",
    });
    expect(applied.tables.alerts.duplicatesRemoved).toBeGreaterThanOrEqual(1);
    expect(applied.tables.annotations.duplicatesRemoved).toBeGreaterThanOrEqual(1);

    // Verify canonical alert survived with merged occurrenceCount=2, backfilled dedupeKey, and richest evidence
    const remainingAlerts = await prisma.alert.findMany({
      where: { id: { in: [a1.id, a2.id] } },
    });
    expect(remainingAlerts).toHaveLength(1);
    expect(remainingAlerts[0].id).toBe(a1.id);
    expect(remainingAlerts[0].occurrenceCount).toBe(2);
    expect(remainingAlerts[0].dedupeKey).not.toBeNull();
    expect(remainingAlerts[0].evidenceJson).toContain('"version":"v2"');

    // Verify second dedupe pass is 100% idempotent (0 removed)
    const secondPass = await dedupeDatabaseRecords({
      dryRun: false,
      siteId: "site_nayara",
    });
    expect(secondPass.totalDuplicatesRemoved).toBe(0);

    // Clean up test rows
    await prisma.alert.deleteMany({ where: { id: { in: [a1.id, a2.id] } } });
    await prisma.annotation.deleteMany({ where: { id: { in: [n1.id, n2.id] } } });
  });
});

describe("Alert Supporting Evidence Reconciliation & RBAC / MCP Isolation", () => {
  it("populates all seeded alerts with deterministic dedupeKeys and reconciled v2 supporting evidence", async () => {
    const owner = await buildAuthContextForUserId("user_owner_aarav");
    expect(owner).not.toBeNull();

    const seededAlerts = await prisma.alert.findMany({
      where: {
        id: {
          in: [
            "alert_nayara_clicks",
            "alert_nayara_canonical",
            "alert_kestrel_sync",
            "alert_aurelia_growth",
          ],
        },
      },
    });
    expect(seededAlerts).toHaveLength(4);

    for (const al of seededAlerts) {
      expect(al.dedupeKey).toBeTruthy();
      const ev = parseAlertSupportingEvidence(al.evidenceJson, al);
      expect(ev.version).toBe("v2");
      expect(ev.trigger_condition.rule_name).toBeTruthy();
      expect(ev.sources_and_caveats.sources.length).toBeGreaterThan(0);
      expect(ev.explanation_summary.length).toBeGreaterThan(10);
      expect(ev.next_steps.length).toBeGreaterThan(0);
      expect(ev.top_drivers.length).toBeGreaterThan(0);
    }

    // Exact reconciliation between alert_nayara_clicks evidence and shared explainMetricChange()
    const nayaraAlert = seededAlerts.find((a) => a.id === "alert_nayara_clicks")!;
    const nayaraEv = parseAlertSupportingEvidence(nayaraAlert.evidenceJson, nayaraAlert);
    const reasoning = await explainMetricChange(owner!, {
      siteId: "site_nayara",
      metric: "clicks",
      days: 28,
    });

    expect(nayaraEv.reconciled_with_semantic_layer).toBe(true);
    expect(nayaraEv.quantified_comparison.baseline_value).toBe(reasoning.baseline_value);
    expect(nayaraEv.quantified_comparison.current_value).toBe(reasoning.current_value);
    expect(nayaraEv.quantified_comparison.delta).toBe(reasoning.delta);
    expect(nayaraEv.quantified_comparison.pct_change).toBe(reasoning.pct_change);
    expect(nayaraEv.factor_breakdown.length).toBe(reasoning.factor_breakdown.length);
  });

  it("enforces strict RBAC & MCP isolation on alerts and supporting evidence (Priya, Rohan, Vikram 401)", async () => {
    const priyaAuth = await authenticateMcpBearerToken("oplus_mcp_demo_priya_nayara");
    const rohan = await buildAuthContextForUserId("user_local_rohan");
    expect(rohan).not.toBeNull();

    // Priya via MCP get_alerts_and_changes sees ONLY Nayara alerts with structured supportingEvidence
    const priyaAlerts = (await executeMcpTool(
      priyaAuth.user,
      "get_alerts_and_changes",
      { limit: 20 },
      "Vitest"
    )) as {
      alerts: Array<{
        id: string;
        siteId: string;
        dedupeKey: string;
        supportingEvidence: AlertSupportingEvidence;
      }>;
    };

    expect(priyaAlerts.alerts.length).toBeGreaterThanOrEqual(2);
    expect(priyaAlerts.alerts.every((a) => a.siteId === "site_nayara")).toBe(true);
    expect(
      priyaAlerts.alerts.every(
        (a) => a.supportingEvidence.version === "v2" && Boolean(a.dedupeKey)
      )
    ).toBe(true);
    // Ensure zero cross-client leakage in serialized payload
    const priyaJson = JSON.stringify(priyaAlerts);
    expect(priyaJson).not.toContain("site_kestrel");
    expect(priyaJson).not.toContain("site_aurelia");

    // Priya blocked from generating evidence for unauthorized site
    await expect(
      buildAlertSupportingEvidence(priyaAuth.user, {
        siteId: "site_kestrel",
        alertType: "CLICKS_DROP",
        metricKey: "clicks",
        baselineValue: 100,
        currentValue: 80,
      })
    ).rejects.toThrow(AuthorizationError);

    // Rohan sees ONLY Aurelia & Veda alerts
    const rohanAlerts = (await executeMcpTool(
      rohan!,
      "get_alerts_and_changes",
      { limit: 20 },
      "Vitest"
    )) as { alerts: Array<{ siteId: string; supportingEvidence: AlertSupportingEvidence }> };
    expect(rohanAlerts.alerts.length).toBeGreaterThanOrEqual(1);
    expect(
      rohanAlerts.alerts.every(
        (a) => a.siteId === "site_aurelia" || a.siteId === "site_veda"
      )
    ).toBe(true);
    expect(JSON.stringify(rohanAlerts)).not.toContain("site_nayara");

    // Revoked user Vikram MUST receive HTTP 401 on POST /api/mcp for alert tools
    const revokedReq = new Request("http://localhost:3005/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer oplus_mcp_demo_revoked",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 202,
        method: "tools/call",
        params: { name: "get_alerts_and_changes", arguments: {} },
      }),
    });
    const revokedRes = await mcpPost(revokedReq);
    expect(revokedRes.status).toBe(401);
  });
});
