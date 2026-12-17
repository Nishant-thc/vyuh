"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { rotateAgencyMcpConnectorAction } from "@/app/actions";
import { Check, Copy, Cpu, ExternalLink, RefreshCw, ShieldCheck } from "lucide-react";

export function McpSimpleConnectCard({
  mcpUrl,
  agencyName,
  connectedClientsCount,
  canRotate,
}: {
  mcpUrl: string;
  agencyName: string;
  connectedClientsCount: number;
  canRotate: boolean;
}) {
  const router = useRouter();
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [rotateMessage, setRotateMessage] = useState<string | null>(null);

  const claudeDesktopJson = JSON.stringify(
    {
      mcpServers: {
        vyuh: {
          url: mcpUrl,
        },
      },
    },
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

  function handleRotate() {
    setRotateMessage(null);
    startTransition(async () => {
      try {
        await rotateAgencyMcpConnectorAction();
        setRotateMessage(
          "New agency MCP connector URL generated. Previous URL has been immediately deactivated."
        );
        router.refresh();
      } catch (err) {
        setRotateMessage(
          err instanceof Error ? err.message : "Failed to rotate connector URL."
        );
      }
    });
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          VYUH MCP for Claude
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          One unique remote MCP connector for <strong>{agencyName}</strong> — connecting Claude
          directly to all of your agency&apos;s GSC, GA4, Bing, Cloudflare, Insights, and Prompt
          Library data through VYUH.
        </p>
      </div>

      {/* Card 1: The Unique Agency MCP Connector */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-2xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                1. Your Agency&apos;s Unique VYUH MCP Connector
              </h2>
              <p className="text-xs text-slate-500">
                Workspace: <strong className="text-slate-700">{agencyName}</strong> · Accesses all{" "}
                <strong className="text-slate-700">
                  {connectedClientsCount} connected client{connectedClientsCount === 1 ? "" : "s"}
                </strong>
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Active
          </span>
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

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-600 shrink-0" />
            <span>
              Unique to <strong>{agencyName}</strong>. All requests and platform authorization route
              directly through VYUH — no individual login or OAuth popup required in Claude.
            </span>
          </div>
          {canRotate && (
            <button
              type="button"
              disabled={isPending}
              onClick={handleRotate}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 text-[11px] font-medium text-slate-600 hover:border-teal-500 hover:text-teal-700 cursor-pointer disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`h-3 w-3 ${isPending ? "animate-spin" : ""}`} />
              Regenerate URL
            </button>
          )}
        </div>

        {rotateMessage && (
          <div className="p-2.5 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-900">
            {rotateMessage}
          </div>
        )}
      </div>

      {/* Card 2: How to Connect with Claude */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-2xs space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            2. How to Connect with Claude
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Takes under 30 seconds in Claude Web, Team, Enterprise, or Claude Desktop — zero extra
            authorization steps needed.
          </p>
        </div>

        <ol className="space-y-4 text-xs text-slate-700">
          <li className="flex items-start gap-3">
            <span className="h-6 w-6 rounded-full bg-teal-600 text-white font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <div className="space-y-1">
              <div className="font-semibold text-slate-900">
                Open Claude Settings → Connectors
              </div>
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
              <div className="font-semibold text-slate-900">
                Paste your unique agency MCP URL &amp; start querying
              </div>
              <p className="text-slate-600">
                Name it <strong>VYUH ({agencyName})</strong>, paste your unique URL above as the
                Remote MCP server URL, and click <strong>Add</strong>. You can immediately ask
                Claude:{" "}
                <em>
                  &ldquo;Show top quick-win opportunities and striking-distance queries for the last
                  28 days&rdquo;
                </em>
                .
              </p>
            </div>
          </li>
        </ol>

        <details className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
          <summary className="font-medium text-slate-700 cursor-pointer select-none">
            Using Claude Desktop? Show JSON config snippet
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
              {copiedConfig ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedConfig ? "Copied" : "Copy"}
            </button>
          </div>
        </details>
      </div>
    </div>
  );
}
