import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/rbac";
import type { AuthenticatedMcpContext } from "@/lib/mcp/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  executeMcpTool,
  MCP_COMPACT_TOOLS,
  MCP_PROMPTS,
  renderMcpPrompt,
} from "@/lib/mcp/registry";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export const MCP_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

function normalizeMcpToolArgs(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") {
      const t = v.trim();
      if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
        try {
          out[k] = JSON.parse(t);
          continue;
        } catch {
          // keep original string if not valid JSON
        }
      }
    }
    out[k] = v;
  }
  return out;
}

export function mcpCorsPreflight() {
  return new NextResponse(null, { status: 204, headers: MCP_CORS_HEADERS });
}

const MCP_SCHEMA_TAG = `vyuh-${MCP_COMPACT_TOOLS.length}-${process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "v3"}`;

export function rpcSuccess(
  id: string | number | null | undefined,
  result: unknown,
  sessionId?: string
) {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id: id ?? null,
      result,
    },
    {
      headers: {
        ...MCP_CORS_HEADERS,
        "Cache-Control": "no-store, no-cache, must-revalidate",
        ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
      },
    }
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
    { status: httpStatus, headers: MCP_CORS_HEADERS }
  );
}

export async function handleMcpJsonRpc(
  body: JsonRpcRequest,
  authCtx: AuthenticatedMcpContext,
  sessionIdHeader?: string | null
) {
  const rl = checkRateLimit(`mcp:${authCtx.user.orgId}:${authCtx.user.id}`, 120, 60_000);
  if (!rl.allowed) {
    return rpcError(
      body.id,
      -32029,
      `Rate limit exceeded. Retry after ${rl.retryAfterSec}s.`,
      429
    );
  }
  // If an MCP client sends a stale session ID from a prior deployment/schema,
  // return HTTP 404 per MCP Streamable HTTP spec so it automatically re-initializes
  // and fetches the updated tools/list on the exact same connector URL.
  if (
    body.method !== "initialize" &&
    sessionIdHeader &&
    sessionIdHeader.startsWith("vyuh-") &&
    !sessionIdHeader.startsWith(`${MCP_SCHEMA_TAG}:`)
  ) {
    return rpcError(
      body.id,
      -32001,
      "MCP session schema updated; re-initialize session to fetch latest tools.",
      404
    );
  }
  const activeSessionId =
    body.method === "initialize"
      ? `${MCP_SCHEMA_TAG}:${authCtx.sessionId}`
      : sessionIdHeader || `${MCP_SCHEMA_TAG}:${authCtx.sessionId}`;
  try {
    switch (body.method) {
      case "initialize":
        return rpcSuccess(
          body.id,
          {
            protocolVersion: "2025-03-26",
            capabilities: {
              tools: { listChanged: true },
              prompts: { listChanged: true },
            },
            serverInfo: {
              name: "vyuh-seo-intelligence",
              version: "3.1.0",
            },
            authenticatedMember: {
              email: authCtx.user.email,
              role: authCtx.user.role,
              authorizedClientCount: authCtx.user.authorizedClientIds.length,
            },
          },
          activeSessionId
        );

      case "notifications/initialized":
        return new NextResponse(null, {
          status: 202,
          headers: { ...MCP_CORS_HEADERS, "Mcp-Session-Id": activeSessionId },
        });

      case "ping":
        return rpcSuccess(body.id, {}, activeSessionId);

      case "tools/list":
        return rpcSuccess(
          body.id,
          {
            tools: MCP_COMPACT_TOOLS.map((t) => {
              const isReadOnly = t.accessMode === "READ_ONLY";
              return {
                name: t.name,
                description: `[${t.group} · ${t.accessMode}] ${t.description}`,
                inputSchema: t.inputSchema,
                annotations: {
                  readOnlyHint: isReadOnly,
                  destructiveHint: !isReadOnly,
                  idempotentHint: isReadOnly,
                  openWorldHint: true,
                },
              };
            }),
          },
          activeSessionId
        );

      case "tools/call": {
        const params = body.params ?? {};
        const name = String(params.name ?? "");
        const rawArgs = (params.arguments as Record<string, unknown>) ?? {};
        const args = normalizeMcpToolArgs(rawArgs);
        const data = await executeMcpTool(authCtx.user, name, args, authCtx.clientApp);
        return rpcSuccess(
          body.id,
          {
            content: [
              {
                type: "text",
                text: JSON.stringify(data),
              },
            ],
            isError: false,
          },
          activeSessionId
        );
      }

      case "prompts/list":
        return rpcSuccess(
          body.id,
          {
            prompts: MCP_PROMPTS,
          },
          activeSessionId
        );

      case "prompts/get": {
        const params = body.params ?? {};
        const name = String(params.name ?? "");
        const args = (params.arguments as Record<string, string>) ?? {};
        return rpcSuccess(body.id, renderMcpPrompt(name, args), activeSessionId);
      }

      default:
        return rpcError(body.id, -32601, `Method not found: ${body.method}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal MCP tool error";
    const isAuthErr = err instanceof AuthorizationError;
    const errorCode = isAuthErr
      ? err.statusCode === 401
        ? "UNAUTHORIZED"
        : "FORBIDDEN"
      : "TOOL_EXECUTION_ERROR";
    if (body.method === "tools/call") {
      return rpcSuccess(
        body.id,
        {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  error: {
                    code: errorCode,
                    message,
                    retryable: !isAuthErr,
                    nextAction: isAuthErr
                      ? "Verify workspace permissions or re-authorize your Vyuh session."
                      : "Check parameters, date range, or source connectivity via check_connectivity_status.",
                  },
                },
                null,
                2
              ),
            },
          ],
          isError: true,
        },
        activeSessionId
      );
    }
    return rpcError(body.id, isAuthErr ? -32003 : -32603, message, isAuthErr ? 403 : 500);
  }
}
