"use client";

import { useState, useTransition } from "react";
import { runDatabaseDedupeAction } from "@/app/actions";
import type { DedupeSummary } from "@/lib/services/dedupe";
import { CheckCircle2, Loader2, ShieldAlert, Sparkles, Trash2 } from "lucide-react";

export function AdminDedupeCard({ isOwner }: { isOwner: boolean }) {
  const [summary, setSummary] = useState<DedupeSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function trigger(dryRun: boolean) {
    setError(null);
    startTransition(async () => {
      const res = await runDatabaseDedupeAction({ dryRun });
      if (res.ok) setSummary(res.data);
      else setError(`HTTP ${res.statusCode} — ${res.error}`);
    });
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-teal-600" />
            Data Hygiene &amp; Duplicate Cleanup
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Safely merges duplicate alerts (preserving canonical records &amp; richest supporting
            evidence) and removes duplicate snapshot rows across Crawler Logs, GA4, and
            Annotations. OWNER role required.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isPending || !isOwner}
            onClick={() => trigger(true)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 font-medium hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            {isPending ? "Scanning..." : "Dry Run Scan"}
          </button>
          <button
            type="button"
            disabled={isPending || !isOwner}
            onClick={() => trigger(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            {isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            Remove Duplicates
          </button>
        </div>
      </div>

      {!isOwner && (
        <div className="text-[11px] text-slate-500">
          Switch to an OWNER identity (e.g. Aarav Mehta) to execute organization-wide duplicate
          cleanup.
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {summary && (
        <div className="p-3.5 rounded-lg bg-emerald-50/70 border border-emerald-200 space-y-2">
          <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            {summary.dryRun ? "Dry-Run Scan Complete" : "Duplicate Cleanup Applied"} —{" "}
            {summary.totalDuplicatesRemoved} duplicate row(s) across{" "}
            {summary.totalGroupsDeduped} group(s)
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-[11px] text-slate-700 tabular-nums">
            <div>
              <strong>Alerts:</strong> {summary.tables.alerts.scanned} scanned ·{" "}
              {summary.tables.alerts.duplicatesRemoved} removed
            </div>
            <div>
              <strong>Crawler Logs:</strong> {summary.tables.crawlerLogSummaries.scanned} scanned ·{" "}
              {summary.tables.crawlerLogSummaries.duplicatesRemoved} removed
            </div>
            <div>
              <strong>GA4 Channels:</strong> {summary.tables.ga4ChannelFacts.scanned} scanned ·{" "}
              {summary.tables.ga4ChannelFacts.duplicatesRemoved} removed
            </div>
            <div>
              <strong>GA4 Landing Pages:</strong> {summary.tables.ga4LandingPageFacts.scanned} scanned ·{" "}
              {summary.tables.ga4LandingPageFacts.duplicatesRemoved} removed
            </div>
            <div>
              <strong>Crawler URLs:</strong> {summary.tables.crawlerUrlStats.scanned} scanned ·{" "}
              {summary.tables.crawlerUrlStats.duplicatesRemoved} removed
            </div>
            <div>
              <strong>Annotations:</strong> {summary.tables.annotations.scanned} scanned ·{" "}
              {summary.tables.annotations.duplicatesRemoved} removed
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
