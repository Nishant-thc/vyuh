import { describe, expect, it } from "vitest";
import { AuthorizationError, buildAuthContextForUserId } from "@/lib/auth/rbac";
import { authenticateMcpBearerToken } from "@/lib/mcp/auth";
import { executeMcpTool, MCP_TOOLS } from "@/lib/mcp/registry";
import { POST as mcpPost } from "@/app/api/mcp/route";
import {
  ALL_TOOL_SOURCES,
  getFourToolPortfolioOverview,
  getFourToolSiteOverview,
  type FourToolPortfolioOverview,
  type FourToolSiteOverview,
} from "@/lib/semantic/four-tools";
import { getSiteOverview } from "@/lib/semantic/queries";
import { getFeatureFlags } from "@/lib/feature-flags";

describe("All 4 Tools (GSC Finalized + Fresh, GA4, Cloudflare, Bing)", () => {
  it("enables GA4/Bing/Cloudflare feature flags by default and registers get_four_tool_overview in MCP", () => {
    const flags = getFeatureFlags();
    expect(flags.ga4BingCrux).toBe(true);
    expect(flags.crawlerLogs).toBe(true);

    const tool = MCP_TOOLS.find((t) => t.name === "get_four_tool_overview");
    expect(tool).toBeDefined();
    expect(tool?.description).toContain("Google Search Console");
    expect(tool?.description).toContain("GA4");
    expect(tool?.description).toContain("Cloudflare");
    expect(tool?.description).toContain("Bing");
  });

  it("returns all 4 tools for a site with finalized + fresh/preliminary GSC data clearly separated and reconciled", async () => {
    const owner = await buildAuthContextForUserId("user_owner_aarav");
    expect(owner).not.toBeNull();

    const data = await getFourToolSiteOverview(owner!, "site_nayara", {
      days: 28,
      includePreliminary: true,
    });

    expect(data.requestedSources).toEqual(ALL_TOOL_SOURCES);

    // 1. GSC — Finalized + Fresh/Preliminary preserved & labeled
    expect(data.gsc.status).toBe("demo");
    expect(data.gsc.dataState).toBe("finalized_and_preliminary");
    expect(data.gsc.finalized.daysCount).toBe(28);
    expect(data.gsc.preliminary.daysCount).toBe(3);
    expect(data.gsc.preliminary.clicks).toBeGreaterThan(0);
    expect(data.gsc.combined.clicks).toBe(
      data.gsc.finalized.clicks + data.gsc.preliminary.clicks
    );
    expect(data.gsc.combined.impressions).toBe(
      data.gsc.finalized.impressions + data.gsc.preliminary.impressions
    );
    expect(data.gsc.dailySeries.some((d) => d.dataState === "finalized")).toBe(true);
    expect(data.gsc.dailySeries.some((d) => d.dataState === "preliminary")).toBe(true);
    expect(data.gsc.topQueries.length).toBeGreaterThan(0);
    expect(data.gsc.topPages.length).toBeGreaterThan(0);

    // Also verify getSiteOverview preserves preliminary days on dailySeries without altering finalized totals
    const siteOverview = await getSiteOverview(owner!, "site_nayara", {
      days: 28,
      includeProvisional: false,
    });
    expect(siteOverview.current.clicks).toBe(data.gsc.finalized.clicks);
    expect(siteOverview.preliminary.daysCount).toBe(3);
    expect(siteOverview.preliminary.clicks).toBe(data.gsc.preliminary.clicks);
    expect(siteOverview.dailySeries.some((d) => d.isProvisional)).toBe(true);

    // 2. GA4
    expect(data.ga4.status).toBe("demo");
    expect(data.ga4.metrics.organicSessions).toBeGreaterThan(0);
    expect(data.ga4.metrics.totalSessions).toBeGreaterThan(data.ga4.metrics.organicSessions);
    expect(data.ga4.metrics.users).toBeGreaterThan(0);
    expect(data.ga4.metrics.keyEvents).toBeGreaterThan(0);
    expect(
      Number((data.ga4.metrics.engagementRate + data.ga4.metrics.bounceRate).toFixed(3))
    ).toBeCloseTo(1, 2);
    expect(data.ga4.topLandingPages.length).toBeGreaterThan(0);

    // 3. Cloudflare Edge + Bots
    expect(data.cloudflare.status).toBe("demo");
    expect(data.cloudflare.metrics.totalRequests).toBeGreaterThan(0);
    expect(data.cloudflare.metrics.bandwidthBytes).toBeGreaterThan(0);
    expect(data.cloudflare.metrics.cacheHitRate).toBeGreaterThan(0);
    expect(data.cloudflare.metrics.cacheHitRate).toBeLessThanOrEqual(1);
    expect(data.cloudflare.metrics.availabilityPct).toBeGreaterThan(95);
    expect(
      data.cloudflare.metrics.status2xx +
        data.cloudflare.metrics.status3xx +
        data.cloudflare.metrics.status4xx +
        data.cloudflare.metrics.status5xx
    ).toBe(data.cloudflare.metrics.totalRequests);
    const botFamilies = data.cloudflare.botBreakdown.map((b) => b.botFamily);
    expect(botFamilies).toContain("Googlebot");
    expect(botFamilies).toContain("Bingbot");

    // 4. Bing Webmaster
    expect(data.bing.status).toBe("demo");
    expect(data.bing.metrics.clicks).toBeGreaterThan(0);
    expect(data.bing.metrics.impressions).toBeGreaterThan(data.bing.metrics.clicks);
    expect(data.bing.metrics.inIndex).toBeGreaterThan(0);
    expect(data.bing.topQueries.length).toBeGreaterThan(0);
    expect(data.bing.topPages.length).toBeGreaterThan(0);
    expect(data.bing.issues.length).toBeGreaterThan(0);

    // Cross-tool reconciliation without double-counting
    expect(data.crossToolComparison.gscFinalizedClicks).toBe(data.gsc.finalized.clicks);
    expect(data.crossToolComparison.gscPreliminaryClicks).toBe(data.gsc.preliminary.clicks);
    expect(data.crossToolComparison.ga4OrganicSessions).toBe(data.ga4.metrics.organicSessions);
    expect(data.crossToolComparison.cloudflareEdgeRequests).toBe(
      data.cloudflare.metrics.totalRequests
    );
    expect(data.crossToolComparison.bingClicks).toBe(data.bing.metrics.clicks);
    expect(data.crossToolComparison.reconciliationNotes.length).toBeGreaterThanOrEqual(2);
  });

  it("supports finalized-only mode when includePreliminary=false and reconciles identically over /api/mcp", async () => {
    const owner = await buildAuthContextForUserId("user_owner_aarav");
    expect(owner).not.toBeNull();

    const finOnly = await getFourToolSiteOverview(owner!, "site_nayara", {
      days: 28,
      includePreliminary: false,
    });
    expect(finOnly.gsc.preliminary.daysCount).toBe(0);
    expect(finOnly.gsc.dataState).toBe("finalized_only");
    expect(finOnly.gsc.combined.clicks).toBe(finOnly.gsc.finalized.clicks);

    // Parity between shared semantic layer, executeMcpTool, and live POST /api/mcp
    const expected = await getFourToolSiteOverview(owner!, "site_nayara", { days: 28 });
    const mcpDirect = (await executeMcpTool(
      owner!,
      "get_four_tool_overview",
      { siteId: "site_nayara", days: 28 },
      "TestSuite"
    )) as FourToolSiteOverview;

    expect(mcpDirect.gsc.finalized.clicks).toBe(expected.gsc.finalized.clicks);
    expect(mcpDirect.gsc.preliminary.clicks).toBe(expected.gsc.preliminary.clicks);
    expect(mcpDirect.ga4.metrics.organicSessions).toBe(expected.ga4.metrics.organicSessions);
    expect(mcpDirect.cloudflare.metrics.totalRequests).toBe(
      expected.cloudflare.metrics.totalRequests
    );
    expect(mcpDirect.bing.metrics.clicks).toBe(expected.bing.metrics.clicks);

    const httpReq = new Request("http://localhost:3005/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer oplus_mcp_demo_owner_aarav",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 701,
        method: "tools/call",
        params: {
          name: "get_four_tool_overview",
          arguments: { siteId: "site_nayara", days: 28 },
        },
      }),
    });
    const httpRes = await mcpPost(httpReq);
    expect(httpRes.status).toBe(200);
    const rpcJson = await httpRes.json();
    const httpData = JSON.parse(rpcJson.result.content[0].text) as FourToolSiteOverview;
    expect(httpData.crossToolComparison).toEqual(expected.crossToolComparison);
  });

  it("aggregates all 4 tools cleanly across authorized portfolio sites and enforces strict RBAC (Priya, Rohan, Vikram 401)", async () => {
    // 1. Owner Aarav sees all 4 clients across all 4 tools
    const owner = await buildAuthContextForUserId("user_owner_aarav");
    const ownerPort = await getFourToolPortfolioOverview(owner!, { days: 28 });
    expect(ownerPort.siteCount).toBe(4);
    expect(ownerPort.gsc.finalized.clicks).toBeGreaterThan(0);
    expect(ownerPort.gsc.preliminary.clicks).toBeGreaterThan(0);
    expect(ownerPort.ga4.metrics.organicSessions).toBeGreaterThan(0);
    expect(ownerPort.cloudflare.metrics.totalRequests).toBeGreaterThan(0);
    expect(ownerPort.bing.metrics.clicks).toBeGreaterThan(0);

    // Verify portfolio totals equal sum of per-site totals (no double-counting)
    expect(ownerPort.gsc.finalized.clicks).toBe(
      ownerPort.perSiteSummary.reduce((s, x) => s + x.gscFinalizedClicks, 0)
    );
    expect(ownerPort.ga4.metrics.organicSessions).toBe(
      ownerPort.perSiteSummary.reduce((s, x) => s + x.ga4OrganicSessions, 0)
    );
    expect(ownerPort.cloudflare.metrics.totalRequests).toBe(
      ownerPort.perSiteSummary.reduce((s, x) => s + x.cloudflareEdgeRequests, 0)
    );
    expect(ownerPort.bing.metrics.clicks).toBe(
      ownerPort.perSiteSummary.reduce((s, x) => s + x.bingClicks, 0)
    );

    // 2. Priya -> strictly Nayara Energy only across all 4 tools
    const priyaAuth = await authenticateMcpBearerToken("oplus_mcp_demo_priya_nayara");
    const priyaPort = (await executeMcpTool(
      priyaAuth.user,
      "get_four_tool_overview",
      { days: 28 },
      "TestSuite"
    )) as FourToolPortfolioOverview;

    expect(priyaPort.siteCount).toBe(1);
    expect(priyaPort.perSiteSummary.map((s) => s.siteId)).toEqual(["site_nayara"]);
    const priyaJson = JSON.stringify(priyaPort).toLowerCase();
    expect(priyaJson).not.toContain("site_kestrel");
    expect(priyaJson).not.toContain("site_aurelia");
    expect(priyaJson).not.toContain("site_veda");

    await expect(
      executeMcpTool(
        priyaAuth.user,
        "get_four_tool_overview",
        { siteId: "site_aurelia", days: 28 },
        "TestSuite"
      )
    ).rejects.toBeInstanceOf(AuthorizationError);

    // 3. Rohan -> strictly Aurelia & Veda only across all 4 tools
    const rohan = await buildAuthContextForUserId("user_local_rohan");
    const rohanPort = (await executeMcpTool(
      rohan!,
      "get_four_tool_overview",
      { days: 28 },
      "TestSuite"
    )) as FourToolPortfolioOverview;

    expect(rohanPort.siteCount).toBe(2);
    expect(rohanPort.perSiteSummary.map((s) => s.siteId).sort()).toEqual([
      "site_aurelia",
      "site_veda",
    ]);
    const rohanJson = JSON.stringify(rohanPort).toLowerCase();
    expect(rohanJson).not.toContain("site_nayara");
    expect(rohanJson).not.toContain("site_kestrel");

    // 4. Revoked user Vikram -> HTTP 401 on POST /api/mcp
    const revokedReq = new Request("http://localhost:3005/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer oplus_mcp_demo_revoked",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 702,
        method: "tools/call",
        params: {
          name: "get_four_tool_overview",
          arguments: { days: 28 },
        },
      }),
    });
    const revokedRes = await mcpPost(revokedReq);
    expect(revokedRes.status).toBe(401);
  });
});
