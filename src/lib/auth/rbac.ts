import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { getSessionUserId } from "@/lib/auth/session";

export type UserRole = "OWNER" | "ADMIN" | "CONTRIBUTOR" | "VIEWER" | "CLIENT_VIEWER";

export type PermissionFlag =
  | "view_analytics"
  | "manage_sources"
  | "edit_rules"
  | "manage_gbp"
  | "publish_replies"
  | "manage_alerts"
  | "share_export"
  | "use_ai_mcp"
  | "manage_users";

export const ROLE_DEFAULT_PERMISSIONS: Record<UserRole, PermissionFlag[]> = {
  OWNER: [
    "view_analytics",
    "manage_sources",
    "edit_rules",
    "manage_gbp",
    "publish_replies",
    "manage_alerts",
    "share_export",
    "use_ai_mcp",
    "manage_users",
  ],
  ADMIN: [
    "view_analytics",
    "manage_sources",
    "edit_rules",
    "manage_gbp",
    "publish_replies",
    "manage_alerts",
    "share_export",
    "use_ai_mcp",
  ],
  CONTRIBUTOR: [
    "view_analytics",
    "edit_rules",
    "manage_gbp",
    "manage_alerts",
    "share_export",
    "use_ai_mcp",
  ],
  VIEWER: ["view_analytics", "use_ai_mcp"],
  CLIENT_VIEWER: ["view_analytics"],
};

export interface AuthContext {
  id: string;
  orgId: string;
  email: string;
  name: string;
  title: string | null;
  role: UserRole;
  status: string;
  permissions: Set<PermissionFlag>;
  authorizedClientIds: string[];
}

export class AuthorizationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 403) {
    super(message);
    this.name = "AuthorizationError";
    this.statusCode = statusCode;
  }
}

export function resolvePermissions(role: UserRole, overridesJson?: string): Set<PermissionFlag> {
  const perms = new Set<PermissionFlag>(ROLE_DEFAULT_PERMISSIONS[role] ?? []);
  if (overridesJson) {
    try {
      const parsed = JSON.parse(overridesJson) as Record<string, boolean>;
      for (const [key, allowed] of Object.entries(parsed)) {
        if (allowed) perms.add(key as PermissionFlag);
        else perms.delete(key as PermissionFlag);
      }
    } catch {
      // ignore malformed override json
    }
  }
  return perms;
}

export async function buildAuthContextForUserId(userId: string): Promise<AuthContext | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { clientAccess: true },
  });
  if (!user) return null;

  const role = user.role as UserRole;
  const permissions = resolvePermissions(role, user.permissionsJson);

  let authorizedClientIds: string[] = [];
  if (user.status === "ACTIVE") {
    if (role === "OWNER" || role === "ADMIN") {
      const allOrgClients = await prisma.client.findMany({
        where: { orgId: user.orgId },
        select: { id: true },
      });
      authorizedClientIds = allOrgClients.map((c) => c.id);
    } else {
      authorizedClientIds = user.clientAccess.map((a) => a.clientId);
    }
  }

  return {
    id: user.id,
    orgId: user.orgId,
    email: user.email,
    name: user.name,
    title: user.title,
    role,
    status: user.status,
    permissions,
    authorizedClientIds,
  };
}

export async function getCurrentUser(): Promise<AuthContext> {
  // 1. Prioritize real authenticated UserSession cookie
  const sessionUserId = await getSessionUserId();
  if (sessionUserId) {
    const ctx = await buildAuthContextForUserId(sessionUserId);
    if (ctx) return ctx;
  }

  const allowDemoFallback =
    process.env.STAGING_OPEN_ACCESS === "true" ||
    process.env.VERCEL_GIT_COMMIT_REF === "staging" ||
    process.env.NODE_ENV === "test";

  if (!allowDemoFallback) {
    throw new AuthorizationError("Authentication required. Please sign in.", 401);
  }

  // 2. Demo / staging / test persona switcher cookie
  let userId: string | undefined;
  try {
    const cookieStore = await cookies();
    userId = cookieStore.get("o_plus_user_id")?.value;
  } catch {
    // outside request scope (e.g. scripts / Vitest)
  }

  if (userId) {
    const ctx = await buildAuthContextForUserId(userId);
    if (ctx) return ctx;
  }

  // Fallback to default seeded active OWNER for staging/test workspace only
  const defaultOwner = await prisma.user.findFirst({
    where: { role: "OWNER", status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
  });

  if (!defaultOwner) {
    throw new AuthorizationError(
      "No users found in database. Run `npm run db:seed` to initialize the O+ workspace.",
      500
    );
  }

  const ctx = await buildAuthContextForUserId(defaultOwner.id);
  if (!ctx) throw new AuthorizationError("Unable to load user context", 500);
  return ctx;
}

export function assertActiveUser(user: AuthContext): void {
  if (user.status !== "ACTIVE") {
    throw new AuthorizationError("User account is revoked or inactive.", 401);
  }
}

export function assertPermission(user: AuthContext, permission: PermissionFlag): void {
  assertActiveUser(user);
  if (!user.permissions.has(permission)) {
    throw new AuthorizationError(`Missing required permission: ${permission}`, 403);
  }
}

export function assertClientAccess(
  user: AuthContext,
  clientId: string,
  permission: PermissionFlag = "view_analytics"
): void {
  assertPermission(user, permission);
  if (!user.authorizedClientIds.includes(clientId)) {
    throw new AuthorizationError(
      `Access denied: user ${user.email} is not authorized for client ${clientId}.`,
      403
    );
  }
}

export async function assertSiteAccess(
  user: AuthContext,
  siteId: string,
  permission: PermissionFlag = "view_analytics"
): Promise<{ siteId: string; clientId: string }> {
  assertPermission(user, permission);
  const site = await prisma.site.findUnique({
    where: { id: siteId },
    select: { id: true, clientId: true },
  });
  if (!site) {
    throw new AuthorizationError(`Site not found: ${siteId}`, 404);
  }
  assertClientAccess(user, site.clientId, permission);
  return { siteId: site.id, clientId: site.clientId };
}
