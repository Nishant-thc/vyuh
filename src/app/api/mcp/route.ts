import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/rbac";
import { getFeatureFlags } from "@/lib/feature-flags";
import { authenticateMcpBearerToken } from "@/lib/mcp/auth";
import { authenticateAgencyMcpKey } from "@/lib/mcp/agency-connector";
import {
  handleMcpJsonRpc,
  mcpCorsPreflight,
  rpcError,
  type JsonRpcRequest,
} from "@/lib/mcp/handler";
import { MCP_PROMPTS, MCP_TOOLS } from "@/lib/mcp/registry";

/**
 * VYUH Remote MCP Server Endpoint (Streamable HTTP / JSON-RPC 2.0 over HTTPS:443)
 *
 * Supports:
 * 1. Unique Per-Agency Connector URLs: `/api/mcp/<agency-connector-key>` (zero OAuth friction)
 * 2. Agency key via `?key=vyuh_...` or `Authorization: Bearer vyuh_...`
 * 3. Legacy per-user Bearer tokens (`Authorization: Bearer oplus_mcp_...`) for backward compatibility
 */

export async function OPTIONS() {
  return mcpCorsPreflight();
}

export async function GET() {
  const flags = getFeatureFlags();
  return NextResponse.json({
    server: "VYUH Remote MCP Server",
    protocol: "MCP Streamable HTTP (JSON-RPC 2.0)",
    enabled: flags.remoteMcp,
    authentication: "Unique Agency Connector URL (/api/mcp/<agency-key>) or Bearer Token",
    toolCount: MCP_TOOLS.length,
    promptCount: MCP_PROMPTS.length,
  });
}

export async function POST(request: Request) {
  const flags = getFeatureFlags();
  if (!flags.remoteMcp) {
    return NextResponse.json(
      { error: "VYUH Remote MCP Server is disabled via feature flag." },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const urlKey = new URL(request.url).searchParams.get("key")?.trim() ?? "";

  let body: JsonRpcRequest;
  try {
    body = (await request.json()) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Invalid JSON-RPC payload", 400);
  }

  let authCtx;
  try {
    const candidateAgencyKey = urlKey || (bearerToken.startsWith("vyuh_") ? bearerToken : "");
    if (candidateAgencyKey) {
      authCtx = await authenticateAgencyMcpKey(candidateAgencyKey);
    } else {
      authCtx = await authenticateMcpBearerToken(bearerToken);
    }
  } catch (err) {
    const status = err instanceof AuthorizationError ? err.statusCode : 401;
    const message = err instanceof Error ? err.message : "Unauthorized";
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: body.id ?? null,
        error: { code: -32001, message },
      },
      { status }
    );
  }

  return handleMcpJsonRpc(body, authCtx);
}
