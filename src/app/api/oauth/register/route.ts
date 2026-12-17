import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/rbac";
import { registerOAuthClient } from "@/lib/mcp/oauth21";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

/**
 * RFC 7591 Dynamic Client Registration Endpoint (/api/oauth/register)
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      client_name?: string;
      redirect_uris?: string[];
      grant_types?: string[];
      response_types?: string[];
      token_endpoint_auth_method?: string;
    };

    const registered = await registerOAuthClient({
      clientName: body.client_name,
      redirectUris: body.redirect_uris ?? [],
      grantTypes: body.grant_types,
      responseTypes: body.response_types,
      tokenEndpointAuthMethod: body.token_endpoint_auth_method,
    });

    return NextResponse.json(registered, { status: 201, headers: CORS });
  } catch (err) {
    const status = err instanceof AuthorizationError ? err.statusCode : 400;
    const message = err instanceof Error ? err.message : "Client registration failed";
    return NextResponse.json(
      { error: "invalid_client_metadata", error_description: message },
      { status, headers: CORS }
    );
  }
}
