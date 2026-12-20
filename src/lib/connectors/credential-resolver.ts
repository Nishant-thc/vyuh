import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { getFreshGoogleAccessToken } from "@/lib/connectors/google";
import { getFreshBingAccessToken } from "@/lib/connectors/bing";
import { normalizeHostname } from "@/lib/connectors/property-matcher";

export interface ResolvedGoogleCandidate {
  connectionId: string;
  accountEmail: string;
  permissionRank: number;
  permissionLevel: string;
}

const GSC_PERMISSION_RANK: Record<string, number> = {
  siteOwner: 4,
  siteFullUser: 3,
  siteRestrictedUser: 2,
  siteUnverifiedUser: 1,
};

function normalizeGscTarget(prop: string): string {
  return prop.trim().toLowerCase().replace(/\/+$/, "");
}

/**
 * Finds all healthy Google connections in an agency ordered by:
 * 1) Explicit property match & highest permission level
 * 2) Most recently validated healthy connection
 */
export async function listGoogleCandidatesForProperty(
  orgId: string,
  target: { gscProperty?: string | null; ga4Property?: string | null }
): Promise<ResolvedGoogleCandidate[]> {
  const conns = await prisma.sourceConnection.findMany({
    where: { orgId, provider: "GOOGLE", status: "CONNECTED" },
    orderBy: [{ lastSuccessAt: "desc" }, { updatedAt: "desc" }],
  });

  const targetGscNorm = target.gscProperty ? normalizeGscTarget(target.gscProperty) : null;
  const targetGa4 = target.ga4Property?.trim() ?? null;

  const matched: ResolvedGoogleCandidate[] = [];
  const fallback: ResolvedGoogleCandidate[] = [];

  for (const c of conns) {
    let gscSites: Array<{ siteUrl: string; permissionLevel: string }> = [];
    let ga4Props: Array<{ propertyId: string }> = [];
    try {
      const meta = JSON.parse(c.metadataJson) as {
        gscSites?: Array<{ siteUrl: string; permissionLevel: string }>;
        ga4Properties?: Array<{ propertyId: string }>;
      };
      gscSites = meta.gscSites ?? [];
      ga4Props = meta.ga4Properties ?? [];
    } catch {
      // ignore malformed metadata
    }

    let rank = 0;
    let perm = "unknown";

    if (targetGscNorm) {
      const hit = gscSites.find((s) => normalizeGscTarget(s.siteUrl) === targetGscNorm);
      if (hit) {
        rank = GSC_PERMISSION_RANK[hit.permissionLevel] ?? 2;
        perm = hit.permissionLevel;
      }
    }

    if (targetGa4 && ga4Props.some((p) => p.propertyId === targetGa4)) {
      rank = Math.max(rank, 3);
      if (perm === "unknown") perm = "ga4Access";
    }

    const candidate: ResolvedGoogleCandidate = {
      connectionId: c.id,
      accountEmail: c.accountEmail,
      permissionRank: rank,
      permissionLevel: perm,
    };

    if (rank > 0) matched.push(candidate);
    else fallback.push(candidate);
  }

  matched.sort((a, b) => b.permissionRank - a.permissionRank);
  return [...matched, ...fallback];
}

function isAuthOrQuotaError(err: unknown): {
  isTokenAuth: boolean;
  isPropertyForbidden: boolean;
  isQuota: boolean;
  message: string;
} {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  const isTokenAuth =
    lower.includes("invalid_grant") ||
    lower.includes("token refresh failed") ||
    lower.includes("invalid_token") ||
    lower.includes("refresh token missing") ||
    /\b401\b/.test(lower) ||
    lower.includes("unauthenticated");
  const isPropertyForbidden =
    !isTokenAuth &&
    (/\b403\b/.test(lower) ||
      lower.includes("insufficient") ||
      lower.includes("forbidden") ||
      lower.includes("permission"));
  const isQuota =
    /\b429\b/.test(lower) ||
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    lower.includes("userratelimitexceeded");
  return { isTokenAuth, isPropertyForbidden, isQuota, message: msg };
}

/**
 * Executes an upstream Google API call with automatic multi-account failover.
 * Picks the strongest healthy connection for the property; if it hits an auth
 * or quota error, degrades that connection (when auth fails) and retries with
 * the next eligible connection in the agency.
 */
export async function withGoogleFailover<T>(
  orgId: string,
  target: { gscProperty?: string | null; ga4Property?: string | null },
  fn: (ctx: {
    accessToken: string;
    connectionId: string;
    accountEmail: string;
  }) => Promise<T>
): Promise<{ result: T; connectionId: string; failoverCount: number }> {
  const candidates = await listGoogleCandidatesForProperty(orgId, target);
  if (candidates.length === 0) {
    throw new Error(
      "No connected Google account in this agency workspace. Connect a Google account in Connect Sources."
    );
  }

  let lastError: unknown = null;
  let attempts = 0;

  for (const cand of candidates) {
    attempts += 1;
    try {
      const accessToken = await getFreshGoogleAccessToken(cand.connectionId);
      const result = await fn({
        accessToken,
        connectionId: cand.connectionId,
        accountEmail: cand.accountEmail,
      });
      return {
        result,
        connectionId: cand.connectionId,
        failoverCount: attempts - 1,
      };
    } catch (err) {
      lastError = err;
      const { isTokenAuth, isPropertyForbidden, isQuota, message } = isAuthOrQuotaError(err);
      if (isTokenAuth) {
        await prisma.sourceConnection
          .update({
            where: { id: cand.connectionId },
            data: { status: "NEEDS_RECONNECT", errorMessage: message.slice(0, 300) },
          })
          .catch(() => null);
        continue;
      }
      if (isPropertyForbidden || isQuota) {
        continue;
      }
      // Non-auth/non-quota error: still try next candidate if this was an unmapped fallback
      if (cand.permissionRank === 0 && attempts < candidates.length) {
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("All eligible Google connections failed for this property.");
}

/**
 * Multi-account Bing credential resolver with failover across all connected Bing accounts.
 */
export async function withBingFailover<T>(
  orgId: string,
  bingProperty: string | null | undefined,
  fn: (creds: { connectionId: string; apiKey?: string; accessToken?: string }) => Promise<T>
): Promise<{ result: T; connectionId: string }> {
  const conns = await prisma.sourceConnection.findMany({
    where: { orgId, provider: "BING", status: "CONNECTED" },
    orderBy: [{ lastSuccessAt: "desc" }, { updatedAt: "desc" }],
  });

  if (conns.length === 0) {
    throw new Error("No connected Bing Webmaster account in this agency workspace.");
  }

  const targetHost = bingProperty ? normalizeHostname(bingProperty) : null;
  const prioritized = [...conns].sort((a, b) => {
    const aMatch = targetHost && a.metadataJson.toLowerCase().includes(targetHost) ? 1 : 0;
    const bMatch = targetHost && b.metadataJson.toLowerCase().includes(targetHost) ? 1 : 0;
    return bMatch - aMatch;
  });

  let lastErr: unknown = null;
  for (const conn of prioritized) {
    try {
      const rawCreds = conn.encryptedCredentials
        ? (JSON.parse(decryptSecret(conn.encryptedCredentials)) as { apiKey?: string })
        : {};
      const creds: { apiKey?: string; accessToken?: string } = rawCreds.apiKey
        ? { apiKey: rawCreds.apiKey }
        : { accessToken: await getFreshBingAccessToken(conn.id) };
      const result = await fn({
        connectionId: conn.id,
        apiKey: creds.apiKey,
        accessToken: creds.accessToken,
      });
      return { result, connectionId: conn.id };
    } catch (err) {
      lastErr = err;
      const { isTokenAuth, isPropertyForbidden, isQuota, message } = isAuthOrQuotaError(err);
      if (isTokenAuth) {
        await prisma.sourceConnection
          .update({
            where: { id: conn.id },
            data: { status: "NEEDS_RECONNECT", errorMessage: message.slice(0, 300) },
          })
          .catch(() => null);
        continue;
      }
      if (isPropertyForbidden || isQuota) continue;
      throw err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error("Bing credential resolution failed.");
}

/**
 * Multi-account Cloudflare credential resolver across all connected Cloudflare tokens in an agency.
 */
export async function resolveCloudflareTokenForSite(
  orgId: string,
  hostname: string
): Promise<{ connectionId: string; apiToken: string; zoneId: string | null }> {
  const conns = await prisma.sourceConnection.findMany({
    where: { orgId, provider: "CLOUDFLARE", status: "CONNECTED" },
    orderBy: [{ lastSuccessAt: "desc" }, { updatedAt: "desc" }],
  });

  const cleanHost = normalizeHostname(hostname);
  for (const c of conns) {
    if (!c.encryptedCredentials) continue;
    try {
      const { apiToken } = JSON.parse(decryptSecret(c.encryptedCredentials)) as {
        apiToken?: string;
      };
      if (!apiToken) continue;
      const meta = JSON.parse(c.metadataJson) as {
        zones?: Array<{ zoneId: string; name: string }>;
      };
      const matchedZone = (meta.zones ?? []).find(
        (z) =>
          normalizeHostname(z.name) === cleanHost ||
          cleanHost.endsWith(`.${normalizeHostname(z.name)}`)
      );
      if (matchedZone) {
        return { connectionId: c.id, apiToken, zoneId: matchedZone.zoneId };
      }
    } catch {
      // skip malformed
    }
  }

  // Fallback to latest valid Cloudflare connection if zone wasn't cached in metadata
  for (const c of conns) {
    if (!c.encryptedCredentials) continue;
    try {
      const { apiToken } = JSON.parse(decryptSecret(c.encryptedCredentials)) as {
        apiToken?: string;
      };
      if (apiToken) {
        return { connectionId: c.id, apiToken, zoneId: null };
      }
    } catch {
      // skip
    }
  }

  throw new Error("No connected Cloudflare API token found for this agency workspace.");
}
