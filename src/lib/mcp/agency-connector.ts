import crypto from "crypto";
import { prisma } from "@/lib/db";
import { decryptSecret, encryptSecret, sha256Hex } from "@/lib/crypto";
import {
  AuthorizationError,
  ROLE_DEFAULT_PERMISSIONS,
  type AuthContext,
  type PermissionFlag,
} from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import type { AuthenticatedMcpContext } from "@/lib/mcp/auth";

export const AGENCY_MCP_PROVIDER = "VYUH_AGENCY_MCP";

export interface AgencyMcpConnectorInfo {
  connectionId: string;
  orgId: string;
  orgName: string;
  orgSlug: string;
  connectorKey: string;
  clientCount: number;
  lastUsedAt: string | null;
  createdAt: string;
}

function generateAgencyConnectorKey(): string {
  return `vyuh_${crypto.randomBytes(24).toString("hex")}`;
}

const inFlightCreate = new Map<string, Promise<AgencyMcpConnectorInfo>>();

/**
 * Returns the active unique MCP connector key for an agency (Organisation),
 * creating one automatically on first access (single-flight per orgId to avoid duplicates).
 */
export async function getOrCreateAgencyMcpConnector(
  orgId: string
): Promise<AgencyMcpConnectorInfo> {
  const pending = inFlightCreate.get(orgId);
  if (pending) return pending;

  const task = (async () => {
    const [org, clientCount, existing] = await Promise.all([
      prisma.organisation.findUniqueOrThrow({ where: { id: orgId } }),
      prisma.client.count({ where: { orgId } }),
      prisma.sourceConnection.findFirst({
        where: {
          orgId,
          provider: AGENCY_MCP_PROVIDER,
          status: "CONNECTED",
        },
        orderBy: { updatedAt: "desc" },
      }),
    ]);

    if (existing?.encryptedCredentials) {
      try {
        const parsed = JSON.parse(decryptSecret(existing.encryptedCredentials)) as {
          connectorKey?: string;
        };
        if (parsed.connectorKey) {
          return {
            connectionId: existing.id,
            orgId: org.id,
            orgName: org.name,
            orgSlug: org.slug,
            connectorKey: parsed.connectorKey,
            clientCount,
            lastUsedAt: existing.lastSuccessAt?.toISOString() ?? null,
            createdAt: existing.createdAt.toISOString(),
          };
        }
      } catch {
        // Fall through and issue a fresh key if decryption fails
      }
    }

    const connectorKey = generateAgencyConnectorKey();
    const keyHash = sha256Hex(connectorKey);

    const created = await prisma.sourceConnection.create({
      data: {
        orgId: org.id,
        provider: AGENCY_MCP_PROVIDER,
        accountEmail: `${org.slug}@agency-mcp.vyuh`,
        scopes: "agency:all mcp:read mcp:propose",
        status: "CONNECTED",
        tokenEncryptedRef: keyHash,
        encryptedCredentials: encryptSecret(JSON.stringify({ connectorKey })),
        metadataJson: JSON.stringify({
          orgName: org.name,
          orgSlug: org.slug,
          keyPrefix: `${connectorKey.slice(0, 13)}...`,
        }),
      },
    });

    return {
      connectionId: created.id,
      orgId: org.id,
      orgName: org.name,
      orgSlug: org.slug,
      connectorKey,
      clientCount,
      lastUsedAt: null,
      createdAt: created.createdAt.toISOString(),
    };
  })();

  inFlightCreate.set(orgId, task);
  try {
    return await task;
  } finally {
    inFlightCreate.delete(orgId);
  }
}

/**
 * Rotates an agency's unique MCP connector key.
 * Immediately invalidates the previous URL and issues a fresh one.
 */
export async function rotateAgencyMcpConnector(
  orgId: string,
  actorUserId: string
): Promise<AgencyMcpConnectorInfo> {
  await prisma.sourceConnection.updateMany({
    where: {
      orgId,
      provider: AGENCY_MCP_PROVIDER,
      status: "CONNECTED",
    },
    data: {
      status: "REVOKED",
      errorMessage: "Rotated by agency administrator",
    },
  });

  const next = await getOrCreateAgencyMcpConnector(orgId);

  await recordAuditEvent({
    orgId,
    userId: actorUserId,
    channel: "MCP",
    action: "AGENCY_MCP_CONNECTOR_ROTATED",
    target: next.connectionId,
    metadata: { orgName: next.orgName },
  });

  return next;
}

/**
 * Authenticates an agency-scoped MCP request using the agency's unique connector key.
 * All requests route through the agency's platform authorization (all clients in that org),
 * with strict multi-tenant isolation between different agencies.
 */
export async function authenticateAgencyMcpKey(
  rawKey: string
): Promise<AuthenticatedMcpContext & { orgName: string }> {
  const trimmed = rawKey.trim();
  if (!trimmed || !trimmed.startsWith("vyuh_") || trimmed.length < 24) {
    throw new AuthorizationError("Invalid agency MCP connector key.", 401);
  }

  const keyHash = sha256Hex(trimmed);
  const conn = await prisma.sourceConnection.findFirst({
    where: {
      provider: AGENCY_MCP_PROVIDER,
      tokenEncryptedRef: keyHash,
      status: "CONNECTED",
    },
    include: {
      organisation: true,
    },
  });

  if (!conn) {
    throw new AuthorizationError(
      "Agency MCP connector key is invalid or has been rotated.",
      401
    );
  }

  const [allOrgClients, ownerUser] = await Promise.all([
    prisma.client.findMany({
      where: { orgId: conn.orgId },
      select: { id: true },
    }),
    prisma.user.findFirst({
      where: {
        orgId: conn.orgId,
        status: "ACTIVE",
        role: { in: ["OWNER", "ADMIN"] },
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const fallbackUser =
    ownerUser ??
    (await prisma.user.findFirst({
      where: { orgId: conn.orgId, status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
    }));

  if (!fallbackUser) {
    throw new AuthorizationError(
      "No active agency workspace owner found for this MCP connector.",
      403
    );
  }

  const permissions = new Set<PermissionFlag>(ROLE_DEFAULT_PERMISSIONS.ADMIN);
  const authContext: AuthContext = {
    id: fallbackUser.id,
    orgId: conn.orgId,
    email: fallbackUser.email,
    name: `${conn.organisation.name} (Agency MCP)`,
    title: "Agency MCP Connector",
    role: "ADMIN",
    status: "ACTIVE",
    permissions,
    authorizedClientIds: allOrgClients.map((c) => c.id),
  };

  await prisma.sourceConnection
    .update({
      where: { id: conn.id },
      data: { lastSuccessAt: new Date() },
    })
    .catch(() => null);

  return {
    user: authContext,
    sessionId: conn.id,
    clientApp: `AgencyConnector:${conn.organisation.slug}`,
    scopes: ["agency:all", "mcp:read", "mcp:propose"],
    orgName: conn.organisation.name,
  };
}

