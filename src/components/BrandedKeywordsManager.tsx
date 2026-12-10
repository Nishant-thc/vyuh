"use client";

import { useState, useTransition } from "react";
import { updateBrandedTermsAction } from "@/app/actions";
import { formatNumber } from "@/lib/utils";
import { Plus, X } from "lucide-react";

export function BrandedKeywordsManager({
  clientId,
  siteId,
  initialTerms,
  canEdit,
  matchedQueries,
}: {
  clientId: string;
  siteId: string;
  initialTerms: string[];
  canEdit: boolean;
  matchedQueries: Array<{ query: string; matchedBy: string; clicks: number }>;
}) {
  const [terms, setTerms] = useState<string[]>(initialTerms);
  const [input, setInput] = useState("");
  const [isPending, startTransition] = useTransition();

  function save(nextTerms: string[]) {
    setTerms(nextTerms);
    startTransition(async () => {
      await updateBrandedTermsAction(clientId, siteId, nextTerms);
    });
  }

  function addTerm() {
    const parts = input
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (parts.length === 0) return;
    const next = Array.from(new Set([...terms, ...parts]));
    setInput("");
    save(next);
  }

  const totalBrandedClicks = matchedQueries.reduce((s, q) => s + q.clicks, 0);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div>
        <h2 className="text-base font-semibold text-slate-900">Branded Keywords</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Queries containing any of these terms are classified as Branded across
          dashboards, insights and Claude MCP queries.
        </p>
      </div>

      {/* Terms Pill Editor */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap gap-2">
          {terms.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-xs font-medium text-teal-900"
            >
              {t}
              {canEdit && (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => save(terms.filter((x) => x !== t))}
                  className="text-teal-700 hover:text-rose-700 cursor-pointer"
                  aria-label={`Remove ${t}`}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
        </div>

        {canEdit && (
          <div className="flex gap-2 max-w-md">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addTerm();
                }
              }}
              placeholder="Add brand terms (comma-separated)..."
              className="flex-1 text-xs border border-slate-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            />
            <button
              type="button"
              disabled={isPending}
              onClick={addTerm}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </div>
        )}
      </div>

      {/* Live Matches Preview Table */}
      <div className="pt-4 border-t border-slate-100 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-800">
            Live Matches ({matchedQueries.length} keywords ·{" "}
            {formatNumber(totalBrandedClicks)} clicks in 28d)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase">
                <th className="py-2 pr-4">Keyword</th>
                <th className="py-2 px-3">Matched By</th>
                <th className="py-2 pl-3 text-right">Clicks · 28 days</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {matchedQueries.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-4 text-slate-400">
                    No queries match the configured branded terms.
                  </td>
                </tr>
              ) : (
                matchedQueries.map((m) => (
                  <tr key={m.query}>
                    <td className="py-2 pr-4 font-medium text-slate-800">{m.query}</td>
                    <td className="py-2 px-3">
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-medium text-[11px]">
                        {m.matchedBy}
                      </span>
                    </td>
                    <td className="py-2 pl-3 text-right tabular-nums font-semibold">
                      {formatNumber(m.clicks)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
