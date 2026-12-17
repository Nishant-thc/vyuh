import crypto from "crypto";
import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret, sha256Hex } from "@/lib/crypto";
import { AuthorizationError, buildAuthContextForUserId } from "@/lib/auth/rbac";
import { hashToken } from "@/lib/mcp/auth";
import { recordAuditEvent } from "@/lib/audit";

const OAUTH_CLIENT_PROVIDER = "VYUH_OAUTH_CLIENT";
const OAUTH_CODE_PROVIDER = "VYUH_OAUTH_CODE";
const OAUTH_REFRESH_PROVIDER = "VYUH_OAUTH_REFRESH";

/**
 * Official Claude Custom Connector callback URIs + loopback URIs for Claude Desktop / CLI.
 * Verified against Anthropic MCP Connector specification.
 */
const ALLOWED_EXACT_CALLBACKS = new Set([
  "https://claude.ai/api/mcp/auth_callback",
  "https://claude.com/api/mcp/auth_callback",
  "https://inspector.modelcontextprotocol.io/oauth/callback",
]);

export function isAllowedRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (ALLOWED_EXACT_CALLBACKS.has(parsed.origin + parsed.pathname)) {
      return true;
    }
    // Allow loopback addresses for Claude Desktop, Claude Code, and MCP Inspector
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "[::1]")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function computePkceS256(codeVerifier: string): string {
  return crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function verifyPkceS256(codeVerifier: string, expectedChallenge: string): boolean {
  if (!codeVerifier || !expectedChallenge) return false;
  const computed = computePkceS256(codeVerifier);
  const a = Buffer.from(computed);
  const b = Buffer.from(expectedChallenge);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resolvePublicOrigin(request: Request): string {
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto =
    request.headers.get("x-forwarded-proto") ??
    (host?.includes("localhost") || host?.includes("127.0.0.1") ? "http" : "https");
  if (host) return `${proto}://${host}`.replace(/\/+$/, "");
  return (process.env.NEXT_PUBLIC_APP_URL ?? "https://vyuh.vercel.app").replace(/\/+$/, "");
}

/**
 * RFC 7591 Dynamic Client Registration.
 * Returns a registered OAuth 2.1 public client for Claude / MCP clients.
 */
export async function registerOAuthClient(input: {
  clientName?: string;
  redirectUris: string[];
  grantTypes?: string[];
  responseTypes?: string[];
  tokenEndpointAuthMethod?: string;
}) {
  if (!Array.isArray(input.redirectUris) || input.redirectUris.length === 0) {
    throw new AuthorizationError("redirect_uris must be a non-empty array.", 400);
  }
  for (const uri of input.redirectUris) {
    if (!isAllowedRedirectUri(uri)) {
      throw new AuthorizationError(
        `Redirect URI is not permitted for Vyuh MCP OAuth: ${uri}`,
        400
      );
    }
  }

  const clientId = `vyuh_cli_${crypto.randomBytes(16).toString("hex")}`;
  const clientName = (input.clientName ?? "Claude MCP Connector").slice(0, 120);
  const grantTypes = input.grantTypes ?? ["authorization_code", "refresh_token"];
  const responseTypes = input.responseTypes ?? ["code"];
  const tokenEndpointAuthMethod = input.tokenEndpointAuthMethod ?? "none";

  // Anchor registration to the first available org if needed (global OAuth client registry)
  const firstOrg = await prisma.organisation.findFirst({
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });

  if (firstOrg) {
    await prisma.sourceConnection.create({
      data: {
        orgId: firstOrg.id,
        provider: OAUTH_CLIENT_PROVIDER,
        accountEmail: clientId,
        scopes: "mcp:read mcp:propose",
        status: "CONNECTED",
        tokenEncryptedRef: sha256Hex(clientId),
        metadataJson: JSON.stringify({
          client_id: clientId,
          client_name: clientName,
          redirect_uris: input.redirectUris,
          grant_types: grantTypes,
          response_types: responseTypes,
          token_endpoint_auth_method: tokenEndpointAuthMethod,
        }),
      },
    });
  }

  return {
    client_id: clientId,
    client_name: clientName,
    redirect_uris: input.redirectUris,
    grant_types: grantTypes,
    response_types: responseTypes,
    token_endpoint_auth_method: tokenEndpointAuthMethod,
    client_id_issued_at: Math.floor(Date.now() / 1000),
  };
}

/**
 * Issues a 5-minute single-use PKCE + audience-bound authorization code
 * for an already-authenticated Vyuh member (zero consent screen).
 */
export async function issueOAuthAuthorizationCode(params: {
  userId: string;
  orgId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  resource?: string;
  scope?: string;
}): Promise<string> {
  if (params.codeChallengeMethod !== "S256") {
    throw new AuthorizationError("OAuth 2.1 requires PKCE code_challenge_method=S256.", 400);
  }
  if (!isAllowedRedirectUri(params.redirectUri)) {
    throw new AuthorizationError("Disallowed redirect_uri.", 400);
  }

  const code = `vyuh_code_${crypto.randomBytes(24).toString("hex")}`;
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  await prisma.sourceConnection.create({
    data: {
      orgId: params.orgId,
      provider: OAUTH_CODE_PROVIDER,
      accountEmail: params.userId,
      scopes: params.scope ?? "mcp:read mcp:propose",
      status: "CONNECTED",
      tokenEncryptedRef: sha256Hex(code),
      encryptedCredentials: encryptSecret(
        JSON.stringify({
          userId: params.userId,
          orgId: params.orgId,
          clientId: params.clientId,
          redirectUri: params.redirectUri,
          codeChallenge: params.codeChallenge,
          resource: params.resource ?? null,
          scope: params.scope ?? "mcp:read mcp:propose",
          expiresAt,
        })
      ),
      metadataJson: JSON.stringify({ clientId: params.clientId, expiresAt }),
    },
  });

  return code;
}

/**
 * Exchanges a single-use PKCE authorization code for an audience-bound
 * access token and a silently-rotating refresh token.
 */
export async function exchangeOAuthCodeForTokens(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId?: string;
  resource?: string;
}) {
  const codeHash = sha256Hex(params.code.trim());
  const record = await prisma.sourceConnection.findFirst({
    where: {
      provider: OAUTH_CODE_PROVIDER,
      tokenEncryptedRef: codeHash,
      status: "CONNECTED",
    },
  });

  if (!record || !record.encryptedCredentials) {
    throw new AuthorizationError("Invalid or already-used authorization code.", 400);
  }

  // Consume single-use code immediately to prevent replay
  await prisma.sourceConnection.update({
    where: { id: record.id },
    data: { status: "CONSUMED" },
  });

  const payload = JSON.parse(decryptSecret(record.encryptedCredentials)) as {
    userId: string;
    orgId: string;
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    resource: string | null;
    scope: string;
    expiresAt: string;
  };

  if (new Date(payload.expiresAt) < new Date()) {
    throw new AuthorizationError("Authorization code has expired.", 400);
  }
  if (payload.redirectUri !== params.redirectUri) {
    throw new AuthorizationError("redirect_uri mismatch.", 400);
  }
  if (params.clientId && payload.clientId && payload.clientId !== params.clientId) {
    throw new AuthorizationError("client_id mismatch.", 400);
  }
  if (!verifyPkceS256(params.codeVerifier, payload.codeChallenge)) {
    throw new AuthorizationError("PKCE code_verifier verification failed.", 400);
  }

  const user = await buildAuthContextForUserId(payload.userId);
  if (!user || user.status !== "ACTIVE") {
    throw new AuthorizationError("User account is not active.", 401);
  }

  const audience = params.resource ?? payload.resource ?? "vyuh:mcp";
  return issueOAuthTokenPair({
    orgId: user.orgId,
    userId: user.id,
    clientApp: payload.clientId || "Claude",
    scope: payload.scope || "mcp:read mcp:propose",
    audience,
  });
}

async function issueOAuthTokenPair(params: {
  orgId: string;
  userId: string;
  clientApp: string;
  scope: string;
  audience: string;
}) {
  const accessToken = `vyuh_at_${crypto.randomBytes(24).toString("hex")}`;
  const refreshToken = `vyuh_rt_${crypto.randomBytes(28).toString("hex")}`;
  const accessExpiresInSec = 7 * 24 * 60 * 60; // 7 days (silently refreshed)
  const accessExpiresAt = new Date(Date.now() + accessExpiresInSec * 1000);
  const refreshExpiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000); // 90 days sliding

  const session = await prisma.mcpSession.create({
    data: {
      orgId: params.orgId,
      userId: params.userId,
      clientApp: params.clientApp,
      label: `Claude OAuth 2.1 (${params.audience})`,
      tokenHash: hashToken(accessToken),
      tokenPrefix: `${accessToken.slice(0, 14)}...`,
      scopes: `${params.scope} aud:${params.audience}`.trim(),
      expiresAt: accessExpiresAt,
    },
  });

  await prisma.sourceConnection.create({
    data: {
      orgId: params.orgId,
      provider: OAUTH_REFRESH_PROVIDER,
      accountEmail: params.userId,
      scopes: params.scope,
      status: "CONNECTED",
      tokenEncryptedRef: sha256Hex(refreshToken),
      encryptedCredentials: encryptSecret(
        JSON.stringify({
          sessionId: session.id,
          userId: params.userId,
          orgId: params.orgId,
          clientApp: params.clientApp,
          scope: params.scope,
          audience: params.audience,
          expiresAt: refreshExpiresAt.toISOString(),
        })
      ),
      metadataJson: JSON.stringify({
        sessionId: session.id,
        audience: params.audience,
      }),
    },
  });

  await recordAuditEvent({
    orgId: params.orgId,
    userId: params.userId,
    channel: "MCP",
    action: "OAUTH21_TOKEN_ISSUED",
    target: session.id,
    metadata: { clientApp: params.clientApp, audience: params.audience },
  });

  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: accessExpiresInSec,
    refresh_token: refreshToken,
    scope: params.scope,
  };
}

/**
 * Silent Refresh Token Rotation (OAuth 2.1):
 * Rotates both refresh and access tokens without disturbing the Claude connection.
 * Immediately fails if the member is revoked or the session was revoked.
 */
export async function rotateOAuthRefreshToken(params: {
  refreshToken: string;
  resource?: string;
}) {
  const rtHash = sha256Hex(params.refreshToken.trim());
  const record = await prisma.sourceConnection.findFirst({
    where: {
      provider: OAUTH_REFRESH_PROVIDER,
      tokenEncryptedRef: rtHash,
      status: "CONNECTED",
    },
  });

  if (!record || !record.encryptedCredentials) {
    throw new AuthorizationError("Invalid or revoked refresh token.", 401);
  }

  const payload = JSON.parse(decryptSecret(record.encryptedCredentials)) as {
    sessionId: string;
    userId: string;
    orgId: string;
    clientApp: string;
    scope: string;
    audience: string;
    expiresAt: string;
  };

  // Mark old refresh token consumed (strict rotation)
  await prisma.sourceConnection.update({
    where: { id: record.id },
    data: { status: "ROTATED" },
  });

  if (new Date(payload.expiresAt) < new Date()) {
    throw new AuthorizationError("Refresh token expired.", 401);
  }

  const [user, prevSession] = await Promise.all([
    buildAuthContextForUserId(payload.userId),
    prisma.mcpSession.findUnique({ where: { id: payload.sessionId } }),
  ]);

  if (!user || user.status !== "ACTIVE" || !user.permissions.has("use_ai_mcp")) {
    throw new AuthorizationError("User access revoked; refresh denied.", 401);
  }
  if (prevSession?.revokedAt) {
    throw new AuthorizationError("MCP session was revoked; refresh denied.", 401);
  }

  return issueOAuthTokenPair({
    orgId: user.orgId,
    userId: user.id,
    clientApp: payload.clientApp,
    scope: payload.scope,
    audience: params.resource ?? payload.audience,
  });
}

/**
 * RFC 7009 Token Revocation (revokes access or refresh token immediately).
 */
export async function revokeOAuthToken(rawToken: string): Promise<void> {
  const trimmed = rawToken.trim();
  if (!trimmed) return;
  const h = hashToken(trimmed);
  await Promise.all([
    prisma.mcpSession.updateMany({
      where: { tokenHash: h, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
    prisma.sourceConnection.updateMany({
      where: { provider: OAUTH_REFRESH_PROVIDER, tokenEncryptedRef: h, status: "CONNECTED" },
      data: { status: "REVOKED" },
    }),
  ]);
}
