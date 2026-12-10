import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { MCP_PROMPTS, MCP_TOOLS } from "@/lib/mcp/registry";
import {
  reviewMcpApprovalAction,
  revokeMcpSessionAction,
} from "@/app/actions";
import { McpPlayground } from "@/components/McpPlayground";
import { LocalAiAnalyst } from "@/components/LocalAiAnalyst";
import { formatRelativeTime } from "@/lib/utils";
import {
  CheckCircle2,
  Cpu,
  Lock,
  ShieldCheck,
  Terminal,
  XCircle,
} from "lucide-react";

export default async function McpHubPage() {
  const user = await getCurrentUser();

  const [sessions, approvals, auditLogs, authorizedSites] = await Promise.all([
    prisma.mcpSession.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    }),
    prisma.mcpApprovalRequest.findMany({
      where: { clientId: { in: user.authorizedClientIds } },
      include: { user: true, client: true },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 20,
    }),
    prisma.auditLog.findMany({
      where: { channel: "MCP", orgId: user.orgId },
      include: { user: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.site.findMany({
      where: { clientId: { in: user.authorizedClientIds } },
      include: { client: true },
    }),
  ]);

  const demoTokenHint =
    user.email === "priya@opositive.io"
      ? "oplus_mcp_demo_priya_nayara"
      : "oplus_mcp_demo_owner_aarav";

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 flex items-center gap-2">
            <Cpu className="h-6 w-6 text-teal-600" />
            O+ Remote MCP & AI Hub
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Connect Claude directly to authorized O+ client data via Streamable HTTP
            MCP. Open-ended AI analysis runs in Claude; writes require explicit approval
            below.
          </p>
        </div>
        <div className="text-xs bg-slate-900 text-slate-100 rounded-lg px-3.5 py-2 font-mono">
          {baseUrl}/api/mcp
        </div>
      </div>

      {/* Claude Connection Guide */}
      <div className="bg-teal-950 text-teal-50 rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="space-y-1">
          <div className="font-semibold text-teal-300 flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4" /> 1. Per-User OAuth Identity
          </div>
          <p className="text-teal-100/80 leading-relaxed">
            Never use a shared agency-wide credential. Each team member connects Claude
            with their own O+ identity so client permissions are enforced server-side.
          </p>
        </div>
        <div className="space-y-1">
          <div className="font-semibold text-teal-300 flex items-center gap-1.5">
            <Lock className="h-4 w-4" /> 2. Read-First, Approval-Gated Writes
          </div>
          <p className="text-teal-100/80 leading-relaxed">
            9 analytical tool groups are strictly read-only. Action tools (notes, alerts,
            GBP replies) enter the O+ Approval Queue before executing.
          </p>
        </div>
        <div className="space-y-1">
          <div className="font-semibold text-teal-300 flex items-center gap-1.5">
            <Terminal className="h-4 w-4" /> 3. OAuth Discovery Metadata
          </div>
          <p className="text-teal-100/80 leading-relaxed">
            Discovery endpoint:{" "}
            <code className="text-white">/.well-known/oauth-authorization-server</code>.
            Deploy behind HTTPS port 443 for Claude cloud connectors.
          </p>
        </div>
      </div>

      {/* Local LLM Data-First & Source-Backed Analyst */}
      <LocalAiAnalyst
        sites={authorizedSites.map((s) => ({
          siteId: s.id,
          label: `${s.client.name} (${s.hostname})`,
        }))}
      />

      {/* Live Token Issuer & Tool Tester */}
      <McpPlayground
        defaultDemoToken={demoTokenHint}
        authorizedSites={authorizedSites.map((s) => ({
          siteId: s.id,
          clientId: s.clientId,
          label: `${s.client.name} (${s.hostname})`,
        }))}
      />

      {/* Pending Approval Queue */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              MCP Action Approval Queue
            </h2>
            <p className="text-xs text-slate-500">
              Actions proposed by Claude via <code>propose_action</code> require explicit
              human approval before writing to O+ or external APIs.
            </p>
          </div>
        </div>
        <div className="divide-y divide-slate-100">
          {approvals.length === 0 ? (
            <div className="p-6 text-xs text-slate-400 text-center">
              No MCP action proposals in your authorized scope.
            </div>
          ) : (
            approvals.map((req) => (
              <div
                key={req.id}
                className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        req.status === "PENDING"
                          ? "bg-amber-100 text-amber-800"
                          : req.status === "EXECUTED"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {req.status}
                    </span>
                    <span className="font-mono text-[11px] bg-slate-100 px-1.5 py-0.5 rounded">
                      {req.actionType}
                    </span>
                    <span className="font-medium text-teal-700">{req.client.name}</span>
                    <span className="text-slate-400">
                      Proposed by {req.user.name} · {formatRelativeTime(req.createdAt)}
                    </span>
                  </div>
                  <div className="font-semibold text-slate-900">{req.title}</div>
                  <div className="text-slate-600">{req.summary}</div>
                </div>

                {req.status === "PENDING" ? (
                  <div className="flex items-center gap-2 shrink-0">
                    <form
                      action={async () => {
                        "use server";
                        await reviewMcpApprovalAction(req.id, "APPROVED");
                      }}
                    >
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-700 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Execute
                      </button>
                    </form>
                    <form
                      action={async () => {
                        "use server";
                        await reviewMcpApprovalAction(req.id, "REJECTED");
                      }}
                    >
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    </form>
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-400">
                    Reviewed by {req.reviewedBy}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Personal MCP Sessions + Tool & Prompt Catalog */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
            Your Active & Past MCP Sessions ({sessions.length})
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {sessions.map((s) => (
              <div key={s.id} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900">{s.label ?? s.clientApp}</div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    {s.tokenPrefix} · Scopes: {s.scopes}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Last used: {formatRelativeTime(s.lastUsedAt)}
                  </div>
                </div>
                {s.revokedAt ? (
                  <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10px] font-semibold">
                    REVOKED
                  </span>
                ) : (
                  <form
                    action={async () => {
                      "use server";
                      await revokeMcpSessionAction(s.id);
                    }}
                  >
                    <button
                      type="submit"
                      className="px-2.5 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 font-medium cursor-pointer"
                    >
                      Revoke
                    </button>
                  </form>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
            Predefined Claude Prompts ({MCP_PROMPTS.length})
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {MCP_PROMPTS.map((p) => (
              <div key={p.name} className="p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">{p.title}</span>
                  <code className="text-[10px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">
                    {p.name}
                  </code>
                </div>
                <p className="text-slate-500 mt-0.5">{p.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 10 Tool Groups */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Exposed O+ MCP Tools ({MCP_TOOLS.length} across 10 functional groups)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-slate-500 uppercase">
                <th className="py-2 px-4">Tool Name</th>
                <th className="py-2 px-3">Functional Group</th>
                <th className="py-2 px-3">Access Mode</th>
                <th className="py-2 px-4">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {MCP_TOOLS.map((t) => (
                <tr key={t.name}>
                  <td className="py-2.5 px-4 font-mono font-medium text-teal-800">
                    {t.name}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700">{t.group}</td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        t.accessMode === "READ_ONLY"
                          ? "bg-slate-100 text-slate-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {t.accessMode}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-slate-500">{t.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* MCP Audit Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
          Recent Remote MCP Audit Log
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 text-slate-500 uppercase">
                <th className="py-2 px-4">When</th>
                <th className="py-2 px-3">User</th>
                <th className="py-2 px-3">Tool</th>
                <th className="py-2 px-3">Target / Client</th>
                <th className="py-2 px-4">Date Range / Approval</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2 px-4 text-slate-400">
                    {formatRelativeTime(log.createdAt)}
                  </td>
                  <td className="py-2 px-3 font-medium text-slate-800">
                    {log.user?.email ?? "System"}
                  </td>
                  <td className="py-2 px-3 font-mono text-teal-700">
                    {log.toolName ?? log.action}
                  </td>
                  <td className="py-2 px-3 text-slate-600">
                    {log.clientId ?? log.target ?? "—"}
                  </td>
                  <td className="py-2 px-4 text-slate-500">
                    {log.dateRange ?? log.approvalState ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
