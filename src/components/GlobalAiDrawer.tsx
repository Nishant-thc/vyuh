"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Loader2,
  Paperclip,
  Send,
  Settings2,
  Sparkles,
  X,
} from "lucide-react";

interface SiteOption {
  id: string;
  clientName: string;
  hostname: string;
}

interface ExecutionStep {
  step: string;
  source: string;
  status: "ok" | "skipped";
  detail: string;
}

interface PopulatedTable {
  title: string;
  columns: string[];
  rows: string[][];
  notes: string;
}

interface WebRcaResult {
  googleIncidents: Array<{
    title: string;
    begin: string;
    end: string | null;
    statusImpact: string;
    url: string;
  }>;
  googleNewsEvents?: Array<{
    source: string;
    title: string;
    snippet: string;
    url: string;
  }>;
  webSnippets: Array<{
    source: string;
    title: string;
    snippet: string;
    url: string;
  }>;
}

interface TestedHypothesis {
  hypothesis: string;
  category: string;
  verdict: "SUPPORTED" | "PARTIAL" | "REFUTED" | "INCONCLUSIVE";
  confidence: "High" | "Medium" | "Low";
  supportingEvidence: string[];
  contradictingEvidence: string[];
}

interface HypothesisRcaReport {
  subject: string;
  strongestExplanation: string;
  isInconclusive: boolean;
  platformIssueRuledOut: boolean;
  crossInsightConnections: string[];
  hypotheses: TestedHypothesis[];
  recommendedActions: string[];
  verificationPlan: string;
}

interface PlatformHealthFinding {
  healthy: boolean;
  syncStatus: string;
  issues: Array<{ code: string; severity: string; summary: string; detail: string }>;
}

interface GeminiStatusInfo {
  status: "connected" | "missing_key" | "invalid_key" | "rate_limited" | "error";
  model: string;
  message: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  templateName?: string;
  mode?: "GEMINI" | "LOCAL_LLM" | "DATA_FIRST_FALLBACK";
  model?: string;
  geminiStatus?: GeminiStatusInfo | null;
  executionPlan?: ExecutionStep[];
  webRca?: WebRcaResult | null;
  populatedTable?: PopulatedTable | null;
  hypothesisRca?: HypothesisRcaReport | null;
  platformHealth?: PlatformHealthFinding | null;
  suggestedFollowUps?: string[];
  isConversationalMeta?: boolean;
}

const QUICK_PROMPTS = [
  "Why did traffic move recently? Give me the plain-English breakdown",
  "Which pages dropped the most and need a content refresh?",
  "What should our SEO team prioritize first today?",
  "Draft a short client-ready update explaining this month's performance",
];

/** Clean inline markdown renderer (bold + inline code) — zero raw `**` or `` ` `` clutter */
function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-slate-100 text-teal-800 font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function FormattedProse({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  return (
    <div className="space-y-1.5 text-xs text-slate-700 leading-relaxed">
      {lines.map((raw, idx) => {
        const line = raw.trim();
        if (!line) return <div key={idx} className="h-1" />;
        if (line.startsWith("### ")) {
          return (
            <h4 key={idx} className="text-xs font-bold text-slate-900 pt-1">
              {renderInline(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith("#### ")) {
          return (
            <h5 key={idx} className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 pt-1.5">
              {renderInline(line.slice(5))}
            </h5>
          );
        }
        if (line.startsWith("- ") || line.startsWith("* ")) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-600 mt-1.5 shrink-0" />
              <span>{renderInline(line.slice(2))}</span>
            </div>
          );
        }
        const numMatch = /^(\d+)\.\s+(.*)$/.exec(line);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-[11px] font-bold text-teal-700 shrink-0">{numMatch[1]}.</span>
              <span>{renderInline(numMatch[2])}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInline(line)}</p>;
      })}
    </div>
  );
}

function verdictBadge(verdict: TestedHypothesis["verdict"]) {
  if (verdict === "SUPPORTED") return "bg-emerald-50 text-emerald-800 border-emerald-200";
  if (verdict === "PARTIAL") return "bg-amber-50 text-amber-900 border-amber-200";
  if (verdict === "REFUTED") return "bg-slate-100 text-slate-500 border-slate-200";
  return "bg-indigo-50 text-indigo-800 border-indigo-200";
}

export function GlobalAiDrawer({ sites }: { sites: SiteOption[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [selectedSiteId, setSelectedSiteId] = useState<string>(sites[0]?.id ?? "");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);

  const [templateFile, setTemplateFile] = useState<{ name: string; content: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [showSettings, setShowSettings] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [geminiModel, setGeminiModel] = useState("gemini-4-hydrogen");
  const [ollamaUrl, setOllamaUrl] = useState("http://localhost:11434");
  const [ollamaModel, setOllamaModel] = useState("qwen2.5:3b");
  const [ollamaApiKey, setOllamaApiKey] = useState("");
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [ollamaStatus, setOllamaStatus] = useState<"unknown" | "checking" | "online" | "offline">("unknown");
  const [ollamaMsg, setOllamaMsg] = useState<string | null>(null);
  const [sheetBusyId, setSheetBusyId] = useState<string | null>(null);

  useEffect(() => {
    const match = /^\/sites\/([^/]+)/.exec(pathname ?? "");
    if (match?.[1] && sites.some((s) => s.id === match[1])) {
      setSelectedSiteId(match[1]);
    }
  }, [pathname, sites]);

  useEffect(() => {
    let active = true;
    fetch("/api/ai/gemini/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { configured?: boolean; model?: string } | null) => {
        if (!active || !d) return;
        setGeminiConfigured(Boolean(d.configured));
        if (d.model) setGeminiModel(d.model);
      })
      .catch(() => {
        if (active) setGeminiConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      const savedUrl = localStorage.getItem("oplus_ollama_url");
      const savedModel = localStorage.getItem("oplus_ollama_model");
      if (savedUrl) setOllamaUrl(savedUrl);
      if (savedModel) setOllamaModel(savedModel);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    function onExternalOpen(e: Event) {
      const detail = (
        e as CustomEvent<{
          siteId?: string;
          question?: string;
          alertId?: string;
          opportunityId?: string;
          moduleContext?: string;
        }>
      ).detail;
      if (!detail) return;
      setOpen(true);
      if (detail.siteId) setSelectedSiteId(detail.siteId);
      if (detail.question) {
        void sendQuestion(detail.question, {
          siteIdOverride: detail.siteId,
          alertId: detail.alertId,
          opportunityId: detail.opportunityId,
          moduleContext: detail.moduleContext,
        });
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("vyuh:open-ai", onExternalOpen);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("vyuh:open-ai", onExternalOpen);
    };
  });

  async function testOllamaConnection() {
    setOllamaStatus("checking");
    setOllamaMsg(null);
    try {
      localStorage.setItem("oplus_ollama_url", ollamaUrl);
      localStorage.setItem("oplus_ollama_model", ollamaModel);
    } catch {
      // ignore
    }
    try {
      const res = await fetch("/api/ai/ollama", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ollamaUrl, ollamaApiKey }),
      });
      const json = (await res.json()) as {
        reachable?: boolean;
        models?: string[];
        reason?: string;
      };
      if (json.reachable) {
        setOllamaStatus("online");
        setOllamaModels(json.models ?? []);
        if (json.models && json.models.length > 0 && !json.models.includes(ollamaModel)) {
          setOllamaModel(json.models[0]);
        }
        setOllamaMsg(`Connected! Found ${json.models?.length ?? 0} model(s).`);
      } else {
        setOllamaStatus("offline");
        setOllamaMsg(json.reason ?? "Ollama unreachable — using built-in RCA diagnosis engine.");
      }
    } catch {
      setOllamaStatus("offline");
      setOllamaMsg("Could not reach Ollama endpoint.");
    }
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? "").slice(0, 120_000);
      setTemplateFile({ name: file.name, content });
      if (!input.trim()) {
        setInput(`Populate my uploaded template "${file.name}" with live data and explain the key findings.`);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  async function sendQuestion(
    promptOverride?: string,
    ctx?: {
      siteIdOverride?: string;
      alertId?: string;
      opportunityId?: string;
      moduleContext?: string;
    }
  ) {
    const q = (promptOverride ?? input).trim();
    const targetSiteId = ctx?.siteIdOverride ?? selectedSiteId;
    if (!q || !targetSiteId || loading) return;

    const attached = templateFile;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: q,
      templateName: attached?.name,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setTemplateFile(null);
    setLoading(true);

    try {
      const res = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId: targetSiteId,
          question: q,
          ollamaUrl,
          ollamaModel,
          ollamaApiKey: ollamaApiKey || undefined,
          templateFile: attached,
          alertId: ctx?.alertId,
          opportunityId: ctx?.opportunityId,
          moduleContext: ctx?.moduleContext,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const json = (await res.json()) as {
        answer?: string;
        mode?: "GEMINI" | "LOCAL_LLM" | "DATA_FIRST_FALLBACK";
        model?: string;
        geminiStatus?: GeminiStatusInfo | null;
        executionPlan?: ExecutionStep[];
        webRca?: WebRcaResult | null;
        populatedTable?: PopulatedTable | null;
        hypothesisRca?: HypothesisRcaReport | null;
        platformHealth?: PlatformHealthFinding | null;
        suggestedFollowUps?: string[];
        isConversationalMeta?: boolean;
        error?: string;
      };

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: json.answer ?? json.error ?? "Unable to generate investigation.",
          mode: json.mode,
          model: json.model,
          geminiStatus: json.geminiStatus ?? null,
          executionPlan: json.executionPlan,
          webRca: json.webRca,
          populatedTable: json.populatedTable,
          hypothesisRca: json.hypothesisRca,
          platformHealth: json.platformHealth,
          suggestedFollowUps: json.suggestedFollowUps,
          isConversationalMeta: json.isConversationalMeta,
        },
      ]);
      if (json.mode === "GEMINI") {
        setGeminiConfigured(true);
        if (json.model) setGeminiModel(json.model);
      } else if (json.mode === "LOCAL_LLM") {
        setOllamaStatus("online");
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: "Network error while querying O+ AI Analyst. Please try again.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function downloadTableCsv(table: PopulatedTable) {
    const matrix = [table.columns, ...table.rows];
    const csv = matrix
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${table.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function openTableInGoogleSheets(msgId: string, table: PopulatedTable) {
    setSheetBusyId(msgId);
    const popup = window.open("about:blank", "_blank");
    try {
      const res = await fetch("/api/export/google-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteId: selectedSiteId,
          type: "ai_template",
          days: 28,
          limit: "all",
          customTitle: table.title,
          customRows: [table.columns, ...table.rows],
        }),
      });
      const json = (await res.json()) as {
        fallback?: boolean;
        spreadsheetUrl?: string;
        tsv?: string;
      };
      if (res.ok && !json.fallback && json.spreadsheetUrl) {
        if (popup) popup.location.href = json.spreadsheetUrl;
      } else {
        if (json.tsv && navigator.clipboard) {
          await navigator.clipboard.writeText(json.tsv).catch(() => {});
        }
        if (popup) popup.location.href = "https://sheets.new";
      }
    } finally {
      setSheetBusyId(null);
    }
  }

  if (sites.length === 0) return null;

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Ask O+ AI (SERP Anomaly RCA + Ollama + Templates) [Ctrl+K]"
          className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-slate-900 text-white text-xs font-semibold shadow-xl hover:bg-teal-700 transition-all cursor-pointer border border-slate-700"
        >
          <Sparkles className="h-4 w-4 text-teal-400" />
          <span>Ask O+ AI</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-teal-300 font-mono">
            Ctrl+K
          </span>
        </button>
      )}

      {open && (
        <div className="fixed inset-y-0 right-0 z-50 w-full max-w-2xl bg-slate-50 border-l border-slate-200 shadow-2xl flex flex-col">
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-800 bg-slate-950 text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-lg bg-teal-500 text-slate-950 flex items-center justify-center shrink-0">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold flex items-center gap-2">
                  O+ SEO Strategist AI
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                      geminiConfigured
                        ? "bg-sky-500/20 text-sky-200 border border-sky-400/30"
                        : ollamaStatus === "online"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-slate-800 text-teal-300"
                    }`}
                  >
                    {geminiConfigured
                      ? `Gemini · ${geminiModel}`
                      : ollamaStatus === "online"
                        ? `Ollama · ${ollamaModel}`
                        : "Semantic Fallback Engine"}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  Google Gemini · GSC (Final + Fresh) · GA4 · Cloudflare · Bing · Two-Sided Alerts
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                title="Configure Ollama Endpoint & Model"
                className={`p-1.5 rounded-md cursor-pointer ${
                  showSettings ? "bg-teal-600 text-white" : "text-slate-300 hover:bg-slate-800"
                }`}
              >
                <Settings2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-md text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Project Selector */}
          <div className="px-4 py-2 border-b border-slate-200 bg-white flex items-center justify-between gap-2 text-xs">
            <label className="flex items-center gap-2 flex-1 min-w-0">
              <span className="text-slate-500 font-medium shrink-0">Project:</span>
              <select
                value={selectedSiteId}
                onChange={(e) => setSelectedSiteId(e.target.value)}
                className="flex-1 min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800"
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.clientName} ({s.hostname})
                  </option>
                ))}
              </select>
            </label>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                New chat
              </button>
            )}
          </div>

          {/* AI Engine & Connection Settings */}
          {showSettings && (
            <div className="p-3.5 border-b border-slate-200 bg-white space-y-3 text-xs">
              {/* Google Gemini Server-Side Config Status */}
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-sky-600" /> Google Gemini (Primary AI)
                  </span>
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      geminiConfigured
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {geminiConfigured ? `Connected · ${geminiModel}` : "Key Not Set (Fallback Active)"}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  Configured server-side via <code className="font-mono">GEMINI_API_KEY</code> and{" "}
                  <code className="font-mono">GEMINI_MODEL</code> (currently{" "}
                  <strong className="text-slate-800">{geminiModel}</strong>). Keys are never
                  exposed to the browser.
                </p>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5 text-teal-600" /> Optional Local Ollama Fallback
                </span>
                <button
                  type="button"
                  onClick={testOllamaConnection}
                  disabled={ollamaStatus === "checking"}
                  className="px-2.5 py-1 rounded-md bg-teal-600 text-white text-[11px] font-semibold hover:bg-teal-700 cursor-pointer disabled:opacity-50"
                >
                  {ollamaStatus === "checking" ? "Testing…" : "Test & Detect Models"}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                    Ollama URL (local or HTTPS tunnel)
                  </label>
                  <input
                    type="text"
                    value={ollamaUrl}
                    onChange={(e) => setOllamaUrl(e.target.value)}
                    placeholder="http://localhost:11434"
                    className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                    Ollama Model
                  </label>
                  {ollamaModels.length > 0 ? (
                    <select
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-mono"
                    >
                      {ollamaModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      placeholder="llama3.1 / qwen2.5"
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-mono"
                    />
                  )}
                </div>
              </div>
              <input
                type="password"
                value={ollamaApiKey}
                onChange={(e) => setOllamaApiKey(e.target.value)}
                placeholder="Optional Bearer token (for remote Ollama proxy)"
                className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs"
              />
              {ollamaMsg && (
                <p
                  className={`text-[11px] ${
                    ollamaStatus === "online" ? "text-emerald-700 font-medium" : "text-amber-700"
                  }`}
                >
                  {ollamaMsg}
                </p>
              )}
            </div>
          )}

          {/* Chat Thread */}
          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-2xs space-y-2">
                  <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-teal-600" />
                    SERP Anomaly &amp; Root Cause Strategist
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Instead of repeating dashboard numbers, I diagnose{" "}
                    <strong className="text-slate-900">why</strong> traffic moved — detecting SERP
                    intent shifts, CTR / AI Overview compression, ranking displacement, seasonality,
                    and technical regressions across GSC, GA4, Bing, Google Search Status &amp;
                    Google News.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                    Start an investigation
                  </div>
                  {QUICK_PROMPTS.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      onClick={() => sendQuestion(qp)}
                      className="w-full text-left p-3 rounded-xl bg-white border border-slate-200 hover:border-teal-500 hover:shadow-xs text-xs text-slate-800 transition-all cursor-pointer"
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className="space-y-3">
                  {m.role === "user" ? (
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 text-white px-4 py-2.5 text-xs leading-relaxed shadow-xs">
                        {m.templateName && (
                          <div className="mb-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-500/20 text-teal-200 text-[10px] font-medium">
                            <Paperclip className="h-3 w-3" /> {m.templateName}
                          </div>
                        )}
                        <div>{m.content}</div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {/* 1. Direct Answer to User's Exact Question (ALWAYS rendered first!) */}
                      {m.geminiStatus && m.geminiStatus.status !== "connected" && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 flex items-start gap-2">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                          <span>
                            <strong>Gemini fallback ({m.geminiStatus.model}):</strong>{" "}
                            {m.geminiStatus.message}
                          </span>
                        </div>
                      )}
                      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-2">
                        {m.mode && (
                          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 text-[10px]">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-full ${
                                m.mode === "GEMINI"
                                  ? "bg-sky-50 text-sky-800 border border-sky-200"
                                  : m.mode === "LOCAL_LLM"
                                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                                    : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {m.mode === "GEMINI"
                                ? `Google Gemini · ${m.model ?? geminiModel}`
                                : m.mode === "LOCAL_LLM"
                                  ? `Ollama · ${m.model ?? "local"}`
                                  : "O+ Semantic Fallback Engine"}
                            </span>
                            {m.executionPlan && m.executionPlan.length > 0 && (
                              <span className="text-slate-400">
                                {m.executionPlan.length} semantic tool(s) queried
                              </span>
                            )}
                          </div>
                        )}
                        <FormattedProse text={m.content} />
                      </div>

                      {/* 1b. Interactive Follow-up Chips for natural human back-and-forth */}
                      {m.suggestedFollowUps && m.suggestedFollowUps.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {m.suggestedFollowUps.map((fq, fi) => (
                            <button
                              key={fi}
                              type="button"
                              disabled={loading}
                              onClick={() => void sendQuestion(fq)}
                              className="text-left text-[11px] px-2.5 py-1.5 rounded-full bg-white border border-teal-200 text-teal-800 hover:bg-teal-50 hover:border-teal-400 transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              {fq}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* 2. Collapsible Hypothesis-Tested RCA & Platform Health Check */}
                      {m.hypothesisRca && !m.isConversationalMeta && (
                        <details className="group rounded-xl border border-slate-200 bg-white overflow-hidden">
                          <summary className="px-3.5 py-2.5 bg-slate-50/80 text-xs font-semibold text-slate-700 cursor-pointer flex items-center justify-between select-none hover:bg-slate-100/80">
                            <span className="inline-flex items-center gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5 text-teal-600" />
                              Hypothesis Testing &amp; Platform Health ({m.hypothesisRca.hypotheses.length} hypotheses tested)
                            </span>
                            <span className="text-[10px] text-teal-700 font-medium">
                              Expand evidence
                            </span>
                          </summary>

                          <div className="p-3.5 space-y-2.5 border-t border-slate-200 text-xs">
                            {m.platformHealth && (
                              <div
                                className={`p-2 rounded-lg border text-[11px] ${
                                  m.platformHealth.healthy
                                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                                    : "bg-rose-50 border-rose-200 text-rose-900"
                                }`}
                              >
                                <strong>Platform Health:</strong>{" "}
                                {m.platformHealth.healthy
                                  ? `Healthy (${m.platformHealth.syncStatus}) — ruled out VYUH sync failure.`
                                  : m.platformHealth.issues.map((i) => i.summary).join(" · ")}
                              </div>
                            )}

                            {m.hypothesisRca.hypotheses.map((h, hi) => (
                              <div
                                key={hi}
                                className="rounded-lg border border-slate-200 bg-slate-50/50 p-2.5 space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-slate-900">{h.hypothesis}</span>
                                  <span
                                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${verdictBadge(
                                      h.verdict
                                    )}`}
                                  >
                                    {h.verdict}
                                  </span>
                                </div>
                                {h.supportingEvidence.length > 0 && (
                                  <div className="text-[11px] text-emerald-800">
                                    ✓ {h.supportingEvidence.join(" ")}
                                  </div>
                                )}
                                {h.contradictingEvidence.length > 0 && (
                                  <div className="text-[11px] text-slate-500">
                                    ✗ {h.contradictingEvidence.join(" ")}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </details>
                      )}

                      {/* 3. Live Internet & Google News RCA Links */}
                      {!m.isConversationalMeta &&
                        m.webRca &&
                        (m.webRca.googleIncidents.length > 0 ||
                          (m.webRca.googleNewsEvents?.length ?? 0) > 0) && (
                          <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 space-y-1.5 text-[11px]">
                            <div className="font-semibold text-indigo-900 flex items-center gap-1 text-[10px] uppercase">
                              <Globe className="h-3 w-3" /> External SERP &amp; Google News Signals
                            </div>
                            {m.webRca.googleIncidents.slice(0, 3).map((inc, idx) => (
                              <a
                                key={idx}
                                href={inc.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-between gap-2 text-indigo-800 hover:underline"
                              >
                                <span className="truncate">
                                  <strong>{inc.begin}</strong> · {inc.title}
                                </span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            ))}
                            {(m.webRca.googleNewsEvents ?? []).slice(0, 3).map((ev, idx) => (
                              <a
                                key={`gn-${idx}`}
                                href={ev.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-between gap-2 text-teal-800 hover:underline"
                              >
                                <span className="truncate">
                                  [{ev.source}] {ev.title}
                                </span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            ))}
                          </div>
                        )}

                      {/* 4. Populated Uploaded Template Preview + Export */}
                      {m.populatedTable && (
                        <div className="rounded-xl border border-emerald-200 bg-white overflow-hidden shadow-2xs">
                          <div className="px-3.5 py-2 bg-emerald-50 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-emerald-950 truncate">
                              {m.populatedTable.title} ({m.populatedTable.rows.length} rows)
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => downloadTableCsv(m.populatedTable!)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-medium text-slate-700 hover:border-teal-500 cursor-pointer"
                              >
                                <Download className="h-3 w-3" /> CSV
                              </button>
                              <button
                                type="button"
                                disabled={sheetBusyId === m.id}
                                onClick={() => openTableInGoogleSheets(m.id, m.populatedTable!)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                              >
                                <FileSpreadsheet className="h-3 w-3" />
                                {sheetBusyId === m.id ? "Opening…" : "Open in Sheets"}
                              </button>
                            </div>
                          </div>
                          <div className="overflow-x-auto max-h-52">
                            <table className="w-full text-left border-collapse text-[11px]">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                  {m.populatedTable.columns.map((c, ci) => (
                                    <th key={ci} className="py-1.5 px-2.5 font-semibold whitespace-nowrap">
                                      {c}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {m.populatedTable.rows.slice(0, 8).map((r, ri) => (
                                  <tr key={ri}>
                                    {r.map((cell, ci) => (
                                      <td key={ci} className="py-1 px-2.5 whitespace-nowrap text-slate-700">
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* 5. Collapsible Sources & API Trace Footer */}
                      {m.executionPlan && m.executionPlan.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTraceId((cur) => (cur === m.id ? null : m.id))
                            }
                            className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                          >
                            {expandedTraceId === m.id ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                            Analyzed {m.executionPlan.length} live sources (
                            {m.mode === "GEMINI"
                              ? `Google Gemini (${m.model ?? geminiModel})`
                              : m.mode === "LOCAL_LLM"
                                ? `VYUH AI (${m.model})`
                                : "VYUH Data-First Engine"}
                            )
                          </button>
                          {expandedTraceId === m.id && (
                            <div className="mt-1.5 rounded-lg border border-slate-200 bg-white p-2.5 space-y-1 text-[11px]">
                              {m.executionPlan.map((step, i) => (
                                <div key={i} className="flex items-start gap-1.5 text-slate-600">
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600 mt-0.5 shrink-0" />
                                  <span>
                                    <strong className="text-slate-800">{step.step}:</strong> {step.detail}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-teal-800 font-medium p-3.5 rounded-xl bg-teal-50 border border-teal-200">
                <Loader2 className="h-4 w-4 animate-spin" />
                Diagnosing anomalies across GSC, GA4, Bing, Google Updates &amp; News…
              </div>
            )}
          </div>

          {/* Input + Template Upload Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendQuestion();
            }}
            className="p-3 border-t border-slate-200 bg-white space-y-2"
          >
            {templateFile && (
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                  <strong className="truncate">{templateFile.name}</strong>
                  <span className="text-[10px] text-emerald-700">ready to auto-fill</span>
                </span>
                <button
                  type="button"
                  onClick={() => setTemplateFile(null)}
                  className="text-emerald-700 hover:text-rose-600 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.tsv,.txt,.md,.json"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Upload pre-made template (.csv, .tsv, .md, .txt)"
                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:border-teal-500 hover:text-teal-700 cursor-pointer shrink-0"
              >
                <Paperclip className="h-4 w-4" />
              </button>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask why traffic changed, diagnose a drop, or upload a template..."
                className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
