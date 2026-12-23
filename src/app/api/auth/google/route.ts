import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  buildGoogleAuthUrl,
  isGoogleOAuthConfigured,
} from "@/lib/connectors/google";

/**
 * Unified Google OAuth starter:
 * - `?mode=signup` -> 1-Click Sign-Up/Sign-In + GSC & GA4 access in one step!
 * - default        -> Connect additional Google account to current workspace
 */
export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  const baseUrl = reqUrl.origin;
  const redirectUri = `${baseUrl}/api/auth/google/callback`;
  const { searchParams } = reqUrl;
  const mode = searchParams.get("mode") === "signup" ? "signup" : "connect";
  const shouldChain = mode === "signup" || searchParams.get("chain") === "all";

  if (!isGoogleOAuthConfigured()) {
    const dest = mode === "signup" ? "/signup" : "/connect";
    return NextResponse.redirect(
      `${baseUrl}${dest}?error=${encodeURIComponent(
        "Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env and restart the server."
      )}`
    );
  }

  const nonce = crypto.randomBytes(16).toString("hex");
  const state = `${mode}:${shouldChain ? "chain" : "single"}:${nonce}`;
  const cookieStore = await cookies();
  cookieStore.set("o_plus_google_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });

  const loginHint = searchParams.get("login_hint") ?? undefined;
  return NextResponse.redirect(buildGoogleAuthUrl(state, redirectUri, loginHint));
}
