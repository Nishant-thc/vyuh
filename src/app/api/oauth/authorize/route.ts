import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/auth/session";
import { buildAuthContextForUserId, AuthorizationError } from "@/lib/auth/rbac";
import {
  isAllowedRedirectUri,
  issueOAuthAuthorizationCode,
  resolvePublicOrigin,
} from "@/lib/mcp/oauth21";

/**
 * OAuth 2.1 Authorization Endpoint (/api/oauth/authorize)
 *
 * Single-Authorization Principle:
 * - If the member is already signed in to Vyuh, immediately issues a PKCE code
 *   and redirects back to Claude with ZERO extra consent screen.
 * - If signed out, redirects to `/login?next=<this URL>` so the member sees
 *   only their normal Vyuh sign-in once, then completes immediately.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const clientId = url.searchParams.get("client_id")?.trim() ?? "";
  const redirectUri = url.searchParams.get("redirect_uri")?.trim() ?? "";
  const responseType = url.searchParams.get("response_type")?.trim() ?? "";
  const codeChallenge = url.searchParams.get("code_challenge")?.trim() ?? "";
  const codeChallengeMethod = url.searchParams.get("code_challenge_method")?.trim() ?? "S256";
  const state = url.searchParams.get("state")?.trim() ?? "";
  const resource = url.searchParams.get("resource")?.trim() ?? undefined;
  const scope = url.searchParams.get("scope")?.trim() || "mcp:read mcp:propose";

  if (responseType !== "code") {
    return NextResponse.json(
      { error: "unsupported_response_type", error_description: "Only response_type=code is supported." },
      { status: 400 }
    );
  }
  if (!redirectUri || !isAllowedRedirectUri(redirectUri)) {
    return NextResponse.json(
      { error: "invalid_request", error_description: "Invalid or disallowed redirect_uri." },
      { status: 400 }
    );
  }
  if (!codeChallenge || codeChallengeMethod !== "S256") {
    return NextResponse.json(
      { error: "invalid_request", error_description: "PKCE S256 code_challenge is required." },
      { status: 400 }
    );
  }

  const baseUrl = resolvePublicOrigin(request);
  const sessionUserId = await getSessionUserId();
  const user = sessionUserId ? await buildAuthContextForUserId(sessionUserId) : null;

  if (!user || user.status !== "ACTIVE") {
    const returnPath = `${url.pathname}${url.search}`;
    return NextResponse.redirect(
      `${baseUrl}/login?next=${encodeURIComponent(returnPath)}`
    );
  }

  if (!user.permissions.has("use_ai_mcp")) {
    const errRedirect = new URL(redirectUri);
    errRedirect.searchParams.set("error", "access_denied");
    errRedirect.searchParams.set(
      "error_description",
      "Your Vyuh role does not have MCP access enabled."
    );
    if (state) errRedirect.searchParams.set("state", state);
    return NextResponse.redirect(errRedirect.toString());
  }

  try {
    const code = await issueOAuthAuthorizationCode({
      userId: user.id,
      orgId: user.orgId,
      clientId: clientId || "claude-mcp",
      redirectUri,
      codeChallenge,
      codeChallengeMethod,
      resource,
      scope,
    });

    const callback = new URL(redirectUri);
    callback.searchParams.set("code", code);
    if (state) callback.searchParams.set("state", state);
    return NextResponse.redirect(callback.toString());
  } catch (err) {
    const status = err instanceof AuthorizationError ? err.statusCode : 400;
    const message = err instanceof Error ? err.message : "Authorization failed";
    return NextResponse.json(
      { error: "invalid_request", error_description: message },
      { status }
    );
  }
}
