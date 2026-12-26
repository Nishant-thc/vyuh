import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  buildGoogleAdsAuthUrl,
  buildGoogleAuthUrl,
  isGoogleOAuthConfigured,
} from "@/lib/connectors/google";

/**
 * Unified Google OAuth starter:
 * - `?mode=signup` -> 1-Click Sign-Up/Sign-In + GSC & GA4 access in one step!
 * - `?product=ads` -> Google Ads access only, for Keyword Planner search volumes
 * - default        -> Connect additional Google account to current workspace
 */
export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  const baseUrl = reqUrl.origin;
  const redirectUri = `${baseUrl}/api/auth/google/callback`;
  const { searchParams } = reqUrl;
  const isAds = searchParams.get("product") === "ads";
  const mode = isAds ? "ads" : searchParams.get("mode") === "signup" ? "signup" : "connect";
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
    secure: process.env.NODE_ENV === "production",
    maxAge: 600,
    path: "/",
  });

  if (isAds) return NextResponse.redirect(buildGoogleAdsAuthUrl(state, redirectUri));

  const loginHint = searchParams.get("login_hint") ?? undefined;
  return NextResponse.redirect(buildGoogleAuthUrl(state, redirectUri, loginHint));
}
