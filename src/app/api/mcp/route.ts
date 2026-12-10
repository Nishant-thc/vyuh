import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/rbac";
import { getFeatureFlags } from "@/lib/feature-flags";
import { authenticateMcpBearerToken } from "@/lib/mcp/auth";
import {
  executeMcpTool,
  MCP_PROMPTS,
  MCP_TOOLS,
  renderMcpPrompt,
} from "@/lib/mcp/registry";

/**
 * O+ Remote MCP Server Endpoint (Streamable HTTP / JSON-RPC 2.0 over HTTPS:443)
 *
 * Security invariants (PRD §10.3 & §11):
 * - Authenticates individual O+ user OAuth Bearer token (no shared agency credential)
 * - Enforces user-level client/site permissions server-side on every tool call
 * - Revoking user O+ access immediately rejects all MCP calls
 * - Logs every tool invocation in AuditLog
 */

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

function rpcSuccess(id: string | number | null | undefined, result: unknown) {
  return NextResponse.json({
    jsonrpc: "2.0",
    id: id ?? null,
    result,
  });
}

function rpcError(
  id: string | number | null | undefined,
  code: number,
  message: string,
  httpStatus = 200
) {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code, message },
    },
    { status: httpStatus }
  );
}

export async function GET() {
  const flags = getFeatureFlags();
  return NextResponse.json({
    server: "O+ Remote MCP Server",
    protocol: "MCP Streamable HTTP (JSON-RPC 2.0)",
    enabled: flags.remoteMcp,
    authentication: "OAuth 2.1 Bearer Token (Per-User Identity)",
    toolCount: MCP_TOOLS.length,
    promptCount: MCP_PROMPTS.length,
    oauthMetadata: "/.well-known/oauth-authorization-server",
  });
}

export async function POST(request: Request) {
  const flags = getFeatureFlags();
  if (!flags.remoteMcp) {
    return NextResponse.json(
      { error: "O+ Remote MCP Server is disabled via feature flag." },
      { status: 503 }
    );
  }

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
          "WWW-Authenticate": `Bearer realm="O+ Remote MCP", resource_metadata="/.well-known/oauth-authorization-server"`,
        },
      }
    );
  }

  try {
    switch (body.method) {
      case "initialize":
        return rpcSuccess(body.id, {
          protocolVersion: "2025-03-26",
          capabilities: {
            tools: { listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: {
            name: "o-plus-seo-intelligence",
            version: "1.2.0",
          },
          authenticatedUser: {
            email: authCtx.user.email,
            role: authCtx.user.role,
            authorizedClientCount: authCtx.user.authorizedClientIds.length,
          },
        });

      case "ping":
        return rpcSuccess(body.id, {});

      case "tools/list":
        return rpcSuccess(body.id, {
          tools: MCP_TOOLS.map((t) => ({
            name: t.name,
            description: `[${t.group} · ${t.accessMode}] ${t.description}`,
            inputSchema: t.inputSchema,
          })),
        });

      case "tools/call": {
        const params = body.params ?? {};
        const name = String(params.name ?? "");
        const args = (params.arguments as Record<string, unknown>) ?? {};
        const data = await executeMcpTool(authCtx.user, name, args, authCtx.clientApp);
        return rpcSuccess(body.id, {
          content: [
            {
              type: "text",
              text: JSON.stringify(data, null, 2),
            },
          ],
          isError: false,
        });
      }

      case "prompts/list":
        return rpcSuccess(body.id, {
          prompts: MCP_PROMPTS,
        });

      case "prompts/get": {
        const params = body.params ?? {};
        const name = String(params.name ?? "");
        const args = (params.arguments as Record<string, string>) ?? {};
        return rpcSuccess(body.id, renderMcpPrompt(name, args));
      }

      default:
        return rpcError(body.id, -32601, `Method not found: ${body.method}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal MCP tool error";
    const isAuthErr = err instanceof AuthorizationError;
    if (body.method === "tools/call") {
      return rpcSuccess(body.id, {
        content: [{ type: "text", text: JSON.stringify({ error: message }) }],
        isError: true,
      });
    }
    return rpcError(body.id, isAuthErr ? -32003 : -32603, message, isAuthErr ? 403 : 500);
  }
}
