import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { buildBingAuthUrl, isBingOAuthConfigured } from "@/lib/connectors/bing";

export async function GET(request: Request) {
  const baseUrl = new URL(request.url).origin;
  const redirectUri = `${baseUrl}/api/auth/bing/callback`;
  if (!isBingOAuthConfigured()) {
    return NextResponse.redirect(
      `${baseUrl}/connect?error=${encodeURIComponent(
        "Bing OAuth app credentials (BING_CLIENT_ID / BING_CLIENT_SECRET) are not configured yet. You can connect Bing instantly below using your Bing Webmaster API Key."
      )}`
    );
  }

  const state = crypto.randomBytes(16).toString("hex");
  const cookieStore = await cookies();
  cookieStore.set("o_plus_bing_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });

  return NextResponse.redirect(buildBingAuthUrl(state, redirectUri));
}
