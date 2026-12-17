import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { AuthorizationError, buildAuthContextForUserId } from "@/lib/auth/rbac";
import { authenticateMcpBearerToken } from "@/lib/mcp/auth";
import { executeMcpTool, MCP_TOOLS } from "@/lib/mcp/registry";
import { POST as mcpPost } from "@/app/api/mcp/route";
import {
  checkBingConnectivity,
  checkDatabaseConnectivity,
  checkEncryptionKeyHealth,
  checkRemoteMcpReadiness,
  inspectDatabaseUrl,
  redactSensitiveStrings,
  runSystemConnectivityChecks,
  type ConnectivityReport,
} from "@/lib/connectivity";
import { getConnectivityStatus } from "@/lib/semantic/connectivity";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Bing & Cloud Connectivity Verification (Offline Mocked Probes)", () => {
  it("reports all services connected for a healthy live cloud & Bing configuration without leaking secrets", async () => {
    const fakeBingKey = "SUPER_SECRET_BING_API_KEY_999";
    const fakeDbPass = "SUPER_SECRET_DB_PASSWORD_888";
    const fakeEncKey = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";
    const fakeGoogleSecret = "SUPER_SECRET_GOOGLE_OAUTH_777";
    const fakeCruxKey = "SUPER_SECRET_CRUX_KEY_666";
    const fakeGeminiKey = "AIzaSySUPER_SECRET_GEMINI_KEY_555";

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("ssl.bing.com/webmaster/api.svc/json/GetUserSites")) {
        return jsonResponse({
          d: [
            { Url: "https://nayaraenergy.com/", IsVerified: true },
            { Url: "https://kestrelcloud.io/", IsVerified: true },
          ],
        });
      }
      if (url.includes("accounts.google.com/.well-known/openid-configuration")) {
        return jsonResponse({ issuer: "https://accounts.google.com" });
      }
      if (url.includes("generativelanguage.googleapis.com")) {
        return jsonResponse({ models: [{ name: "models/gemini-4-hydrogen" }] });
      }
      if (url.includes("chromeuxreport.googleapis.com")) {
        return jsonResponse({ record: { metrics: {} } });
      }
      if (url.includes("/.well-known/oauth-authorization-server")) {
        return jsonResponse({
          issuer: "https://seo.opositive.io",
          code_challenge_methods_supported: ["S256"],
        });
      }
      if (url.includes("/api/mcp")) {
        return jsonResponse({ enabled: true, server: "O+ Remote MCP Server" });
      }
      return jsonResponse({}, 404);
    };

    const report = await runSystemConnectivityChecks({
      fetchFn: mockFetch,
      env: {
        NODE_ENV: "production",
        DATABASE_URL: `postgresql://postgres:${fakeDbPass}@db.abc.supabase.co:6543/postgres?pgbouncer=true`,
        DIRECT_URL: `postgresql://postgres:${fakeDbPass}@db.abc.supabase.co:5432/postgres`,
        BING_API_KEY: fakeBingKey,
        FEATURE_GA4_BING_CRUX: "true",
        GOOGLE_CLIENT_ID: "google-client-id.apps.googleusercontent.com",
        GOOGLE_CLIENT_SECRET: fakeGoogleSecret,
        GEMINI_API_KEY: fakeGeminiKey,
        GEMINI_MODEL: "gemini-4-hydrogen",
        CRUX_API_KEY: fakeCruxKey,
        TOKEN_ENCRYPTION_KEY: fakeEncKey,
        NEXT_PUBLIC_APP_URL: "https://seo.opositive.io",
        FEATURE_REMOTE_MCP: "true",
      },
      dbHealthCheck: async () => ({
        ok: true,
        orgCount: 1,
        siteCount: 4,
        demoSiteCount: 0,
        liveSiteCount: 4,
        storedConnections: [],
      }),
    });

    expect(report.overallStatus).toBe("connected");
    expect(report.counts.connected).toBe(7);
    expect(report.checks.every((c) => c.status === "connected")).toBe(true);
    expect(report.checks.every((c) => typeof c.latencyMs === "number" && c.latencyMs >= 0)).toBe(
      true
    );

    // Security invariant: ZERO secrets in serialized report
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain(fakeBingKey);
    expect(serialized).not.toContain(fakeDbPass);
    expect(serialized).not.toContain(fakeEncKey);
    expect(serialized).not.toContain(fakeGoogleSecret);
    expect(serialized).not.toContain(fakeCruxKey);
    expect(serialized).not.toContain(fakeGeminiKey);
  });

  it("distinguishes demo mode (missing credentials + local SQLite + localhost MCP) cleanly", async () => {
    const mockFetch: typeof fetch = async () => {
      throw new Error("ECONNREFUSED localhost");
    };

    const report = await runSystemConnectivityChecks({
      fetchFn: mockFetch,
      env: {
        NODE_ENV: "development",
        DATABASE_URL: "file:./dev.db",
        TOKEN_ENCRYPTION_KEY: "dev-local-only-replace-with-kms-in-production",
        NEXT_PUBLIC_APP_URL: "http://localhost:3005",
        FEATURE_REMOTE_MCP: "true",
      },
      dbHealthCheck: async () => ({
        ok: true,
        orgCount: 1,
        siteCount: 4,
        demoSiteCount: 4,
        liveSiteCount: 0,
        storedConnections: [],
      }),
    });

    expect(report.overallStatus).toBe("demo_mode");
    expect(report.checks.find((c) => c.id === "bing")?.status).toBe("demo_mode");
    expect(report.checks.find((c) => c.id === "database")?.status).toBe("demo_mode");
    expect(report.checks.find((c) => c.id === "google_oauth")?.status).toBe("demo_mode");
    expect(report.checks.find((c) => c.id === "gemini")?.status).toBe("demo_mode");
    expect(report.checks.find((c) => c.id === "serp_provider")?.status).toBe("demo_mode");
    expect(report.checks.find((c) => c.id === "encryption_key")?.status).toBe("demo_mode");
    expect(report.checks.find((c) => c.id === "remote_mcp")?.status).toBe("demo_mode");
  });

  it("detects Bing auth failures (401/403), quota exhaustion (429), and partial OAuth misconfiguration", async () => {
    const authFail = await checkBingConnectivity({
      env: { BING_API_KEY: "bad_bing_key_secret", FEATURE_GA4_BING_CRUX: "true" },
      fetchFn: async () => jsonResponse({ Message: "Invalid API key" }, 401),
    });
    expect(authFail.status).toBe("misconfigured");
    expect(authFail.summary).toContain("HTTP 401");
    expect(JSON.stringify(authFail)).not.toContain("bad_bing_key_secret");

    const quotaHit = await checkBingConnectivity({
      env: { BING_API_KEY: "valid_key", FEATURE_GA4_BING_CRUX: "true" },
      fetchFn: async () => jsonResponse({}, 429),
    });
    expect(quotaHit.status).toBe("degraded");
    expect(quotaHit.summary).toContain("429");

    const partialOauth = await checkBingConnectivity({
      env: { BING_CLIENT_ID: "only_client_id_set" },
      probeNetwork: false,
    });
    expect(partialOauth.status).toBe("misconfigured");
  });

  it("isolates timeouts and unreachable endpoints without crashing other checks", async () => {
    const timeoutFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes("ssl.bing.com")) {
        // Simulate abort / timeout error
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        throw err;
      }
      if (url.includes("accounts.google.com")) {
        throw new Error("ENOTFOUND accounts.google.com");
      }
      if (init?.signal?.aborted) {
        throw new Error("Aborted");
      }
      return jsonResponse({ issuer: "https://seo.opositive.io", code_challenge_methods_supported: ["S256"], enabled: true });
    };

    const report = await runSystemConnectivityChecks({
      fetchFn: timeoutFetch,
      timeoutMs: 250,
      env: {
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://user:pass@db.neon.tech/neondb",
        BING_API_KEY: "some_bing_key",
        GOOGLE_CLIENT_ID: "gid",
        GOOGLE_CLIENT_SECRET: "gsec",
        TOKEN_ENCRYPTION_KEY:
          "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        NEXT_PUBLIC_APP_URL: "https://seo.opositive.io",
        FEATURE_REMOTE_MCP: "true",
      },
      dbHealthCheck: async () => ({
        ok: true,
        orgCount: 1,
        siteCount: 2,
        demoSiteCount: 0,
        liveSiteCount: 2,
        storedConnections: [],
      }),
    });

    expect(report.overallStatus).toBe("unreachable");
    const bingCheck = report.checks.find((c) => c.id === "bing");
    const googleCheck = report.checks.find((c) => c.id === "google_oauth");
    const dbCheck = report.checks.find((c) => c.id === "database");
    const encCheck = report.checks.find((c) => c.id === "encryption_key");
    const mcpCheck = report.checks.find((c) => c.id === "remote_mcp");

    expect(bingCheck?.status).toBe("unreachable");
    expect(bingCheck?.details.timedOut).toBe(true);
    expect(googleCheck?.status).toBe("unreachable");
    // Unaffected checks still succeed cleanly!
    expect(dbCheck?.status).toBe("connected");
    expect(encCheck?.status).toBe("connected");
    expect(mcpCheck?.status).toBe("connected");
  });

  it("flags insecure production encryption key, insecure public HTTP MCP URL, and missing DIRECT_URL pooler config", async () => {
    const prodDefaultKey = await checkEncryptionKeyHealth({
      env: {
        NODE_ENV: "production",
        TOKEN_ENCRYPTION_KEY: "dev-local-only-replace-with-kms-in-production",
      },
    });
    expect(prodDefaultKey.status).toBe("misconfigured");

    const insecureMcp = await checkRemoteMcpReadiness({
      env: {
        FEATURE_REMOTE_MCP: "true",
        NEXT_PUBLIC_APP_URL: "http://seo.opositive.io",
      },
      probeNetwork: false,
    });
    expect(insecureMcp.status).toBe("misconfigured");
    expect(insecureMcp.summary).toContain("HTTPS:443");

    const missingDirectUrl = await checkDatabaseConnectivity({
      env: {
        DATABASE_URL:
          "postgresql://postgres:secret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?pgbouncer=true",
      },
      dbHealthCheck: async () => ({
        ok: true,
        siteCount: 4,
        demoSiteCount: 0,
        liveSiteCount: 4,
      }),
    });
    expect(missingDirectUrl.status).toBe("degraded");
    expect(missingDirectUrl.details.usesPooler).toBe(true);
    expect(missingDirectUrl.details.directUrlConfigured).toBe(false);
  });

  it("redacts secrets cleanly and inspects DATABASE_URL without exposing passwords", () => {
    const raw =
      "Failed fetching https://ssl.bing.com?apikey=SECRET123 with Bearer tok_abc999 and postgresql://admin:myPass123@db.host/app token=oplus_mcp_demo_owner_aarav";
    const redacted = redactSensitiveStrings(raw);
    expect(redacted).not.toContain("SECRET123");
    expect(redacted).not.toContain("tok_abc999");
    expect(redacted).not.toContain("myPass123");
    expect(redacted).not.toContain("oplus_mcp_demo_owner_aarav");

    const parsed = inspectDatabaseUrl("postgresql://user:superSecret@db.abc.supabase.co:6543/postgres");
    expect(parsed.engine).toBe("postgresql");
    expect(parsed.providerHint).toContain("Supabase");
    expect(parsed.usesPooler).toBe(true);
    expect(JSON.stringify(parsed)).not.toContain("superSecret");
  });
});

describe("Connectivity RBAC & Remote MCP Isolation (check_connectivity_status)", () => {
  it("registers check_connectivity_status in MCP_TOOLS as READ_ONLY", () => {
    const tool = MCP_TOOLS.find((t) => t.name === "check_connectivity_status");
    expect(tool).toBeDefined();
    expect(tool?.accessMode).toBe("READ_ONLY");
  });

  it("grants OWNER full system & cloud diagnostics, scopes Contributors to authorized clients, and blocks revoked users with 401", async () => {
    const ownerAuth = await authenticateMcpBearerToken("oplus_mcp_demo_owner_aarav");
    const priyaAuth = await authenticateMcpBearerToken("oplus_mcp_demo_priya_nayara");
    const rohan = await buildAuthContextForUserId("user_local_rohan");
    expect(rohan).not.toBeNull();

    // 1. OWNER gets full system scope with all 6 diagnostic checks + all >= 4 agency sites
    const ownerReport = await getConnectivityStatus(ownerAuth.user, {
      scope: "auto",
      probeNetwork: false,
    });
    expect(ownerReport.scope).toBe("system");
    expect(ownerReport.checks.map((c) => c.id)).toEqual(
      expect.arrayContaining([
        "bing",
        "database",
        "google_oauth",
        "serp_provider",
        "encryption_key",
        "remote_mcp",
      ])
    );
    expect(ownerReport.clientSites?.length).toBeGreaterThanOrEqual(4);

    // 2. Priya (CONTRIBUTOR) gets strictly client-scoped view (Nayara Energy only)
    const priyaReport = (await executeMcpTool(
      priyaAuth.user,
      "check_connectivity_status",
      { scope: "auto" },
      "Vitest"
    )) as ConnectivityReport;
    expect(priyaReport.scope).toBe("client");
    expect(priyaReport.clientSites).toHaveLength(1);
    expect(priyaReport.clientSites?.[0].clientId).toBe("client_nayara");
    expect(priyaReport.checks.some((c) => c.id === "database" || c.id === "encryption_key")).toBe(
      false
    );

    // Priya requesting OWNER-only system scope MUST fail with 403
    await expect(
      executeMcpTool(
        priyaAuth.user,
        "check_connectivity_status",
        { scope: "system" },
        "Vitest"
      )
    ).rejects.toThrow(AuthorizationError);

    // Priya requesting unauthorized site MUST fail with 403
    await expect(
      executeMcpTool(
        priyaAuth.user,
        "check_connectivity_status",
        { siteId: "site_kestrel" },
        "Vitest"
      )
    ).rejects.toThrow(AuthorizationError);

    // 3. Rohan (CONTRIBUTOR) scoped strictly to Aurelia & Veda (2 sites), blocked on system & Nayara
    const rohanReport = await getConnectivityStatus(rohan!, {
      scope: "auto",
      probeNetwork: false,
    });
    expect(rohanReport.scope).toBe("client");
    expect(rohanReport.clientSites).toHaveLength(2);
    await expect(
      getConnectivityStatus(rohan!, { scope: "system", probeNetwork: false })
    ).rejects.toThrow(AuthorizationError);
    await expect(
      getConnectivityStatus(rohan!, { siteId: "site_nayara", probeNetwork: false })
    ).rejects.toThrow(AuthorizationError);

    // 4. Revoked user (Vikram) MUST be rejected with HTTP 401 on POST /api/mcp
    const revokedReq = new Request("http://localhost:3005/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer oplus_mcp_demo_revoked",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 101,
        method: "tools/call",
        params: { name: "check_connectivity_status", arguments: {} },
      }),
    });
    const revokedRes = await mcpPost(revokedReq);
    expect(revokedRes.status).toBe(401);

    // 5. AuditLog recorded check_connectivity_status for Priya
    const audit = await prisma.auditLog.findFirst({
      where: {
        userId: priyaAuth.user.id,
        channel: "MCP",
        toolName: "check_connectivity_status",
      },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).not.toBeNull();
  });
});
