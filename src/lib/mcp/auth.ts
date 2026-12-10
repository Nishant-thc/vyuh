import crypto from "crypto";
import { prisma } from "@/lib/db";
import {
  AuthorizationError,
  buildAuthContextForUserId,
  type AuthContext,
} from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export interface AuthenticatedMcpContext {
  user: AuthContext;
  sessionId: string;
  clientApp: string;
  scopes: string[];
}

/**
 * Authenticates an individual user's Remote MCP OAuth Bearer token.
 * Enforces:
 * - No shared agency-wide credentials
 * - Token exists, is not revoked, and is not expired
 * - Linked O+ user is ACTIVE (revoking user immediately revokes MCP)
 * - User holds `use_ai_mcp` permission
 */
export async function authenticateMcpBearerToken(
  rawToken: string
): Promise<AuthenticatedMcpContext> {
  if (!rawToken || rawToken.trim().length < 8) {
    throw new AuthorizationError("Missing or malformed MCP OAuth Bearer token.", 401);
  }

  const tokenHash = hashToken(rawToken.trim());
  const session = await prisma.mcpSession.findUnique({
    where: { tokenHash },
  });

  if (!session) {
    throw new AuthorizationError("Invalid MCP OAuth token.", 401);
  }
  if (session.revokedAt) {
    throw new AuthorizationError("MCP session has been revoked.", 401);
  }
  if (session.expiresAt < new Date()) {
    throw new AuthorizationError("MCP OAuth token has expired.", 401);
  }

  const user = await buildAuthContextForUserId(session.userId);
  if (!user || user.status !== "ACTIVE") {
    throw new AuthorizationError(
      "User O+ access has been revoked; MCP access is immediately disabled.",
      401
    );
  }

  if (!user.permissions.has("use_ai_mcp")) {
    throw new AuthorizationError(
      "User role does not have permission to access O+ Remote MCP.",
      403
    );
  }

  await prisma.mcpSession.update({
    where: { id: session.id },
    data: { lastUsedAt: new Date() },
  });

  return {
    user,
    sessionId: session.id,
    clientApp: session.clientApp,
    scopes: session.scopes.split(/\s+/).filter(Boolean),
  };
}

export async function issueUserMcpSession(params: {
  orgId: string;
  userId: string;
  label: string;
  clientApp?: string;
  scopes?: string;
  expiresInDays?: number;
}): Promise<{ rawToken: string; sessionId: string; tokenPrefix: string }> {
  const randomPart = crypto.randomBytes(24).toString("hex");
  const rawToken = `oplus_mcp_${randomPart}`;
  const tokenHash = hashToken(rawToken);
  const tokenPrefix = `${rawToken.slice(0, 18)}...`;
  const expiresAt = new Date();
  expiresAt.setUTCDate(expiresAt.getUTCDate() + (params.expiresInDays ?? 90));

  const session = await prisma.mcpSession.create({
    data: {
      orgId: params.orgId,
      userId: params.userId,
      clientApp: params.clientApp ?? "Claude",
      label: params.label,
      tokenHash,
      tokenPrefix,
      scopes: params.scopes ?? "mcp:read mcp:propose",
      expiresAt,
    },
  });

  await recordAuditEvent({
    orgId: params.orgId,
    userId: params.userId,
    channel: "MCP",
    action: "MCP_SESSION_ISSUED",
    target: session.id,
    metadata: { label: params.label, clientApp: session.clientApp },
  });

  return { rawToken, sessionId: session.id, tokenPrefix };
}

export async function revokeMcpSession(sessionId: string, actorUserId: string): Promise<void> {
  const session = await prisma.mcpSession.update({
    where: { id: sessionId },
    data: { revokedAt: new Date() },
  });

  await recordAuditEvent({
    orgId: session.orgId,
    userId: actorUserId,
    channel: "MCP",
    action: "MCP_SESSION_REVOKED",
    target: session.id,
    metadata: { revokedForUserId: session.userId },
  });
}

export async function revokeUserAndAllMcpSessions(
  targetUserId: string,
  actorUserId: string
): Promise<void> {
  const user = await prisma.user.update({
    where: { id: targetUserId },
    data: { status: "REVOKED" },
  });

  await prisma.mcpSession.updateMany({
    where: { userId: targetUserId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: actorUserId,
    channel: "UI",
    action: "USER_AND_MCP_REVOKED",
    target: targetUserId,
  });
}
