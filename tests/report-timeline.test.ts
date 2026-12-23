import { describe, it, expect } from "vitest";
import { MCP_COMPACT_TOOLS, executeMcpTool } from "@/lib/mcp/registry";
import type { AuthContext, PermissionFlag } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db";

describe("Custom Reports, Event Timeline & Impact Insights", () => {
  it("exposes report_manage in MCP_COMPACT_TOOLS", () => {
    const tool = MCP_COMPACT_TOOLS.find((t) => t.name === "report_manage");
    expect(tool).toBeDefined();
    expect(tool?.accessMode).toBe("WRITE");
  });

  it("creates a custom report, plots a meta-tag event, evaluates impact, and cleanly undoes on Mgmotor Final", async () => {
    const siteId = "cmxijelj6000nl907tdu77fyx";
    const site = await prisma.site.findUnique({ where: { id: siteId }, include: { client: true } });
    if (!site) return;

    const owner = await prisma.user.findFirst({ where: { orgId: site.client.orgId, role: "OWNER" } });
    if (!owner) return;

    const auth: AuthContext = {
      id: owner.id,
      orgId: owner.orgId,
      email: owner.email,
      name: owner.name,
      title: owner.title ?? "Owner",
      role: owner.role as "OWNER",
      status: "ACTIVE",
      authorizedClientIds: [site.clientId],
      permissions: new Set<PermissionFlag>(["view_analytics", "edit_rules", "manage_users"]),
    };

    const created = (await executeMcpTool(auth, "report_manage", {
      action: "create",
      siteId: "mgmotor.co.in",
      title: "MG Blog Queries — Timeline Test",
      reportType: "QUERY_COHORT",
      queries: ["mg hector", "mg windsor ev"],
      cadence: "Weekly",
    })) as { ok: boolean; undoToken: string; report: { id: string } };

    expect(created.ok).toBe(true);
    expect(created.report.id).toBeTruthy();

    const plotted = (await executeMcpTool(auth, "report_manage", {
      action: "plot_event",
      siteId: "mgmotor.co.in",
      reportId: created.report.id,
      date: "2026-12-01",
      title: "MG Motors Meta Tags Updated",
      category: "META_UPDATE",
      trackedMetrics: ["gsc_clicks", "gsc_ctr", "gsc_position"],
    })) as { ok: boolean; undoToken: string; event: { id: string } };

    expect(plotted.ok).toBe(true);

    const fetched = (await executeMcpTool(auth, "report_manage", {
      action: "get",
      reportId: created.report.id,
      days: 60,
    })) as {
      report: { properties?: { gscProperty: string | null }; scope: { queries: string[] } };
      events: Array<{ title: string }>;
      timelineRows?: unknown[];
      insights?: { evaluations: Array<{ verdict: string; summary: string }> };
    };

    expect(fetched.events.some((e) => e.title === "MG Motors Meta Tags Updated")).toBe(true);
    expect(fetched.insights?.evaluations.length).toBeGreaterThan(0);
    expect(fetched.report.properties?.gscProperty).toBeTruthy();

    // Test appending newly published queries/blogs to the existing report
    const updated = (await executeMcpTool(auth, "report_manage", {
      action: "update",
      reportId: created.report.id,
      addQueries: ["mg cyberster"],
      addUrls: ["https://www.mgmotor.co.in/blogs/new-ev-guide"],
    })) as { ok: boolean; undoToken: string };
    expect(updated.ok).toBe(true);

    // Test adding a custom N-variation card with specific presentation
    const cardAdded = (await executeMcpTool(auth, "report_manage", {
      action: "add_card",
      reportId: created.report.id,
      card: {
        title: "Hector Queries (Ranked Bars)",
        source: "gsc",
        dimension: "query",
        metrics: ["clicks", "impressions"],
        filters: { queryRegex: "hector" },
        limit: 5,
        presentation: "ranked_bars",
      },
    })) as { ok: boolean; undoToken: string };
    expect(cardAdded.ok).toBe(true);

    // Clean up test records via undo_write
    await executeMcpTool(auth, "undo_write", { undoToken: cardAdded.undoToken });
    await executeMcpTool(auth, "undo_write", { undoToken: updated.undoToken });
    await executeMcpTool(auth, "undo_write", { undoToken: plotted.undoToken });
    await executeMcpTool(auth, "undo_write", { undoToken: created.undoToken });
  });
});
