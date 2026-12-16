/**
 * Cloudflare Zero Trust Access Helper
 *
 * Solves Cloudflare Access interactive email-OTP interception for:
 * - Server-to-server / automated requests (attaches CF-Access-Client-Id & CF-Access-Client-Secret)
 * - Interception detection (detects redirects to *.cloudflareaccess.com or Access HTML interstitials)
 * - Client-facing link URL resolution (supports optional dedicated CLIENT_PORTAL_BASE_URL)
 *
 * Security invariant: NEVER logs or returns raw CF_ACCESS_CLIENT_SECRET values.
 */

export interface CloudflareAccessConfigStatus {
  configured: boolean;
  partial: boolean;
  hasClientId: boolean;
  hasClientSecret: boolean;
}

export interface CloudflareInterceptionResult {
  intercepted: boolean;
  reason: string | null;
  accessDomain: string | null;
  remediation: string[];
}

export class CloudflareAccessBlockedError extends Error {
  readonly accessDomain: string | null;
  readonly remediation: string[];

  constructor(message: string, accessDomain: string | null, remediation: string[]) {
    super(message);
    this.name = "CloudflareAccessBlockedError";
    this.accessDomain = accessDomain;
    this.remediation = remediation;
  }
}

export function getCloudflareAccessConfigStatus(
  env: Record<string, string | undefined> = process.env
): CloudflareAccessConfigStatus {
  const hasClientId = Boolean(env.CF_ACCESS_CLIENT_ID?.trim());
  const hasClientSecret = Boolean(env.CF_ACCESS_CLIENT_SECRET?.trim());
  return {
    configured: hasClientId && hasClientSecret,
    partial: hasClientId !== hasClientSecret,
    hasClientId,
    hasClientSecret,
  };
}

/**
 * Returns Cloudflare Access Service Token headers when BOTH CF_ACCESS_CLIENT_ID
 * and CF_ACCESS_CLIENT_SECRET are configured. Returns an empty object otherwise.
 */
export function getCloudflareAccessHeaders(
  env: Record<string, string | undefined> = process.env
): Record<string, string> {
  const clientId = env.CF_ACCESS_CLIENT_ID?.trim();
  const clientSecret = env.CF_ACCESS_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return {};
  return {
    "CF-Access-Client-Id": clientId,
    "CF-Access-Client-Secret": clientSecret,
  };
}

/**
 * Resolves the public base URL used inside client-facing emails (/client-connect/[token]
 * and /share/[token]). Prefers CLIENT_PORTAL_BASE_URL when set so external client links
 * can live outside an internal Cloudflare Access policy, falling back to NEXT_PUBLIC_APP_URL.
 */
export function resolveClientFacingBaseUrl(
  env: Record<string, string | undefined> = process.env
): { baseUrl: string; usesDedicatedClientPortalUrl: boolean } {
  const dedicated = env.CLIENT_PORTAL_BASE_URL?.trim();
  if (dedicated) {
    return {
      baseUrl: dedicated.replace(/\/+$/, ""),
      usesDedicatedClientPortalUrl: true,
    };
  }
  const appUrl = env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3005";
  return {
    baseUrl: appUrl.replace(/\/+$/, ""),
    usesDedicatedClientPortalUrl: false,
  };
}

function extractHostname(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return null;
  }
}

/**
 * Detects whether an HTTP response was intercepted by Cloudflare Access
 * (interactive email verification / OTP login redirect or HTML interstitial)
 * instead of reaching the intended API/endpoint.
 */
export function detectCloudflareAccessInterception(
  response: Pick<Response, "status" | "headers" | "url">,
  bodyPreview = ""
): CloudflareInterceptionResult {
  const location = response.headers.get("location") ?? "";
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  const cfAccessDomain = response.headers.get("cf-access-domain");
  const cfMitigated = (response.headers.get("cf-mitigated") ?? "").toLowerCase();
  const responseUrl = response.url ?? "";

  const defaultRemediation = [
    "In Cloudflare Zero Trust → Access → Applications, add a Service Auth policy using a Service Token and set CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET in .env.",
    "Add Bypass policies for public token-gated/OAuth routes (/client-connect/*, /share/*, /api/mcp, /.well-known/oauth-authorization-server) — see docs/CLOUDFLARE_ACCESS_GUIDE.md.",
  ];

  // 1. Direct 302/303 redirect to *.cloudflareaccess.com or /cdn-cgi/access/login
  if (
    response.status >= 300 &&
    response.status < 400 &&
    (/cloudflareaccess\.com/i.test(location) || /\/cdn-cgi\/access\/login/i.test(location))
  ) {
    const domain = extractHostname(location) ?? cfAccessDomain;
    return {
      intercepted: true,
      reason: `Request was redirected (HTTP ${response.status}) to Cloudflare Access login${domain ? ` (${domain})` : ""} prompting for interactive email verification.`,
      accessDomain: domain,
      remediation: defaultRemediation,
    };
  }

  // 2. Followed redirect landed on *.cloudflareaccess.com or /cdn-cgi/access/login
  if (
    /cloudflareaccess\.com/i.test(responseUrl) ||
    /\/cdn-cgi\/access\/login/i.test(responseUrl)
  ) {
    const domain = extractHostname(responseUrl) ?? cfAccessDomain;
    return {
      intercepted: true,
      reason: `Request landed on Cloudflare Access login interstitial${domain ? ` (${domain})` : ""} instead of the API endpoint.`,
      accessDomain: domain,
      remediation: defaultRemediation,
    };
  }

  // 3. Cloudflare Access header or HTML login page returned instead of API JSON
  const isHtml = contentType.includes("text/html");
  const htmlHasAccessMarkers =
    isHtml &&
    (/cloudflareaccess\.com/i.test(bodyPreview) ||
      /cdn-cgi\/access\/login/i.test(bodyPreview) ||
      /Sign in[\s\S]{0,20}Cloudflare Access/i.test(bodyPreview) ||
      /cf-access/i.test(bodyPreview));

  if (cfAccessDomain || htmlHasAccessMarkers || cfMitigated === "challenge") {
    const domain =
      cfAccessDomain ??
      (/https?:\/\/([a-z0-9.-]+\.cloudflareaccess\.com)/i.exec(bodyPreview)?.[1] ??
        null);
    return {
      intercepted: true,
      reason:
        cfMitigated === "challenge"
          ? "Request was intercepted by a Cloudflare bot/Access challenge instead of reaching the API."
          : `Cloudflare Access returned an interactive email-verification HTML page${domain ? ` (${domain})` : ""} instead of a JSON API response.`,
      accessDomain: domain,
      remediation: defaultRemediation,
    };
  }

  return {
    intercepted: false,
    reason: null,
    accessDomain: null,
    remediation: [],
  };
}

/**
 * Wrapper around `fetch` for server-to-server requests that may traverse a
 * Cloudflare Access-protected hostname. Automatically injects
 * `CF-Access-Client-Id` and `CF-Access-Client-Secret` when configured and
 * detects Cloudflare Access login redirects/interstitials.
 */
export async function fetchWithCloudflareAccess(
  url: string,
  init: RequestInit = {},
  options: {
    fetchFn?: typeof fetch;
    env?: Record<string, string | undefined>;
    attachServiceToken?: boolean;
    throwOnInterception?: boolean;
  } = {}
): Promise<{
  response: Response;
  interception: CloudflareInterceptionResult;
  bodyText: string;
}> {
  const fetchFn = options.fetchFn ?? fetch;
  const env = options.env ?? process.env;
  const attach = options.attachServiceToken ?? true;

  const mergedHeaders = new Headers(init.headers);
  if (attach) {
    const cfHeaders = getCloudflareAccessHeaders(env);
    for (const [k, v] of Object.entries(cfHeaders)) {
      if (!mergedHeaders.has(k)) {
        mergedHeaders.set(k, v);
      }
    }
  }

  const response = await fetchFn(url, {
    ...init,
    headers: mergedHeaders,
  });

  // Clone or safely inspect body preview for HTML interstitials (without breaking JSON callers)
  let bodyText = "";
  try {
    bodyText = await response.clone().text();
  } catch {
    bodyText = "";
  }

  const interception = detectCloudflareAccessInterception(
    response,
    bodyText.slice(0, 2048)
  );

  if (interception.intercepted && options.throwOnInterception) {
    throw new CloudflareAccessBlockedError(
      interception.reason ?? "Request blocked by Cloudflare Access.",
      interception.accessDomain,
      interception.remediation
    );
  }

  return { response, interception, bodyText };
}
