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
import { MCP_COMPACT_TOOLS, MCP_PROMPTS } from "@/lib/mcp/registry";

/**
 * Backward-Compatible Unique Per-Agency Remote MCP Connector Endpoint
 * URL: /api/mcp/<agency-connector-key>
 *
 * Preserves existing agency connector URLs (such as Vagir's existing Claude connector)
 * while routing through the unified VYUH MCP registry with full official API parity
 * (GSC live query / URL inspection / sitemaps, GA4 live report, Cloudflare analytics,
 * Bing SubmitUrl, Annotations, Insights, and Radar) and multi-account failover.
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
      toolCount: MCP_COMPACT_TOOLS.length,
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
