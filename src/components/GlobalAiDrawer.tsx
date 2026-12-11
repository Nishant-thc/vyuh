"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  Bot,
  CheckCircle2,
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

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  templateName?: string;
  mode?: "LOCAL_LLM" | "DATA_FIRST_FALLBACK";
  model?: string;
  executionPlan?: ExecutionStep[];
  citations?: Array<{ source: string; dateRange: string; metric: string; value: string }>;
  webRca?: WebRcaResult | null;
  populatedTable?: PopulatedTable | null;
}

const QUICK_PROMPTS = [
  "Run a full RCA on any clicks or sessions drop — check GSC, GA4, Bing, and recent Google Search updates",
  "Compare GSC, GA4, and Bing performance for the last 28 days with top wins and risks",
  "Which pages are losing clicks and what are our top striking distance opportunities?",
  "Summarize AI crawler activity and AI-referred sessions across ChatGPT, Claude & Perplexity",
];

export function GlobalAiDrawer({ sites }: { sites: SiteOption[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [selectedSiteId, setSelectedSiteId] = useState<string>(sites[0]?.id ?? "");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  // Template upload state
  const [templateFile, setTemplateFile] = useState<{ name: string; content: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Ollama connection settings
  const [showSettings, setShowSettings] = useState(false);
  const [ollamaUrl, setOllamaUrl] = useState("http://localhost:11434");
  const [ollamaModel, setOllamaModel] = useState("llama3.1");
  const [ollamaApiKey, setOllamaApiKey] = useState("");
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [ollamaStatus, setOllamaStatus] = useState<"unknown" | "checking" | "online" | "offline">("unknown");
  const [ollamaMsg, setOllamaMsg] = useState<string | null>(null);
  const [sheetBusyId, setSheetBusyId] = useState<string | null>(null);

  // Auto-detect active siteId from URL (/sites/<siteId>/...)
  useEffect(() => {
    const match = /^\/sites\/([^/]+)/.exec(pathname ?? "");
    if (match?.[1] && sites.some((s) => s.id === match[1])) {
      setSelectedSiteId(match[1]);
    }
  }, [pathname, sites]);

  // Restore saved Ollama settings from localStorage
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

  // Keyboard shortcut: Ctrl+K / Cmd+K opens the AI drawer from anywhere
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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
        defaultModel?: string;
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
        setOllamaMsg(json.reason ?? "Ollama unreachable — using built-in data-first engine.");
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
        setInput(`Populate my uploaded template "${file.name}" with live data and summarize key takeaways.`);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  async function sendQuestion(promptOverride?: string) {
    const q = (promptOverride ?? input).trim();
    if (!q || !selectedSiteId || loading) return;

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
          siteId: selectedSiteId,
          question: q,
          ollamaUrl,
          ollamaModel,
          ollamaApiKey: ollamaApiKey || undefined,
          templateFile: attached,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const json = (await res.json()) as {
        answer?: string;
        mode?: "LOCAL_LLM" | "DATA_FIRST_FALLBACK";
        model?: string;
        executionPlan?: ExecutionStep[];
        citations?: Array<{ source: string; dateRange: string; metric: string; value: string }>;
        webRca?: WebRcaResult | null;
        populatedTable?: PopulatedTable | null;
        error?: string;
      };

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: json.answer ?? json.error ?? "Unable to generate answer.",
          mode: json.mode,
          model: json.model,
          executionPlan: json.executionPlan,
          citations: json.citations,
          webRca: json.webRca,
          populatedTable: json.populatedTable,
        },
      ]);
      if (json.mode === "LOCAL_LLM") setOllamaStatus("online");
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
      {/* Floating Global Launcher (accessible from ANY screen) */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Ask O+ AI (Ollama + All APIs + Internet RCA + Template Upload) [Ctrl+K]"
          className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-slate-900 text-white text-xs font-semibold shadow-xl hover:bg-teal-700 transition-all cursor-pointer border border-slate-700"
        >
          <Sparkles className="h-4 w-4 text-teal-400" />
          <span>Ask O+ AI</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-teal-300 font-mono">
            Ctrl+K
          </span>
        </button>
      )}

      {/* Slide-Over Global AI Drawer */}
      {open && (
        <div className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-white border-l border-slate-200 shadow-2xl flex flex-col">
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-950 text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="h-7 w-7 rounded-lg bg-teal-500 text-slate-950 flex items-center justify-center shrink-0">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  O+ AI Analyst
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                      ollamaStatus === "online"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-slate-800 text-teal-300"
                    }`}
                  >
                    {ollamaStatus === "online" ? `Ollama · ${ollamaModel}` : "Ollama + Live APIs"}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  GSC · GA4 · Bing · AI Crawlers · Live Internet RCA · Templates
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

          {/* Site Selector Bar */}
          <div className="px-4 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs">
            <label className="flex items-center gap-2 flex-1 min-w-0">
              <span className="text-slate-500 font-medium shrink-0">Project:</span>
              <select
                value={selectedSiteId}
                onChange={(e) => setSelectedSiteId(e.target.value)}
                className="flex-1 min-w-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800"
              >
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.clientName} ({s.hostname})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => setMessages([])}
              className="text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Clear
            </button>
          </div>

          {/* Collapsible Ollama Connection Settings */}
          {showSettings && (
            <div className="p-3.5 border-b border-slate-200 bg-slate-50/90 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5 text-teal-600" /> Ollama Connection Settings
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
                    placeholder="http://localhost:11434 or https://ollama.yourdomain.com"
                    className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-mono"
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
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-mono"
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
                      placeholder="llama3.1 / qwen2.5 / mistral"
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-mono"
                    />
                  )}
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                  Optional Bearer / Auth Token (for remote Ollama proxy)
                </label>
                <input
                  type="password"
                  value={ollamaApiKey}
                  onChange={(e) => setOllamaApiKey(e.target.value)}
                  placeholder="Leave blank for local Ollama"
                  className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs"
                />
              </div>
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
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-teal-50/70 border border-teal-200 space-y-1.5 text-xs text-teal-950">
                  <div className="font-semibold flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-teal-700" />
                    Reverse-Engineering AI Analyst (Ollama + All APIs + Web RCA)
                  </div>
                  <p className="text-[11px] text-teal-900/85 leading-relaxed">
                    Ask any question — I automatically break it down, query GSC, GA4, Bing,
                    Insights, AI Crawlers, and live Google Search Status / Web RCA, or upload a
                    pre-made CSV/TSV/Markdown template to auto-fill with live data.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500 uppercase">
                    Try asking:
                  </div>
                  {QUICK_PROMPTS.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      onClick={() => sendQuestion(qp)}
                      className="w-full text-left p-2.5 rounded-lg border border-slate-200 hover:border-teal-400 hover:bg-teal-50/40 text-xs text-slate-700 transition-colors cursor-pointer"
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`space-y-2 ${m.role === "user" ? "pl-8" : "pr-2"}`}
                >
                  <div
                    className={`rounded-xl p-3 text-xs whitespace-pre-wrap leading-relaxed ${
                      m.role === "user"
                        ? "bg-slate-900 text-white ml-auto"
                        : "bg-slate-50 border border-slate-200 text-slate-800"
                    }`}
                  >
                    {m.templateName && (
                      <div className="mb-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-500/20 text-teal-200 text-[10px] font-medium">
                        <Paperclip className="h-3 w-3" /> Template: {m.templateName}
                      </div>
                    )}
                    <div>{m.content}</div>
                  </div>

                  {/* Execution Plan / Reverse-Engineered API Trace */}
                  {m.executionPlan && m.executionPlan.length > 0 && (
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1 text-[11px]">
                      <div className="font-semibold text-slate-600 text-[10px] uppercase">
                        APIs &amp; Sources Queried ({m.model})
                      </div>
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

                  {/* Live Internet RCA Links (Google Search Status + Google News External Events + Web) */}
                  {m.webRca &&
                    (m.webRca.googleIncidents.length > 0 ||
                      (m.webRca.googleNewsEvents?.length ?? 0) > 0 ||
                      m.webRca.webSnippets.length > 0) && (
                      <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-2.5 space-y-1 text-[11px]">
                        <div className="font-semibold text-indigo-900 flex items-center gap-1 text-[10px] uppercase">
                          <Globe className="h-3 w-3" /> Live Internet &amp; Google News RCA Sources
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
                              {inc.begin} · {inc.title}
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
                        {m.webRca.webSnippets.slice(0, 2).map((ws, idx) => (
                          <a
                            key={`ws-${idx}`}
                            href={ws.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 text-slate-700 hover:underline"
                          >
                            <span className="truncate">
                              [{ws.source}] {ws.title}
                            </span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ))}
                      </div>
                    )}

                  {/* Populated Uploaded Template Preview + Export */}
                  {m.populatedTable && (
                    <div className="rounded-xl border border-emerald-200 bg-white overflow-hidden shadow-2xs">
                      <div className="px-3 py-2 bg-emerald-50 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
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
                </div>
              ))
            )}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-teal-700 font-medium p-3 rounded-xl bg-teal-50 border border-teal-200">
                <Loader2 className="h-4 w-4 animate-spin" />
                Reverse-engineering question, querying APIs &amp; live internet RCA…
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
                placeholder="Ask anything, run drop RCA, or upload a template..."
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
