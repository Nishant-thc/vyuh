"use client";

import { useEffect, useState, useTransition } from "react";
import { issuePersonalMcpTokenAction } from "@/app/actions";
import { MetricReasoningView } from "@/components/MetricReasoningPanel";
import type { MetricChangeExplanation } from "@/lib/semantic/metric-reasoning";
import { KeyRound, Play, Copy, Check, ShieldAlert, Sparkles } from "lucide-react";

function isMetricExplanation(val: unknown): val is MetricChangeExplanation {
  if (!val || typeof val !== "object") return false;
  const obj = val as Record<string, unknown>;
  return (
    typeof obj.summary === "string" &&
    Array.isArray(obj.factor_breakdown) &&
    Array.isArray(obj.primary_drivers) &&
    Array.isArray(obj.caveats) &&
    Array.isArray(obj.next_steps)
  );
}

export function McpPlayground({
  defaultDemoToken,
  canIssueToken = true,
  authorizedSites,
}: {
  defaultDemoToken: string;
  canIssueToken?: boolean;
  authorizedSites: Array<{ siteId: string; clientId: string; label: string }>;
}) {
  const [token, setToken] = useState(defaultDemoToken);
  const [toolName, setToolName] = useState("explain_metric_change");
  const [selectedSiteId, setSelectedSiteId] = useState(
    authorizedSites[0]?.siteId ?? "site_nayara"
  );
  const [metric, setMetric] = useState("clicks");
  const [days, setDays] = useState(28);
  const [responseText, setResponseText] = useState<string>("");
  const [httpStatus, setHttpStatus] = useState<number | null>(null);
  const [parsedExplanation, setParsedExplanation] =
    useState<MetricChangeExplanation | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [newLabel, setNewLabel] = useState("");
  const [issuedToken, setIssuedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Keep Playground synced when user switches Active Identity RBAC persona
  useEffect(() => {
    setToken(defaultDemoToken);
    setSelectedSiteId(authorizedSites[0]?.siteId ?? "site_nayara");
    setParsedExplanation(null);
    setResponseText("");
    setErrorBanner(null);
    setHttpStatus(null);
  }, [defaultDemoToken, authorizedSites]);

  async function runTool() {
    setLoading(true);
    setResponseText("");
    setParsedExplanation(null);
    setErrorBanner(null);
    setHttpStatus(null);

    const selectedSite = authorizedSites.find((s) => s.siteId === selectedSiteId);
    const args: Record<string, unknown> = {};

    if (toolName === "explain_metric_change") {
      if (selectedSiteId) args.siteId = selectedSiteId;
      args.metric = metric;
      args.days = days;
    } else if (toolName === "check_connectivity_status") {
      args.scope = "auto";
    } else if (
      [
        "get_search_performance",
        "get_keyword_intelligence",
        "get_page_intelligence",
        "get_technical_seo",
        "get_report_summary",
      ].includes(toolName)
    ) {
      args.siteId = selectedSiteId;
      args.days = days;
    } else if (["get_gbp_intelligence", "get_social_serp"].includes(toolName)) {
      args.clientId = selectedSite?.clientId ?? "client_nayara";
    } else if (toolName === "get_alerts_and_changes") {
      if (selectedSiteId) args.siteId = selectedSiteId;
    } else if (toolName === "list_authorized_clients") {
      args.days = days;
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
      setHttpStatus(res.status);
      const json = (await res.json()) as {
        error?: { code?: number; message?: string };
        result?: {
          isError?: boolean;
          content?: Array<{ type: string; text: string }>;
        };
      };
      setResponseText(JSON.stringify(json, null, 2));

      if (json.error?.message) {
        setErrorBanner(`HTTP ${res.status} — ${json.error.message}`);
      } else if (json.result?.content?.[0]?.text) {
        try {
          const payload = JSON.parse(json.result.content[0].text) as unknown;
          if (json.result.isError) {
            const errObj = payload as { error?: string };
            setErrorBanner(errObj.error ?? "MCP tool returned an error.");
          } else if (isMetricExplanation(payload)) {
            setParsedExplanation(payload);
          }
        } catch {
          // non-JSON text payload
        }
      }
    } catch (err) {
      setResponseText(String(err));
      setErrorBanner(String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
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
              disabled={!canIssueToken}
              onChange={(e) => setNewLabel(e.target.value)}
              className="flex-1 text-xs border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500/30 disabled:bg-slate-50"
            />
            <button
              type="button"
              disabled={isPending || !canIssueToken}
              onClick={() => {
                startTransition(async () => {
                  const res = await issuePersonalMcpTokenAction(newLabel);
                  setIssuedToken(res.rawToken);
                  setToken(res.rawToken);
                  setNewLabel("");
                });
              }}
              className="px-3.5 py-2 rounded-lg text-xs font-medium bg-teal-600 text-white hover:bg-teal-700 cursor-pointer disabled:opacity-50"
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
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Play className="h-4 w-4 text-teal-600" />
              Live Remote MCP Tool Tester (POST /api/mcp)
            </div>
            {httpStatus !== null && (
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                  httpStatus >= 200 && httpStatus < 300 && !errorBanner
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-rose-50 text-rose-700"
                }`}
              >
                HTTP {httpStatus}
              </span>
            )}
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
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white font-medium"
            >
              <option value="explain_metric_change">
                explain_metric_change (AI Reasoning)
              </option>
              <option value="check_connectivity_status">
                check_connectivity_status (Bing &amp; Cloud Health)
              </option>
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

          {toolName === "explain_metric_change" && (
            <div className="grid grid-cols-2 gap-2">
              <select
                value={metric}
                onChange={(e) => setMetric(e.target.value)}
                aria-label="Metric to explain"
                className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white"
              >
                <option value="clicks">Metric: GSC Clicks</option>
                <option value="impressions">Metric: GSC Impressions</option>
                <option value="ctr">Metric: GSC Average CTR</option>
                <option value="weightedPosition">Metric: GSC Weighted Position</option>
                <option value="sessions">Metric: GA4 Sessions</option>
                <option value="keyEvents">Metric: GA4 Key Events</option>
                <option value="bingClicks">Metric: Bing Clicks</option>
              </select>
              <select
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                aria-label="Lookback window"
                className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white"
              >
                <option value={7}>Window: Last 7d</option>
                <option value={28}>Window: Last 28d</option>
                <option value={60}>Window: Last 60d</option>
                <option value={90}>Window: Last 90d</option>
              </select>
            </div>
          )}

          <div className="flex items-center gap-2">
            <select
              value={selectedSiteId}
              onChange={(e) => setSelectedSiteId(e.target.value)}
              className="flex-1 text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white"
            >
              {toolName === "explain_metric_change" && (
                <option value="">All Authorized Clients (Portfolio Scope)</option>
              )}
              {authorizedSites.map((s) => (
                <option key={s.siteId} value={s.siteId}>
                  {s.label}
                </option>
              ))}
              <option value="site_kestrel">
                Kestrel Cloud (Test 403 unauthorized access if Priya/Rohan)
              </option>
              <option value="site_nayara">
                Nayara Energy (Test 403 unauthorized access if Rohan)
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

          {errorBanner && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{errorBanner}</span>
            </div>
          )}
        </div>
      </div>

      {/* Rendered Reasoning Preview when explain_metric_change returns structured output */}
      {parsedExplanation && (
        <div className="bg-white border border-teal-200 rounded-xl p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-800">
              <Sparkles className="h-4 w-4 text-teal-600" />
              Live MCP Response Preview — `explain_metric_change`
            </div>
            <span className="text-[11px] text-slate-400">
              Returned via POST /api/mcp · Identical to O+ Web App
            </span>
          </div>
          <MetricReasoningView explanation={parsedExplanation} />
        </div>
      )}

      {/* Raw JSON-RPC Output */}
      {responseText && (
        <details
          open={!parsedExplanation}
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <summary className="px-4 py-2.5 bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer select-none">
            Raw JSON-RPC 2.0 Response
          </summary>
          <pre className="text-[11px] bg-slate-950 text-slate-100 p-4 max-h-96 overflow-auto font-mono">
            {responseText}
          </pre>
        </details>
      )}
    </div>
  );
}
