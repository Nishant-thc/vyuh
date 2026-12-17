import { NextResponse } from "next/server";
import { revokeOAuthToken } from "@/lib/mcp/oauth21";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/**
 * RFC 7009 Token Revocation Endpoint (/api/oauth/revoke)
 */
export async function POST(request: Request) {
  let token = "";
  const contentType = request.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const form = await request.formData();
      token = String(form.get("token") ?? "");
    } else {
      const body = (await request.json()) as { token?: string };
      token = String(body.token ?? "");
    }
  } catch {
    // Per RFC 7009, respond 200 even if token is unknown
  }

  if (token) {
    await revokeOAuthToken(token);
  }
  return NextResponse.json({ revoked: true }, { status: 200, headers: CORS });
}
