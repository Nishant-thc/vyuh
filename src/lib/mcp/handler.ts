import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/rbac";
import type { AuthenticatedMcpContext } from "@/lib/mcp/auth";
import {
  executeMcpTool,
  MCP_PROMPTS,
  MCP_TOOLS,
  renderMcpPrompt,
} from "@/lib/mcp/registry";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id",
};

export function mcpCorsPreflight() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export function rpcSuccess(id: string | number | null | undefined, result: unknown) {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id: id ?? null,
      result,
    },
    { headers: CORS_HEADERS }
  );
}

export function rpcError(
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
    { status: httpStatus, headers: CORS_HEADERS }
  );
}

export async function handleMcpJsonRpc(
  body: JsonRpcRequest,
  authCtx: AuthenticatedMcpContext & { orgName?: string }
) {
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
            name: "vyuh-seo-intelligence",
            version: "2.0.0",
          },
          workspace: {
            orgName: authCtx.orgName ?? authCtx.user.name,
            clientCount: authCtx.user.authorizedClientIds.length,
          },
        });

      case "notifications/initialized":
        return new NextResponse(null, { status: 202, headers: CORS_HEADERS });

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
