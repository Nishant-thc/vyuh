"use client";

import Link from "next/link";
import type { getAiCrawlerInsightDetail } from "@/lib/semantic/ai-crawler-insights";
import { formatDeltaPercent, formatNumber } from "@/lib/utils";
import { Bot, Cloud, ShieldAlert, ShieldCheck } from "lucide-react";

export function AiCrawlerInsightView({
  data,
}: {
  data: Awaited<ReturnType<typeof getAiCrawlerInsightDetail>>;
}) {
  if (!data.hasLogData) {
    return (
      <div className="bg-white border border-teal-200 rounded-xl p-8 text-center space-y-3 shadow-2xs">
        <div className="h-10 w-10 rounded-full bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
          <Cloud className="h-5 w-5" />
        </div>
        <h2 className="text-base font-semibold text-slate-900">
          Connect Cloudflare or Server Logs to unlock AI Crawler Insights
        </h2>
        <p className="text-xs text-slate-600 max-w-lg mx-auto leading-relaxed">
          Once you send a read-only Cloudflare log template (or connect Nginx / Apache / CloudFront logs), this report automatically tracks every visit from ChatGPT, Claude, Perplexity, and Googlebot — showing which pages AI assistants read and which pages block them.
        </p>
        <div className="pt-2">
          <Link
            href="/connect"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700"
          >
            Connect Cloudflare / Server Logs
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">AI bot visits ({data.days}d)</div>
          <div className="text-2xl font-semibold tabular-nums text-indigo-700 mt-1">
            {formatNumber(data.kpis.aiHits)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
            {formatDeltaPercent(data.kpis.aiDeltaPct)} vs prior period
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Share of all bot traffic</div>
          <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">
            {data.kpis.aiSharePct.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Source: {data.logServerType ?? "Server Logs"}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Blocked / error hits (4xx & 5xx)</div>
          <div
            className={`text-2xl font-semibold tabular-nums mt-1 ${
              data.kpis.aiErrors > 0 ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            {formatNumber(data.kpis.aiErrors)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Pages AI bots failed to load</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
          <div className="text-xs text-slate-500 font-medium">Verified official bots</div>
          <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
            {data.kpis.verifiedSharePct.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Checked against published IP ranges</div>
        </div>
      </div>

      {/* Bot Breakdown Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800 flex items-center gap-1.5">
            <Bot className="h-3.5 w-3.5 text-indigo-600" />
            AI & Search Crawlers Visiting Your Site ({data.bots.length})
          </span>
          <span className="text-slate-500">{data.dateRange}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                <th className="py-2.5 px-4">Bot Name</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Verified</th>
                <th className="py-2.5 px-3 text-right">Requests</th>
                <th className="py-2.5 px-3 text-right">Change</th>
                <th className="py-2.5 px-4 text-right">Error Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.bots.map((b) => (
                <tr key={b.botFamily} className="hover:bg-slate-50/60">
                  <td className="py-2.5 px-4 font-semibold text-slate-900">{b.botFamily}</td>
                  <td className="py-2.5 px-3 text-slate-600">{b.botCategory.replace("_", " ")}</td>
                  <td className="py-2.5 px-3">
                    {b.verified ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                        <ShieldCheck className="h-3.5 w-3.5" /> Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                        <ShieldAlert className="h-3.5 w-3.5" /> Unverified
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                    {formatNumber(b.requests)}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                      b.deltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                    }`}
                  >
                    {formatDeltaPercent(b.deltaPct)}
                  </td>
                  <td
                    className={`py-2.5 px-4 text-right tabular-nums ${
                      b.errorRatePct > 5 ? "text-rose-700 font-semibold" : "text-slate-600"
                    }`}
                  >
                    {b.errorRatePct.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Slug-specific secondary table */}
      {data.slug === "ai-bot-uncrawled-pages" ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
            Top Search Pages Not Yet Visited by Crawlers ({data.uncrawledPages.length})
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {data.uncrawledPages.slice(0, 25).map((p) => (
              <div key={p.url} className="px-5 py-2.5 flex items-center justify-between">
                <span className="font-mono text-[11px] text-slate-800">{p.url}</span>
                <span className="tabular-nums text-slate-600">
                  {formatNumber(p.clicks)} clicks · {formatNumber(p.impressions)} impr
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : data.slug === "ai-bot-blocked-pages" ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
            Pages Returning 4xx / 5xx Errors to Crawlers ({data.blockedUrls.length})
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {data.blockedUrls.length === 0 ? (
              <p className="p-5 text-slate-500">No 4xx/5xx blocked pages detected in recent logs.</p>
            ) : (
              data.blockedUrls.map((u) => (
                <div key={u.url} className="px-5 py-2.5 flex items-center justify-between">
                  <span className="font-mono text-[11px] text-slate-900">{u.url}</span>
                  <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-semibold tabular-nums">
                    HTTP {u.statusCode} · {formatNumber(u.requests)} hits
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-800">
            Most-Read Pages by AI & Search Bots ({data.topCrawledUrls.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase bg-slate-50/40">
                  <th className="py-2.5 px-4">Page</th>
                  <th className="py-2.5 px-3 text-right">Total Bot Hits</th>
                  <th className="py-2.5 px-3 text-right">AI Views</th>
                  <th className="py-2.5 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.topCrawledUrls.map((u) => (
                  <tr key={u.url} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-900">{u.url}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {formatNumber(u.requests)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-indigo-700 font-medium">
                      {formatNumber(u.aiViews)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          u.statusCode < 300
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {u.statusCode}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
