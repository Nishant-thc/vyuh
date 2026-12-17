import { describe, expect, it, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import {
  computePkceS256,
  verifyPkceS256,
  isAllowedRedirectUri,
  registerOAuthClient,
  issueOAuthAuthorizationCode,
  exchangeOAuthCodeForTokens,
  rotateOAuthRefreshToken,
  revokeOAuthToken,
} from "@/lib/mcp/oauth21";
import { authenticateMcpBearerToken } from "@/lib/mcp/auth";
import { listGoogleCandidatesForProperty } from "@/lib/connectors/credential-resolver";
import { executeGscInspectUrl, executeBingSubmitUrl } from "@/lib/mcp/live-tools";
import {
  getOrCreateAgencyMcpConnector,
  authenticateAgencyMcpKey,
} from "@/lib/mcp/agency-connector";
import { encryptSecret } from "@/lib/crypto";

const createdConnectionIds: string[] = [];
const createdSessionIds: string[] = [];

afterAll(async () => {
  if (createdSessionIds.length > 0) {
    await prisma.mcpSession
      .deleteMany({ where: { id: { in: createdSessionIds } } })
      .catch(() => null);
  }
  if (createdConnectionIds.length > 0) {
    await prisma.sourceConnection
      .deleteMany({ where: { id: { in: createdConnectionIds } } })
      .catch(() => null);
  }
});

describe("Vyuh OAuth 2.1 Authorization Server (/mcp)", () => {
  it("computes and verifies RFC 7636 PKCE S256 challenges", () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = computePkceS256(verifier);
    expect(challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    expect(verifyPkceS256(verifier, challenge)).toBe(true);
    expect(verifyPkceS256("wrong_verifier_value", challenge)).toBe(false);
  });

  it("allows official Claude & loopback redirect URIs and rejects arbitrary external domains", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("https://claude.com/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("http://localhost:6274/oauth/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.1:8080/callback")).toBe(true);

    expect(isAllowedRedirectUri("https://evil.example.com/callback")).toBe(false);
    expect(isAllowedRedirectUri("http://claude.ai/api/mcp/auth_callback")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
  });

  it("supports Dynamic Client Registration, single-use PKCE auth code exchange, refresh rotation, and revocation", async () => {
    const org = await prisma.organisation.findFirstOrThrow();
    const user = await prisma.user.findFirstOrThrow({
      where: { orgId: org.id, status: "ACTIVE" },
    });

    const redirectUri = "https://claude.ai/api/mcp/auth_callback";
    const client = await registerOAuthClient({
      clientName: "Vitest Claude Connector",
      redirectUris: [redirectUri],
    });
    expect(client.client_id).toMatch(/^vyuh_cli_/);

    // Track created client connection for cleanup
    const clientConn = await prisma.sourceConnection.findFirst({
      where: { provider: "VYUH_OAUTH_CLIENT", accountEmail: client.client_id },
      select: { id: true },
    });
    if (clientConn) createdConnectionIds.push(clientConn.id);

    const verifier = "vitest_pkce_verifier_string_0123456789abcdef";
    const challenge = computePkceS256(verifier);

    const badCode = await issueOAuthAuthorizationCode({
      userId: user.id,
      orgId: org.id,
      clientId: client.client_id,
      redirectUri,
      codeChallenge: challenge,
      codeChallengeMethod: "S256",
      scope: "mcp:tools",
    });

    // Wrong PKCE verifier must fail (and consumes that single-use code)
    await expect(
      exchangeOAuthCodeForTokens({
        code: badCode,
        codeVerifier: "wrong_verifier",
        redirectUri,
        clientId: client.client_id,
      })
    ).rejects.toThrow();

    const code = await issueOAuthAuthorizationCode({
      userId: user.id,
      orgId: org.id,
      clientId: client.client_id,
      redirectUri,
      codeChallenge: challenge,
      codeChallengeMethod: "S256",
      scope: "mcp:tools",
    });

    // Valid exchange succeeds and returns bearer + refresh token
    const tokens = await exchangeOAuthCodeForTokens({
      code,
      codeVerifier: verifier,
      redirectUri,
      clientId: client.client_id,
    });
    expect(tokens.token_type).toBe("Bearer");
    expect(tokens.access_token).toMatch(/^vyuh_at_/);
    expect(tokens.refresh_token).toMatch(/^vyuh_rt_/);

    // Issued bearer token authenticates via authenticateMcpBearerToken
    const authed = await authenticateMcpBearerToken(tokens.access_token);
    expect(authed.user.id).toBe(user.id);
    expect(authed.user.orgId).toBe(org.id);
    createdSessionIds.push(authed.sessionId);

    // Authorization code is single-use; replay must fail
    await expect(
      exchangeOAuthCodeForTokens({
        code,
        codeVerifier: verifier,
        redirectUri,
        clientId: client.client_id,
      })
    ).rejects.toThrow();

    // Refresh token rotation issues a new token pair and invalidates the old refresh token
    const rotated = await rotateOAuthRefreshToken({
      refreshToken: tokens.refresh_token,
    });
    expect(rotated.access_token).toMatch(/^vyuh_at_/);
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token);

    const authed2 = await authenticateMcpBearerToken(rotated.access_token);
    createdSessionIds.push(authed2.sessionId);

    await expect(
      rotateOAuthRefreshToken({ refreshToken: tokens.refresh_token })
    ).rejects.toThrow();

    // Revocation invalidates the refresh token
    await revokeOAuthToken(rotated.refresh_token);
    await expect(
      rotateOAuthRefreshToken({ refreshToken: rotated.refresh_token })
    ).rejects.toThrow();
  }, 15000);
});

describe("Multi-Account Credential Resolver & SSRF Host Guards", () => {
  it("ranks siteOwner above siteFullUser and siteRestrictedUser for the same GSC property", async () => {
    const org = await prisma.organisation.findFirstOrThrow();
    const targetProp = "sc-domain:vitest-rank-check.example";

    const restricted = await prisma.sourceConnection.create({
      data: {
        orgId: org.id,
        provider: "GOOGLE",
        accountEmail: "restricted@example.com",
        scopes: "webmasters.readonly",
        status: "CONNECTED",
        tokenEncryptedRef: "vitest_ref_restricted",
        encryptedCredentials: encryptSecret(
          JSON.stringify({ accessToken: "t1", refreshToken: "r1" })
        ),
        metadataJson: JSON.stringify({
          accountEmail: "restricted@example.com",
          gscSites: [{ siteUrl: targetProp, permissionLevel: "siteRestrictedUser" }],
        }),
      },
    });
    createdConnectionIds.push(restricted.id);

    const owner = await prisma.sourceConnection.create({
      data: {
        orgId: org.id,
        provider: "GOOGLE",
        accountEmail: "owner@example.com",
        scopes: "webmasters.readonly",
        status: "CONNECTED",
        tokenEncryptedRef: "vitest_ref_owner",
        encryptedCredentials: encryptSecret(
          JSON.stringify({ accessToken: "t2", refreshToken: "r2" })
        ),
        metadataJson: JSON.stringify({
          accountEmail: "owner@example.com",
          gscSites: [{ siteUrl: targetProp, permissionLevel: "siteOwner" }],
        }),
      },
    });
    createdConnectionIds.push(owner.id);

    const candidates = await listGoogleCandidatesForProperty(org.id, {
      gscProperty: targetProp,
    });
    const matched = candidates.filter((c) =>
      [restricted.id, owner.id].includes(c.connectionId)
    );
    expect(matched).toHaveLength(2);
    expect(matched[0].connectionId).toBe(owner.id);
    expect(matched[0].permissionLevel).toBe("siteOwner");
    expect(matched[1].connectionId).toBe(restricted.id);
  });

  it("blocks cross-domain SSRF URLs in gsc_inspect_url and bing_submit_url", async () => {
    const auth = await authenticateMcpBearerToken("oplus_mcp_demo_owner_aarav");
    const site = await prisma.site.findUniqueOrThrow({
      where: { id: "site_nayara" },
    });

    await expect(
      executeGscInspectUrl(auth.user, {
        siteId: site.id,
        inspectionUrl: "https://evil-ssrf-target.example/secret",
      })
    ).rejects.toThrow(/does not belong to/);

    await expect(
      executeBingSubmitUrl(auth.user, {
        siteId: site.id,
        url: "http://169.254.169.254/latest/meta-data/",
      })
    ).rejects.toThrow(/does not belong to/);
  });
});

describe("Backward-Compatible Agency Connector URL (/api/mcp/[connectorKey])", () => {
  it("authenticates an agency connector key with full org client access", async () => {
    const org = await prisma.organisation.findFirstOrThrow();
    const info = await getOrCreateAgencyMcpConnector(org.id);
    expect(info.connectorKey).toMatch(/^vyuh_/);

    const authed = await authenticateAgencyMcpKey(info.connectorKey);
    expect(authed.user.orgId).toBe(org.id);
    expect(authed.user.role).toBe("ADMIN");
    expect(authed.user.authorizedClientIds.length).toBeGreaterThanOrEqual(1);
  });
});
