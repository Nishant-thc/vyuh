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
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3005";
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") === "signup" ? "signup" : "connect";

  if (!isGoogleOAuthConfigured()) {
    const dest = mode === "signup" ? "/signup" : "/connect";
    return NextResponse.redirect(
      `${baseUrl}${dest}?error=${encodeURIComponent(
        "Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env and restart the server."
      )}`
    );
  }

  const nonce = crypto.randomBytes(16).toString("hex");
  const state = `${mode}:${nonce}`;
  const cookieStore = await cookies();
  cookieStore.set("o_plus_google_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });

  return NextResponse.redirect(buildGoogleAuthUrl(state));
}
