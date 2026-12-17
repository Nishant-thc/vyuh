import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/rbac";
import {
  exchangeOAuthCodeForTokens,
  rotateOAuthRefreshToken,
} from "@/lib/mcp/oauth21";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/**
 * OAuth 2.1 Token Endpoint (/api/oauth/token)
 * Supports `grant_type=authorization_code` (PKCE S256) and `grant_type=refresh_token` (silent rotation).
 */
export async function POST(request: Request) {
  let params: Record<string, string> = {};
  const contentType = request.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const form = await request.formData();
      form.forEach((v, k) => {
        params[k] = String(v);
      });
    } else {
      params = (await request.json()) as Record<string, string>;
    }
  } catch {
    return NextResponse.json(
      { error: "invalid_request", error_description: "Malformed token request body." },
      { status: 400, headers: CORS }
    );
  }

  const grantType = params.grant_type;
  try {
    if (grantType === "authorization_code") {
      const tokens = await exchangeOAuthCodeForTokens({
        code: params.code ?? "",
        codeVerifier: params.code_verifier ?? "",
        redirectUri: params.redirect_uri ?? "",
        clientId: params.client_id,
        resource: params.resource,
      });
      return NextResponse.json(tokens, {
        headers: { ...CORS, "Cache-Control": "no-store", Pragma: "no-cache" },
      });
    }

    if (grantType === "refresh_token") {
      const tokens = await rotateOAuthRefreshToken({
        refreshToken: params.refresh_token ?? "",
        resource: params.resource,
      });
      return NextResponse.json(tokens, {
        headers: { ...CORS, "Cache-Control": "no-store", Pragma: "no-cache" },
      });
    }

    return NextResponse.json(
      {
        error: "unsupported_grant_type",
        error_description: "Supported grant types: authorization_code, refresh_token.",
      },
      { status: 400, headers: CORS }
    );
  } catch (err) {
    const status = err instanceof AuthorizationError ? err.statusCode : 400;
    const message = err instanceof Error ? err.message : "Token exchange failed";
    return NextResponse.json(
      { error: status === 401 ? "invalid_grant" : "invalid_request", error_description: message },
      { status, headers: CORS }
    );
  }
}
