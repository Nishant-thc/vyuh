import { NextResponse } from "next/server";
import { resolvePublicOrigin } from "@/lib/mcp/oauth21";

/**
 * OAuth 2.1 Protected Resource Metadata (RFC 9728)
 * Tells Claude & MCP clients that Vyuh itself is the authorization server for /mcp.
 */
export async function GET(request: Request) {
  const baseUrl = resolvePublicOrigin(request);
  return NextResponse.json(
    {
      resource: `${baseUrl}/mcp`,
      authorization_servers: [baseUrl],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp:read", "mcp:propose", "mcp:write"],
      resource_documentation: `${baseUrl}/mcp-hub`,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=300",
      },
    }
  );
}
