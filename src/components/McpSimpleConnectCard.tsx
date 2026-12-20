"use client";

import { useState, useTransition } from "react";
import { Check, Copy, Cpu, ExternalLink, RefreshCw, ShieldCheck } from "lucide-react";
import { rotateAgencyConnectorAction } from "@/app/actions";

export function McpSimpleConnectCard({
  mcpUrl,
  userEmail,
  authorizedClientsCount,
  canRotate = false,
}: {
  mcpUrl: string;
  userEmail: string;
  authorizedClientsCount: number;
  canRotate?: boolean;
}) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);
  const [isRotating, startRotate] = useTransition();

  const claudeDesktopJson = JSON.stringify(
    { mcpServers: { vyuh: { url: mcpUrl } } },
    null,
    2
  );

  async function copy(text: string, which: "url" | "config") {
    try {
      await navigator.clipboard.writeText(text);
      if (which === "url") {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2500);
      } else {
        setCopiedConfig(true);
        setTimeout(() => setCopiedConfig(false), 2500);
      }
    } catch {
      // ignore
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">VYUH MCP for Claude</h1>
        <p className="text-sm text-slate-500 mt-1">
          One MCP server for your whole agency — GSC, GA4, Bing, Cloudflare, Insights and Prompt
          Library in Claude.
        </p>
      </div>

      {/* Card 1: The MCP server */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-2xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">1. VYUH MCP Server</h2>
              <p className="text-xs text-slate-500">
                Signed in as <strong className="text-slate-700">{userEmail}</strong> ·{" "}
                <strong className="text-slate-700">
                  {authorizedClientsCount} client{authorizedClientsCount === 1 ? "" : "s"}
                </strong>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canRotate && (
              <button
                type="button"
                disabled={isRotating}
                onClick={() => startRotate(async () => { await rotateAgencyConnectorAction(); })}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200 disabled:opacity-50 cursor-pointer"
                title="Invalidate current connector key and issue a new one"
              >
                <RefreshCw className={`h-3 w-3 ${isRotating ? "animate-spin" : ""}`} />
                {isRotating ? "Rotating..." : "Rotate Key"}
              </button>
            )}
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Active
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-slate-950 text-slate-100 rounded-lg px-4 py-3 font-mono text-xs">
          <span className="flex-1 truncate">{mcpUrl}</span>
          <button
            type="button"
            onClick={() => copy(mcpUrl, "url")}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-teal-600 text-white font-sans text-xs font-semibold hover:bg-teal-500 cursor-pointer shrink-0"
          >
            {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedUrl ? "Copied" : "Copy URL"}
          </button>
        </div>

        <div className="flex items-start gap-2 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-teal-600 shrink-0 mt-0.5" />
          <span>
            Same URL for everyone in your agency. Authorization runs through VYUH — your existing
            Google, Bing and Cloudflare connections are reused, so Claude never asks for them again.
          </span>
        </div>
      </div>

      {/* Card 2: How to connect */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-2xs space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">2. Connect it to Claude</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Under a minute in Claude Web, Team, Enterprise or Desktop.
          </p>
        </div>

        <ol className="space-y-4 text-xs text-slate-700">
          <li className="flex items-start gap-3">
            <span className="h-6 w-6 rounded-full bg-teal-600 text-white font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <div className="space-y-1">
              <div className="font-semibold text-slate-900">Open Claude → Settings → Connectors</div>
              <p className="text-slate-600">
                Go to{" "}
                <a
                  href="https://claude.ai/settings/connectors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-teal-700 font-medium hover:underline inline-flex items-center gap-0.5"
                >
                  claude.ai/settings/connectors <ExternalLink className="h-3 w-3" />
                </a>{" "}
                and click <strong>Add custom connector</strong>.
              </p>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <span className="h-6 w-6 rounded-full bg-teal-600 text-white font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <div className="space-y-1">
              <div className="font-semibold text-slate-900">Paste the URL above and click Add</div>
              <p className="text-slate-600">Name it <strong>VYUH</strong>.</p>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <span className="h-6 w-6 rounded-full bg-teal-600 text-white font-bold flex items-center justify-center shrink-0">
              3
            </span>
            <div className="space-y-1">
              <div className="font-semibold text-slate-900">Click Connect — that&apos;s it</div>
              <p className="text-slate-600">
                If you&apos;re already signed in to VYUH it connects instantly; otherwise sign in
                once. Then ask Claude things like{" "}
                <em>&ldquo;Show quick-win opportunities for the last 28 days&rdquo;</em>.
              </p>
            </div>
          </li>
        </ol>

        <details className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
          <summary className="font-medium text-slate-700 cursor-pointer select-none">
            Using Claude Desktop? Show JSON config
          </summary>
          <div className="mt-2.5 relative">
            <pre className="bg-slate-950 text-slate-100 rounded-lg p-3 overflow-x-auto font-mono text-[11px]">
              {claudeDesktopJson}
            </pre>
            <button
              type="button"
              onClick={() => copy(claudeDesktopJson, "config")}
              className="absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 text-slate-200 hover:bg-slate-700 text-[11px] cursor-pointer"
            >
              {copiedConfig ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              {copiedConfig ? "Copied" : "Copy"}
            </button>
          </div>
        </details>
      </div>
    </div>
  );
}
