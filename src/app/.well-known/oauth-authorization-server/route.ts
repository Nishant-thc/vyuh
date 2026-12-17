import { NextResponse } from "next/server";
import { resolvePublicOrigin } from "@/lib/mcp/oauth21";

/**
 * OAuth 2.1 Authorization Server Metadata (RFC 8414)
 * Enables automatic 1-step Claude Remote MCP Connector discovery.
 */
export async function GET(request: Request) {
  const baseUrl = resolvePublicOrigin(request);
  return NextResponse.json(
    {
      issuer: baseUrl,
      authorization_endpoint: `${baseUrl}/api/oauth/authorize`,
      token_endpoint: `${baseUrl}/api/oauth/token`,
      registration_endpoint: `${baseUrl}/api/oauth/register`,
      revocation_endpoint: `${baseUrl}/api/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: ["mcp:read", "mcp:propose", "mcp:write"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
      service_documentation: `${baseUrl}/mcp-hub`,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=300",
      },
    }
  );
}
