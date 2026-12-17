"use client";

import { useState } from "react";
import type { EvidenceCitation } from "@/lib/ai/local-llm";
import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  FileText,
  Loader2,
  SearchCheck,
  Send,
  Sparkles,
} from "lucide-react";

const AGENCY_PLAYBOOKS = [
  {
    id: "rca",
    label: "Run Root Cause Analysis (RCA)",
    icon: SearchCheck,
    prompt:
      "Run a full Root Cause Analysis (RCA) for the last 28 days: explain why clicks and impressions changed, separate seasonal/festive swings from SEO issues, check branded vs non-branded shifts, content decay, indexing blockers, and custom tracked silos.",
  },
  {
    id: "report",
    label: "Create Custom Client Report",
    icon: FileText,
    prompt:
      "Create a client-ready Executive Monthly SEO Report with: (1) Headline Performance & Provenance, (2) Key Wins & Custom Silo Highlights, (3) Risks & Technical Blockers, and (4) Prioritized 30-Day Action Plan.",
  },
  {
    id: "quickwins",
    label: "Highlight Quick Wins & Decay",
    icon: Sparkles,
    prompt:
      "List the top 5 striking distance opportunities, top 5 decaying pages, and the highest-impact quick wins across our tracked silos to prioritize this sprint.",
  },
];

const SHEET_TEMPLATES = [
  {
    id: "striking_distance",
    label: "Quick Wins Action Plan (Striking Distance)",
    days: 28,
  },
  {
    id: "content_decay",
    label: "Content Decay & Refresh Tracker",
    days: 28,
  },
  {
    id: "pages_by_month",
    label: "Monthly Client Performance Audit (GSC + GA4)",
    days: 90,
  },
  {
    id: "ga4_channels",
    label: "GA4 Channels, Paid & AI Referrals Sheet",
    days: 28,
  },
  {
    id: "seasonal_festive",
    label: "Seasonal & Festive Impact Calendar",
    days: 365,
  },
];

interface ChatTurn {
  id: string;
  question: string;
  answer: string;
  mode: string;
  model: string;
  citations: EvidenceCitation[];
}

export function LocalAiAnalyst({
  sites,
}: {
  sites: Array<{ siteId: string; label: string }>;
}) {
  const [siteId, setSiteId] = useState(sites[0]?.siteId ?? "");
  const [days, setDays] = useState(28);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Template Sheet Populator state
  const [templateType, setTemplateType] = useState(SHEET_TEMPLATES[0].id);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetNotice, setSheetNotice] = useState<string | null>(null);

  async function ask(qOverride?: string) {
    const q = (qOverride ?? question).trim();
    if (!siteId || !q) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteId, question: q, days }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Query failed");
      setTurns((prev) => [
        {
          id: `${Date.now()}`,
          question: q,
          answer: json.answer,
          mode: json.mode,
          model: json.model,
          citations: json.citations ?? [],
        },
        ...prev,
      ]);
      if (!qOverride) setQuestion("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI query failed");
    } finally {
      setLoading(false);
    }
  }

  async function populateTemplateSheet() {
    if (!siteId) return;
    setSheetBusy(true);
    setSheetNotice(null);
    const tpl = SHEET_TEMPLATES.find((t) => t.id === templateType) ?? SHEET_TEMPLATES[0];
    const popup = window.open("about:blank", "_blank");
    try {
      const res = await fetch("/api/export/google-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ siteId, type: tpl.id, days: tpl.days }),
      });
      const json = (await res.json()) as {
        fallback?: boolean;
        spreadsheetUrl?: string;
        tsv?: string;
        rowCount?: number;
      };
      if (res.ok && json.spreadsheetUrl && !json.fallback) {
        if (popup) popup.location.href = json.spreadsheetUrl;
        setSheetNotice(`Created Google Sheet "${tpl.label}" (${json.rowCount ?? 0} rows).`);
      } else {
        if (json.tsv) await navigator.clipboard.writeText(json.tsv).catch(() => {});
        if (popup) popup.location.href = "https://sheets.new";
        setSheetNotice(`Template data copied — press Ctrl+V in the new Google Sheet.`);
      }
    } catch {
      if (popup) popup.close();
      setSheetNotice("Could not populate Google Sheet right now.");
    } finally {
      setSheetBusy(false);
    }
  }

  function copyAnswer(id: string, text: string) {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="bg-white border border-teal-200 rounded-xl p-5 space-y-4 shadow-2xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Bot className="h-4 w-4 text-teal-600" />
            O+ Agency-First AI Analyst — RCA, Template Sheets &amp; Custom Reports
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Grounded strictly in your Supabase GSC, GA4, Seasonal, and Tracked Silo data — zero hallucinated metrics.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {sites.length > 0 && (
            <select
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white font-medium"
            >
              {sites.map((s) => (
                <option key={s.siteId} value={s.siteId}>
                  {s.label}
                </option>
              ))}
            </select>
          )}
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white font-medium"
          >
            <option value={7}>7d</option>
            <option value={28}>28d</option>
            <option value={60}>60d</option>
            <option value={90}>90d</option>
          </select>
        </div>
      </div>

      {/* Agency Playbooks (RCA, Report, Quick Wins) */}
      <div className="flex flex-wrap gap-2">
        {AGENCY_PLAYBOOKS.map((pb) => {
          const Icon = pb.icon;
          return (
            <button
              key={pb.id}
              type="button"
              disabled={loading || !siteId}
              onClick={() => ask(pb.prompt)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-50 border border-teal-200 hover:bg-teal-100 text-xs font-semibold text-teal-900 cursor-pointer transition-colors disabled:opacity-50"
            >
              <Icon className="h-3.5 w-3.5 text-teal-700" />
              {pb.label}
            </button>
          );
        })}
      </div>

      {/* Populate Template Google Sheet Bar */}
      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            Populate Template Sheet:
          </span>
          <select
            value={templateType}
            onChange={(e) => setTemplateType(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
          >
            {SHEET_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          disabled={sheetBusy || !siteId}
          onClick={populateTemplateSheet}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
        >
          {sheetBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />}
          Populate Google Sheet
        </button>
        {sheetNotice && (
          <div className="w-full text-[11px] text-emerald-800 font-medium">{sheetNotice}</div>
        )}
      </div>

      {/* Interactive Follow-Up Q&A Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask any follow-up question, request an RCA, or draft a client update..."
          className="flex-1 text-xs border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
        />
        <button
          type="submit"
          disabled={loading || !siteId || !question.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 cursor-pointer disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          {loading ? "Analyzing..." : "Ask O+ AI"}
        </button>
      </form>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Multi-turn Conversation History */}
      {turns.length > 0 && (
        <div className="space-y-4 pt-2 border-t border-slate-100">
          {turns.map((turn) => (
            <div key={turn.id} className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {turn.mode === "GEMINI"
                    ? `Google Gemini (${turn.model})`
                    : turn.mode === "LOCAL_LLM"
                      ? `Local LLM (${turn.model})`
                      : `Data-First Evidence Engine (${turn.model})`}
                </span>
                <button
                  type="button"
                  onClick={() => copyAnswer(turn.id, turn.answer)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 text-slate-600 hover:border-teal-500 hover:text-teal-700 cursor-pointer"
                >
                  {copiedId === turn.id ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Copy Report
                    </>
                  )}
                </button>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed font-sans">
                {turn.answer}
              </div>

              {turn.citations.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {turn.citations.map((c, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg bg-white border border-slate-200 text-[11px]"
                    >
                      <div className="text-teal-700 font-semibold">{c.source}</div>
                      <div className="text-slate-500">{c.metric}</div>
                      <div className="font-semibold text-slate-900 mt-0.5">{c.value}</div>
                      <div className="text-[10px] text-slate-400">{c.dateRange}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
