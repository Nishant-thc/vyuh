"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  Lightbulb,
  MessageSquare,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { DEMO_CLIENTS, type DemoClientDataset } from "@/lib/demo/demo-data";
import {
  DeltaChip,
  SourceDot,
  V4Card,
  V4KpiTile,
  V4TakeawaysCard,
} from "@/components/v4/primitives";
import {
  V4Donut,
  V4Funnel,
  V4RankedBars,
  V4SplitBar,
  V4TrendChart,
} from "@/components/v4/charts";
import { V4ComboChart } from "@/components/v4/V4ComboChart";
import { V4DetailDrawer, type DrawerRow } from "@/components/v4/V4DetailDrawer";
import { formatCompact, formatGscPropertyInfo } from "@/components/v4/format";

type AgencySection =
  | "clients"
  | "agency-insights"
  | "alerts"
  | "agency-reports"
  | "connect-sources"
  | "data-checks"
  | "mcp-hub"
  | "brand-presence";
type ClientTab =
  | "overview"
  | "search"
  | "analytics"
  | "bing"
  | "crawlers"
  | "ai"
  | "keywords"
  | "insights"
  | "reports"
  | "settings";

function VyuhDottedLogo() {
  const dots = [
    [2, 2],
    [18, 2],
    [4, 7],
    [16, 7],
    [6, 12],
    [14, 12],
    [8, 17],
    [12, 17],
    [10, 21],
  ];
  return (
    <svg width="22" height="24" viewBox="0 0 22 24" aria-hidden="true" className="shrink-0">
      {dots.map(([cx, cy], idx) => (
        <circle
          key={idx}
          cx={cx}
          cy={cy}
          r={idx === dots.length - 1 ? 2.3 : 1.9}
          fill={idx === dots.length - 1 ? "#0D7A5F" : "#182321"}
        />
      ))}
    </svg>
  );
}

interface DrawerConfig {
  title: string;
  comparisonLabel: string;
  sourceLabel: string;
  tag: "SEO" | "AEO" | "GEO" | "CRO" | "TECH";
  whyItMatters: string;
  nextStep: string;
  rows: DrawerRow[];
}

export function VyuhDemoDashboard() {
  const [viewMode, setViewMode] = useState<"client" | "agency">("client");
  const [agencySection, setAgencySection] = useState<AgencySection>("clients");
  const [selectedClientId, setSelectedClientId] = useState<string>(DEMO_CLIENTS[0].siteId);
  const [activeTab, setActiveTab] = useState<ClientTab>("overview");
  const [searchViewMode, setSearchViewMode] = useState<"insights" | "performance">("insights");
  const [kwSubTab, setKwSubTab] = useState<"insights" | "topics" | "keywords" | "prompts">("insights");
  const [insightLane, setInsightLane] = useState<"All" | "Grow" | "Protect" | "AI-first" | "Done">("All");
  const [alertFilter, setAlertFilter] = useState<"all" | "positive" | "negative">("all");
  const [checksAccordionOpen, setChecksAccordionOpen] = useState(false);

  // Reports spreadsheet state
  const [selectedGroupId, setSelectedGroupId] = useState<string>(DEMO_CLIENTS[0].trackedGroups[0].id);
  const [reportCadence, setReportCadence] = useState<"weekly" | "monthly">("weekly");
  const [reportMetric, setReportMetric] = useState<"clicks" | "impressions" | "top10" | "conversions">("clicks");
  const [copiedCsv, setCopiedCsv] = useState(false);

  // Drawer & Ask Vyuh state
  const [drawer, setDrawer] = useState<DrawerConfig | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);

  const client: DemoClientDataset = useMemo(
    () => DEMO_CLIENTS.find((c) => c.siteId === selectedClientId) ?? DEMO_CLIENTS[0],
    [selectedClientId]
  );

  const gscPropInfo = formatGscPropertyInfo(client.gscProperty);

  const activeGroup = useMemo(() => {
    return client.trackedGroups.find((g) => g.id === selectedGroupId) ?? client.trackedGroups[0];
  }, [client, selectedGroupId]);

  const handleSelectClient = (siteId: string, tab: ClientTab = "overview") => {
    const next = DEMO_CLIENTS.find((c) => c.siteId === siteId) ?? DEMO_CLIENTS[0];
    setSelectedClientId(siteId);
    setSelectedGroupId(next.trackedGroups[0].id);
    setViewMode("client");
    setActiveTab(tab);
    setChatHistory([]);
  };

  const openQueryChangesDrawer = (title: string, filterFn?: (q: DemoClientDataset["queries"][0]) => boolean) => {
    const filtered = filterFn ? client.queries.filter(filterFn) : client.queries;
    setDrawer({
      title,
      comparisonLabel: "Last 28d vs prev 28d",
      sourceLabel: "GSC + Vyuh Classification",
      tag: "SEO",
      whyItMatters: `Where the changes are happening across ${client.clientName}'s queries and silos.`,
      nextStep: "Prioritise striking-distance non-branded queries with high impressions and commercial intent.",
      rows: filtered.map((q, idx) => ({
        id: `${q.query}-${idx}`,
        label: q.query,
        segment: `${q.silo} · ${q.intent} · ${q.archetype}`,
        before: q.previousClicks,
        now: q.clicks,
        unit: "clicks",
      })),
    });
  };

  const openPageChangesDrawer = (title: string, tag: "SEO" | "AEO" | "GEO" | "CRO" | "TECH" = "SEO") => {
    setDrawer({
      title,
      comparisonLabel: "Last 28d vs prev 28d",
      sourceLabel: "GSC + GA4 + Cloudflare",
      tag,
      whyItMatters: "Page-level breakdown showing which URLs drove gains, declines, and AI crawler reads.",
      nextStep: "Inspect top declining URLs for 4xx/redirect issues and refresh schema/FAQ blocks on rising pages.",
      rows: client.pages.map((p) => ({
        id: p.url,
        label: p.url,
        segment: `${p.silo} · HTTP ${p.status} · ${p.aiReads} AI reads`,
        before: p.previousClicks,
        now: p.clicks,
        unit: "clicks",
      })),
    });
  };

  const buildDemoAnswer = (question: string) => {
    const qLower = question.toLowerCase();
    const topRising = [...client.queries].sort((a, b) => b.clicks - b.previousClicks - (a.clicks - a.previousClicks))[0];
    const topDeclining = [...client.pages].sort((a, b) => a.clicks - a.previousClicks - (b.clicks - b.previousClicks))[0];
    const topPrompt = client.prompts[0];

    if (qLower.includes("why") || qLower.includes("traffic") || qLower.includes("moved")) {
      return `For ${client.clientName} (${client.periodLine}), net organic clicks moved ${client.whyItMoved.netDelta >= 0 ? "+" : ""}${formatCompact(client.whyItMoved.netDelta)} (${client.kpis.googleClicksDelta >= 0 ? "+" : ""}${client.kpis.googleClicksDelta}%): Demand contributed ${client.whyItMoved.demand >= 0 ? "+" : ""}${formatCompact(client.whyItMoved.demand)}, CTR ${client.whyItMoved.ctr >= 0 ? "+" : ""}${formatCompact(client.whyItMoved.ctr)}, and Ranking ${client.whyItMoved.ranking >= 0 ? "+" : ""}${formatCompact(client.whyItMoved.ranking)}.\n\nBiggest mover query: "${topRising.query}" (${topRising.previousClicks} -> ${topRising.clicks} clicks, pos ${topRising.position}).\nWatch URL: ${topDeclining.url} (${topDeclining.previousClicks} -> ${topDeclining.clicks} clicks, HTTP ${topDeclining.status}).`;
    }
    if (qLower.includes("ai") || qLower.includes("prompt") || qLower.includes("geo") || qLower.includes("aeo")) {
      return `${client.clientName} recorded ${formatCompact(client.kpis.aiBotReads)} AI bot reads (${client.kpis.aiBotReadsDelta >= 0 ? "+" : ""}${client.kpis.aiBotReadsDelta}%) and ${formatCompact(client.kpis.aiVisits)} GA4 AI referral visits (${client.kpis.aiVisitsDelta >= 0 ? "+" : ""}${client.kpis.aiVisitsDelta}%).\n\nTop Prompt Opportunity: "${topPrompt.prompt}" derived from "${topPrompt.sourceQuery}" (${formatCompact(topPrompt.impressions)} impressions, ${topPrompt.stage} stage). Target page: ${topPrompt.targetPage ?? "Missing dedicated page — recommend creating one"}.`;
    }
    if (qLower.includes("quick") || qLower.includes("priority") || qLower.includes("today") || qLower.includes("do")) {
      const topInsight = client.insights[0];
      return `Top priority for ${client.clientName}: [${topInsight.tag} · ${topInsight.effort}] ${topInsight.title} (${topInsight.metricLabel}).\n\nWhy: ${topInsight.whyItMatters}\nNext actions:\n1. ${topInsight.steps[0]}\n2. ${topInsight.steps[1] ?? "Track impact in Week-on-Week Report."}`;
    }
    return `${client.clientName} snapshot (${client.periodLine}):\n• Google Clicks: ${formatCompact(client.kpis.googleClicks)} (${client.kpis.googleClicksDelta >= 0 ? "+" : ""}${client.kpis.googleClicksDelta}%)\n• Organic Sessions: ${formatCompact(client.kpis.organicSessions)} (${client.kpis.sessionsDelta >= 0 ? "+" : ""}${client.kpis.sessionsDelta}%)\n• ${client.keyEventLabel}: ${formatCompact(client.kpis.keyEvents)} (${client.kpis.keyEventsDelta >= 0 ? "+" : ""}${client.kpis.keyEventsDelta}%)\n• Health Score: ${client.kpis.healthScore}/100 · Scores: SEO ${client.visibilityScores.seo} / AEO ${client.visibilityScores.aeo} / GEO ${client.visibilityScores.geo}.`;
  };

  const handleSendChat = (promptText?: string) => {
    const text = (promptText ?? chatInput).trim();
    if (!text) return;
    const reply = buildDemoAnswer(text);
    setChatHistory((prev) => [...prev, { role: "user", text }, { role: "assistant", text: reply }]);
    if (!promptText) setChatInput("");
  };

  const exportTrackedCsv = (copyOnly: boolean) => {
    const cols = reportCadence === "weekly" ? activeGroup.weeklyCols : activeGroup.monthlyCols;
    const header = ["Period", "Date Range", "Clicks", "Impressions", "Top-10 Keywords", client.keyEventLabel].join(
      copyOnly ? "\t" : ","
    );
    const lines = cols.map((c) =>
      [c.label, c.range, c.clicks, c.impressions, c.top10, c.conversions].join(copyOnly ? "\t" : ",")
    );
    const payload = [header, ...lines].join("\n");
    if (copyOnly) {
      navigator.clipboard?.writeText(payload);
      setCopiedCsv(true);
      setTimeout(() => setCopiedCsv(false), 1800);
      return;
    }
    const blob = new Blob([payload], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${client.siteId}-${activeGroup.id}-${reportCadence}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Derived agency rollups
  const agencyTotals = useMemo(() => {
    const clicks = DEMO_CLIENTS.reduce((s, c) => s + c.kpis.googleClicks, 0);
    const sessions = DEMO_CLIENTS.reduce((s, c) => s + c.kpis.organicSessions, 0);
    const aiVisits = DEMO_CLIENTS.reduce((s, c) => s + c.kpis.aiVisits, 0);
    const keyEvents = DEMO_CLIENTS.reduce((s, c) => s + c.kpis.keyEvents, 0);
    return { clicks, sessions, aiVisits, keyEvents };
  }, []);

  const allAgencyAlerts = useMemo(() => {
    return DEMO_CLIENTS.flatMap((c) =>
      c.takeaways.map((t, i) => ({
        id: `${c.siteId}-${i}`,
        siteId: c.siteId,
        clientName: c.clientName,
        hostname: c.hostname,
        type: t.type,
        text: t.text,
      }))
    );
  }, []);

  const filteredInsights = useMemo(() => {
    return client.insights.filter((ins) => insightLane === "All" || ins.lane === insightLane);
  }, [client.insights, insightLane]);

  const nonBrandedShare = useMemo(() => {
    const nb = client.queries.filter((q) => !q.isBranded).reduce((s, q) => s + q.clicks, 0);
    const br = client.queries.filter((q) => q.isBranded).reduce((s, q) => s + q.clicks, 0);
    return { nb, br };
  }, [client.queries]);

  const intentBuckets = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of client.queries) {
      map.set(q.intent, (map.get(q.intent) ?? 0) + q.impressions);
    }
    const colors: Record<string, string> = {
      Learn: "#0D7A5F",
      Compare: "#4F46E5",
      Buy: "#D97706",
      Brand: "#64748B",
    };
    return Array.from(map.entries()).map(([label, value]) => ({
      label,
      value,
      color: colors[label] ?? "#94A3B8",
    }));
  }, [client.queries]);

  const clientTabs: Array<{ id: ClientTab; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "search", label: "Search" },
    { id: "analytics", label: "Analytics" },
    { id: "bing", label: "Bing" },
    { id: "crawlers", label: "Crawlers" },
    { id: "ai", label: "AI" },
    { id: "keywords", label: "Keywords & Prompts" },
    { id: "insights", label: "Insights" },
    { id: "reports", label: "Reports" },
    { id: "settings", label: "Settings" },
  ];

  const allChecksAuditList = [
    { name: "Striking-distance queries (Pos 4-20)", status: "Flagged", count: `${client.queries.filter((q) => q.position >= 4 && q.position <= 20).length} queries` },
    { name: "HTTP 4xx/5xx URLs hit by bots", status: client.pages.some((p) => p.status >= 400) ? "Action needed" : "Passed", count: `${client.pages.filter((p) => p.status >= 400).length} URLs` },
    { name: "AI Bot 403 / WAF blocks", status: client.kpis.botErrorRate > 3 ? "Action needed" : "Healthy", count: `${client.kpis.botErrorRate}% error rate` },
    { name: "GSC vs Bing position divergence", status: "Checked", count: `${client.queries.filter((q) => q.bingPosition !== null).length} matched` },
    { name: "Unmatched high-impression Prompt gaps", status: "Flagged", count: `${client.prompts.filter((p) => !p.targetPage).length} gaps` },
    { name: "GA4 landing page conversion outliers", status: "Checked", count: `${client.pages.length} top URLs` },
    { name: "Branded vs Non-branded dependency", status: "Checked", count: `${Math.round((nonBrandedShare.nb / Math.max(1, nonBrandedShare.nb + nonBrandedShare.br)) * 100)}% non-branded` },
    { name: "Provisional 48h GSC window isolation", status: "Protected", count: "Last 2 days marked" },
  ];

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#182321] flex flex-col lg:flex-row rounded-xl border border-[#E4E8E6] overflow-hidden shadow-xs">
      {/* Left Sidebar */}
      <aside className="w-full lg:w-60 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#E4E8E6] flex flex-col justify-between p-4 gap-5">
        <div className="space-y-5">
          {/* Brand + Demo Badge */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <VyuhDottedLogo />
              <div>
                <div className="text-sm font-bold tracking-tight text-[#182321]">VYUH</div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#0D7A5F]">
                  Presentation Demo
                </div>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-[#0D7A5F] border border-emerald-200">
              Live Sample
            </span>
          </div>

          {/* Agency Section */}
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] px-2 mb-1.5">
              Agency
            </div>
            <nav className="space-y-0.5 text-xs">
              {(
                [
                  { id: "clients", label: "Clients", icon: Building2 },
                  { id: "agency-insights", label: "Agency Insights", icon: Lightbulb },
                  { id: "alerts", label: "Alerts", icon: AlertTriangle },
                  { id: "agency-reports", label: "Reports", icon: FileSpreadsheet },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = viewMode === "agency" && agencySection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setViewMode("agency");
                      setAgencySection(item.id);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg font-medium transition-colors ${
                      active
                        ? "bg-[#182321] text-white"
                        : "text-[#334155] hover:bg-[#F1F4F3]"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="w-3.5 h-3.5" />
                      {item.label}
                    </span>
                    {item.id === "alerts" && (
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${active ? "bg-white/20 text-white" : "bg-rose-50 text-rose-700"}`}>
                        {allAgencyAlerts.filter((a) => a.type !== "good").length}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Setup Section */}
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] px-2 mb-1.5">
              Setup &amp; Platform
            </div>
            <nav className="space-y-0.5 text-xs">
              {(
                [
                  { id: "connect-sources", label: "Connect Sources" },
                  { id: "data-checks", label: "Data Checks" },
                  { id: "mcp-hub", label: "MCP Hub (Claude)" },
                  { id: "brand-presence", label: "Brand Presence" },
                ] as const
              ).map((item) => {
                const active = viewMode === "agency" && agencySection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setViewMode("agency");
                      setAgencySection(item.id);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
                      active
                        ? "bg-[#182321] text-white"
                        : "text-[#334155] hover:bg-[#F1F4F3]"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Demo Clients Switcher */}
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] px-2 mb-1.5">
              Portfolio Clients ({DEMO_CLIENTS.length})
            </div>
            <div className="space-y-1">
              {DEMO_CLIENTS.map((c) => {
                const active = viewMode === "client" && c.siteId === client.siteId;
                return (
                  <button
                    key={c.siteId}
                    type="button"
                    onClick={() => handleSelectClient(c.siteId, "overview")}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors ${
                      active
                        ? "bg-[#F0FBF7] border-[#0D7A5F]/40 text-[#182321]"
                        : "bg-transparent border-transparent hover:bg-[#F1F4F3] text-[#334155]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold truncate">{c.clientName}</span>
                      <DeltaChip deltaPct={c.kpis.googleClicksDelta} />
                    </div>
                    <div className="text-[10px] text-[#64748B] truncate mt-0.5">
                      {c.industry} · {c.country}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom CTA */}
        <div className="pt-3 border-t border-[#E4E8E6] space-y-2">
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-[#0D7A5F] text-white text-xs font-semibold hover:bg-[#09614B] transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Ask Vyuh (Demo AI)
          </button>
          <Link
            href="/signup"
            className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E8E6] text-[11px] font-medium text-[#334155] hover:bg-[#F7F8FA]"
          >
            Connect Real Workspace
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="bg-white border-b border-[#E4E8E6] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          {viewMode === "client" ? (
            <>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-base font-bold text-[#182321] truncate">{client.clientName}</h1>
                  <span className="text-xs text-[#64748B]">{client.hostname}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      gscPropInfo.isDomain
                        ? "bg-emerald-50 text-[#0D7A5F] border-emerald-200"
                        : "bg-indigo-50 text-indigo-700 border-indigo-200"
                    }`}
                  >
                    {gscPropInfo.kind}: {client.gscProperty}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-[#64748B]">
                  <span>{client.periodLine}</span>
                  <span className="inline-flex items-center gap-1"><SourceDot source="gsc" /> GSC</span>
                  <span className="inline-flex items-center gap-1"><SourceDot source="ga4" /> GA4</span>
                  <span className="inline-flex items-center gap-1"><SourceDot source="bing" /> Bing</span>
                  <span className="inline-flex items-center gap-1"><SourceDot source="cloudflare" /> Cloudflare</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F7F8FA] border border-[#E4E8E6] text-[11px]">
                  <span className="text-[#64748B]">SEO</span>
                  <span className="font-bold text-[#0D7A5F]">{client.visibilityScores.seo}</span>
                  <span className="text-[#CBD5E1]">|</span>
                  <span className="text-[#64748B]">AEO</span>
                  <span className="font-bold text-[#4F46E5]">{client.visibilityScores.aeo}</span>
                  <span className="text-[#CBD5E1]">|</span>
                  <span className="text-[#64748B]">GEO</span>
                  <span className="font-bold text-[#D97706]">{client.visibilityScores.geo}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setChatOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#182321] text-white text-xs font-medium hover:bg-[#2B3A37]"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Ask Vyuh
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between w-full">
              <div>
                <h1 className="text-base font-bold text-[#182321]">
                  {agencySection === "clients" && "Agency Portfolio — All Clients"}
                  {agencySection === "agency-insights" && "Agency Cross-Client Insights"}
                  {agencySection === "alerts" && "Portfolio Radar Alerts"}
                  {agencySection === "agency-reports" && "Agency Scheduled & Tracked Reports"}
                  {agencySection === "connect-sources" && "Connect Sources — Unified 1-Click & Property Matrix"}
                  {agencySection === "data-checks" && "Platform Data Checks & Sync Health"}
                  {agencySection === "mcp-hub" && "MCP Hub — Connect Claude in 1 Click"}
                  {agencySection === "brand-presence" && "Brand Presence — GBP, Reviews & Citations"}
                </h1>
                <p className="text-xs text-[#64748B]">
                  4 active demo accounts · Combined 28-day snapshot (Nov 16 – Dec 13, 2026)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D7A5F] text-white text-xs font-medium"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Ask Vyuh
              </button>
            </div>
          )}
        </header>

        {/* Client Horizontal Tabs */}
        {viewMode === "client" && (
          <div className="bg-white border-b border-[#E4E8E6] px-5 flex items-center gap-1 overflow-x-auto">
            {clientTabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                    active
                      ? "border-[#0D7A5F] text-[#0D7A5F] font-semibold"
                      : "border-transparent text-[#64748B] hover:text-[#182321]"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Workspace Body */}
        <main className="p-5 space-y-5 flex-1">
          {/* ==================== AGENCY VIEWS ==================== */}
          {viewMode === "agency" && agencySection === "clients" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <V4KpiTile label="Portfolio Google Clicks" value={formatCompact(agencyTotals.clicks)} deltaPct={13.2} source="gsc" />
                <V4KpiTile label="Portfolio Organic Sessions" value={formatCompact(agencyTotals.sessions)} deltaPct={9.6} source="ga4" />
                <V4KpiTile label="Portfolio Key Events" value={formatCompact(agencyTotals.keyEvents)} deltaPct={14.8} source="ga4" />
                <V4KpiTile label="Portfolio AI Referrals" value={formatCompact(agencyTotals.aiVisits)} deltaPct={34.5} source="ai" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2">
                  <V4Card
                    title="Industry Mix & Fastest Growing Verticals"
                    footerText="Where agency search demand is expanding across connected clients"
                    source="combined"
                  >
                    <V4RankedBars
                      rows={DEMO_CLIENTS.map((c) => ({
                        label: `${c.industry} (${c.clientName})`,
                        value: c.kpis.googleClicks,
                        displayValue: `${formatCompact(c.kpis.googleClicks)} clicks`,
                        deltaPct: c.kpis.googleClicksDelta,
                        highlight: c.kpis.googleClicksDelta < 0,
                      }))}
                    />
                  </V4Card>
                </div>

                <V4Card
                  title="SEO & AEO Industry Pulse"
                  footerText="Live strategic signals affecting client portfolios"
                  source="ai"
                >
                  <div className="space-y-2.5 text-xs">
                    <div className="p-2.5 rounded-lg bg-[#F7F8FA] border border-[#E4E8E6]">
                      <div className="font-semibold text-[#182321]">AI Overviews expanding on &quot;vs / best&quot; queries</div>
                      <p className="text-[#64748B] mt-0.5">
                        B2B SaaS &amp; Health accounts show +28–44% AI bot reads when comparison tables include structured schema.
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#F7F8FA] border border-[#E4E8E6]">
                      <div className="font-semibold text-[#182321]">Bing Webmaster AI citation attribution</div>
                      <p className="text-[#64748B] mt-0.5">
                        IndexNow-enabled pages in Energy &amp; D2C Jewellery receive faster Bingbot re-crawls within 48 hours.
                      </p>
                    </div>
                  </div>
                </V4Card>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {DEMO_CLIENTS.map((c) => {
                  const pInfo = formatGscPropertyInfo(c.gscProperty);
                  return (
                    <div
                      key={c.siteId}
                      onClick={() => handleSelectClient(c.siteId, "overview")}
                      className="bg-white border border-[#E4E8E6] rounded-xl p-4 hover:border-[#0D7A5F] transition-colors cursor-pointer space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-bold text-[#182321]">{c.clientName}</h3>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#F1F4F3] text-[#334155] font-medium">
                              {c.industry}
                            </span>
                          </div>
                          <div className="text-xs text-[#64748B] mt-0.5">
                            {c.hostname} · {pInfo.kind}
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-[#0D7A5F]">
                          Health {c.kpis.healthScore}/100
                        </span>
                      </div>

                      <div className="grid grid-cols-4 gap-2 pt-2 border-t border-[#F1F4F3] text-xs">
                        <div>
                          <div className="text-[10px] text-[#64748B]">Clicks</div>
                          <div className="font-bold">{formatCompact(c.kpis.googleClicks)}</div>
                          <DeltaChip deltaPct={c.kpis.googleClicksDelta} />
                        </div>
                        <div>
                          <div className="text-[10px] text-[#64748B]">Sessions</div>
                          <div className="font-bold">{formatCompact(c.kpis.organicSessions)}</div>
                          <DeltaChip deltaPct={c.kpis.sessionsDelta} />
                        </div>
                        <div>
                          <div className="text-[10px] text-[#64748B]">{c.keyEventLabel}</div>
                          <div className="font-bold">{formatCompact(c.kpis.keyEvents)}</div>
                          <DeltaChip deltaPct={c.kpis.keyEventsDelta} />
                        </div>
                        <div>
                          <div className="text-[10px] text-[#64748B]">AI Visits</div>
                          <div className="font-bold">{formatCompact(c.kpis.aiVisits)}</div>
                          <DeltaChip deltaPct={c.kpis.aiVisitsDelta} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {viewMode === "agency" && agencySection === "agency-insights" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {DEMO_CLIENTS.flatMap((c) =>
                c.insights.slice(0, 2).map((ins) => (
                  <div
                    key={`${c.siteId}-${ins.id}`}
                    onClick={() => handleSelectClient(c.siteId, "insights")}
                    className="cursor-pointer h-full"
                  >
                    <V4Card
                      title={`${c.clientName}: ${ins.title}`}
                      footerText={`${ins.tag} · ${ins.effort} effort · ${ins.sureness}`}
                      source={ins.vyuhOnly ? "combined" : "gsc"}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-xs text-[#475569]">{ins.whyItMatters}</p>
                        <span className="shrink-0 px-2.5 py-1 rounded-lg bg-[#F0FBF7] text-[#0D7A5F] text-xs font-bold">
                          {ins.metricLabel}
                        </span>
                      </div>
                    </V4Card>
                  </div>
                ))
              )}
            </div>
          )}

          {viewMode === "agency" && agencySection === "alerts" && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                {(["all", "positive", "negative"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setAlertFilter(f)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize border ${
                      alertFilter === f
                        ? "bg-[#182321] text-white border-[#182321]"
                        : "bg-white text-[#475569] border-[#E4E8E6]"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {allAgencyAlerts
                  .filter((a) => {
                    if (alertFilter === "positive") return a.type === "good";
                    if (alertFilter === "negative") return a.type !== "good";
                    return true;
                  })
                  .map((a) => (
                    <div
                      key={a.id}
                      onClick={() => handleSelectClient(a.siteId, "overview")}
                      className="cursor-pointer h-full"
                    >
                      <V4Card
                        title={a.clientName}
                        footerText={a.hostname}
                        source="combined"
                      >
                        <div className="flex items-start justify-between gap-3 text-xs">
                          <span className="text-[#334155]">{a.text}</span>
                          <span
                            className={`shrink-0 px-2 py-0.5 rounded-full font-semibold ${
                              a.type === "good"
                                ? "bg-emerald-50 text-[#0D7A5F]"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            {a.type === "good" ? "Positive" : "Attention"}
                          </span>
                        </div>
                      </V4Card>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {viewMode === "agency" && agencySection === "agency-reports" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {DEMO_CLIENTS.flatMap((c) =>
                c.trackedGroups.map((g) => (
                  <div
                    key={`${c.siteId}-${g.id}`}
                    onClick={() => {
                      setSelectedClientId(c.siteId);
                      setSelectedGroupId(g.id);
                      setViewMode("client");
                      setActiveTab("reports");
                    }}
                    className="cursor-pointer h-full"
                  >
                    <V4Card
                      title={`${c.clientName} — ${g.name}`}
                      footerText={`${g.type} Tracked Group (${g.count} items) · WoW & MoM ready`}
                      source="combined"
                    >
                      <div className="flex items-center justify-between text-xs text-[#475569]">
                        <span>Latest Week: {formatCompact(g.weeklyCols[3].clicks)} clicks</span>
                        <span className="text-[#0D7A5F] font-semibold">Open Spreadsheet →</span>
                      </div>
                    </V4Card>
                  </div>
                ))
              )}
            </div>
          )}

          {viewMode === "agency" && agencySection === "connect-sources" && (
            <V4Card
              title="Connected Accounts & Property Matrix"
              footerText="1-click Google (GSC + GA4), Bing Webmaster, and Cloudflare access across every client"
              source="combined"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[#64748B] border-b border-[#E4E8E6]">
                      <th className="py-2 pr-3">Client</th>
                      <th className="py-2 pr-3">GSC Property (Domain / URL)</th>
                      <th className="py-2 pr-3">GA4 Property</th>
                      <th className="py-2 pr-3">Bing Webmaster</th>
                      <th className="py-2">Cloudflare</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F4F3]">
                    {DEMO_CLIENTS.map((c) => (
                      <tr key={c.siteId} className="hover:bg-[#F7F8FA]">
                        <td className="py-2.5 pr-3 font-semibold">{c.clientName}</td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-[#0D7A5F]">{c.gscProperty}</td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{c.ga4Property}</td>
                        <td className="py-2.5 pr-3 font-mono text-[11px]">{c.bingProperty}</td>
                        <td className="py-2.5">
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#0D7A5F] text-[10px] font-semibold">
                            Synced
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </V4Card>
          )}

          {viewMode === "agency" && agencySection === "data-checks" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {DEMO_CLIENTS.map((c) => (
                <V4Card
                  key={c.siteId}
                  title={`${c.clientName} — Sync & Data Integrity`}
                  footerText="GSC, GA4, Bing & Cloudflare reconciliation"
                  source="combined"
                >
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#64748B]">GSC 60-day history &amp; provisional 48h tag</span>
                      <span className="font-semibold text-[#0D7A5F]">Healthy</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#64748B]">GA4 landing-page channel join</span>
                      <span className="font-semibold text-[#0D7A5F]">Healthy</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#64748B]">Cloudflare AI bot logs</span>
                      <span className="font-semibold text-[#0D7A5F]">{formatCompact(c.kpis.aiBotReads)} reads</span>
                    </div>
                  </div>
                </V4Card>
              ))}
            </div>
          )}

          {viewMode === "agency" && agencySection === "mcp-hub" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <V4Card
                title="1. Your Agency MCP Connector"
                footerText="Single OAuth 2.1 + PKCE endpoint for Claude, Cursor & ChatGPT"
                source="ai"
              >
                <div className="space-y-3 text-xs">
                  <p className="text-[#475569]">
                    Every agency gets one unified MCP URL with server-side portfolio authorization across all connected clients:
                  </p>
                  <div className="p-3 rounded-lg bg-[#182321] text-[#F7F8FA] font-mono text-[11px] break-all">
                    https://vyuh.ai/api/mcp/vyuh_agency_demo_connector_9f4a
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-[#0D7A5F] font-semibold">GSC + GA4 + Bing + Cloudflare</span>
                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">Semantic Layer Grounded</span>
                  </div>
                </div>
              </V4Card>
              <V4Card
                title="2. Connect with Claude in 3 Steps"
                footerText="Works in Claude Desktop & Claude.ai Web Connectors"
                source="combined"
              >
                <ol className="space-y-2 text-xs text-[#334155] list-decimal list-inside">
                  <li>Open <strong>Claude → Settings → Connectors → Add custom connector</strong>.</li>
                  <li>Paste your Vyuh Agency MCP URL above and click <strong>Connect</strong>.</li>
                  <li>Ask Claude: <em>&ldquo;Compare Nayara Energy vs Kestrel Cloud AI visibility and give me this week&apos;s top 3 quick wins.&rdquo;</em></li>
                </ol>
              </V4Card>
            </div>
          )}

          {viewMode === "agency" && agencySection === "brand-presence" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {DEMO_CLIENTS.map((c) => (
                <V4Card
                  key={c.siteId}
                  title={`${c.clientName} — Local & Brand Presence`}
                  footerText={`${c.country} · Branded & Local pack visibility`}
                  source="gsc"
                >
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-[10px] text-[#64748B]">SEO Score</div>
                      <div className="text-base font-bold text-[#0D7A5F]">{c.visibilityScores.seo}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#64748B]">AEO Score</div>
                      <div className="text-base font-bold text-[#4F46E5]">{c.visibilityScores.aeo}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#64748B]">GEO Score</div>
                      <div className="text-base font-bold text-[#D97706]">{c.visibilityScores.geo}</div>
                    </div>
                  </div>
                </V4Card>
              ))}
            </div>
          )}

          {/* ==================== CLIENT: OVERVIEW ==================== */}
          {viewMode === "client" && activeTab === "overview" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2">
                  <V4TakeawaysCard items={client.takeaways} />
                </div>
                <div onClick={() => openQueryChangesDrawer("Where click changes happened")} className="cursor-pointer h-full">
                  <V4Card
                    title="Why Clicks Moved"
                    footerText="Vyuh decomposition (last 28d vs prev 28d) · Click to inspect"
                    source="combined"
                  >
                    <div className="space-y-2.5 text-xs">
                      <div className="flex items-center justify-between py-1 border-b border-[#F1F4F3]">
                        <span className="text-[#64748B]">Net click change</span>
                        <span className="font-bold text-[#182321]">
                          {client.whyItMoved.netDelta >= 0 ? "+" : ""}
                          {formatCompact(client.whyItMoved.netDelta)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#475569]">Search demand shift</span>
                        <span className="font-semibold text-[#0D7A5F]">
                          {client.whyItMoved.demand >= 0 ? "+" : ""}
                          {formatCompact(client.whyItMoved.demand)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#475569]">CTR / SERP crowding</span>
                        <span className={`font-semibold ${client.whyItMoved.ctr >= 0 ? "text-[#0D7A5F]" : "text-rose-600"}`}>
                          {client.whyItMoved.ctr >= 0 ? "+" : ""}
                          {formatCompact(client.whyItMoved.ctr)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#475569]">Ranking position effect</span>
                        <span className={`font-semibold ${client.whyItMoved.ranking >= 0 ? "text-[#0D7A5F]" : "text-rose-600"}`}>
                          {client.whyItMoved.ranking >= 0 ? "+" : ""}
                          {formatCompact(client.whyItMoved.ranking)}
                        </span>
                      </div>
                    </div>
                  </V4Card>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div onClick={() => openQueryChangesDrawer("Google Clicks by Query")} className="cursor-pointer">
                  <V4KpiTile
                    label="Google Clicks"
                    value={formatCompact(client.kpis.googleClicks)}
                    deltaPct={client.kpis.googleClicksDelta}
                    source="gsc"
                    sparkline={client.dailySeries.map((d) => d.clicks)}
                  />
                </div>
                <div onClick={() => openPageChangesDrawer("Organic Sessions by Landing Page", "CRO")} className="cursor-pointer">
                  <V4KpiTile
                    label="Organic Sessions"
                    value={formatCompact(client.kpis.organicSessions)}
                    deltaPct={client.kpis.sessionsDelta}
                    source="ga4"
                    sparkline={client.dailySeries.map((d) => d.sessions)}
                  />
                </div>
                <div onClick={() => openPageChangesDrawer(`${client.keyEventLabel} by Page`, "CRO")} className="cursor-pointer">
                  <V4KpiTile
                    label={client.keyEventLabel}
                    value={formatCompact(client.kpis.keyEvents)}
                    deltaPct={client.kpis.keyEventsDelta}
                    source="ga4"
                  />
                </div>
                <div onClick={() => setActiveTab("ai")} className="cursor-pointer">
                  <V4KpiTile
                    label="AI Referral Visits"
                    value={formatCompact(client.kpis.aiVisits)}
                    deltaPct={client.kpis.aiVisitsDelta}
                    source="ai"
                  />
                </div>
              </div>

              <V4Card
                title="Search Clicks vs Organic Sessions (28 Days)"
                footerText="GSC daily clicks compared against GA4 organic sessions · Provisional 48h window shaded"
                source="combined"
              >
                <V4ComboChart
                  series={client.dailySeries.map((d) => ({
                    date: d.date,
                    clicks: d.clicks,
                    sessions: d.sessions,
                    isProvisional: d.isProvisional,
                    eventLabel: d.eventLabel,
                  }))}
                />
              </V4Card>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <V4Card
                  title="Where Changes Are Happening (Topic Silos)"
                  footerText="Topic silos ordered by current organic clicks"
                  source="gsc"
                >
                  <V4RankedBars
                    rows={client.silos.map((s) => {
                      const diff = s.clicks - s.prevClicks;
                      return {
                        label: `${s.label} (${s.pages} pages)`,
                        value: s.clicks,
                        displayValue: `${formatCompact(s.clicks)} (${diff >= 0 ? "+" : ""}${formatCompact(diff)})`,
                        highlight: diff < 0,
                      };
                    })}
                  />
                </V4Card>

                <V4Card
                  title="Top Priority Actions"
                  footerText="Ranked by impact and effort across GSC, GA4, Bing & Cloudflare"
                  source="combined"
                >
                  <div className="space-y-2.5">
                    {client.insights.slice(0, 3).map((ins) => (
                      <div
                        key={ins.id}
                        onClick={() => setActiveTab("insights")}
                        className="p-2.5 rounded-lg border border-[#E4E8E6] hover:border-[#0D7A5F] cursor-pointer flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                            <span className="px-1.5 py-0.5 rounded bg-[#F1F4F3] text-[#182321]">{ins.tag}</span>
                            {ins.vyuhOnly && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-[#0D7A5F]">Vyuh-Only</span>
                            )}
                            <span className="text-[#64748B]">{ins.effort}</span>
                          </div>
                          <div className="text-xs font-semibold text-[#182321] truncate mt-1">{ins.title}</div>
                        </div>
                        <span className="shrink-0 text-xs font-bold text-[#0D7A5F]">{ins.metricLabel}</span>
                      </div>
                    ))}
                  </div>
                </V4Card>
              </div>
            </div>
          )}

          {/* ==================== CLIENT: SEARCH ==================== */}
          {viewMode === "client" && activeTab === "search" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-lg bg-white border border-[#E4E8E6] p-0.5">
                  <button
                    type="button"
                    onClick={() => setSearchViewMode("insights")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                      searchViewMode === "insights" ? "bg-[#182321] text-white" : "text-[#64748B]"
                    }`}
                  >
                    Insights view
                  </button>
                  <button
                    type="button"
                    onClick={() => setSearchViewMode("performance")}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                      searchViewMode === "performance" ? "bg-[#182321] text-white" : "text-[#64748B]"
                    }`}
                  >
                    Performance view
                  </button>
                </div>
                <span className="text-xs text-[#64748B]">
                  {gscPropInfo.kind}: <strong className="text-[#182321]">{client.gscProperty}</strong>
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <V4KpiTile label="Clicks" value={formatCompact(client.kpis.googleClicks)} deltaPct={client.kpis.googleClicksDelta} source="gsc" />
                <V4KpiTile label="Impressions" value={formatCompact(client.kpis.googleImpressions)} source="gsc" />
                <V4KpiTile label="Avg CTR" value={`${client.kpis.googleCtr}%`} source="gsc" />
                <V4KpiTile label="Avg Position" value={client.kpis.googlePosition.toFixed(1)} source="gsc" invertGood />
              </div>

              {searchViewMode === "insights" ? (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <V4Card title="Branded vs Non-Branded Clicks" source="gsc">
                    <V4Donut
                      segments={[
                        { label: "Non-branded", value: nonBrandedShare.nb, color: "#0D7A5F" },
                        { label: "Branded", value: nonBrandedShare.br, color: "#64748B" },
                      ]}
                      centerLabel={`${Math.round((nonBrandedShare.nb / Math.max(1, nonBrandedShare.nb + nonBrandedShare.br)) * 100)}% NB`}
                    />
                  </V4Card>
                  <V4Card title="Intent Distribution (Impressions)" source="gsc">
                    <V4SplitBar segments={intentBuckets} />
                  </V4Card>
                  <V4Card title="Search Performance Trend" source="gsc">
                    <V4TrendChart
                      series={client.dailySeries.map((d) => ({
                        date: d.date,
                        primary: d.clicks,
                        secondary: Math.round(d.impressions / 100),
                      }))}
                      primaryLabel="Clicks"
                      secondaryLabel="Impressions (÷100)"
                      height={160}
                    />
                  </V4Card>
                </div>
              ) : (
                <V4Card title="Top Search Queries (GSC + Bing Cross-Check)" source="gsc">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-[#64748B] border-b border-[#E4E8E6]">
                          <th className="py-2 pr-3">Query</th>
                          <th className="py-2 pr-3">Silo</th>
                          <th className="py-2 pr-3">Intent</th>
                          <th className="py-2 pr-3 text-right">Clicks</th>
                          <th className="py-2 pr-3 text-right">Impr</th>
                          <th className="py-2 pr-3 text-right">GSC Pos</th>
                          <th className="py-2 text-right">Bing Pos</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F4F3]">
                        {client.queries.map((q) => (
                          <tr key={q.query} className="hover:bg-[#F7F8FA]">
                            <td className="py-2 pr-3 font-medium text-[#182321]">{q.query}</td>
                            <td className="py-2 pr-3 text-[#64748B]">{q.silo}</td>
                            <td className="py-2 pr-3">
                              <span className="px-2 py-0.5 rounded-full bg-[#F1F4F3] text-[10px] font-medium">
                                {q.intent}
                              </span>
                            </td>
                            <td className="py-2 pr-3 text-right font-semibold">{formatCompact(q.clicks)}</td>
                            <td className="py-2 pr-3 text-right">{formatCompact(q.impressions)}</td>
                            <td className="py-2 pr-3 text-right">{q.position.toFixed(1)}</td>
                            <td className="py-2 text-right">{q.bingPosition ? q.bingPosition.toFixed(1) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </V4Card>
              )}
            </div>
          )}

          {/* ==================== CLIENT: ANALYTICS ==================== */}
          {viewMode === "client" && activeTab === "analytics" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <V4KpiTile label="Organic Sessions" value={formatCompact(client.kpis.organicSessions)} deltaPct={client.kpis.sessionsDelta} source="ga4" />
                <V4KpiTile label="Total Sessions" value={formatCompact(client.kpis.totalSessions)} source="ga4" />
                <V4KpiTile label="Engagement Rate" value={`${client.kpis.engagementRate}%`} source="ga4" />
                <V4KpiTile label={client.keyEventLabel} value={formatCompact(client.kpis.keyEvents)} deltaPct={client.kpis.keyEventsDelta} source="ga4" />
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <V4Card title="Channel Mix (GA4 Sessions)" source="ga4">
                  <V4Donut
                    segments={client.channels.map((ch) => ({
                      label: ch.name,
                      value: ch.sessions,
                      color: ch.color,
                    }))}
                    centerLabel={formatCompact(client.kpis.totalSessions)}
                  />
                </V4Card>
                <V4Card title={`Landing Page ${client.keyEventLabel}`} source="ga4">
                  <V4RankedBars
                    barColor="#4F46E5"
                    rows={client.pages.slice(0, 6).map((p) => ({
                      label: p.url,
                      value: p.keyEvents,
                      displayValue: `${p.keyEvents} (${formatCompact(p.sessions)} sess)`,
                      highlight: p.keyEvents === 0,
                    }))}
                  />
                </V4Card>
              </div>
            </div>
          )}

          {/* ==================== CLIENT: BING ==================== */}
          {viewMode === "client" && activeTab === "bing" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <V4KpiTile label="Bing Clicks" value={formatCompact(client.kpis.bingClicks)} deltaPct={client.kpis.bingClicksDelta} source="bing" />
                <V4KpiTile label="Bing Impressions" value={formatCompact(client.kpis.bingImpressions)} source="bing" />
                <V4KpiTile label="Bing Avg Position" value={client.kpis.bingPosition.toFixed(1)} source="bing" invertGood />
                <V4KpiTile label="Bing Indexed Pages" value={formatCompact(client.kpis.bingIndexed)} source="bing" />
              </div>
              <V4Card title="Bing vs Google Daily Clicks" footerText={`Property: ${client.bingProperty}`} source="bing">
                <V4TrendChart
                  series={client.dailySeries.map((d) => ({
                    date: d.date,
                    primary: d.clicks,
                    secondary: d.bingClicks,
                    eventLabel: d.eventLabel,
                  }))}
                  primaryColor="#0D7A5F"
                  secondaryColor="#0078D4"
                  primaryLabel="Google Clicks"
                  secondaryLabel="Bing Clicks"
                />
              </V4Card>
            </div>
          )}

          {/* ==================== CLIENT: CRAWLERS ==================== */}
          {viewMode === "client" && activeTab === "crawlers" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <V4KpiTile label="Edge Requests" value={formatCompact(client.kpis.edgeRequests)} source="cloudflare" />
                <V4KpiTile label="Bot Requests" value={formatCompact(client.kpis.botRequests)} source="cloudflare" />
                <V4KpiTile label="AI Bot Reads" value={formatCompact(client.kpis.aiBotReads)} deltaPct={client.kpis.aiBotReadsDelta} source="cloudflare" />
                <V4KpiTile label="Bot 4xx/5xx Rate" value={`${client.kpis.botErrorRate}%`} source="cloudflare" invertGood />
              </div>
              <V4Card title="Page Crawl & Status Health (Cloudflare + Bing)" source="cloudflare">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[#64748B] border-b border-[#E4E8E6]">
                        <th className="py-2 pr-3">URL</th>
                        <th className="py-2 pr-3">Silo</th>
                        <th className="py-2 pr-3 text-right">HTTP</th>
                        <th className="py-2 pr-3 text-right">AI Reads</th>
                        <th className="py-2 text-right">Bing Indexed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F4F3]">
                      {client.pages.map((p) => (
                        <tr key={p.url}>
                          <td className="py-2 pr-3 font-mono text-[11px]">{p.url}</td>
                          <td className="py-2 pr-3 text-[#64748B]">{p.silo}</td>
                          <td className="py-2 pr-3 text-right">
                            <span className={`px-2 py-0.5 rounded-full font-semibold ${p.status >= 400 ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-[#0D7A5F]"}`}>
                              {p.status}
                            </span>
                          </td>
                          <td className="py-2 pr-3 text-right font-semibold">{formatCompact(p.aiReads)}</td>
                          <td className="py-2 text-right">{p.bingIndexed ? "Yes" : "No"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </V4Card>
            </div>
          )}

          {/* ==================== CLIENT: AI (RELATIONSHIP MODULE) ==================== */}
          {viewMode === "client" && activeTab === "ai" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <V4KpiTile label="AI Bot Reads" value={formatCompact(client.kpis.aiBotReads)} deltaPct={client.kpis.aiBotReadsDelta} source="ai" />
                <V4KpiTile label="AI Referral Visits" value={formatCompact(client.kpis.aiVisits)} deltaPct={client.kpis.aiVisitsDelta} source="ai" />
                <V4KpiTile label="GEO Score" value={`${client.visibilityScores.geo}/100`} source="ai" />
                <V4KpiTile label="AEO Score" value={`${client.visibilityScores.aeo}/100`} source="ai" />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <V4Card
                  title="AI Assistant Relationship (Crawler Reads vs Referral Visits)"
                  footerText="Paired by assistant family — Cloudflare bot reads matched to GA4 referrals"
                  source="ai"
                >
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-[#64748B] border-b border-[#E4E8E6]">
                          <th className="py-2 pr-2">Assistant</th>
                          <th className="py-2 pr-2">Read Type</th>
                          <th className="py-2 pr-2 text-right">Bot Reads</th>
                          <th className="py-2 pr-2 text-right">GA4 Visits</th>
                          <th className="py-2 text-right">{client.keyEventLabel}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F4F3]">
                        {client.aiAssistants.map((a) => (
                          <tr key={a.name}>
                            <td className="py-2 pr-2 font-semibold">{a.name}</td>
                            <td className="py-2 pr-2 text-[#64748B]">{a.readType}</td>
                            <td className="py-2 pr-2 text-right">{formatCompact(a.reads)}</td>
                            <td className="py-2 pr-2 text-right font-semibold text-[#0D7A5F]">{formatCompact(a.visits)}</td>
                            <td className="py-2 text-right">{a.keyEvents}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </V4Card>

                <V4Card
                  title="Bot-to-Human Yield Funnel"
                  footerText="How AI crawler reads convert into real referral sessions and key events"
                  source="ai"
                >
                  <V4Funnel
                    steps={[
                      { label: "AI Bot Reads (Cloudflare)", value: client.kpis.aiBotReads, color: "#4F46E5" },
                      { label: "AI Referral Visits (GA4)", value: client.kpis.aiVisits, color: "#0D7A5F" },
                      {
                        label: `AI ${client.keyEventLabel}`,
                        value: client.aiAssistants.reduce((s, a) => s + a.keyEvents, 0),
                        color: "#D97706",
                      },
                    ]}
                  />
                </V4Card>
              </div>

              {/* Card: Cloudflare -> Referral Traffic from Platform -> Conversion */}
              <V4Card
                title="Cloudflare Bot Reads → Platform Referral Traffic → Conversion"
                footerText="End-to-end attribution connecting Cloudflare edge logs, GA4 AI referrals, and on-site conversions"
                source="combined"
              >
                <div className="space-y-3">
                  {client.aiAssistants.map((a) => {
                    const visitRate = a.reads > 0 ? ((a.visits / a.reads) * 100).toFixed(1) : "0.0";
                    const convRate = a.visits > 0 ? ((a.keyEvents / a.visits) * 100).toFixed(1) : "0.0";
                    return (
                      <div
                        key={a.name}
                        className="p-3 rounded-xl bg-[#F7F8FA] border border-[#E4E8E6] grid grid-cols-1 md:grid-cols-4 gap-3 items-center text-xs"
                      >
                        <div>
                          <div className="font-bold text-[#182321]">{a.name}</div>
                          <div className="text-[11px] text-[#64748B] font-mono">{a.bots}</div>
                        </div>
                        <div className="flex items-center justify-between md:block bg-white px-3 py-2 rounded-lg border border-[#E4E8E6]">
                          <div className="text-[10px] uppercase tracking-wider text-[#64748B]">1. Cloudflare Crawl</div>
                          <div className="font-bold text-[#4F46E5] text-sm">{formatCompact(a.reads)} reads</div>
                        </div>
                        <div className="flex items-center justify-between md:block bg-white px-3 py-2 rounded-lg border border-[#E4E8E6]">
                          <div className="text-[10px] uppercase tracking-wider text-[#64748B]">2. GA4 Referral ({visitRate}%)</div>
                          <div className="font-bold text-[#0D7A5F] text-sm">{formatCompact(a.visits)} visits</div>
                        </div>
                        <div className="flex items-center justify-between md:block bg-white px-3 py-2 rounded-lg border border-[#E4E8E6]">
                          <div className="text-[10px] uppercase tracking-wider text-[#64748B]">3. {client.keyEventLabel} ({convRate}%)</div>
                          <div className="font-bold text-[#D97706] text-sm">{a.keyEvents} conv.</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </V4Card>

              {/* Card: What Kind of Crawler is Fetching What Kind of Pages */}
              <V4Card
                title="What Kind of Crawler Is Fetching What Kind of Pages"
                footerText="Cloudflare crawler classification mapped to site silos & URL templates"
                source="cloudflare"
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[#64748B] border-b border-[#E4E8E6]">
                        <th className="py-2 pr-3">Crawler Type</th>
                        <th className="py-2 pr-3">Bot Family</th>
                        <th className="py-2 pr-3">Primary Page Types Fetched</th>
                        <th className="py-2 pr-3">Top Sample URL</th>
                        <th className="py-2 text-right">28d Reads</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F4F3]">
                      {[
                        {
                          kind: "Live Search / Grounding",
                          bots: "OAI-SearchBot, PerplexityBot",
                          pageTypes: `${client.silos[0]?.label ?? "Core Offerings"} & Comparison Pages`,
                          sampleUrl: client.pages[0]?.url ?? "/",
                          reads: Math.round(client.kpis.aiBotReads * 0.48),
                        },
                        {
                          kind: "AI Training & Indexing",
                          bots: "GPTBot, ClaudeBot, Google-Extended",
                          pageTypes: `${client.silos[1]?.label ?? "Guides"} & Informational Content`,
                          sampleUrl: client.pages[1]?.url ?? "/",
                          reads: Math.round(client.kpis.aiBotReads * 0.34),
                        },
                        {
                          kind: "User-Triggered Fetchers",
                          bots: "ChatGPT-User, Claude-User",
                          pageTypes: `${client.silos[2]?.label ?? "Pricing & Specs"} & High-Intent Pages`,
                          sampleUrl: client.pages[2]?.url ?? "/",
                          reads: Math.round(client.kpis.aiBotReads * 0.18),
                        },
                        {
                          kind: "Classic Search Crawlers",
                          bots: "Googlebot, Bingbot",
                          pageTypes: "All Indexable Templates & Sitemaps",
                          sampleUrl: client.pages[0]?.url ?? "/",
                          reads: client.kpis.botRequests - client.kpis.aiBotReads,
                        },
                      ].map((row) => (
                        <tr key={row.kind} className="hover:bg-[#F7F8FA]">
                          <td className="py-2.5 pr-3 font-semibold text-[#182321]">{row.kind}</td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-[#475569]">{row.bots}</td>
                          <td className="py-2.5 pr-3 text-[#334155]">{row.pageTypes}</td>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-[#0D7A5F]">{row.sampleUrl}</td>
                          <td className="py-2.5 text-right font-bold">{formatCompact(Math.max(0, row.reads))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </V4Card>
            </div>
          )}

          {/* ==================== CLIENT: KEYWORDS & PROMPTS ==================== */}
          {viewMode === "client" && activeTab === "keywords" && (
            <div className="space-y-5">
              <div className="inline-flex rounded-lg bg-white border border-[#E4E8E6] p-0.5">
                {(
                  [
                    { id: "insights", label: "Insights" },
                    { id: "topics", label: "Topics & Silos" },
                    { id: "keywords", label: "Keywords" },
                    { id: "prompts", label: "Prompt Library" },
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setKwSubTab(sub.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                      kwSubTab === sub.id ? "bg-[#182321] text-white" : "text-[#64748B]"
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {kwSubTab === "insights" && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <V4Card title="Search Intent Mix (by Impressions)" source="gsc">
                    <V4SplitBar segments={intentBuckets} />
                  </V4Card>
                  <V4Card title="Topic Silo Click Contribution" source="gsc">
                    <V4RankedBars
                      rows={client.silos.map((s) => ({
                        label: s.label,
                        value: s.clicks,
                        displayValue: `${formatCompact(s.clicks)} clicks`,
                        highlight: s.clicks < s.prevClicks,
                      }))}
                    />
                  </V4Card>
                </div>
              )}

              {kwSubTab === "topics" && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {client.silos.map((s) => (
                    <div
                      key={s.label}
                      onClick={() => openQueryChangesDrawer(`Queries in ${s.label}`, (q) => q.silo === s.label)}
                      className="cursor-pointer h-full"
                    >
                      <V4Card
                        title={s.label}
                        footerText={`${s.pages} pages · ${formatCompact(s.aiReads)} AI bot reads`}
                        source="combined"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span>Clicks: <strong>{formatCompact(s.clicks)}</strong></span>
                          <DeltaChip deltaPct={Math.round(((s.clicks - s.prevClicks) / Math.max(1, s.prevClicks)) * 100)} />
                        </div>
                      </V4Card>
                    </div>
                  ))}
                </div>
              )}

              {kwSubTab === "keywords" && (
                <V4Card title="Classified Search Queries" source="gsc">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-[#64748B] border-b border-[#E4E8E6]">
                          <th className="py-2 pr-3">Query</th>
                          <th className="py-2 pr-3">Archetype</th>
                          <th className="py-2 pr-3">Intent</th>
                          <th className="py-2 pr-3 text-right">Clicks</th>
                          <th className="py-2 pr-3 text-right">Impressions</th>
                          <th className="py-2 text-right">Pos</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F4F3]">
                        {client.queries.map((q) => (
                          <tr key={q.query}>
                            <td className="py-2 pr-3 font-medium">{q.query}</td>
                            <td className="py-2 pr-3 text-[#64748B]">{q.archetype}</td>
                            <td className="py-2 pr-3">{q.intent}</td>
                            <td className="py-2 pr-3 text-right font-semibold">{formatCompact(q.clicks)}</td>
                            <td className="py-2 pr-3 text-right">{formatCompact(q.impressions)}</td>
                            <td className="py-2 text-right">{q.position.toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </V4Card>
              )}

              {kwSubTab === "prompts" && (
                <V4Card
                  title="Prompt Opportunity Library (Derived from Real GSC Impressions)"
                  footerText="Deterministic research library mapped from actual high-impression search queries — zero fabricated citations"
                  source="ai"
                >
                  <div className="space-y-2.5">
                    {client.prompts.map((pr, i) => (
                      <div key={i} className="p-3 rounded-lg border border-[#E4E8E6] bg-[#F7F8FA] flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="text-xs font-semibold text-[#182321]">&ldquo;{pr.prompt}&rdquo;</div>
                          <div className="text-[11px] text-[#64748B]">
                            Source query: <span className="font-medium text-[#334155]">{pr.sourceQuery}</span> ({formatCompact(pr.impressions)} impr) · {pr.stage} · {pr.topic}
                          </div>
                        </div>
                        <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${pr.targetPage ? "bg-emerald-50 text-[#0D7A5F]" : "bg-amber-50 text-amber-800"}`}>
                          {pr.targetPage ? `Mapped: ${pr.targetPage}` : "Missing dedicated page"}
                        </span>
                      </div>
                    ))}
                  </div>
                </V4Card>
              )}
            </div>
          )}

          {/* ==================== CLIENT: INSIGHTS ==================== */}
          {viewMode === "client" && activeTab === "insights" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                {(["All", "Grow", "Protect", "AI-first", "Done"] as const).map((lane) => (
                  <button
                    key={lane}
                    type="button"
                    onClick={() => setInsightLane(lane)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                      insightLane === lane
                        ? "bg-[#182321] text-white border-[#182321]"
                        : "bg-white text-[#475569] border-[#E4E8E6]"
                    }`}
                  >
                    {lane}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredInsights.map((ins) => (
                  <div
                    key={ins.id}
                    onClick={() =>
                      setDrawer({
                        title: ins.title,
                        comparisonLabel: "Evidence & Affected Entities",
                        sourceLabel: ins.vyuhOnly ? "Vyuh Cross-Platform" : "GSC + GA4",
                        tag: ins.tag,
                        whyItMatters: ins.whyItMatters,
                        nextStep: ins.steps.join(" -> "),
                        rows: client.queries.slice(0, 4).map((q, idx) => ({
                          id: `${ins.id}-${idx}`,
                          label: q.query,
                          segment: `${q.silo} · Pos ${q.position}`,
                          before: q.previousClicks,
                          now: q.clicks,
                          unit: "clicks",
                        })),
                      })
                    }
                    className="cursor-pointer h-full"
                  >
                    <V4Card
                      title={ins.title}
                      footerText={`${ins.lane} · ${ins.tag} · ${ins.effort} effort · ${ins.sureness}`}
                      source={ins.vyuhOnly ? "combined" : "gsc"}
                    >
                      <div className="space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-[#F0FBF7] text-[#0D7A5F] font-bold">
                            {ins.metricLabel}
                          </span>
                          {ins.vyuhOnly && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                              Vyuh-Only Signal
                            </span>
                          )}
                        </div>
                        <p className="text-[#475569]">{ins.whyItMatters}</p>
                      </div>
                    </V4Card>
                  </div>
                ))}
              </div>

              {/* Closed Accordion for All Tests & Anomalies */}
              <div className="bg-white border border-[#E4E8E6] rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setChecksAccordionOpen((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#F7F8FA]"
                >
                  <div>
                    <div className="text-xs font-semibold text-[#182321]">
                      All Platform Checks &amp; Anomaly Tests ({allChecksAuditList.length} evaluated)
                    </div>
                    <div className="text-[11px] text-[#64748B]">
                      Inspect every automated rule Vyuh tested on {client.clientName} before surfacing actionable cards
                    </div>
                  </div>
                  {checksAccordionOpen ? (
                    <ChevronDown className="w-4 h-4 text-[#64748B]" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[#64748B]" />
                  )}
                </button>
                {checksAccordionOpen && (
                  <div className="px-4 pb-4 pt-2 border-t border-[#F1F4F3] grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {allChecksAuditList.map((chk) => (
                      <div key={chk.name} className="p-2.5 rounded-lg bg-[#F7F8FA] border border-[#E4E8E6] flex items-center justify-between text-xs">
                        <div>
                          <div className="font-medium text-[#182321]">{chk.name}</div>
                          <div className="text-[11px] text-[#64748B]">{chk.count}</div>
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-[#E4E8E6] text-[#334155]">
                          {chk.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== CLIENT: REPORTS (WoW / MoM / TRACKED GROUPS) ==================== */}
          {viewMode === "client" && activeTab === "reports" && (
            <div className="space-y-5">
              <div className="bg-white border border-[#E4E8E6] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activeGroup.id}
                    onChange={(e) => setSelectedGroupId(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-[#E4E8E6] text-xs font-medium bg-white"
                  >
                    {client.trackedGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.type} · {g.count})
                      </option>
                    ))}
                  </select>

                  <div className="inline-flex rounded-lg border border-[#E4E8E6] p-0.5 bg-[#F7F8FA]">
                    <button
                      type="button"
                      onClick={() => setReportCadence("weekly")}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                        reportCadence === "weekly" ? "bg-white text-[#182321] shadow-2xs" : "text-[#64748B]"
                      }`}
                    >
                      Week-on-Week (4w)
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportCadence("monthly")}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium ${
                        reportCadence === "monthly" ? "bg-white text-[#182321] shadow-2xs" : "text-[#64748B]"
                      }`}
                    >
                      Month-on-Month (3m)
                    </button>
                  </div>

                  <select
                    value={reportMetric}
                    onChange={(e) => setReportMetric(e.target.value as typeof reportMetric)}
                    className="px-3 py-1.5 rounded-lg border border-[#E4E8E6] text-xs font-medium bg-white"
                  >
                    <option value="clicks">Metric: Clicks</option>
                    <option value="impressions">Metric: Impressions</option>
                    <option value="top10">Metric: Top-10 Keywords</option>
                    <option value="conversions">Metric: {client.keyEventLabel}</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => exportTrackedCsv(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E8E6] text-xs font-medium hover:bg-[#F7F8FA]"
                  >
                    {copiedCsv ? <Check className="w-3.5 h-3.5 text-[#0D7A5F]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCsv ? "Copied for Sheets" : "Copy for Sheets"}
                  </button>
                  <button
                    type="button"
                    onClick={() => exportTrackedCsv(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D7A5F] text-white text-xs font-medium hover:bg-[#09614B]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                </div>
              </div>

              <V4Card
                title={`${activeGroup.name} — ${reportCadence === "weekly" ? "Week-on-Week" : "Month-on-Month"} Spreadsheet`}
                footerText="Auto-populates as GSC, GA4 & Bing sync · Positive period-over-period cells highlighted in green"
                source="combined"
              >
                {(() => {
                  const cols = reportCadence === "weekly" ? activeGroup.weeklyCols : activeGroup.monthlyCols;
                  const rows: Array<{ label: string; key: "clicks" | "impressions" | "top10" | "conversions" }> = [
                    { label: "Google Clicks", key: "clicks" },
                    { label: "Impressions", key: "impressions" },
                    { label: "Top-10 Rankings", key: "top10" },
                    { label: client.keyEventLabel, key: "conversions" },
                  ];
                  return (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-[#E4E8E6] text-[#64748B]">
                            <th className="py-2 pr-4 text-left">Metric (Tracked Group)</th>
                            {cols.map((c) => (
                              <th key={c.label} className="py-2 px-3 text-right">
                                <div className="font-semibold text-[#182321]">{c.label}</div>
                                <div className="text-[10px] font-normal">{c.range}</div>
                              </th>
                            ))}
                            <th className="py-2 pl-3 text-right">Period Δ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F4F3]">
                          {rows.map((r) => {
                            const firstVal = cols[0][r.key];
                            const lastVal = cols[cols.length - 1][r.key];
                            const totalPct = firstVal > 0 ? Math.round(((lastVal - firstVal) / firstVal) * 100) : 0;
                            return (
                              <tr key={r.key} className={reportMetric === r.key ? "bg-[#F7F8FA]" : ""}>
                                <td className="py-2.5 pr-4 font-semibold text-[#182321]">{r.label}</td>
                                {cols.map((c, idx) => {
                                  const val = c[r.key];
                                  const prev = idx > 0 ? cols[idx - 1][r.key] : val;
                                  const improved = idx > 0 && val > prev;
                                  return (
                                    <td
                                      key={c.label}
                                      className={`py-2.5 px-3 text-right font-medium ${
                                        improved ? "bg-emerald-50/70 text-[#0D7A5F]" : "text-[#182321]"
                                      }`}
                                    >
                                      {formatCompact(val)}
                                    </td>
                                  );
                                })}
                                <td className="py-2.5 pl-3 text-right">
                                  <DeltaChip deltaPct={totalPct} />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </V4Card>
            </div>
          )}

          {/* ==================== CLIENT: SETTINGS ==================== */}
          {viewMode === "client" && activeTab === "settings" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <V4Card title="Connected Data Sources & Property Mapping" source="combined">
                <div className="space-y-2.5 text-xs">
                  <div className="p-2.5 rounded-lg bg-[#F7F8FA] border border-[#E4E8E6] flex items-center justify-between">
                    <span className="font-medium">Google Search Console</span>
                    <span className="font-mono text-[11px] text-[#0D7A5F]">
                      {gscPropInfo.kind}: {client.gscProperty}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#F7F8FA] border border-[#E4E8E6] flex items-center justify-between">
                    <span className="font-medium">Google Analytics 4</span>
                    <span className="font-mono text-[11px]">{client.ga4Property}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#F7F8FA] border border-[#E4E8E6] flex items-center justify-between">
                    <span className="font-medium">Bing Webmaster Tools</span>
                    <span className="font-mono text-[11px]">{client.bingProperty}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#F7F8FA] border border-[#E4E8E6] flex items-center justify-between">
                    <span className="font-medium">Cloudflare Edge &amp; AI Bots</span>
                    <span className="text-[#0D7A5F] font-semibold">Connected · Active</span>
                  </div>
                </div>
              </V4Card>

              <V4Card title="Configured Topic Silos" source="gsc">
                <div className="flex flex-wrap gap-2">
                  {client.silos.map((s) => (
                    <span key={s.label} className="px-3 py-1.5 rounded-lg bg-[#F7F8FA] border border-[#E4E8E6] text-xs font-medium">
                      {s.label} ({s.pages} pages)
                    </span>
                  ))}
                </div>
              </V4Card>
            </div>
          )}
        </main>
      </div>

      {/* Entity Detail Drawer */}
      {drawer && (
        <V4DetailDrawer
          open={true}
          onClose={() => setDrawer(null)}
          title={drawer.title}
          comparisonLabel={drawer.comparisonLabel}
          sourceLabel={drawer.sourceLabel}
          tag={drawer.tag}
          whyItMatters={drawer.whyItMatters}
          nextStep={drawer.nextStep}
          rows={drawer.rows}
          siteId={client.siteId}
        />
      )}

      {/* Ask Vyuh Demo Drawer */}
      {chatOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/25">
          <div className="w-full max-w-md bg-white h-full border-l border-[#E4E8E6] flex flex-col shadow-xl">
            <div className="px-4 py-3 border-b border-[#E4E8E6] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-[#0D7A5F]" />
                <div>
                  <div className="text-xs font-bold text-[#182321]">Ask Vyuh — {client.clientName}</div>
                  <div className="text-[10px] text-[#64748B]">Grounded in demo GSC, GA4, Bing &amp; Cloudflare data</div>
                </div>
              </div>
              <button type="button" onClick={() => setChatOpen(false)} className="p-1 rounded hover:bg-[#F1F4F3]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              {chatHistory.length === 0 && (
                <div className="space-y-2">
                  <p className="text-[#64748B]">
                    Try a senior-strategist question for <strong>{client.clientName}</strong>:
                  </p>
                  {[
                    "Why did organic traffic move this month?",
                    "What are the top AI & Prompt opportunities?",
                    "What should the SEO team work on today?",
                  ].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => handleSendChat(q)}
                      className="w-full text-left px-3 py-2 rounded-lg border border-[#E4E8E6] hover:border-[#0D7A5F] bg-[#F7F8FA] font-medium text-[#182321]"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}

              {chatHistory.map((m, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-xl whitespace-pre-line ${
                    m.role === "user"
                      ? "bg-[#182321] text-white ml-8"
                      : "bg-[#F7F8FA] border border-[#E4E8E6] text-[#182321] mr-6"
                  }`}
                >
                  {m.text}
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendChat();
              }}
              className="p-3 border-t border-[#E4E8E6] flex items-center gap-2"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={`Ask anything about ${client.clientName}...`}
                className="flex-1 px-3 py-2 rounded-lg border border-[#E4E8E6] text-xs focus:outline-none focus:border-[#0D7A5F]"
              />
              <button
                type="submit"
                className="p-2 rounded-lg bg-[#0D7A5F] text-white hover:bg-[#09614B]"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
