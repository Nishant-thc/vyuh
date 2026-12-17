import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/rbac";
import { getFeatureFlags } from "@/lib/feature-flags";
import { authenticateAgencyMcpKey } from "@/lib/mcp/agency-connector";
import {
  handleMcpJsonRpc,
  mcpCorsPreflight,
  rpcError,
  type JsonRpcRequest,
} from "@/lib/mcp/handler";
import { MCP_PROMPTS, MCP_TOOLS } from "@/lib/mcp/registry";

/**
 * Unique Per-Agency Remote MCP Connector Endpoint
 * URL: /api/mcp/<agency-connector-key>
 *
 * No per-user OAuth login or Bearer header required in Claude:
 * - Each agency receives its own cryptographically unique connector URL.
 * - All requests and authorization route through VYUH for that agency's workspace.
 * - Strict multi-tenant isolation ensures an agency connector only accesses its own clients.
 */

export async function OPTIONS() {
  return mcpCorsPreflight();
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ connectorKey: string }> }
) {
  const flags = getFeatureFlags();
  if (!flags.remoteMcp) {
    return NextResponse.json(
      { error: "VYUH Remote MCP Server is disabled via feature flag." },
      { status: 503 }
    );
  }

  const { connectorKey } = await context.params;
  try {
    const authCtx = await authenticateAgencyMcpKey(connectorKey);
    return NextResponse.json({
      server: "VYUH Agency Remote MCP Connector",
      protocol: "MCP Streamable HTTP (JSON-RPC 2.0)",
      status: "active",
      agency: authCtx.orgName,
      connectedClients: authCtx.user.authorizedClientIds.length,
      authentication: "Unique Agency Connector URL (Platform-Managed Authorization)",
      toolCount: MCP_TOOLS.length,
      promptCount: MCP_PROMPTS.length,
    });
  } catch (err) {
    const status = err instanceof AuthorizationError ? err.statusCode : 401;
    const message = err instanceof Error ? err.message : "Invalid agency connector";
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ connectorKey: string }> }
) {
  const flags = getFeatureFlags();
  if (!flags.remoteMcp) {
    return NextResponse.json(
      { error: "VYUH Remote MCP Server is disabled via feature flag." },
      { status: 503 }
    );
  }

  let body: JsonRpcRequest;
  try {
    body = (await request.json()) as JsonRpcRequest;
  } catch {
    return rpcError(null, -32700, "Invalid JSON-RPC payload", 400);
  }

  const { connectorKey } = await context.params;
  let authCtx;
  try {
    authCtx = await authenticateAgencyMcpKey(connectorKey);
  } catch (err) {
    const status = err instanceof AuthorizationError ? err.statusCode : 401;
    const message = err instanceof Error ? err.message : "Unauthorized";
    return rpcError(body.id, -32001, message, status);
  }

  return handleMcpJsonRpc(body, authCtx);
}
