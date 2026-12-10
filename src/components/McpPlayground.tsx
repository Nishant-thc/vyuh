"use client";

import { useState, useTransition } from "react";
import { issuePersonalMcpTokenAction } from "@/app/actions";
import { KeyRound, Play, Copy, Check } from "lucide-react";

export function McpPlayground({
  defaultDemoToken,
  authorizedSites,
}: {
  defaultDemoToken: string;
  authorizedSites: Array<{ siteId: string; clientId: string; label: string }>;
}) {
  const [token, setToken] = useState(defaultDemoToken);
  const [toolName, setToolName] = useState("list_authorized_clients");
  const [selectedSiteId, setSelectedSiteId] = useState(
    authorizedSites[0]?.siteId ?? "site_nayara"
  );
  const [responseText, setResponseText] = useState<string>("");
  const [loading, setLoading] = useState(false);

  const [newLabel, setNewLabel] = useState("");
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();

  async function runTool() {
    setLoading(true);
    setResponseText("");
    const selectedSite = authorizedSites.find((s) => s.siteId === selectedSiteId);
    const args: Record<string, unknown> = {};
    if (
      [
        "get_search_performance",
        "get_keyword_intelligence",
        "get_page_intelligence",
        "get_technical_seo",
        "get_report_summary",
      ].includes(toolName)
    ) {
      args.siteId = selectedSiteId;
      args.days = 28;
    } else if (["get_gbp_intelligence", "get_social_serp"].includes(toolName)) {
      args.clientId = selectedSite?.clientId ?? "client_nayara";
    } else if (toolName === "get_alerts_and_changes") {
      args.siteId = selectedSiteId;
    } else if (toolName === "propose_action") {
      args.clientId = selectedSite?.clientId ?? "client_nayara";
      args.siteId = selectedSiteId;
      args.actionType = "CREATE_NOTE";
      args.title = "Claude MCP Investigation Note";
      args.summary = "Proposed via MCP Playground for human approval in O+.";
      args.payload = {
        date: "2026-11-30",
        category: "NOTE",
        title: "Claude MCP Investigation Note",
        description: "Verified 28-day search performance via O+ Remote MCP.",
      };
    }

    try {
      const res = await fetch("/api/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: Date.now(),
          method: "tools/call",
          params: { name: toolName, arguments: args },
        }),
      });
      const json = await res.json();
      setResponseText(JSON.stringify(json, null, 2));
    } catch (err) {
      setResponseText(String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Issue Personal OAuth Token */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <KeyRound className="h-4 w-4 text-teal-600" />
          Issue Personal OAuth MCP Token
        </div>
        <p className="text-xs text-slate-500">
          Tokens are scoped strictly to your own O+ user identity and assigned clients.
          Never share tokens across team members.
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="e.g. Claude Desktop — MacBook"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            className="flex-1 text-xs border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          />
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              startTransition(async () => {
                const res = await issuePersonalMcpTokenAction(newLabel);
                setIssuedToken(res.rawToken);
                setToken(res.rawToken);
                setNewLabel("");
              });
            }}
            className="px-3.5 py-2 rounded-lg text-xs font-medium bg-teal-600 text-white hover:bg-teal-700 cursor-pointer"
          >
            {isPending ? "Issuing..." : "Generate Token"}
          </button>
        </div>

        {issuedToken && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs space-y-1.5">
            <div className="font-semibold text-emerald-900">
              Personal Token Issued (copy now — stored as SHA-256 hash only):
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-white border border-emerald-200 rounded px-2 py-1 text-[11px] break-all">
                {issuedToken}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(issuedToken);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="p-1.5 rounded bg-emerald-700 text-white cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Live MCP Tool Tester */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Play className="h-4 w-4 text-teal-600" />
          Live Remote MCP Tool Tester (POST /api/mcp)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Bearer token..."
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 font-mono"
          />
          <select
            value={toolName}
            onChange={(e) => setToolName(e.target.value)}
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white"
          >
            <option value="list_authorized_clients">list_authorized_clients</option>
            <option value="get_search_performance">get_search_performance</option>
            <option value="get_keyword_intelligence">get_keyword_intelligence</option>
            <option value="get_page_intelligence">get_page_intelligence</option>
            <option value="get_technical_seo">get_technical_seo</option>
            <option value="get_gbp_intelligence">get_gbp_intelligence</option>
            <option value="get_social_serp">get_social_serp</option>
            <option value="get_alerts_and_changes">get_alerts_and_changes</option>
            <option value="get_report_summary">get_report_summary</option>
            <option value="propose_action">propose_action (Approval-Gated)</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedSiteId}
            onChange={(e) => setSelectedSiteId(e.target.value)}
            className="flex-1 text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white"
          >
            {authorizedSites.map((s) => (
              <option key={s.siteId} value={s.siteId}>
                {s.label}
              </option>
            ))}
            <option value="site_kestrel">
              Kestrel Cloud (Test unauthorized access if Priya)
            </option>
          </select>
          <button
            type="button"
            disabled={loading}
            onClick={runTool}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            {loading ? "Calling..." : "Invoke Tool"}
          </button>
        </div>

        {responseText && (
          <pre className="text-[11px] bg-slate-950 text-slate-100 rounded-lg p-3 max-h-64 overflow-auto font-mono">
            {responseText}
          </pre>
        )}
      </div>
    </div>
  );
}
