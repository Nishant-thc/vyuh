/**
 * RBAC-Protected Semantic Connectivity Service (`src/lib/semantic/connectivity.ts`)
 *
 * MCP-First, API-Private single source of truth for connectivity diagnostics:
 * - OWNER role: full system & cloud diagnostics (Bing, Database, Google OAuth, SERP/CrUX,
 *   Encryption Key/KMS, Remote MCP HTTPS/OAuth) + authorized client site sync health.
 * - Non-OWNER roles (ADMIN/CONTRIBUTOR/VIEWER): strictly client-scoped source connectivity
 *   for `user.authorizedClientIds` only (explicit `scope: "system"` is rejected with 403).
 * - REVOKED users: immediately rejected with 401.
 */

import { prisma } from "@/lib/db";
import {
  AuthorizationError,
  assertActiveUser,
  assertClientAccess,
  assertPermission,
  assertSiteAccess,
  type AuthContext,
} from "@/lib/auth/rbac";
import {
  runSystemConnectivityChecks,
  summarizeOverallStatus,
  type ClientSiteConnectivitySummary,
  type ConnectivityCheckOptions,
  type ConnectivityReport,
  type ConnectivityStatus,
  type ServiceCheckResult,
} from "@/lib/connectivity";

export interface SemanticConnectivityOptions
  extends Omit<ConnectivityCheckOptions, "orgId"> {
  scope?: "auto" | "system" | "client";
  siteId?: string;
  clientId?: string;
}

export async function getConnectivityStatus(
  user: AuthContext,
  options: SemanticConnectivityOptions = {}
): Promise<ConnectivityReport> {
  // 1. Strict active-user & permission gate (401 for revoked users like Vikram)
  assertActiveUser(user);
  assertPermission(user, "view_analytics");

  const requestedScope = options.scope ?? "auto";

  // 2. OWNER-only gate for system/cloud diagnostics
  if (requestedScope === "system" && user.role !== "OWNER") {
    throw new AuthorizationError(
      "System and cloud infrastructure connectivity diagnostics require OWNER role.",
      403
    );
  }

  // 3. Enforce site/client access if explicitly targeted
  let scopedClientIds = [...user.authorizedClientIds];
  if (options.siteId) {
    const access = await assertSiteAccess(user, options.siteId, "view_analytics");
    scopedClientIds = [access.clientId];
  } else if (options.clientId) {
    assertClientAccess(user, options.clientId, "view_analytics");
    scopedClientIds = [options.clientId];
  }

  const runSystem =
    user.role === "OWNER" &&
    requestedScope !== "client" &&
    !options.siteId &&
    !options.clientId;

  // Load authorized sites cleanly (tolerant if DB is unreachable during system check)
  let clientSites: ClientSiteConnectivitySummary[] = [];
  let sitesLoadFailed = false;
  try {
    const sites = await prisma.site.findMany({
      where: {
        clientId: { in: scopedClientIds },
        ...(options.siteId ? { id: options.siteId } : {}),
      },
      include: { client: true },
      orderBy: { hostname: "asc" },
    });

    const staleCutoffMs = 48 * 60 * 60 * 1000;
    clientSites = sites.map((s) => {
      const isFresh =
        s.client.isDemo ||
        (Boolean(s.lastSyncAt) && Date.now() - s.lastSyncAt!.getTime() <= staleCutoffMs);
      const effectiveSyncStatus = isFresh ? s.syncStatus : "DEGRADED";
      return {
        siteId: s.id,
        clientId: s.clientId,
        clientName: s.client.name,
        hostname: s.hostname,
        syncStatus: effectiveSyncStatus,
        lastSyncAt: s.lastSyncAt ? s.lastSyncAt.toISOString() : null,
        isDemo: s.client.isDemo,
        sources: {
          gsc: s.gscProperty
            ? s.client.isDemo
              ? "demo_mode"
              : effectiveSyncStatus === "HEALTHY"
                ? "connected"
                : "degraded"
            : "unconfigured",
          ga4: s.ga4Property
            ? s.client.isDemo
              ? "demo_mode"
              : isFresh
                ? "connected"
                : "degraded"
            : "unconfigured",
          bing: s.bingProperty
            ? s.client.isDemo
              ? "demo_mode"
              : isFresh
                ? "connected"
                : "degraded"
            : "unconfigured",
          logs: s.logServerType ? (isFresh ? "connected" : "degraded") : "unconfigured",
        },
      };
    });
  } catch {
    sitesLoadFailed = true;
  }

  if (runSystem) {
    const systemReport = await runSystemConnectivityChecks({
      ...options,
      orgId: user.orgId,
    });
    return {
      ...systemReport,
      clientSites,
    };
  }

  // Client-scoped connectivity report (Contributors / Viewers / Admins or site/client targeted)
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const checks: ServiceCheckResult[] = [];

  if (sitesLoadFailed) {
    checks.push({
      id: "client_sources",
      name: "Authorized Client Source Connections",
      category: "cloud",
      status: "unreachable",
      mode: "unconfigured",
      latencyMs: Date.now() - started,
      checkedAt,
      summary: "Unable to query authorized client site sync telemetry from database.",
      details: { authorizedClients: scopedClientIds.length },
      remediation: ["Contact your agency OWNER to verify database connectivity."],
    });
  } else if (clientSites.length === 0) {
    checks.push({
      id: "client_sources",
      name: "Authorized Client Source Connections",
      category: "cloud",
      status: "misconfigured",
      mode: "unconfigured",
      latencyMs: Date.now() - started,
      checkedAt,
      summary: "No sites are assigned to your authorized clients.",
      details: { authorizedClients: scopedClientIds.length, sitesCount: 0 },
      remediation: ["Ask an agency OWNER or ADMIN to map properties to your assigned client(s)."],
    });
  } else {
    // 1. Per-site sync & GSC/GA4 readiness check
    const unhealthy = clientSites.filter((s) => s.syncStatus !== "HEALTHY");
    const allDemo = clientSites.every((s) => s.isDemo);
    const syncStatus: ConnectivityStatus =
      unhealthy.length > 0
        ? unhealthy.some((s) => s.syncStatus === "ERROR")
          ? "unreachable"
          : "degraded"
        : allDemo
          ? "demo_mode"
          : "connected";

    checks.push({
      id: "client_sources",
      name: "Authorized Client Source Sync (GSC / GA4)",
      category: "cloud",
      status: syncStatus,
      mode: allDemo ? "demo" : "live",
      latencyMs: Date.now() - started,
      checkedAt,
      summary:
        unhealthy.length > 0
          ? `${unhealthy.length} of ${clientSites.length} authorized site(s) have sync warnings (${unhealthy.map((u) => `${u.hostname}: ${u.syncStatus}`).join(", ")}).`
          : allDemo
            ? `${clientSites.length} authorized demo site(s) healthy (running on synthetic demo snapshots).`
            : `All ${clientSites.length} authorized site(s) are healthy and syncing.`,
      details: {
        authorizedSites: clientSites.length,
        healthySites: clientSites.length - unhealthy.length,
        demoSites: clientSites.filter((s) => s.isDemo).length,
        ga4MappedSites: clientSites.filter((s) => s.sources.ga4 !== "unconfigured").length,
      },
      remediation:
        unhealthy.length > 0
          ? ["Check Connect Sources (/connect) or ask your agency OWNER to reconnect expired source credentials."]
          : allDemo
            ? ["Connect live Google Search Console / GA4 properties in /connect to switch from demo mode to live sync."]
            : [],
    });

    // 2. Client-scoped Bing property mapping readiness
    const bingMapped = clientSites.filter((s) => s.sources.bing !== "unconfigured");
    const bingStatus: ConnectivityStatus =
      bingMapped.length === 0
        ? "demo_mode"
        : allDemo
          ? "demo_mode"
          : "connected";

    checks.push({
      id: "bing",
      name: "Bing Webmaster Property Mapping (Client Scope)",
      category: "bing",
      status: bingStatus,
      mode: allDemo || bingMapped.length === 0 ? "demo" : "live",
      latencyMs: Date.now() - started,
      checkedAt,
      summary:
        bingMapped.length === 0
          ? `0 of ${clientSites.length} authorized site(s) have a Bing Webmaster property mapped (demo/unconfigured).`
          : allDemo
            ? `${bingMapped.length} of ${clientSites.length} authorized demo site(s) have Bing Webmaster data.`
            : `${bingMapped.length} of ${clientSites.length} authorized site(s) mapped to live Bing Webmaster properties.`,
      details: {
        authorizedSites: clientSites.length,
        bingMappedSites: bingMapped.length,
      },
      remediation:
        bingMapped.length < clientSites.length
          ? ["Map Bing Webmaster properties for your assigned site(s) in Connect Sources (/connect)."]
          : [],
    });
  }

  const { overallStatus, counts } = summarizeOverallStatus(checks);

  return {
    scope: "client",
    overallStatus,
    checkedAt,
    totalLatencyMs: Date.now() - started,
    counts,
    checks,
    clientSites,
  };
}
