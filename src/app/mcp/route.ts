import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/rbac";
import { getFeatureFlags } from "@/lib/feature-flags";
import { authenticateMcpBearerToken } from "@/lib/mcp/auth";
import { resolvePublicOrigin, revokeOAuthToken } from "@/lib/mcp/oauth21";
import {
  handleMcpJsonRpc,
  MCP_CORS_HEADERS,
  mcpCorsPreflight,
  rpcError,
  type JsonRpcRequest,
} from "@/lib/mcp/handler";
import { MCP_PROMPTS, MCP_TOOLS } from "@/lib/mcp/registry";

/**
 * Vyuh Production Remote MCP Server Endpoint (/mcp)
 * Transport: MCP Streamable HTTP (JSON-RPC 2.0 over HTTPS:443)
 *
 * Security & Single-Authorization invariants:
 * - Authenticates via OAuth 2.1 Bearer Token (auto-discovered via RFC 9728 / RFC 8414)
 *   or Personal Access Token (Bearer header).
 * - Zero URL-embedded secret keys or unauthenticated shortcuts.
 * - Never triggers upstream Google/Bing/Cloudflare consent from MCP.
 * - Enforces agency & member isolation server-side on every tool call.
 */

export async function OPTIONS() {
  return mcpCorsPreflight();
}

export async function GET(request: Request) {
  const flags = getFeatureFlags();
  const baseUrl = resolvePublicOrigin(request);
  return NextResponse.json(
    {
      server: "Vyuh Remote MCP Server",
      protocol: "MCP Streamable HTTP (JSON-RPC 2.0)",
      enabled: flags.remoteMcp,
      authentication: "OAuth 2.1 Bearer Token (PKCE S256 + RFC 7591 + RFC 9728)",
      toolCount: MCP_TOOLS.length,
      promptCount: MCP_PROMPTS.length,
      protectedResourceMetadata: `${baseUrl}/.well-known/oauth-protected-resource`,
      authorizationServerMetadata: `${baseUrl}/.well-known/oauth-authorization-server`,
    },
    { headers: MCP_CORS_HEADERS }
  );
}

export async function DELETE(request: Request) {
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (token) {
    await revokeOAuthToken(token);
  }
  return new NextResponse(null, { status: 204, headers: MCP_CORS_HEADERS });
}

export async function POST(request: Request) {
  const flags = getFeatureFlags();
  if (!flags.remoteMcp) {
    return NextResponse.json(
      { error: "Vyuh Remote MCP Server is disabled via feature flag." },
      { status: 503, headers: MCP_CORS_HEADERS }
    );
  }

  const baseUrl = resolvePublicOrigin(request);
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  let body: JsonRpcRequest;
  try {
    body = (await request.json()) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Invalid JSON-RPC payload", 400);
  }

  let authCtx;
  try {
    authCtx = await authenticateMcpBearerToken(token);
  } catch (err) {
    const status = err instanceof AuthorizationError ? err.statusCode : 401;
    const message = err instanceof Error ? err.message : "Unauthorized";
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: body.id ?? null,
        error: { code: -32001, message },
      },
      {
        status,
        headers: {
          ...MCP_CORS_HEADERS,
          "WWW-Authenticate": `Bearer realm="Vyuh Remote MCP", resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`,
        },
      }
    );
  }

  return handleMcpJsonRpc(body, authCtx, request.headers.get("mcp-session-id"));
}
