import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { buildBingAuthUrl, isBingOAuthConfigured } from "@/lib/connectors/bing";

export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  const baseUrl = reqUrl.origin;
  const redirectUri = `${baseUrl}/api/auth/bing/callback`;
  const chainNext = reqUrl.searchParams.get("chain") === "cloudflare" ? "cf" : "none";
  const gscCount = reqUrl.searchParams.get("gsc") ?? "";
  const ga4Count = reqUrl.searchParams.get("ga4") ?? "";

  if (!isBingOAuthConfigured()) {
    return NextResponse.redirect(
      `${baseUrl}/connect?${chainNext === "cf" ? "next=cloudflare&" : ""}error=${encodeURIComponent(
        "Bing OAuth app credentials (BING_CLIENT_ID / BING_CLIENT_SECRET) are not configured yet. You can connect Bing instantly below using your Bing Webmaster API Key."
      )}`
    );
  }

  // Use pure alphanumeric/underscore state (no colons) so Bing's OAuth parser never rejects it
  const nonce = crypto.randomBytes(16).toString("hex");
  const state = `${chainNext}_${gscCount || "0"}_${ga4Count || "0"}_${nonce}`;
  const cookieStore = await cookies();
  cookieStore.set("o_plus_bing_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 600,
    path: "/",
  });

  return NextResponse.redirect(buildBingAuthUrl(state, redirectUri));
}
