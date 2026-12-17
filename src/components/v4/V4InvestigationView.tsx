"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, CheckCircle2, AlertCircle } from "lucide-react";
import type { E33VerificationResult } from "@/lib/semantic/e33-verifier";
import { formatCompact } from "./format";

export interface V4InvestigationProps {
  alertId: string;
  siteId: string;
  clientName: string;
  title: string;
  severity: string;
  status: string;
  factStatement: string;
  baselineValue: number;
  currentValue: number;
  verification: E33VerificationResult;
  timeline: Array<{ date: string; primary: number; eventLabel?: string }>;
  evidenceRows: Array<{
    source: string;
    signal: string;
    direction: "supports" | "against";
  }>;
  affectedPages: Array<{
    url: string;
    before: number;
    now: number;
    botStatus: string;
  }>;
  possibleCauses: Array<{
    cause: string;
    forText: string;
    againstText: string;
    verdict: "Probable" | "Unlikely" | "Ruled out";
  }>;
  howChecked: {
    formula: string;
    threshold: string;
    snapshotWindow: string;
    ruleVersion: string;
  };
}

export function V4InvestigationView({
  siteId,
  clientName,
  title,
  severity,
  status,
  factStatement,
  baselineValue,
  currentValue,
  verification,
  timeline,
  evidenceRows,
  affectedPages,
  possibleCauses,
  howChecked,
}: V4InvestigationProps) {
  const [expandedCause, setExpandedCause] = useState<number>(0);
  const [feedback, setFeedback] = useState<"yes" | "no" | null>(null);
  const [tasksCreated, setTasksCreated] = useState(false);

  const clicksLost = Math.round(currentValue - baselineValue);
  const pct =
    baselineValue > 0 ? Math.round(((currentValue - baselineValue) / baselineValue) * 100) : 0;

  // Share of drop treemap from affectedPages
  const declining = affectedPages
    .map((p) => ({
      url: p.url.replace(/^https?:\/\/[^/]+/, "") || "/",
      loss: Math.max(0, p.before - p.now),
    }))
    .filter((p) => p.loss > 0)
    .sort((a, b) => b.loss - a.loss)
    .slice(0, 4);
  const totalLoss = Math.max(
    1,
    declining.reduce((s, d) => s + d.loss, 0)
  );

  // Mini sparkline polyline for "Every signal, one timeline"
  const sparkPath = (vals: number[]) => {
    if (vals.length < 2) return "0,12 100,12";
    const max = Math.max(...vals, 1);
    const min = Math.min(...vals);
    const rng = Math.max(1, max - min);
    return vals
      .map((v, i) => `${((i / (vals.length - 1)) * 220).toFixed(1)},${(20 - ((v - min) / rng) * 16).toFixed(1)}`)
      .join(" ");
  };

  const gscVals = timeline.map((t) => t.primary);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/alerts"
            className="inline-flex items-center gap-1.5 font-mono-label text-[11px] uppercase text-[#5C5B55] hover:text-[#141413] mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Diagnoses / {clientName}
          </Link>
          <h1 className="font-serif-display text-[32px] leading-tight text-[#141413]">
            {title}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono-label text-[10px] uppercase px-3 py-1 rounded-full bg-[#FEF3C7] text-[#92400E]">
            {severity} · {status}
          </span>
          <Link
            href={`/sites/${siteId}`}
            className="px-3.5 py-1 rounded-full border border-[#E7E3DA] bg-white text-[12px] font-medium text-[#141413]"
          >
            Open {clientName}
          </Link>
        </div>
      </div>

      {/* 5-Tick E33 Checks Passed Strip */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] px-4 py-2.5 flex flex-wrap items-center gap-4">
        <span className="font-mono-label text-[10px] uppercase tracking-[0.06em] text-[#6B6A64]">
          Checks passed
        </span>
        {verification.gates.map((g) => (
          <div key={g.gate} className="inline-flex items-center gap-1.5 text-[12px]" title={g.reason}>
            {g.passed ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-[#2E9E66]" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 text-[#C98A12]" />
            )}
            <span className={g.passed ? "text-[#141413] font-medium" : "text-[#6B6A64]"}>
              {g.label}
            </span>
          </div>
        ))}
      </div>

      {/* Top 2-Column: Dark Verdict Card (8 cols) + Where it happened (4 cols) */}
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-8 bg-[#141413] text-[#F5F3EE] rounded-[22px] p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <span className="h-2 w-2 rounded-full bg-[#D97757]" />
              <span className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#A8A69E]">
                Verdict · Checked by platform ({howChecked.ruleVersion})
              </span>
            </div>
            <p className="font-serif-display text-[22px] leading-[1.35] text-[#F5F3EE]">
              {factStatement}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-3 gap-4 pt-4 border-t border-[#2C2B28]">
            <div>
              <div className="font-doto text-[28px] font-black leading-none text-[#F5F3EE]">
                {verification.baselineCoveragePct}%
              </div>
              <div className="mt-1 font-mono-label text-[10px] uppercase text-[#A8A69E]">
                Data coverage
              </div>
            </div>
            <div>
              <div className="font-doto text-[28px] font-black leading-none text-[#D97757]">
                {clicksLost >= 0 ? `+${formatCompact(clicksLost)}` : formatCompact(clicksLost)}
              </div>
              <div className="mt-1 font-mono-label text-[10px] uppercase text-[#A8A69E]">
                Change ({pct}%)
              </div>
            </div>
            <div>
              <div className="font-doto text-[28px] font-black leading-none text-[#F5F3EE]">
                {formatCompact(currentValue)}
              </div>
              <div className="mt-1 font-mono-label text-[10px] uppercase text-[#A8A69E]">
                Current vs {formatCompact(baselineValue)}
              </div>
            </div>
          </div>
        </div>

        <div className="col-span-12 lg:col-span-4 bg-white border border-[#E7E3DA] rounded-[22px] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[14px] font-semibold text-[#141413]">Where it happened</h2>
              <span className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
                Share of drop
              </span>
            </div>
            {declining.length > 0 ? (
              <div className="grid grid-cols-12 gap-1.5 min-h-[140px]">
                {declining.map((d, i) => {
                  const share = Math.round((d.loss / totalLoss) * 100);
                  const cls =
                    i === 0
                      ? "col-span-7 bg-[#D94D2B] text-white"
                      : i === 1
                        ? "col-span-5 bg-[#E68D77] text-[#3D140B]"
                        : "col-span-6 bg-[#F4CEC4] text-[#4A2519]";
                  return (
                    <div key={d.url} className={`${cls} rounded-xl p-2.5 flex flex-col justify-between`}>
                      <div className="text-[11px] font-medium truncate">{d.url}</div>
                      <div className="font-doto text-[20px] font-black leading-none mt-2">
                        {share}%
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-8">
                No page-level drop concentration in this window.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Hypotheses, tested in order (Page 6) */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-5 space-y-2.5">
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-[14px] font-semibold text-[#141413]">
            Hypotheses, tested in order
          </h2>
          <span className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
            Click a row for evidence
          </span>
        </div>

        {possibleCauses.map((c, idx) => {
          const isOpen = expandedCause === idx;
          const badge =
            c.verdict === "Probable"
              ? "bg-[#FBE8E3] text-[#A3301B]"
              : c.verdict === "Ruled out"
                ? "bg-[#F5F3EE] text-[#6B6A64]"
                : "bg-[#FEF3C7] text-[#92400E]";
          return (
            <button
              key={idx}
              type="button"
              onClick={() => setExpandedCause(idx)}
              className={`w-full text-left rounded-2xl border p-3.5 transition-colors cursor-pointer ${
                isOpen
                  ? "border-[#141413] bg-[#FAF9F5]"
                  : "border-[#E7E3DA] bg-white hover:bg-[#FAF9F5]"
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="font-mono-label text-[11px] text-[#6B6A64]">0{idx + 1}</span>
                  <span className="text-[13px] font-semibold text-[#141413]">{c.cause}</span>
                </div>
                <span className={`font-mono-label text-[10px] uppercase px-2.5 py-0.5 rounded-full ${badge}`}>
                  {c.verdict}
                </span>
              </div>
              {isOpen && (
                <div className="mt-2.5 pl-7 flex flex-wrap gap-2 text-[12px]">
                  <span className="px-2.5 py-1 rounded-full bg-white border border-[#E7E3DA] text-[#141413]">
                    For: {c.forText}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-white border border-[#E7E3DA] text-[#5C5B55]">
                    Against: {c.againstText}
                  </span>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Every signal, one timeline (Page 6) */}
      <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[#141413]">
            Every signal, one timeline
          </h2>
          <span className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
            {howChecked.snapshotWindow}
          </span>
        </div>

        <div className="divide-y divide-[#F1EDE4]">
          {evidenceRows.map((ev, i) => (
            <div key={i} className="py-2.5 grid grid-cols-12 items-center gap-3 text-[12px]">
              <div className="col-span-4 font-medium text-[#141413]">{ev.source}</div>
              <div className="col-span-4">
                <svg viewBox="0 0 220 24" className="w-full h-5">
                  <polyline
                    fill="none"
                    stroke={i === 0 ? "#3B6FD8" : i === 1 ? "#E07B2C" : "#128C84"}
                    strokeWidth="1.8"
                    points={sparkPath(gscVals)}
                  />
                </svg>
              </div>
              <div className="col-span-4 text-right text-[#5C5B55] truncate" title={ev.signal}>
                {ev.signal}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom 2-Column: What to do now + Ask Vyuh */}
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-7 bg-white border border-[#E7E3DA] rounded-[22px] p-5 space-y-3">
          <h2 className="text-[14px] font-semibold text-[#141413]">What to do now</h2>
          <div className="space-y-2.5 text-[13px]">
            <div className="flex items-center justify-between py-2 border-b border-[#F1EDE4]">
              <span>1. Inspect top declining URLs in Page 360 and fix 4xx/5xx or title CTR</span>
              <span className="font-mono-label text-[10px] uppercase px-2 py-0.5 rounded-full bg-[#FBE8E3] text-[#A3301B]">
                Today
              </span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[#F1EDE4]">
              <span>2. Re-submit affected sitemaps in Search Console &amp; Bing</span>
              <span className="font-mono-label text-[10px] uppercase px-2 py-0.5 rounded-full bg-[#F5F3EE] text-[#5C5B55]">
                After fix
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span>3. Monitor recovery over the next 14–28 finalized days</span>
              <span className="font-mono-label text-[10px] uppercase px-2 py-0.5 rounded-full bg-[#F5F3EE] text-[#5C5B55]">
                This week
              </span>
            </div>
          </div>

          <div className="pt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTasksCreated(true)}
              className="px-4 py-2 rounded-full bg-[#141413] text-white text-[12px] font-medium hover:bg-[#2C2B28] cursor-pointer"
            >
              {tasksCreated ? "Tasks queued ✓" : "Create 3 tasks"}
            </button>
            <Link
              href={`/sites/${siteId}/reports`}
              className="px-4 py-2 rounded-full border border-[#E7E3DA] bg-white text-[12px] font-medium text-[#141413]"
            >
              Add to client report
            </Link>
          </div>
        </div>

        <div className="col-span-12 lg:col-span-5 bg-white border border-[#E7E3DA] rounded-[22px] p-5 flex flex-col justify-between">
          <div>
            <div className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#6B6A64] mb-2">
              Ask Vyuh
            </div>
            <p className="text-[13px] text-[#3D3C38] leading-relaxed">
              Open the AI drawer to ask follow-up questions about this diagnosis with full
              cross-source evidence attached.
            </p>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.dispatchEvent(
                    new CustomEvent("vyuh:open-ai", {
                      detail: {
                        siteId,
                        question: `Explain the root cause of "${title}" for ${clientName}.`,
                      },
                    })
                  );
                }
              }}
              className="mt-3 px-4 py-2 rounded-full bg-[#141413] text-white text-[12px] font-medium hover:bg-[#2C2B28] cursor-pointer"
            >
              Ask Vyuh about this →
            </button>
          </div>

          <div className="mt-4 pt-3 border-t border-[#F1EDE4] flex items-center justify-between text-[12px] text-[#5C5B55]">
            <span>Was this diagnosis right?</span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setFeedback("yes")}
                className={`px-3 py-1 rounded-full border text-[11px] cursor-pointer ${
                  feedback === "yes" ? "bg-[#E4F3EA] border-[#2E9E66] text-[#17683F]" : "border-[#E7E3DA]"
                }`}
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setFeedback("no")}
                className={`px-3 py-1 rounded-full border text-[11px] cursor-pointer ${
                  feedback === "no" ? "bg-[#FBE8E3] border-[#D9442B] text-[#A3301B]" : "border-[#E7E3DA]"
                }`}
              >
                No
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
