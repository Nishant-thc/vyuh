import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { AuthorizationError } from "@/lib/auth/rbac";
import { authenticateMcpBearerToken } from "@/lib/mcp/auth";
import { executeMcpTool } from "@/lib/mcp/registry";

describe("O+ Remote MCP Security, User Isolation & Approval Gates (PRD §9, §10.3, §13)", () => {
  it("scopes Account Manager Priya strictly to Nayara Energy and blocks other clients", async () => {
    const priyaAuth = await authenticateMcpBearerToken("oplus_mcp_demo_priya_nayara");
    expect(priyaAuth.user.email).toBe("priya@opositive.io");
    expect(priyaAuth.user.authorizedClientIds).toEqual(["client_nayara"]);

    // list_authorized_clients returns ONLY Nayara Energy
    const portfolio = (await executeMcpTool(
      priyaAuth.user,
      "list_authorized_clients",
      { days: 28 },
      "Vitest"
    )) as { sites: Array<{ siteId: string; clientId: string }> };

    expect(portfolio.sites).toHaveLength(1);
    expect(portfolio.sites[0].clientId).toBe("client_nayara");

    // Authorized site succeeds
    const nayaraPerf = (await executeMcpTool(
      priyaAuth.user,
      "get_search_performance",
      { siteId: "site_nayara", days: 28 },
      "Vitest"
    )) as { site: { id: string } };
    expect(nayaraPerf.site.id).toBe("site_nayara");

    // Unauthorized client/site MUST be blocked server-side with 403
    await expect(
      executeMcpTool(
        priyaAuth.user,
        "get_search_performance",
        { siteId: "site_kestrel", days: 28 },
        "Vitest"
      )
    ).rejects.toThrow(AuthorizationError);

    await expect(
      executeMcpTool(
        priyaAuth.user,
        "get_gbp_intelligence",
        { clientId: "client_aurelia" },
        "Vitest"
      )
    ).rejects.toThrow(AuthorizationError);
  });

  it("immediately rejects revoked users and revoked MCP tokens", async () => {
    await expect(
      authenticateMcpBearerToken("oplus_mcp_demo_revoked")
    ).rejects.toThrow(AuthorizationError);

    await expect(
      authenticateMcpBearerToken("invalid_token_123456")
    ).rejects.toThrow(AuthorizationError);
  });

  it("grants Owner full agency portfolio access via personal OAuth token", async () => {
    const ownerAuth = await authenticateMcpBearerToken("oplus_mcp_demo_owner_aarav");
    const portfolio = (await executeMcpTool(
      ownerAuth.user,
      "list_authorized_clients",
      { days: 28 },
      "Vitest"
    )) as { sites: Array<{ siteId: string }> };

    expect(portfolio.sites.length).toBeGreaterThanOrEqual(4);
  });

  it("queues MCP write proposals for human approval without mutating live records and logs audit trail", async () => {
    const priyaAuth = await authenticateMcpBearerToken("oplus_mcp_demo_priya_nayara");
    const annotationsBefore = await prisma.annotation.count({
      where: { siteId: "site_nayara" },
    });

    const proposal = (await executeMcpTool(
      priyaAuth.user,
      "propose_action",
      {
        clientId: "client_nayara",
        siteId: "site_nayara",
        actionType: "CREATE_NOTE",
        title: "Test MCP Approval Gate",
        summary: "Verify write does not execute without human approval.",
        payload: { date: "2026-11-30", title: "Test MCP Approval Gate" },
      },
      "Vitest"
    )) as { status: string; approvalRequestId: string };

    expect(proposal.status).toBe("PENDING_APPROVAL");

    // Live Annotation table MUST remain untouched
    const annotationsAfter = await prisma.annotation.count({
      where: { siteId: "site_nayara" },
    });
    expect(annotationsAfter).toBe(annotationsBefore);

    // Audit log must record the MCP tool call
    const latestAudit = await prisma.auditLog.findFirst({
      where: {
        userId: priyaAuth.user.id,
        channel: "MCP",
        toolName: "propose_action",
      },
      orderBy: { createdAt: "desc" },
    });
    expect(latestAudit).not.toBeNull();
    expect(latestAudit?.clientId).toBe("client_nayara");
    expect(latestAudit?.approvalState).toBe("PENDING");

    // Clean up synthetic test proposal
    await prisma.mcpApprovalRequest.delete({
      where: { id: proposal.approvalRequestId },
    });
  });
});
