import { describe, it, expect } from "vitest";
import { MCP_COMPACT_TOOLS, MCP_TOOLS, executeMcpTool } from "@/lib/mcp/registry";
import { validateClientMcpRules, resolveAuthorizedSite } from "@/lib/mcp/client-rules";
import { normalizeSiloUrl } from "@/lib/mcp/silos";
import { getUnifiedSiteIntelligence, getUnifiedUrl360, normalizeUrlPath } from "@/lib/semantic/unified-intelligence";
import type { AuthContext, PermissionFlag } from "@/lib/auth/rbac";
import { prisma } from "@/lib/db";

describe("MCP Unified Platform Upgrade & 4-Source Intelligence", () => {
  it("registers all required Sections A-F + Undo tools with accurate tiers", () => {
    const byName = new Map(MCP_TOOLS.map((t) => [t.name, t]));
    const required = [
      "list_available_properties",
      "create_client",
      "update_client",
      "delete_client",
      "add_site",
      "remove_site",
      "link_property",
      "unlink_property",
      "resync_site",
      "list_approval_requests",
      "approve_request",
      "get_client_settings",
      "set_client_settings",
      "test_branded_regex",
      "get_connection_health",
      "bing_live_query",
      "cloudflare_live",
      "gsc_generative_ai",
      "verify_property_mapping",
      "run_parity_check",
      "get_data_coverage",
      "list_silos",
      "get_silo",
      "create_silo",
      "update_silo",
      "add_silo_items",
      "update_silo_items",
      "remove_silo_items",
      "find_item",
      "delete_silo",
      "take_snapshot",
      "list_snapshots",
      "diff_snapshots",
      "detect_changes",
      "add_change_log",
      "list_change_log",
      "get_impact",
      "get_silo_trend",
      "undo_write",
    ];
    for (const name of required) {
      expect(byName.has(name)).toBe(true);
    }
    expect(byName.get("manage_client_rules")?.accessMode).toBe("WRITE");
    expect(byName.get("create_silo")?.accessMode).toBe("WRITE");
    expect(byName.get("link_property")?.accessMode).toBe("APPROVAL_GATED");
    expect(byName.get("delete_silo")?.accessMode).toBe("APPROVAL_GATED");
  });

  it("normalizes URLs and validates Unicode/Hindi branded regexes", () => {
    expect(normalizeSiloUrl("https://WWW.MgMotor.co.in/vehicles/hector/?utm_source=test&fbclid=123")).toBe(
      "https://www.mgmotor.co.in/vehicles/hector"
    );
    expect(normalizeUrlPath("https://www.mgmotor.co.in/vehicles/hector/")).toBe("/vehicles/hector");
    expect(() =>
      validateClientMcpRules({
        brandedRegex: "(mg motor|hector|जक टायर)",
        blogPathRegex: "^/blogs/",
        weekStartsOn: 5,
      })
    ).not.toThrow();
    expect(() => validateClientMcpRules({ brandedRegex: "[invalid(" })).toThrow();
  });

  it("computes real 4-source unified intelligence and Page 360 on live Mgmotor Final data", async () => {
    const siteId = "cmxijelj6000nl907tdu77fyx";
    const site = await prisma.site.findUnique({ where: { id: siteId }, include: { client: true } });
    if (!site) return;

    const unified = await getUnifiedSiteIntelligence(siteId, 28);
    expect(unified.gscGa4Funnel.topFunnelPages.length).toBeGreaterThan(0);
    expect(unified.gscBingParity.gsc.clicks).toBeGreaterThan(0);

    const topUrl = unified.gscGa4Funnel.topFunnelPages[0].fullUrl;
    const u360 = await getUnifiedUrl360(siteId, topUrl, 28);
    expect(u360.gsc.clicks).toBeGreaterThan(0);

    // Verify domain-as-siteId resolution works for Mgmotor Final
    const owner = await prisma.user.findFirst({ where: { orgId: site.client.orgId, role: "OWNER" } });
    if (owner) {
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
      const resolvedByDomain = await resolveAuthorizedSite(auth, "mgmotor.co.in");
      expect(resolvedByDomain.id).toBe(siteId);

      const cov = (await executeMcpTool(auth, "parity_check", {
        action: "coverage",
        siteId: "mgmotor.co.in",
      })) as {
        sources: { gsc: { storedDays: number } };
      };
      expect(cov.sources.gsc.storedDays).toBeGreaterThan(0);
      expect(MCP_COMPACT_TOOLS.length).toBeLessThanOrEqual(32);
    }
  });
});
