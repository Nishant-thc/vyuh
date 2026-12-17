/**
 * Unified Bing & Cloud Connectivity Verification Engine
 *
 * Tests and reports structured health status (`connected`, `degraded`, `misconfigured`,
 * `demo_mode`, or `unreachable`), latency (ms), timestamp, and actionable remediation
 * across:
 *   1. Bing Webmaster Tools (API Key + OAuth 2.0 credentials, endpoint reachability, quota/auth)
 *   2. Cloud & Database (DATABASE_URL engine detection: SQLite local vs PostgreSQL/Supabase/Neon)
 *   3. Google APIs & OAuth (GOOGLE_CLIENT_ID / SECRET, live connection state, discovery reachability)
 *   4. SERP & Cloud Providers (SERP provider, Cloudflare, CrUX API key readiness)
 *   5. Encryption Key / KMS (TOKEN_ENCRYPTION_KEY strength + live AES-256-GCM self-test)
 *   6. Remote MCP HTTPS & OAuth Metadata (NEXT_PUBLIC_APP_URL, /api/mcp, /.well-known/oauth-authorization-server)
 *
 * Security invariant:
 * - NEVER returns, logs, or embeds raw secrets, Bearer tokens, API keys, OAuth secrets,
 *   encryption keys, or database passwords in responses or error messages.
 */

import crypto from "crypto";
import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { getFeatureFlags } from "@/lib/feature-flags";
import {
  detectCloudflareAccessInterception,
  getCloudflareAccessConfigStatus,
  getCloudflareAccessHeaders,
} from "@/lib/cloudflare-access";

export type ConnectivityStatus =
  | "connected"
  | "degraded"
  | "misconfigured"
  | "demo_mode"
  | "unreachable";

export type ConnectivityMode = "live" | "demo" | "local" | "unconfigured";

export interface ServiceCheckResult {
  id:
    | "bing"
    | "database"
    | "google_oauth"
    | "gemini"
    | "serp_provider"
    | "encryption_key"
    | "remote_mcp"
    | "client_sources";
  name: string;
  category: "bing" | "cloud" | "database" | "security" | "mcp";
  status: ConnectivityStatus;
  mode: ConnectivityMode;
  latencyMs: number;
  checkedAt: string;
  summary: string;
  details: Record<string, string | number | boolean | null>;
  remediation: string[];
}

export interface ClientSiteConnectivitySummary {
  siteId: string;
  clientId: string;
  clientName: string;
  hostname: string;
  syncStatus: string;
  lastSyncAt: string | null;
  isDemo: boolean;
  sources: {
    gsc: string;
    ga4: string;
    bing: string;
    logs: string;
  };
}

export interface ConnectivityReport {
  scope: "system" | "client";
  overallStatus: ConnectivityStatus;
  checkedAt: string;
  totalLatencyMs: number;
  counts: Record<ConnectivityStatus, number>;
  checks: ServiceCheckResult[];
  clientSites?: ClientSiteConnectivitySummary[];
}

export interface DbHealthCheckResult {
  ok: boolean;
  orgCount?: number;
  siteCount?: number;
  demoSiteCount?: number;
  liveSiteCount?: number;
  storedConnections?: Array<{
    provider: string;
    status: string;
    hasEncryptedCredentials: boolean;
    errorMessage: string | null;
    lastSuccessAt: Date | null;
    decryptedApiKeyPresent?: boolean;
    decryptedApiKey?: string | null;
  }>;
  error?: string;
}

export interface ConnectivityCheckOptions {
  /** Custom fetch implementation (injectable for deterministic offline tests). */
  fetchFn?: typeof fetch;
  /** Custom environment map (defaults to process.env). */
  env?: Record<string, string | undefined>;
  /** Per-probe timeout in milliseconds (default 4500ms). */
  timeoutMs?: number;
  /** Organization ID for inspecting stored SourceConnection metadata (optional). */
  orgId?: string;
  /** Whether to probe external HTTP endpoints (default true). */
  probeNetwork?: boolean;
  /** Optional custom DB health check function (injectable for unit tests). */
  dbHealthCheck?: () => Promise<DbHealthCheckResult>;
}

const DEFAULT_DEV_ENCRYPTION_KEY =
  "dev-local-only-replace-with-kms-in-production";

/**
 * Redacts raw secrets, API keys, Bearer tokens, and DB credentials from error messages.
 */
export function redactSensitiveStrings(input: string): string {
  return input
    .replace(/(apikey|api_key|key|token|secret|password)=([^&\s"']+)/gi, "$1=[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/(CF-Access-Client-Secret|x-goog-api-key)\s*[:=]\s*[^\s,"']+/gi, "$1:[REDACTED]")
    .replace(/AIza[0-9A-Za-z_-]{12,}/g, "AIza[REDACTED]")
    .replace(/(postgres(?:ql)?:\/\/)([^:\s@]+):([^@\s]+)@/gi, "$1$2:[REDACTED]@")
    .replace(/oplus_mcp_[a-zA-Z0-9_]+/g, "oplus_mcp_[REDACTED]");
}

/**
 * Parses a DATABASE_URL into non-sensitive engine & host metadata (never returns credentials).
 */
export function inspectDatabaseUrl(rawUrl?: string): {
  configured: boolean;
  engine: "sqlite" | "postgresql" | "unknown" | "unconfigured";
  providerHint: string;
  hostLabel: string | null;
  usesPooler: boolean;
  isLocal: boolean;
} {
  const url = rawUrl?.trim() ?? "";
  if (!url) {
    return {
      configured: false,
      engine: "unconfigured",
      providerHint: "Not configured",
      hostLabel: null,
      usesPooler: false,
      isLocal: false,
    };
  }

  if (url.startsWith("file:")) {
    return {
      configured: true,
      engine: "sqlite",
      providerHint: "SQLite (Local File)",
      hostLabel: "local-file",
      usesPooler: false,
      isLocal: true,
    };
  }

  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      const port = parsed.port;
      const isSupabase = host.includes("supabase");
      const isNeon = host.includes("neon.tech");
      const isLocal =
        host === "localhost" || host === "127.0.0.1" || host === "::1";
      const usesPooler =
        port === "6543" ||
        parsed.searchParams.get("pgbouncer") === "true" ||
        host.includes("pooler");

      const providerHint = isSupabase
        ? "PostgreSQL (Supabase Cloud)"
        : isNeon
          ? "PostgreSQL (Neon Cloud)"
          : isLocal
            ? "PostgreSQL (Local)"
            : "PostgreSQL (Cloud)";

      return {
        configured: true,
        engine: "postgresql",
        providerHint,
        hostLabel: host,
        usesPooler,
        isLocal,
      };
    } catch {
      return {
        configured: true,
        engine: "unknown",
        providerHint: "Malformed PostgreSQL URL",
        hostLabel: null,
        usesPooler: false,
        isLocal: false,
      };
    }
  }

  return {
    configured: true,
    engine: "unknown",
    providerHint: "Unsupported Database Scheme",
    hostLabel: null,
    usesPooler: false,
    isLocal: false,
  };
}

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<{ res?: Response; latencyMs: number; timedOut: boolean; error?: string }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, {
      ...init,
      signal: controller.signal,
    });
    return { res, latencyMs: Date.now() - started, timedOut: false };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const isAbort =
      err instanceof Error &&
      (err.name === "AbortError" || /aborted|timeout/i.test(err.message));
    return {
      latencyMs,
      timedOut: isAbort,
      error: redactSensitiveStrings(
        err instanceof Error ? err.message : "Network request failed"
      ),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function defaultDbHealthCheck(orgId?: string): Promise<DbHealthCheckResult> {
  try {
    const [orgCount, sites, connections] = await Promise.all([
      prisma.organisation.count(),
      prisma.site.findMany({
        select: { id: true, client: { select: { isDemo: true } } },
      }),
      prisma.sourceConnection.findMany({
        where: orgId ? { orgId } : undefined,
        select: {
          provider: true,
          status: true,
          encryptedCredentials: true,
          errorMessage: true,
          lastSuccessAt: true,
        },
      }),
    ]);

    const demoSiteCount = sites.filter((s) => s.client.isDemo).length;
    const liveSiteCount = sites.length - demoSiteCount;

    return {
      ok: true,
      orgCount,
      siteCount: sites.length,
      demoSiteCount,
      liveSiteCount,
      storedConnections: connections.map((c) => {
        let decryptedApiKey: string | null = null;
        if (c.provider === "BING" && c.encryptedCredentials) {
          try {
            const parsed = JSON.parse(decryptSecret(c.encryptedCredentials)) as {
              apiKey?: string;
            };
            decryptedApiKey = parsed.apiKey?.trim() || null;
          } catch {
            decryptedApiKey = null;
          }
        }
        return {
          provider: c.provider,
          status: c.status,
          hasEncryptedCredentials: Boolean(c.encryptedCredentials),
          errorMessage: c.errorMessage,
          lastSuccessAt: c.lastSuccessAt,
          decryptedApiKeyPresent: Boolean(decryptedApiKey),
          decryptedApiKey,
        };
      }),
    };
  } catch (err) {
    return {
      ok: false,
      error: redactSensitiveStrings(
        err instanceof Error ? err.message : "Database query failed"
      ),
    };
  }
}

/**
 * 1. Database Connectivity Check
 */
export async function checkDatabaseConnectivity(
  opts: ConnectivityCheckOptions = {},
  precomputedDb?: DbHealthCheckResult
): Promise<ServiceCheckResult> {
  const checkedAt = new Date().toISOString();
  const started = Date.now();
  const env = opts.env ?? process.env;
  const dbInfo = inspectDatabaseUrl(env.DATABASE_URL);
  const directUrlConfigured = Boolean(env.DIRECT_URL?.trim());

  if (!dbInfo.configured) {
    return {
      id: "database",
      name: "Cloud & Operational Database",
      category: "database",
      status: "misconfigured",
      mode: "unconfigured",
      latencyMs: Date.now() - started,
      checkedAt,
      summary: "DATABASE_URL is not configured.",
      details: {
        engine: dbInfo.engine,
        provider: dbInfo.providerHint,
        directUrlConfigured,
      },
      remediation: [
        "Set DATABASE_URL in .env (use file:./dev.db for local SQLite dev or your Supabase/Neon PostgreSQL URL for cloud).",
        "When using Supabase transaction pooler (:6543), also set DIRECT_URL (:5432) for Prisma migrations.",
      ],
    };
  }

  if (dbInfo.engine === "unknown") {
    return {
      id: "database",
      name: "Cloud & Operational Database",
      category: "database",
      status: "misconfigured",
      mode: "unconfigured",
      latencyMs: Date.now() - started,
      checkedAt,
      summary: `DATABASE_URL is invalid or unsupported (${dbInfo.providerHint}).`,
      details: {
        engine: dbInfo.engine,
        provider: dbInfo.providerHint,
      },
      remediation: [
        "Ensure DATABASE_URL starts with postgresql:// (cloud) or file: (local SQLite).",
      ],
    };
  }

  const dbResult =
    precomputedDb ??
    (opts.dbHealthCheck
      ? await opts.dbHealthCheck()
      : await defaultDbHealthCheck(opts.orgId));
  const latencyMs = Date.now() - started;

  if (!dbResult.ok) {
    return {
      id: "database",
      name: "Cloud & Operational Database",
      category: "database",
      status: "unreachable",
      mode: dbInfo.isLocal ? "local" : "live",
      latencyMs,
      checkedAt,
      summary: `Database unreachable (${dbInfo.providerHint}): ${dbResult.error ?? "connection failed"}.`,
      details: {
        engine: dbInfo.engine,
        provider: dbInfo.providerHint,
        host: dbInfo.hostLabel,
        usesPooler: dbInfo.usesPooler,
        directUrlConfigured,
      },
      remediation: [
        "Verify database network reachability, credentials, and SSL settings.",
        "Run `npm run db:push` after verifying the datasource provider in prisma/schema.prisma matches DATABASE_URL.",
      ],
    };
  }

  // Local SQLite -> clearly surfaced as demo_mode / local dev
  if (dbInfo.engine === "sqlite") {
    return {
      id: "database",
      name: "Cloud & Operational Database",
      category: "database",
      status: "demo_mode",
      mode: "local",
      latencyMs,
      checkedAt,
      summary: `Connected to local SQLite database (${dbResult.siteCount ?? 0} site(s), ${dbResult.demoSiteCount ?? 0} demo). Switch to PostgreSQL for cloud production.`,
      details: {
        engine: dbInfo.engine,
        provider: dbInfo.providerHint,
        sites: dbResult.siteCount ?? 0,
        demoSites: dbResult.demoSiteCount ?? 0,
        liveSites: dbResult.liveSiteCount ?? 0,
      },
      remediation: [
        "For cloud deployment (Supabase/Neon), set provider = \"postgresql\" in prisma/schema.prisma and configure DATABASE_URL + DIRECT_URL.",
      ],
    };
  }

  // Cloud PostgreSQL checks (pooler without DIRECT_URL or high latency -> degraded)
  const needsDirectUrl = dbInfo.usesPooler && !directUrlConfigured;
  const highLatency = latencyMs > 1500;
  const status: ConnectivityStatus =
    needsDirectUrl || highLatency ? "degraded" : "connected";

  const remediation: string[] = [];
  if (needsDirectUrl) {
    remediation.push(
      "DATABASE_URL uses a connection pooler; configure DIRECT_URL (:5432) so Prisma schema pushes and migrations succeed."
    );
  }
  if (highLatency) {
    remediation.push(
      `Database latency is elevated (${latencyMs}ms). Verify deployment region matches your database region (vercel.json uses bom1).`
    );
  }

  return {
    id: "database",
    name: "Cloud & Operational Database",
    category: "database",
    status,
    mode: dbInfo.isLocal ? "local" : "live",
    latencyMs,
    checkedAt,
    summary:
      status === "connected"
        ? `Connected to ${dbInfo.providerHint} (${dbResult.siteCount ?? 0} site(s) stored, ${latencyMs}ms).`
        : `Connected to ${dbInfo.providerHint} with warnings (${needsDirectUrl ? "missing DIRECT_URL" : `high latency ${latencyMs}ms`}).`,
    details: {
      engine: dbInfo.engine,
      provider: dbInfo.providerHint,
      host: dbInfo.hostLabel,
      usesPooler: dbInfo.usesPooler,
      directUrlConfigured,
      sites: dbResult.siteCount ?? 0,
      liveSites: dbResult.liveSiteCount ?? 0,
      demoSites: dbResult.demoSiteCount ?? 0,
    },
    remediation,
  };
}

/**
 * 2. Bing Webmaster Connectivity Check (API Key + OAuth 2.0 + Live Endpoint Probe)
 */
export async function checkBingConnectivity(
  opts: ConnectivityCheckOptions = {},
  precomputedDb?: DbHealthCheckResult
): Promise<ServiceCheckResult> {
  const checkedAt = new Date().toISOString();
  const started = Date.now();
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 4500;
  const probeNetwork = opts.probeNetwork ?? true;

  const hasBingClientId = Boolean(env.BING_CLIENT_ID?.trim());
  const hasBingClientSecret = Boolean(env.BING_CLIENT_SECRET?.trim());
  const oauthConfigured = hasBingClientId && hasBingClientSecret;
  const oauthPartial = hasBingClientId !== hasBingClientSecret;
  const envApiKey = env.BING_API_KEY?.trim() || null;

  const bingConn = precomputedDb?.storedConnections?.find(
    (c) => c.provider === "BING"
  );
  const storedApiKey = bingConn?.decryptedApiKey ?? null;
  const effectiveApiKey = storedApiKey || envApiKey;
  const bingFlagEnabled =
    env.FEATURE_GA4_BING_CRUX !== undefined
      ? env.FEATURE_GA4_BING_CRUX.toLowerCase() === "true" ||
        env.FEATURE_GA4_BING_CRUX === "1"
      : getFeatureFlags().ga4BingCrux;

  // Partial OAuth credentials -> misconfigured
  if (oauthPartial && !effectiveApiKey) {
    return {
      id: "bing",
      name: "Bing Webmaster Tools",
      category: "bing",
      status: "misconfigured",
      mode: "unconfigured",
      latencyMs: Date.now() - started,
      checkedAt,
      summary:
        "Bing OAuth is partially configured (missing BING_CLIENT_ID or BING_CLIENT_SECRET) and no Bing API key is present.",
      details: {
        oauthConfigured: false,
        apiKeyConfigured: false,
        storedConnectionStatus: bingConn?.status ?? "NONE",
        featureFlagEnabled: bingFlagEnabled,
      },
      remediation: [
        "Set both BING_CLIENT_ID and BING_CLIENT_SECRET for Bing OAuth 2.0, OR set BING_API_KEY / connect a Bing API Key in /connect.",
      ],
    };
  }

  // No credentials at all -> demo_mode (clearly distinguished from auth/network failures!)
  if (!effectiveApiKey && !oauthConfigured) {
    return {
      id: "bing",
      name: "Bing Webmaster Tools",
      category: "bing",
      status: "demo_mode",
      mode: "demo",
      latencyMs: Date.now() - started,
      checkedAt,
      summary:
        "No Bing Webmaster API key or OAuth credentials configured; Bing analytics are running in demo mode.",
      details: {
        oauthConfigured: false,
        apiKeyConfigured: false,
        credentialSource: "none",
        storedConnectionStatus: bingConn?.status ?? "NONE",
        featureFlagEnabled: bingFlagEnabled,
      },
      remediation: [
        "Add BING_API_KEY in .env or connect your Bing Webmaster API key via Connect Sources (/connect).",
        "Optionally set BING_CLIENT_ID and BING_CLIENT_SECRET for 1-click Bing OAuth.",
      ],
    };
  }

  // Credentials exist — probe live Bing endpoint if network probing is enabled
  if (!probeNetwork) {
    return {
      id: "bing",
      name: "Bing Webmaster Tools",
      category: "bing",
      status: "connected",
      mode: "live",
      latencyMs: Date.now() - started,
      checkedAt,
      summary: "Bing credentials detected (network probe skipped).",
      details: {
        oauthConfigured,
        apiKeyConfigured: Boolean(effectiveApiKey),
        credentialSource: storedApiKey
          ? "encrypted_db_connection"
          : envApiKey
            ? "env_api_key"
            : "oauth_env",
        featureFlagEnabled: bingFlagEnabled,
      },
      remediation: [],
    };
  }

  // If we have an API key, probe GetUserSites (verifies both endpoint reachability AND auth validity!)
  if (effectiveApiKey) {
    const probeUrl = `https://ssl.bing.com/webmaster/api.svc/json/GetUserSites?apikey=${encodeURIComponent(
      effectiveApiKey
    )}`;
    const probe = await fetchWithTimeout(
      fetchFn,
      probeUrl,
      { method: "GET", headers: { Accept: "application/json" } },
      timeoutMs
    );

    if (!probe.res) {
      return {
        id: "bing",
        name: "Bing Webmaster Tools",
        category: "bing",
        status: "unreachable",
        mode: "live",
        latencyMs: probe.latencyMs,
        checkedAt,
        summary: probe.timedOut
          ? `Bing Webmaster API timed out after ${timeoutMs}ms.`
          : `Bing Webmaster API is unreachable: ${probe.error ?? "network error"}.`,
        details: {
          endpoint: "https://ssl.bing.com/webmaster/api.svc/json/GetUserSites",
          oauthConfigured,
          apiKeyConfigured: true,
          credentialSource: storedApiKey ? "encrypted_db_connection" : "env_api_key",
          timedOut: probe.timedOut,
        },
        remediation: [
          "Check outbound HTTPS access to ssl.bing.com and retry.",
          "Verify Bing Webmaster API service availability.",
        ],
      };
    }

    const httpStatus = probe.res.status;
    if (httpStatus === 401 || httpStatus === 403) {
      return {
        id: "bing",
        name: "Bing Webmaster Tools",
        category: "bing",
        status: "misconfigured",
        mode: "live",
        latencyMs: probe.latencyMs,
        checkedAt,
        summary: `Bing Webmaster API rejected credentials (HTTP ${httpStatus} — invalid or expired API key).`,
        details: {
          httpStatus,
          oauthConfigured,
          apiKeyConfigured: true,
          credentialSource: storedApiKey ? "encrypted_db_connection" : "env_api_key",
        },
        remediation: [
          "Regenerate your Bing Webmaster API key in Bing Webmaster Tools → Settings → API Access.",
          "Update BING_API_KEY in .env or reconnect Bing in /connect.",
        ],
      };
    }

    if (httpStatus === 429) {
      return {
        id: "bing",
        name: "Bing Webmaster Tools",
        category: "bing",
        status: "degraded",
        mode: "live",
        latencyMs: probe.latencyMs,
        checkedAt,
        summary: "Bing Webmaster API rate limit / quota exceeded (HTTP 429).",
        details: {
          httpStatus,
          oauthConfigured,
          apiKeyConfigured: true,
        },
        remediation: [
          "Wait for Bing API daily quota reset and reduce manual sync frequency.",
        ],
      };
    }

    if (!probe.res.ok) {
      return {
        id: "bing",
        name: "Bing Webmaster Tools",
        category: "bing",
        status: "degraded",
        mode: "live",
        latencyMs: probe.latencyMs,
        checkedAt,
        summary: `Bing Webmaster API returned upstream error (HTTP ${httpStatus}).`,
        details: {
          httpStatus,
          oauthConfigured,
          apiKeyConfigured: true,
        },
        remediation: [
          "Retry in a few minutes; Bing Webmaster API returned a server error.",
        ],
      };
    }

    let verifiedSiteCount = 0;
    try {
      const json = (await probe.res.json()) as {
        d?: Array<{ Url?: string; IsVerified?: boolean }>;
      };
      verifiedSiteCount = (json.d ?? []).filter((s) => s.IsVerified !== false).length;
    } catch {
      // valid 200 but unexpected payload shape -> degraded
      return {
        id: "bing",
        name: "Bing Webmaster Tools",
        category: "bing",
        status: "degraded",
        mode: "live",
        latencyMs: probe.latencyMs,
        checkedAt,
        summary: "Bing Webmaster API responded with HTTP 200 but an unexpected JSON body.",
        details: {
          httpStatus,
          apiKeyConfigured: true,
        },
        remediation: ["Verify Bing Webmaster API endpoint version and account permissions."],
      };
    }

    const degradedByFlag = !bingFlagEnabled;
    return {
      id: "bing",
      name: "Bing Webmaster Tools",
      category: "bing",
      status: degradedByFlag ? "degraded" : "connected",
      mode: "live",
      latencyMs: probe.latencyMs,
      checkedAt,
      summary: degradedByFlag
        ? `Bing API key authenticated (${verifiedSiteCount} verified site(s)), but FEATURE_GA4_BING_CRUX is disabled.`
        : `Bing Webmaster API authenticated and reachable (${verifiedSiteCount} verified site(s), ${probe.latencyMs}ms).`,
      details: {
        httpStatus,
        verifiedSites: verifiedSiteCount,
        oauthConfigured,
        apiKeyConfigured: true,
        credentialSource: storedApiKey ? "encrypted_db_connection" : "env_api_key",
        featureFlagEnabled: bingFlagEnabled,
      },
      remediation: degradedByFlag
        ? ["Set FEATURE_GA4_BING_CRUX=\"true\" in .env to enable Bing & GA4 modules across the UI."]
        : verifiedSiteCount === 0
          ? ["Import your verified GSC properties into Bing Webmaster Tools so sites can sync."]
          : [],
    };
  }

  // OAuth-only config (no static API key): verify Bing OAuth endpoint reachability
  const oauthProbe = await fetchWithTimeout(
    fetchFn,
    "https://www.bing.com/webmasters/oauth/authorize",
    { method: "HEAD" },
    timeoutMs
  );

  if (!oauthProbe.res) {
    return {
      id: "bing",
      name: "Bing Webmaster Tools",
      category: "bing",
      status: "unreachable",
      mode: "live",
      latencyMs: oauthProbe.latencyMs,
      checkedAt,
      summary: oauthProbe.timedOut
        ? `Bing OAuth endpoint timed out after ${timeoutMs}ms.`
        : `Bing OAuth endpoint unreachable: ${oauthProbe.error ?? "network error"}.`,
      details: {
        oauthConfigured: true,
        apiKeyConfigured: false,
        timedOut: oauthProbe.timedOut,
      },
      remediation: ["Check outbound HTTPS access to www.bing.com."],
    };
  }

  return {
    id: "bing",
    name: "Bing Webmaster Tools",
    category: "bing",
    status: oauthProbe.res.status >= 500 ? "degraded" : "connected",
    mode: "live",
    latencyMs: oauthProbe.latencyMs,
    checkedAt,
    summary: `Bing OAuth 2.0 credentials configured and authorization endpoint reachable (HTTP ${oauthProbe.res.status}).`,
    details: {
      httpStatus: oauthProbe.res.status,
      oauthConfigured: true,
      apiKeyConfigured: false,
      storedConnectionStatus: bingConn?.status ?? "NONE",
    },
    remediation:
      !bingConn
        ? ["Complete the 1-click Bing OAuth flow in /connect to store an active user connection."]
        : [],
  };
}

/**
 * 3. Google APIs & OAuth Connectivity Check (GSC, GA4, GBP, CrUX)
 */
export async function checkGoogleConnectivity(
  opts: ConnectivityCheckOptions = {},
  precomputedDb?: DbHealthCheckResult
): Promise<ServiceCheckResult> {
  const checkedAt = new Date().toISOString();
  const started = Date.now();
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 4500;
  const probeNetwork = opts.probeNetwork ?? true;

  const hasId = Boolean(env.GOOGLE_CLIENT_ID?.trim());
  const hasSecret = Boolean(env.GOOGLE_CLIENT_SECRET?.trim());
  const hasCruxKey = Boolean(env.CRUX_API_KEY?.trim());
  const googleConns = (precomputedDb?.storedConnections ?? []).filter((c) =>
    ["GOOGLE", "GSC", "GA4", "GBP"].includes(c.provider)
  );
  const brokenConns = googleConns.filter((c) => c.status !== "CONNECTED");
  const liveEncryptedConns = googleConns.filter((c) => c.hasEncryptedCredentials);

  if (hasId !== hasSecret) {
    return {
      id: "google_oauth",
      name: "Google APIs & OAuth (GSC / GA4 / GBP)",
      category: "cloud",
      status: "misconfigured",
      mode: "unconfigured",
      latencyMs: Date.now() - started,
      checkedAt,
      summary:
        "Google OAuth is partially configured (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be set).",
      details: {
        oauthConfigured: false,
        cruxApiKeyConfigured: hasCruxKey,
        storedConnections: googleConns.length,
      },
      remediation: [
        "Configure both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env and match GOOGLE_REDIRECT_URI in Google Cloud Console.",
      ],
    };
  }

  const oauthConfigured = hasId && hasSecret;
  let endpointReachable: boolean | null = null;
  let probeLatency = Date.now() - started;
  let httpStatus: number | null = null;
  let probeError: string | null = null;
  let timedOut = false;

  if (probeNetwork) {
    const probe = await fetchWithTimeout(
      fetchFn,
      "https://accounts.google.com/.well-known/openid-configuration",
      { method: "GET", headers: { Accept: "application/json" } },
      timeoutMs
    );
    probeLatency = probe.latencyMs;
    timedOut = probe.timedOut;
    if (probe.res) {
      httpStatus = probe.res.status;
      endpointReachable = probe.res.ok;
    } else {
      endpointReachable = false;
      probeError = probe.error ?? "Network error";
    }
  }

  if (!oauthConfigured && liveEncryptedConns.length === 0) {
    return {
      id: "google_oauth",
      name: "Google APIs & OAuth (GSC / GA4 / GBP)",
      category: "cloud",
      status: "demo_mode",
      mode: "demo",
      latencyMs: probeLatency,
      checkedAt,
      summary:
        endpointReachable === false
          ? "Google OAuth credentials are not configured (demo mode), and Google discovery endpoint is unreachable from this network."
          : "Google OAuth credentials are not configured; GSC, GA4, and GBP are running in demo mode.",
      details: {
        oauthConfigured: false,
        cruxApiKeyConfigured: hasCruxKey,
        googleDiscoveryReachable: endpointReachable,
        storedConnections: googleConns.length,
      },
      remediation: [
        "Add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI in .env to enable live GSC/GA4/GBP ingestion.",
        "Optional: add CRUX_API_KEY for Core Web Vitals field telemetry.",
      ],
    };
  }

  if (endpointReachable === false) {
    return {
      id: "google_oauth",
      name: "Google APIs & OAuth (GSC / GA4 / GBP)",
      category: "cloud",
      status: "unreachable",
      mode: "live",
      latencyMs: probeLatency,
      checkedAt,
      summary: timedOut
        ? `Google OAuth discovery endpoint timed out after ${timeoutMs}ms.`
        : `Google APIs unreachable: ${probeError ?? `HTTP ${httpStatus}`}.`,
      details: {
        oauthConfigured,
        httpStatus,
        timedOut,
        cruxApiKeyConfigured: hasCruxKey,
      },
      remediation: [
        "Verify outbound HTTPS access to accounts.google.com and googleapis.com.",
      ],
    };
  }

  if (brokenConns.length > 0) {
    return {
      id: "google_oauth",
      name: "Google APIs & OAuth (GSC / GA4 / GBP)",
      category: "cloud",
      status: "degraded",
      mode: "live",
      latencyMs: probeLatency,
      checkedAt,
      summary: `Google OAuth reachable, but ${brokenConns.length} stored Google connection(s) require reconnection.`,
      details: {
        oauthConfigured,
        googleDiscoveryReachable: endpointReachable,
        storedConnections: googleConns.length,
        needsReconnectCount: brokenConns.length,
        cruxApiKeyConfigured: hasCruxKey,
      },
      remediation: [
        "Open Connect Sources (/connect) and reconnect Google accounts marked NEEDS_RECONNECT or ERROR.",
      ],
    };
  }

  return {
    id: "google_oauth",
    name: "Google APIs & OAuth (GSC / GA4 / GBP)",
    category: "cloud",
    status: "connected",
    mode: "live",
    latencyMs: probeLatency,
    checkedAt,
    summary: `Google OAuth configured and Google discovery endpoint reachable (${probeLatency}ms · ${liveEncryptedConns.length} live encrypted connection(s)).`,
    details: {
      oauthConfigured,
      httpStatus,
      googleDiscoveryReachable: endpointReachable,
      liveEncryptedConnections: liveEncryptedConns.length,
      cruxApiKeyConfigured: hasCruxKey,
    },
    remediation: [],
  };
}

/**
 * 4. SERP Provider, Cloudflare & CrUX External API Readiness
 */
export async function checkSerpAndCloudProviders(
  opts: ConnectivityCheckOptions = {},
  precomputedDb?: DbHealthCheckResult
): Promise<ServiceCheckResult> {
  const checkedAt = new Date().toISOString();
  const started = Date.now();
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 4500;
  const probeNetwork = opts.probeNetwork ?? true;

  const hasSerpKey = Boolean(
    env.SERP_API_KEY?.trim() ||
      env.DATAFORSEO_LOGIN?.trim() ||
      env.SERPAPI_KEY?.trim()
  );
  const hasCruxKey = Boolean(env.CRUX_API_KEY?.trim());
  const serpConns = (precomputedDb?.storedConnections ?? []).filter(
    (c) => c.provider === "SERP"
  );
  const cfConns = (precomputedDb?.storedConnections ?? []).filter(
    (c) => c.provider === "CLOUDFLARE"
  );
  const hasLiveSerpConn = serpConns.some((c) => c.hasEncryptedCredentials);
  const hasLiveCfConn = cfConns.some((c) => c.hasEncryptedCredentials);

  if (!hasSerpKey && !hasCruxKey && !hasLiveSerpConn && !hasLiveCfConn) {
    return {
      id: "serp_provider",
      name: "SERP Provider, CrUX & Cloudflare",
      category: "cloud",
      status: "demo_mode",
      mode: "demo",
      latencyMs: Date.now() - started,
      checkedAt,
      summary:
        "No live SERP provider, CrUX, or Cloudflare tokens configured; Social SERP & CWV are running on seeded demo data.",
      details: {
        serpKeyConfigured: false,
        cruxKeyConfigured: false,
        cloudflareConnections: cfConns.length,
        demoSerpConnections: serpConns.length,
      },
      remediation: [
        "Set CRUX_API_KEY in .env for live Core Web Vitals field data.",
        "Configure a compliant SERP API key (e.g., DataForSEO / SerpApi) or connect a read-only Cloudflare token in /connect.",
      ],
    };
  }

  // If CrUX API key is configured and network probing is enabled, verify Google CrUX API reachability
  if (probeNetwork && hasCruxKey) {
    const probe = await fetchWithTimeout(
      fetchFn,
      `https://chromeuxreport.googleapis.com/v1/records:queryRecord?key=${encodeURIComponent(
        env.CRUX_API_KEY!.trim()
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ origin: "https://www.google.com", formFactor: "DESKTOP" }),
      },
      timeoutMs
    );

    if (!probe.res) {
      return {
        id: "serp_provider",
        name: "SERP Provider, CrUX & Cloudflare",
        category: "cloud",
        status: "unreachable",
        mode: "live",
        latencyMs: probe.latencyMs,
        checkedAt,
        summary: probe.timedOut
          ? `Google CrUX API timed out after ${timeoutMs}ms.`
          : `Google CrUX API unreachable: ${probe.error ?? "network error"}.`,
        details: {
          serpKeyConfigured: hasSerpKey || hasLiveSerpConn,
          cruxKeyConfigured: true,
          cloudflareLiveConnections: hasLiveCfConn ? cfConns.length : 0,
          timedOut: probe.timedOut,
        },
        remediation: ["Check outbound HTTPS access to chromeuxreport.googleapis.com."],
      };
    }

    if (probe.res.status === 400 || probe.res.status === 401 || probe.res.status === 403) {
      return {
        id: "serp_provider",
        name: "SERP Provider, CrUX & Cloudflare",
        category: "cloud",
        status: "misconfigured",
        mode: "live",
        latencyMs: probe.latencyMs,
        checkedAt,
        summary: `CrUX API key rejected (HTTP ${probe.res.status}).`,
        details: {
          httpStatus: probe.res.status,
          cruxKeyConfigured: true,
          serpKeyConfigured: hasSerpKey || hasLiveSerpConn,
        },
        remediation: [
          "Verify CRUX_API_KEY in Google Cloud Console and ensure Chrome UX Report API is enabled.",
        ],
      };
    }

    if (probe.res.status === 429 || probe.res.status >= 500) {
      return {
        id: "serp_provider",
        name: "SERP Provider, CrUX & Cloudflare",
        category: "cloud",
        status: "degraded",
        mode: "live",
        latencyMs: probe.latencyMs,
        checkedAt,
        summary: `CrUX API returned HTTP ${probe.res.status}.`,
        details: {
          httpStatus: probe.res.status,
          cruxKeyConfigured: true,
          serpKeyConfigured: hasSerpKey || hasLiveSerpConn,
        },
        remediation: ["Retry later or check CrUX API quota limits."],
      };
    }

    return {
      id: "serp_provider",
      name: "SERP Provider, CrUX & Cloudflare",
      category: "cloud",
      status: "connected",
      mode: "live",
      latencyMs: probe.latencyMs,
      checkedAt,
      summary: `Live cloud telemetry verified (CrUX HTTP ${probe.res.status}, ${probe.latencyMs}ms).`,
      details: {
        httpStatus: probe.res.status,
        cruxKeyConfigured: true,
        serpKeyConfigured: hasSerpKey || hasLiveSerpConn,
        cloudflareLiveConnections: hasLiveCfConn ? cfConns.length : 0,
      },
      remediation: [],
    };
  }

  return {
    id: "serp_provider",
    name: "SERP Provider, CrUX & Cloudflare",
    category: "cloud",
    status: "connected",
    mode: "live",
    latencyMs: Date.now() - started,
    checkedAt,
    summary: "External SERP/Cloudflare provider credentials are configured.",
    details: {
      serpKeyConfigured: hasSerpKey || hasLiveSerpConn,
      cruxKeyConfigured: hasCruxKey,
      cloudflareLiveConnections: hasLiveCfConn ? cfConns.length : 0,
    },
    remediation: [],
  };
}

/**
 * 5. Encryption Key / KMS Validation (`TOKEN_ENCRYPTION_KEY`)
 * Performs an in-memory AES-256-GCM round-trip self-test without ever exposing key material.
 */
export async function checkEncryptionKeyHealth(
  opts: ConnectivityCheckOptions = {}
): Promise<ServiceCheckResult> {
  const checkedAt = new Date().toISOString();
  const started = Date.now();
  const env = opts.env ?? process.env;
  const rawKey = env.TOKEN_ENCRYPTION_KEY?.trim() ?? "";
  const isProd = env.NODE_ENV === "production";
  const isDefaultPlaceholder = !rawKey || rawKey === DEFAULT_DEV_ENCRYPTION_KEY;

  // Live AES-256-GCM round-trip self-test (using derived 256-bit key in memory)
  let selfTestPassed = false;
  try {
    const derived = crypto
      .createHash("sha256")
      .update(rawKey || DEFAULT_DEV_ENCRYPTION_KEY)
      .digest();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", derived, iv);
    const sample = "oplus-connectivity-self-test";
    const enc = Buffer.concat([cipher.update(sample, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    const decipher = crypto.createDecipheriv("aes-256-gcm", derived, iv);
    decipher.setAuthTag(tag);
    const dec = Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
    selfTestPassed = dec === sample;
  } catch {
    selfTestPassed = false;
  }

  const latencyMs = Date.now() - started;

  if (!selfTestPassed) {
    return {
      id: "encryption_key",
      name: "Credential Vault & KMS Key",
      category: "security",
      status: "misconfigured",
      mode: "unconfigured",
      latencyMs,
      checkedAt,
      summary: "AES-256-GCM encryption self-test failed.",
      details: {
        configured: Boolean(rawKey),
        selfTestPassed: false,
        cipher: "aes-256-gcm",
      },
      remediation: ["Verify Node.js crypto runtime and TOKEN_ENCRYPTION_KEY setting."],
    };
  }

  if (isDefaultPlaceholder) {
    return {
      id: "encryption_key",
      name: "Credential Vault & KMS Key",
      category: "security",
      status: isProd ? "misconfigured" : "demo_mode",
      mode: isProd ? "unconfigured" : "demo",
      latencyMs,
      checkedAt,
      summary: isProd
        ? "TOKEN_ENCRYPTION_KEY is missing or using the insecure dev placeholder in production!"
        : "Using local development encryption key placeholder (AES-256-GCM self-test passed).",
      details: {
        configured: Boolean(rawKey),
        usingDefaultPlaceholder: true,
        selfTestPassed: true,
        cipher: "aes-256-gcm",
      },
      remediation: [
        "Generate a dedicated 32-byte hex secret (`openssl rand -hex 32`) and set TOKEN_ENCRYPTION_KEY via your KMS/secret manager before production.",
      ],
    };
  }

  if (rawKey.length < 32) {
    return {
      id: "encryption_key",
      name: "Credential Vault & KMS Key",
      category: "security",
      status: "degraded",
      mode: "live",
      latencyMs,
      checkedAt,
      summary: `TOKEN_ENCRYPTION_KEY is configured but shorter than recommended (${rawKey.length} chars; recommend >= 32).`,
      details: {
        configured: true,
        usingDefaultPlaceholder: false,
        keyLength: rawKey.length,
        selfTestPassed: true,
        cipher: "aes-256-gcm",
      },
      remediation: [
        "Rotate TOKEN_ENCRYPTION_KEY to a 32-byte (64 hex chars) high-entropy secret stored in KMS.",
      ],
    };
  }

  return {
    id: "encryption_key",
    name: "Credential Vault & KMS Key",
    category: "security",
    status: "connected",
    mode: "live",
    latencyMs,
    checkedAt,
    summary: "TOKEN_ENCRYPTION_KEY configured with strong entropy and AES-256-GCM self-test passed.",
    details: {
      configured: true,
      usingDefaultPlaceholder: false,
      keyLength: rawKey.length,
      selfTestPassed: true,
      cipher: "aes-256-gcm",
    },
    remediation: [],
  };
}

/**
 * 6. Remote MCP Server HTTPS & OAuth 2.1 Discovery Readiness
 * Checks FEATURE_REMOTE_MCP, NEXT_PUBLIC_APP_URL (HTTPS:443 requirement for Claude),
 * `/.well-known/oauth-authorization-server`, and `/api/mcp`.
 */
export async function checkRemoteMcpReadiness(
  opts: ConnectivityCheckOptions = {}
): Promise<ServiceCheckResult> {
  const checkedAt = new Date().toISOString();
  const started = Date.now();
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 4500;
  const probeNetwork = opts.probeNetwork ?? true;

  const remoteMcpEnabled =
    env.FEATURE_REMOTE_MCP !== undefined
      ? env.FEATURE_REMOTE_MCP.toLowerCase() === "true" ||
        env.FEATURE_REMOTE_MCP === "1"
      : getFeatureFlags().remoteMcp;

  if (!remoteMcpEnabled) {
    return {
      id: "remote_mcp",
      name: "Remote MCP & OAuth Metadata",
      category: "mcp",
      status: "degraded",
      mode: "unconfigured",
      latencyMs: Date.now() - started,
      checkedAt,
      summary: "Remote MCP Server is disabled via FEATURE_REMOTE_MCP=false.",
      details: {
        featureFlagEnabled: false,
        appUrlConfigured: Boolean(env.NEXT_PUBLIC_APP_URL?.trim()),
      },
      remediation: [
        "Set FEATURE_REMOTE_MCP=\"true\" in .env to enable /api/mcp for Claude.",
      ],
    };
  }

  const rawAppUrl = env.NEXT_PUBLIC_APP_URL?.trim() ?? "";
  const effectiveUrl = (rawAppUrl || "http://localhost:3005").replace(/\/+$/, "");

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(effectiveUrl);
  } catch {
    return {
      id: "remote_mcp",
      name: "Remote MCP & OAuth Metadata",
      category: "mcp",
      status: "misconfigured",
      mode: "unconfigured",
      latencyMs: Date.now() - started,
      checkedAt,
      summary: "NEXT_PUBLIC_APP_URL is not a valid URL.",
      details: {
        featureFlagEnabled: true,
        appUrlConfigured: Boolean(rawAppUrl),
      },
      remediation: [
        "Set NEXT_PUBLIC_APP_URL to a valid HTTPS URL (e.g., https://seo.yourdomain.com) for Claude Remote MCP.",
      ],
    };
  }

  const isLocalhost =
    parsedUrl.hostname === "localhost" ||
    parsedUrl.hostname === "127.0.0.1" ||
    parsedUrl.hostname === "::1";
  const isHttps = parsedUrl.protocol === "https:";

  // Public non-HTTPS URL breaks Claude Remote MCP HTTPS:443 requirement (PRD §10.3)
  if (!isLocalhost && !isHttps) {
    return {
      id: "remote_mcp",
      name: "Remote MCP & OAuth Metadata",
      category: "mcp",
      status: "misconfigured",
      mode: "live",
      latencyMs: Date.now() - started,
      checkedAt,
      summary: `NEXT_PUBLIC_APP_URL uses insecure HTTP (${parsedUrl.origin}); Claude Remote MCP requires HTTPS:443.`,
      details: {
        origin: parsedUrl.origin,
        isHttps: false,
        isLocalhost: false,
        mcpEndpoint: `${effectiveUrl}/api/mcp`,
        oauthMetadataUrl: `${effectiveUrl}/.well-known/oauth-authorization-server`,
      },
      remediation: [
        "Update NEXT_PUBLIC_APP_URL to https:// behind TLS port 443 so Claude's cloud connector can reach /api/mcp.",
      ],
    };
  }

  // Localhost dev mode -> demo_mode (optionally check if running locally without failing)
  if (isLocalhost) {
    let localReachable: boolean | null = null;
    let probeLatency = Date.now() - started;
    if (probeNetwork) {
      const oauthProbe = await fetchWithTimeout(
        fetchFn,
        `${effectiveUrl}/.well-known/oauth-authorization-server`,
        { method: "GET", headers: { Accept: "application/json" } },
        Math.min(timeoutMs, 1500)
      );
      probeLatency = oauthProbe.latencyMs;
      localReachable = Boolean(oauthProbe.res?.ok);
    }

    return {
      id: "remote_mcp",
      name: "Remote MCP & OAuth Metadata",
      category: "mcp",
      status: "demo_mode",
      mode: "local",
      latencyMs: probeLatency,
      checkedAt,
      summary: localReachable
        ? `Local MCP server reachable at ${parsedUrl.origin}/api/mcp (HTTP dev mode; deploy on HTTPS:443 for Claude Cloud).`
        : `Configured for local dev (${parsedUrl.origin}); deploy behind public HTTPS:443 for Claude Remote MCP.`,
      details: {
        origin: parsedUrl.origin,
        isHttps: false,
        isLocalhost: true,
        localEndpointReachable: localReachable,
        mcpEndpoint: `${effectiveUrl}/api/mcp`,
        oauthMetadataUrl: `${effectiveUrl}/.well-known/oauth-authorization-server`,
      },
      remediation: [
        "Set NEXT_PUBLIC_APP_URL to your public HTTPS:443 deployment URL before adding as a Claude Remote MCP Connector.",
      ],
    };
  }

  // Production HTTPS URL -> live probe both /.well-known/oauth-authorization-server and /api/mcp
  if (!probeNetwork) {
    return {
      id: "remote_mcp",
      name: "Remote MCP & OAuth Metadata",
      category: "mcp",
      status: "connected",
      mode: "live",
      latencyMs: Date.now() - started,
      checkedAt,
      summary: `Remote MCP HTTPS origin configured (${parsedUrl.origin}).`,
      details: {
        origin: parsedUrl.origin,
        isHttps: true,
        mcpEndpoint: `${effectiveUrl}/api/mcp`,
        oauthMetadataUrl: `${effectiveUrl}/.well-known/oauth-authorization-server`,
      },
      remediation: [],
    };
  }

  const cfAccessStatus = getCloudflareAccessConfigStatus(env);
  const cfHeaders = getCloudflareAccessHeaders(env);

  const [oauthProbe, mcpProbe] = await Promise.all([
    fetchWithTimeout(
      fetchFn,
      `${effectiveUrl}/.well-known/oauth-authorization-server`,
      {
        method: "GET",
        redirect: "manual",
        headers: { Accept: "application/json", ...cfHeaders },
      },
      timeoutMs
    ),
    fetchWithTimeout(
      fetchFn,
      `${effectiveUrl}/api/mcp`,
      {
        method: "GET",
        redirect: "manual",
        headers: { Accept: "application/json", ...cfHeaders },
      },
      timeoutMs
    ),
  ]);

  const latencyMs = Math.max(oauthProbe.latencyMs, mcpProbe.latencyMs);

  if (!oauthProbe.res && !mcpProbe.res) {
    return {
      id: "remote_mcp",
      name: "Remote MCP & OAuth Metadata",
      category: "mcp",
      status: "unreachable",
      mode: "live",
      latencyMs,
      checkedAt,
      summary:
        oauthProbe.timedOut || mcpProbe.timedOut
          ? `Remote MCP endpoints at ${parsedUrl.origin} timed out after ${timeoutMs}ms.`
          : `Remote MCP endpoints at ${parsedUrl.origin} are unreachable: ${oauthProbe.error ?? mcpProbe.error ?? "network error"}.`,
      details: {
        origin: parsedUrl.origin,
        isHttps: true,
        oauthStatus: null,
        mcpStatus: null,
        cfAccessServiceTokenConfigured: cfAccessStatus.configured,
        timedOut: oauthProbe.timedOut || mcpProbe.timedOut,
      },
      remediation: [
        "Verify DNS, TLS certificate, and public HTTPS:443 reachability for NEXT_PUBLIC_APP_URL.",
      ],
    };
  }

  // Inspect bodies once so we can both detect Cloudflare Access interstitials and parse JSON
  const oauthBody = oauthProbe.res ? await oauthProbe.res.text().catch(() => "") : "";
  const mcpBody = mcpProbe.res ? await mcpProbe.res.text().catch(() => "") : "";

  const oauthCfBlock = oauthProbe.res
    ? detectCloudflareAccessInterception(oauthProbe.res, oauthBody.slice(0, 2048))
    : { intercepted: false, reason: null, accessDomain: null, remediation: [] };
  const mcpCfBlock = mcpProbe.res
    ? detectCloudflareAccessInterception(mcpProbe.res, mcpBody.slice(0, 2048))
    : { intercepted: false, reason: null, accessDomain: null, remediation: [] };

  if (oauthCfBlock.intercepted || mcpCfBlock.intercepted) {
    const activeBlock = oauthCfBlock.intercepted ? oauthCfBlock : mcpCfBlock;
    return {
      id: "remote_mcp",
      name: "Remote MCP & OAuth Metadata",
      category: "mcp",
      status: "misconfigured",
      mode: "live",
      latencyMs,
      checkedAt,
      summary: `Blocked by Cloudflare Access interactive email login at ${parsedUrl.origin}: ${activeBlock.reason}`,
      details: {
        origin: parsedUrl.origin,
        isHttps: true,
        oauthStatus: oauthProbe.res?.status ?? null,
        mcpStatus: mcpProbe.res?.status ?? null,
        cloudflareAccessIntercepted: true,
        accessDomain: activeBlock.accessDomain,
        cfAccessServiceTokenConfigured: cfAccessStatus.configured,
      },
      remediation: activeBlock.remediation,
    };
  }

  const oauthOk = Boolean(oauthProbe.res?.ok);
  const mcpOk = Boolean(mcpProbe.res?.ok);
  let pkceSupported = false;
  let mcpServerEnabled = false;

  if (oauthOk) {
    try {
      const meta = JSON.parse(oauthBody) as {
        issuer?: string;
        code_challenge_methods_supported?: string[];
      };
      pkceSupported = Boolean(
        meta.issuer && meta.code_challenge_methods_supported?.includes("S256")
      );
    } catch {
      pkceSupported = false;
    }
  }

  if (mcpOk) {
    try {
      const info = JSON.parse(mcpBody) as { enabled?: boolean };
      mcpServerEnabled = Boolean(info.enabled);
    } catch {
      mcpServerEnabled = false;
    }
  }

  if (oauthOk && mcpOk && pkceSupported && mcpServerEnabled) {
    return {
      id: "remote_mcp",
      name: "Remote MCP & OAuth Metadata",
      category: "mcp",
      status: "connected",
      mode: "live",
      latencyMs,
      checkedAt,
      summary: `Remote MCP (/api/mcp) and OAuth 2.1 PKCE metadata verified over HTTPS (${latencyMs}ms).`,
      details: {
        origin: parsedUrl.origin,
        isHttps: true,
        oauthStatus: oauthProbe.res?.status ?? null,
        mcpStatus: mcpProbe.res?.status ?? null,
        pkceS256Supported: pkceSupported,
        mcpServerEnabled,
        cfAccessServiceTokenConfigured: cfAccessStatus.configured,
      },
      remediation: [],
    };
  }

  return {
    id: "remote_mcp",
    name: "Remote MCP & OAuth Metadata",
    category: "mcp",
    status: "degraded",
    mode: "live",
    latencyMs,
    checkedAt,
    summary: `Remote MCP partially reachable at ${parsedUrl.origin} (OAuth HTTP ${oauthProbe.res?.status ?? "ERR"}, MCP HTTP ${mcpProbe.res?.status ?? "ERR"}).`,
    details: {
      origin: parsedUrl.origin,
      isHttps: true,
      oauthStatus: oauthProbe.res?.status ?? null,
      mcpStatus: mcpProbe.res?.status ?? null,
      pkceS256Supported: pkceSupported,
      mcpServerEnabled,
      cfAccessServiceTokenConfigured: cfAccessStatus.configured,
    },
    remediation: [
      "Verify both /.well-known/oauth-authorization-server (with S256 PKCE) and /api/mcp return HTTP 200.",
    ],
  };
}

/**
 * Verifies Google Gemini API key presence, active model configuration, and endpoint reachability
 * without ever logging or returning `GEMINI_API_KEY`.
 */
export async function checkGeminiConnectivity(
  opts: ConnectivityCheckOptions = {}
): Promise<ServiceCheckResult> {
  const checkedAt = new Date().toISOString();
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 4500;
  const probeNetwork = opts.probeNetwork ?? true;

  const apiKey = (env.GEMINI_API_KEY ?? "").trim();
  const model = (env.GEMINI_MODEL ?? "gemini-4-hydrogen").trim() || "gemini-4-hydrogen";

  if (!apiKey) {
    return {
      id: "gemini",
      name: "Google Gemini AI",
      category: "cloud",
      status: "demo_mode",
      mode: "demo",
      latencyMs: 0,
      checkedAt,
      summary: `GEMINI_API_KEY is not configured; AI Assistant is using deterministic semantic fallback (configured default model: ${model}).`,
      details: {
        apiKeyConfigured: false,
        configuredModel: model,
        fallbackActive: true,
      },
      remediation: [
        "Set GEMINI_API_KEY in server environment variables (.env) to enable live Google Gemini reasoning.",
        "Optionally set GEMINI_MODEL (default: gemini-4-hydrogen, e.g. gemini-4-neon or gemini-4-carbon).",
      ],
    };
  }

  if (!probeNetwork) {
    return {
      id: "gemini",
      name: "Google Gemini AI",
      category: "cloud",
      status: "connected",
      mode: "live",
      latencyMs: 0,
      checkedAt,
      summary: `GEMINI_API_KEY configured for model ${model} (network probe skipped).`,
      details: {
        apiKeyConfigured: true,
        configuredModel: model,
        networkProbeSkipped: true,
      },
      remediation: [],
    };
  }

  const probe = await fetchWithTimeout(
    fetchFn,
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=5",
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        "x-goog-api-key": apiKey,
      },
    },
    timeoutMs
  );

  if (!probe.res) {
    return {
      id: "gemini",
      name: "Google Gemini AI",
      category: "cloud",
      status: "unreachable",
      mode: "live",
      latencyMs: probe.latencyMs,
      checkedAt,
      summary: probe.timedOut
        ? `Google Gemini API timed out after ${timeoutMs}ms.`
        : `Google Gemini API unreachable: ${probe.error ?? "network error"}.`,
      details: {
        apiKeyConfigured: true,
        configuredModel: model,
        timedOut: probe.timedOut,
      },
      remediation: [
        "Verify outbound HTTPS access to generativelanguage.googleapis.com.",
        "AI Assistant will gracefully fall back to deterministic semantic reasoning while offline.",
      ],
    };
  }

  if (probe.res.status === 401 || probe.res.status === 403) {
    return {
      id: "gemini",
      name: "Google Gemini AI",
      category: "cloud",
      status: "misconfigured",
      mode: "live",
      latencyMs: probe.latencyMs,
      checkedAt,
      summary: `Google Gemini API rejected GEMINI_API_KEY (HTTP ${probe.res.status}).`,
      details: {
        apiKeyConfigured: true,
        configuredModel: model,
        httpStatus: probe.res.status,
      },
      remediation: [
        "Verify GEMINI_API_KEY in Google AI Studio and confirm the Generative Language API is enabled.",
        "Rotate GEMINI_API_KEY in your server environment variables without exposing it to the client.",
      ],
    };
  }

  if (probe.res.status === 429) {
    return {
      id: "gemini",
      name: "Google Gemini AI",
      category: "cloud",
      status: "degraded",
      mode: "live",
      latencyMs: probe.latencyMs,
      checkedAt,
      summary: `Google Gemini API rate limit or quota reached (HTTP 429) for model ${model}.`,
      details: {
        apiKeyConfigured: true,
        configuredModel: model,
        httpStatus: 429,
      },
      remediation: [
        "Check Gemini API quota / billing limits or switch GEMINI_MODEL to a higher-throughput tier.",
      ],
    };
  }

  if (!probe.res.ok) {
    return {
      id: "gemini",
      name: "Google Gemini AI",
      category: "cloud",
      status: "degraded",
      mode: "live",
      latencyMs: probe.latencyMs,
      checkedAt,
      summary: `Google Gemini API returned HTTP ${probe.res.status} for model ${model}.`,
      details: {
        apiKeyConfigured: true,
        configuredModel: model,
        httpStatus: probe.res.status,
      },
      remediation: ["Inspect Google AI service status and retry connectivity check."],
    };
  }

  let modelsCount = 0;
  try {
    const json = (await probe.res.json()) as { models?: Array<{ name?: string }> };
    modelsCount = Array.isArray(json.models) ? json.models.length : 0;
  } catch {
    modelsCount = 0;
  }

  return {
    id: "gemini",
    name: "Google Gemini AI",
    category: "cloud",
    status: "connected",
    mode: "live",
    latencyMs: probe.latencyMs,
    checkedAt,
    summary: `Google Gemini API verified (${probe.latencyMs}ms) — active model: ${model}.`,
    details: {
      apiKeyConfigured: true,
      configuredModel: model,
      httpStatus: probe.res.status,
      modelsReturned: modelsCount,
    },
    remediation: [],
  };
}

export function summarizeOverallStatus(
  checks: ServiceCheckResult[]
): { overallStatus: ConnectivityStatus; counts: Record<ConnectivityStatus, number> } {
  const counts: Record<ConnectivityStatus, number> = {
    connected: 0,
    degraded: 0,
    misconfigured: 0,
    demo_mode: 0,
    unreachable: 0,
  };
  for (const c of checks) {
    counts[c.status] += 1;
  }

  let overallStatus: ConnectivityStatus = "connected";
  if (counts.unreachable > 0) overallStatus = "unreachable";
  else if (counts.misconfigured > 0) overallStatus = "misconfigured";
  else if (counts.degraded > 0) overallStatus = "degraded";
  else if (counts.demo_mode > 0 && counts.connected === 0) overallStatus = "demo_mode";
  else if (counts.demo_mode > 0) overallStatus = "demo_mode";

  return { overallStatus, counts };
}

/**
 * Runs all Bing & Cloud connectivity checks in parallel with graceful isolation:
 * one failing or timing-out check never crashes or blocks the remaining checks.
 */
export async function runSystemConnectivityChecks(
  opts: ConnectivityCheckOptions = {}
): Promise<ConnectivityReport> {
  const started = Date.now();
  const checkedAt = new Date().toISOString();
  const env = opts.env ?? process.env;

  // Run DB health check once up front (gracefully catches errors) so Bing/Google/SERP checks can reuse connection metadata
  const dbInfo = inspectDatabaseUrl(env.DATABASE_URL);
  let dbResult: DbHealthCheckResult | undefined;
  if (dbInfo.configured && dbInfo.engine !== "unknown") {
    try {
      dbResult = opts.dbHealthCheck
        ? await opts.dbHealthCheck()
        : await defaultDbHealthCheck(opts.orgId);
    } catch (err) {
      dbResult = {
        ok: false,
        error: redactSensitiveStrings(
          err instanceof Error ? err.message : "Database check threw"
        ),
      };
    }
  }

  const settled = await Promise.allSettled([
    checkBingConnectivity(opts, dbResult),
    checkDatabaseConnectivity(opts, dbResult),
    checkGoogleConnectivity(opts, dbResult),
    checkGeminiConnectivity(opts),
    checkSerpAndCloudProviders(opts, dbResult),
    checkEncryptionKeyHealth(opts),
    checkRemoteMcpReadiness(opts),
  ]);

  const fallbackMeta: Array<{
    id: ServiceCheckResult["id"];
    name: string;
    category: ServiceCheckResult["category"];
  }> = [
    { id: "bing", name: "Bing Webmaster Tools", category: "bing" },
    { id: "database", name: "Cloud & Operational Database", category: "database" },
    { id: "google_oauth", name: "Google APIs & OAuth (GSC / GA4 / GBP)", category: "cloud" },
    { id: "gemini", name: "Google Gemini AI", category: "cloud" },
    { id: "serp_provider", name: "SERP Provider, CrUX & Cloudflare", category: "cloud" },
    { id: "encryption_key", name: "Credential Vault & KMS Key", category: "security" },
    { id: "remote_mcp", name: "Remote MCP & OAuth Metadata", category: "mcp" },
  ];

  const checks: ServiceCheckResult[] = settled.map((res, idx) => {
    if (res.status === "fulfilled") return res.value;
    const meta = fallbackMeta[idx];
    return {
      id: meta.id,
      name: meta.name,
      category: meta.category,
      status: "unreachable",
      mode: "unconfigured",
      latencyMs: Date.now() - started,
      checkedAt,
      summary: `Connectivity check failed unexpectedly: ${redactSensitiveStrings(
        res.reason instanceof Error ? res.reason.message : String(res.reason)
      )}`,
      details: {},
      remediation: ["Inspect application logs and retry the connectivity check."],
    };
  });

  const { overallStatus, counts } = summarizeOverallStatus(checks);

  return {
    scope: "system",
    overallStatus,
    checkedAt,
    totalLatencyMs: Date.now() - started,
    counts,
    checks,
  };
}
