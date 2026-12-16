import { NextResponse } from "next/server";

/**
 * OAuth 2.1 Authorization Server Metadata (RFC 8414)
 * Required for Claude Remote MCP Connectors discovery over HTTPS:443.
 */
export async function GET() {
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3005"
  ).replace(/\/+$/, "");
  return NextResponse.json({
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/mcp-hub`,
    token_endpoint: `${baseUrl}/api/mcp/sessions`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: ["mcp:read", "mcp:propose"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
    service_documentation: `${baseUrl}/mcp-hub`,
  });
}
