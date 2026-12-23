"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarPlus,
  TrendingUp,
  TrendingDown,
  Minus,
  Clock,
  Sparkles,
  Table2,
  Activity,
  PlusCircle,
  LayoutGrid,
  Share2,
  Copy,
  Check,
  Plus,
} from "lucide-react";
import type {
  TimelinePoint,
  PlottedReportEvent,
  EventImpactEvaluation,
  EventImpactVerdict,
  EvaluatedCustomCard,
} from "@/lib/semantic/report-timeline";
import { formatCompact } from "@/components/v4/format";

type MetricKey =
  | "gscClicks"
  | "gscImpressions"
  | "ga4Sessions"
  | "gscPosition"
  | "gscCtr"
  | "ga4KeyEvents"
  | "bingClicks";

const METRIC_META: Record<MetricKey, { label: string; color: string }> = {
  gscClicks: { label: "Clicks", color: "#3B6FD8" },
  gscImpressions: { label: "Impressions", color: "#6A5ACD" },
  ga4Sessions: { label: "Users / Sessions", color: "#E07B2C" },
  gscPosition: { label: "Avg Position", color: "#C98A12" },
  gscCtr: { label: "CTR %", color: "#128C84" },
  ga4KeyEvents: { label: "Conversions", color: "#2E9E66" },
  bingClicks: { label: "Bing Clicks", color: "#0D9488" },
};

const AVAILABLE_CARDS: Array<{ id: string; label: string; desc: string }> = [
  { id: "branded_keywords", label: "Branded vs Non-Branded", desc: "Split clicks & impressions by brand intent" },
  { id: "intent_split", label: "Search Intent Split", desc: "Informational, Commercial, Transactional mix" },
  { id: "conversion_events", label: "Conversion Events", desc: "GA4 sessions, engaged sessions & key events" },
  { id: "user_flow", label: "User Flow by Page", desc: "GSC clicks → GA4 sessions → conversions" },
  { id: "top_queries", label: "Tracked Queries", desc: "Top queries in this report cohort" },
  { id: "top_pages", label: "Tracked Pages", desc: "Top landing pages in this report cohort" },
  { id: "ai_visibility", label: "AI Visibility", desc: "AI bot reads, Bing AI citations & AI visits" },
];

export interface WeeklyBucketRow {
  weekLabel: string;
  start: string;
  end: string;
  gscClicks: number;
  gscImpressions: number;
  gscCtr: number;
  gscPosition: number;
  ga4Sessions: number;
  ga4KeyEvents: number;
  bingClicks: number;
  bingImpressions: number;
  clicksDeltaPct: number | null;
  impressionsDeltaPct: number | null;
  sessionsDeltaPct: number | null;
}

export interface MonthlyBucketRow {
  month: string;
  gscClicks: number;
  gscImpressions: number;
  gscCtr: number;
  gscPosition: number;
  ga4Sessions: number;
  ga4KeyEvents: number;
  bingClicks: number;
  bingImpressions: number;
  clicksDeltaPct: number | null;
  sessionsDeltaPct: number | null;
}

export interface ReportCardData {
  brandedKeywords: {
    brandedClicks: number;
    brandedImpr: number;
    nonBrandedClicks: number;
    nonBrandedImpr: number;
  };
  intentSplit: Array<{ intent: string; queries: number; clicks: number; impressions: number }>;
  conversionEvents: { sessions: number; engagedSessions: number; keyEvents: number; revenue: number };
  userFlow: Array<{
    pageUrl: string;
    path: string;
    clicks: number;
    ga4Sessions: number;
    ga4EngagedSessions: number;
    ga4KeyEvents: number;
  }>;
  trackedQueries: Array<{
    query: string;
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    isBranded: boolean;
    intent: string;
  }>;
  trackedPages: Array<{
    pageUrl: string;
    path: string;
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    ga4Sessions: number;
    ga4EngagedSessions: number;
    ga4KeyEvents: number;
    targetKeywords: Array<{ keyword: string; volume?: number }>;
  }>;
  aiVisibility: { cfAiBotReads: number; bingAiCitations: number; ga4AiSessions: number };
}

function VerdictBadge({ verdict }: { verdict: EventImpactVerdict }) {
  const styles: Record<EventImpactVerdict, { bg: string; text: string; label: string }> = {
    POSITIVE: { bg: "bg-[#E6F5ED]", text: "text-[#1E7A4C]", label: "Positive Impact" },
    NEGATIVE: { bg: "bg-[#FDECE9]", text: "text-[#B33622]", label: "Negative Impact" },
    MIXED: { bg: "bg-[#FEF5E4]", text: "text-[#996609]", label: "Mixed Impact" },
    NEUTRAL: { bg: "bg-[#F1EDE4]", text: "text-[#5C5B55]", label: "Neutral" },
    TOO_EARLY: { bg: "bg-[#EEF2FB]", text: "text-[#3B6FD8]", label: "Too Early" },
  };
  const s = styles[verdict];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${s.bg} ${s.text}`}>
      {verdict === "POSITIVE" && <TrendingUp className="h-3 w-3" />}
      {verdict === "NEGATIVE" && <TrendingDown className="h-3 w-3" />}
      {verdict === "TOO_EARLY" && <Clock className="h-3 w-3" />}
      {(verdict === "MIXED" || verdict === "NEUTRAL") && <Minus className="h-3 w-3" />}
      {s.label}
    </span>
  );
}

export function ReportTimelineWorkspace({
  report,
  series,
  weeklySeries = [],
  monthlySeries = [],
  cardData,
  evaluatedCustomCards = [],
  events,
  evaluations,
  overallVerdict,
  initialTab = "cards",
  isClientShare = false,
}: {
  report: {
    id: string;
    siteId: string;
    title: string;
    reportType: string;
    createdVia: string;
    clientName: string;
    hostname: string;
    siloId: string | null;
    cards?: string[];
    scope: { queries: string[]; urls: string[]; urlRegex?: string };
    properties?: {
      gscProperty: string | null;
      ga4Property: string | null;
      bingProperty: string | null;
      cloudflareConnected: boolean;
    };
  };
  series: TimelinePoint[];
  weeklySeries?: WeeklyBucketRow[];
  monthlySeries?: MonthlyBucketRow[];
  cardData?: ReportCardData;
  evaluatedCustomCards?: EvaluatedCustomCard[];
  events: PlottedReportEvent[];
  evaluations: EventImpactEvaluation[];
  overallVerdict: EventImpactVerdict;
  initialTab?: "cards" | "timeline" | "reporting" | "insights";
  isClientShare?: boolean;
}) {
  const router = useRouter();
  const safeInitialTab = isClientShare && initialTab === "insights" ? "cards" : initialTab;
  const [tab, setTab] = useState<"cards" | "timeline" | "reporting" | "insights">(safeInitialTab);

  // Persistent Top Graph State
  const [checkedMetrics, setCheckedMetrics] = useState<MetricKey[]>(["gscClicks", "ga4Sessions"]);
  const [showEventMarkers, setShowEventMarkers] = useState(true);
  const [granularity, setGranularity] = useState<"daily" | "weekly" | "monthly">("daily");
  const [windowOffset, setWindowOffset] = useState(0); // pan left/right inside window
  const [selectedEventId, setSelectedEventId] = useState<string | null>(events[0]?.id ?? null);

  // Modals / Forms
  const [showAddEvent, setShowAddEvent] = useState(false);
  const [showScopeForm, setShowScopeForm] = useState(false);
  const [showAddCard, setShowAddCard] = useState(false);

  // Event Form
  const [evDate, setEvDate] = useState(new Date().toISOString().slice(0, 10));
  const [evTitle, setEvTitle] = useState("");
  const [evCategory, setEvCategory] = useState("META_UPDATE");
  const [evNote, setEvNote] = useState("");
  const [savingEvent, setSavingEvent] = useState(false);

  // Scope Form
  const [addUrlsText, setAddUrlsText] = useState("");
  const [addQueriesText, setAddQueriesText] = useState("");
  const [urlRegexInput, setUrlRegexInput] = useState(report.scope.urlRegex ?? "");
  const [savingScope, setSavingScope] = useState(false);

  // Cards & Share State
  const [activeCards, setActiveCards] = useState<string[]>(
    report.cards?.length ? report.cards : ["branded_keywords", "intent_split", "conversion_events", "user_flow"]
  );
  const [newCardTitle, setNewCardTitle] = useState("");
  const [newCardSource, setNewCardSource] = useState<"gsc" | "ga4" | "bing" | "cloudflare" | "combined">("gsc");
  const [newCardDim, setNewCardDim] = useState<"query" | "page" | "intent" | "brand" | "device" | "country" | "channel" | "bot">("query");
  const [newCardMetric, setNewCardMetric] = useState("clicks");
  const [newCardRegex, setNewCardRegex] = useState("");
  const [newCardPres, setNewCardPres] = useState<"ranked_bars" | "table" | "kpi_grid" | "split_comparison" | "trend_line">("ranked_bars");
  const [savingCard, setSavingCard] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [copiedSheet, setCopiedSheet] = useState(false);

  // Reporting Tab Mode
  const [reportViewMode, setReportViewMode] = useState<"wow" | "mom" | "blogs_keywords" | "keywords" | "pages">("wow");

  const selectedEval = useMemo(
    () => evaluations.find((e) => e.event.id === selectedEventId) ?? evaluations[0] ?? null,
    [evaluations, selectedEventId]
  );

  // Build graph points based on granularity + mouse pan windowOffset
  const graphPoints = useMemo(() => {
    if (granularity === "weekly") {
      return weeklySeries.map((w) => ({
        date: w.end,
        label: w.weekLabel,
        gscClicks: w.gscClicks,
        gscImpressions: w.gscImpressions,
        ga4Sessions: w.ga4Sessions,
        gscPosition: w.gscPosition,
        gscCtr: w.gscCtr,
        ga4KeyEvents: w.ga4KeyEvents,
        bingClicks: w.bingClicks,
      }));
    }
    if (granularity === "monthly") {
      return monthlySeries.map((m) => ({
        date: `${m.month}-01`,
        label: m.month,
        gscClicks: m.gscClicks,
        gscImpressions: m.gscImpressions,
        ga4Sessions: m.ga4Sessions,
        gscPosition: m.gscPosition,
        gscCtr: m.gscCtr,
        ga4KeyEvents: m.ga4KeyEvents,
        bingClicks: m.bingClicks,
      }));
    }
    const windowSize = Math.min(35, series.length);
    const maxOffset = Math.max(0, series.length - windowSize);
    const clampedOffset = Math.min(Math.max(0, windowOffset), maxOffset);
    const endIdx = series.length - clampedOffset;
    const startIdx = Math.max(0, endIdx - windowSize);
    return series.slice(startIdx, endIdx).map((p) => ({
      ...p,
      label: p.date.slice(5),
    }));
  }, [granularity, series, weeklySeries, monthlySeries, windowOffset]);

  const toggleMetric = (m: MetricKey) => {
    setCheckedMetrics((prev) =>
      prev.includes(m) ? (prev.length > 1 ? prev.filter((x) => x !== m) : prev) : [...prev, m]
    );
  };

  async function handlePlotEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!evTitle.trim() || !evDate) return;
    setSavingEvent(true);
    try {
      const res = await fetch(`/api/reports/${report.id}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: evDate,
          title: evTitle.trim(),
          category: evCategory,
          note: evNote.trim(),
          trackedMetrics: checkedMetrics,
        }),
      });
      if (res.ok) {
        setEvTitle("");
        setEvNote("");
        setShowAddEvent(false);
        router.refresh();
      }
    } finally {
      setSavingEvent(false);
    }
  }

  async function handleUpdateScope(e: React.FormEvent) {
    e.preventDefault();
    setSavingScope(true);
    try {
      const addUrls = addUrlsText.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
      const addQueries = addQueriesText.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
      const res = await fetch(`/api/reports/${report.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(addUrls.length > 0 ? { addUrls } : {}),
          ...(addQueries.length > 0 ? { addQueries } : {}),
          ...(urlRegexInput.trim() ? { urlRegex: urlRegexInput.trim() } : {}),
        }),
      });
      if (res.ok) {
        setAddUrlsText("");
        setAddQueriesText("");
        setShowScopeForm(false);
        router.refresh();
      }
    } finally {
      setSavingScope(false);
    }
  }

  async function handleToggleCard(cardId: string) {
    const next = activeCards.includes(cardId)
      ? activeCards.filter((c) => c !== cardId)
      : [...activeCards, cardId];
    setActiveCards(next);
    await fetch(`/api/reports/${report.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cards: next }),
    });
    router.refresh();
  }

  async function handleShare() {
    const res = await fetch(`/api/reports/${report.id}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: `${report.title} — Client View` }),
    });
    if (res.ok) {
      const json = (await res.json()) as { sharePath: string };
      const full = `${window.location.origin}${json.sharePath}`;
      setShareUrl(full);
      await navigator.clipboard.writeText(full).catch(() => null);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2500);
    }
  }

  async function handleAddCustomCard(e: React.FormEvent) {
    e.preventDefault();
    if (!newCardTitle.trim()) return;
    setSavingCard(true);
    try {
      const res = await fetch(`/api/reports/${report.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          addCustomCard: {
            title: newCardTitle.trim(),
            source: newCardSource,
            dimension: newCardDim,
            metrics: [newCardMetric, "impressions", "ctr", "position"].filter((v, i, a) => a.indexOf(v) === i),
            ...(newCardRegex.trim()
              ? {
                  filters:
                    newCardDim === "page"
                      ? { urlRegex: newCardRegex.trim() }
                      : { queryRegex: newCardRegex.trim() },
                }
              : {}),
            limit: 8,
            presentation: newCardPres,
          },
        }),
      });
      if (res.ok) {
        setNewCardTitle("");
        setNewCardRegex("");
        setShowAddCard(false);
        router.refresh();
      }
    } finally {
      setSavingCard(false);
    }
  }

  async function handleRemoveCustomCard(cardId: string) {
    await fetch(`/api/reports/${report.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ removeCustomCardId: cardId }),
    });
    router.refresh();
  }

  async function handleCopySheetTsv() {
    let lines: string[] = [];
    const wowMetricDefs: Array<{ label: string; get: (w: WeeklyBucketRow) => string | number }> = [
      { label: "GSC Clicks", get: (w) => w.gscClicks },
      { label: "GSC Impressions", get: (w) => w.gscImpressions },
      { label: "GSC CTR %", get: (w) => `${w.gscCtr}%` },
      { label: "GSC Avg Position", get: (w) => w.gscPosition },
      { label: "GA4 Sessions", get: (w) => w.ga4Sessions },
      { label: "GA4 Key Events", get: (w) => w.ga4KeyEvents },
      { label: "Bing Clicks", get: (w) => w.bingClicks },
      { label: "Bing Impressions", get: (w) => w.bingImpressions },
    ];
    const momMetricDefs: Array<{ label: string; get: (m: MonthlyBucketRow) => string | number }> = [
      { label: "GSC Clicks", get: (m) => m.gscClicks },
      { label: "GSC Impressions", get: (m) => m.gscImpressions },
      { label: "GSC CTR %", get: (m) => `${m.gscCtr}%` },
      { label: "GSC Avg Position", get: (m) => m.gscPosition },
      { label: "GA4 Sessions", get: (m) => m.ga4Sessions },
      { label: "GA4 Key Events", get: (m) => m.ga4KeyEvents },
      { label: "Bing Clicks", get: (m) => m.bingClicks },
      { label: "Bing Impressions", get: (m) => m.bingImpressions },
    ];

    if (reportViewMode === "wow") {
      lines = [
        ["Metric", ...weeklySeries.map((w) => w.weekLabel)].join("\t"),
        ...wowMetricDefs.map((m) => [m.label, ...weeklySeries.map((w) => m.get(w))].join("\t")),
      ];
    } else if (reportViewMode === "mom") {
      lines = [
        ["Metric", ...monthlySeries.map((m) => m.month)].join("\t"),
        ...momMetricDefs.map((md) => [md.label, ...monthlySeries.map((m) => md.get(m))].join("\t")),
      ];
    } else if (reportViewMode === "keywords") {
      lines = [
        ["Query", "Intent", "Branded", "Clicks", "Impressions", "CTR %", "Avg Pos"].join("\t"),
        ...(cardData?.trackedQueries ?? []).map((q) =>
          [q.query, q.intent, q.isBranded ? "Yes" : "No", q.clicks, q.impressions, q.ctr, q.position].join("\t")
        ),
      ];
    } else {
      lines = [
        ["Page URL", "Target Keywords", "GSC Clicks", "Impressions", "Avg Pos", "GA4 Sessions", "Conversions"].join("\t"),
        ...(cardData?.trackedPages ?? []).map((p) =>
          [
            p.pageUrl,
            p.targetKeywords.map((k) => k.keyword).join(", "),
            p.clicks,
            p.impressions,
            p.position,
            p.ga4Sessions,
            p.ga4KeyEvents,
          ].join("\t")
        ),
      ];
    }
    await navigator.clipboard.writeText(lines.join("\n")).catch(() => null);
    setCopiedSheet(true);
    setTimeout(() => setCopiedSheet(false), 2000);
  }

  // SVG Chart Geometry
  const W = 920;
  const H = 230;
  const PAD_L = 36;
  const PAD_R = 16;
  const PAD_T = 22;
  const PAD_B = 26;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const xAt = (idx: number) =>
    graphPoints.length <= 1 ? PAD_L : PAD_L + (idx / (graphPoints.length - 1)) * plotW;

  const yAtNormalized = (val: number, maxV: number, minV: number, invert = false) => {
    const span = Math.max(maxV - minV, 1);
    const ratio = (val - minV) / span;
    return invert ? PAD_T + ratio * plotH : PAD_T + plotH - ratio * plotH;
  };

  const maxPan = Math.max(0, series.length - Math.min(35, series.length));

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 bg-white border border-[#E7E3DA] rounded-[18px] p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#6B6A64]">
              {report.reportType} · {report.hostname}
            </span>
            <span className="rounded-full border border-[#E3DFD4] bg-[#FAF8F4] px-2 py-0.5 text-[10px] font-mono-label text-[#5C5B55]">
              {isClientShare ? "Live Client Report" : report.createdVia === "MCP" ? "Created by Claude MCP" : "Created in Vyuh"}
            </span>
            {!isClientShare && events.length > 0 && <VerdictBadge verdict={overallVerdict} />}
          </div>
          <h1 className="mt-1 font-serif-display text-[24px] text-[#141413]">{report.title}</h1>
          {report.properties && (
            <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-mono-label">
              <span className="rounded bg-[#EEF2FB] px-2 py-0.5 text-[#3B6FD8]">
                GSC: {report.properties.gscProperty ?? "Not linked"}
              </span>
              <span className="rounded bg-[#FEF2E8] px-2 py-0.5 text-[#C25E12]">
                GA4: {report.properties.ga4Property ?? "Not linked"}
              </span>
              <span className="rounded bg-[#E6F4F3] px-2 py-0.5 text-[#128C84]">
                Bing: {report.properties.bingProperty ?? "Not linked"}
              </span>
              <span className="rounded bg-[#F1EDE4] px-2 py-0.5 text-[#5C5B55]">
                CF: {report.properties.cloudflareConnected ? "Connected" : "Off"}
              </span>
            </div>
          )}
        </div>

        {!isClientShare && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD7CA] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#141413] hover:border-[#141413]"
            >
              {copiedShare ? <Check className="h-3.5 w-3.5 text-[#1E7A4C]" /> : <Share2 className="h-3.5 w-3.5" />}
              {copiedShare ? "Client Link Copied" : "Share Client Link"}
            </button>
            <button
              type="button"
              onClick={() => setShowScopeForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD7CA] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#141413] hover:border-[#141413]"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Add Blogs / Edit Scope
            </button>
          </div>
        )}
      </div>

      {shareUrl && !isClientShare && (
        <div className="rounded-xl border border-[#D4E6DA] bg-[#F2FAF5] px-4 py-2 text-[12px] text-[#1E7A4C] flex flex-wrap items-center justify-between gap-2">
          <span>
            Live Client Share Link (Insights tab hidden):{" "}
            <strong className="break-all">{shareUrl}</strong>
          </span>
        </div>
      )}

      {/* Inline Add Blogs / Edit Scope Form */}
      {showScopeForm && !isClientShare && (
        <form
          onSubmit={handleUpdateScope}
          className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-4">
            <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">
              Append Blog / Page URLs
            </label>
            <input
              type="text"
              placeholder="https://.../blogs/new-post"
              value={addUrlsText}
              onChange={(e) => setAddUrlsText(e.target.value)}
              className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px]"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">
              Append Queries
            </label>
            <input
              type="text"
              placeholder="mg windsor review, hector ev price"
              value={addQueriesText}
              onChange={(e) => setAddQueriesText(e.target.value)}
              className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px]"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">
              Auto-Match URL Regex
            </label>
            <input
              type="text"
              placeholder="^/blogs/"
              value={urlRegexInput}
              onChange={(e) => setUrlRegexInput(e.target.value)}
              className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px]"
            />
          </div>
          <div className="md:col-span-1">
            <button
              type="submit"
              disabled={savingScope}
              className="w-full rounded-lg bg-[#141413] px-3 py-1.5 text-[12px] font-medium text-white"
            >
              {savingScope ? "…" : "Save"}
            </button>
          </div>
        </form>
      )}

      {/* PERSISTENT TOP GRAPH (Always visible above tabs!) */}
      <div className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Metric Checkboxes */}
          <div className="flex flex-wrap items-center gap-3 text-[12px]">
            {(Object.keys(METRIC_META) as MetricKey[]).map((k) => {
              const checked = checkedMetrics.includes(k);
              return (
                <label key={k} className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleMetric(k)}
                    className="rounded border-[#DCD7CA]"
                  />
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: METRIC_META[k].color }}
                  />
                  <span className={checked ? "font-medium text-[#141413]" : "text-[#6B6A64]"}>
                    {METRIC_META[k].label}
                  </span>
                </label>
              );
            })}
          </div>

          {/* Right Controls: Granularity + Show Event Markers Checkbox */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-full border border-[#E3DFD4] bg-[#FAF8F4] p-0.5 text-[11px]">
              {(["daily", "weekly", "monthly"] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGranularity(g)}
                  className={`rounded-full px-2.5 py-0.5 capitalize transition-colors ${
                    granularity === g ? "bg-[#141413] text-white" : "text-[#5C5B55]"
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>

            <label className="inline-flex items-center gap-1.5 text-[12px] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showEventMarkers}
                onChange={(e) => setShowEventMarkers(e.target.checked)}
                className="rounded border-[#DCD7CA]"
              />
              <span className="font-medium text-[#141413]">Event Markers</span>
            </label>
          </div>
        </div>

        {/* SVG Chart */}
        {graphPoints.length > 0 ? (
          <div
            className="w-full overflow-x-auto"
            onWheel={(e) => {
              if (granularity === "daily" && maxPan > 0 && Math.abs(e.deltaX) > 0) {
                setWindowOffset((prev) => Math.min(maxPan, Math.max(0, prev + (e.deltaX > 0 ? -2 : 2))));
              }
            }}
          >
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[230px] min-w-[600px]">
              {[0, 0.5, 1].map((t) => (
                <line
                  key={t}
                  x1={PAD_L}
                  y1={PAD_T + t * plotH}
                  x2={W - PAD_R}
                  y2={PAD_T + t * plotH}
                  stroke="#EFECE4"
                  strokeWidth="1"
                />
              ))}

              {/* Multi-Metric Normalized Lines */}
              {checkedMetrics.map((m) => {
                const vals = graphPoints.map((p) => Number(p[m] ?? 0));
                const maxV = Math.max(...vals, 1);
                const minV = m === "gscPosition" ? Math.min(...vals.filter((v) => v > 0), maxV) : 0;
                const d = graphPoints
                  .map(
                    (p, idx) =>
                      `${idx === 0 ? "M" : "L"}${xAt(idx).toFixed(1)},${yAtNormalized(
                        Number(p[m] ?? 0),
                        maxV,
                        minV,
                        m === "gscPosition"
                      ).toFixed(1)}`
                  )
                  .join(" ");
                return (
                  <path
                    key={m}
                    d={d}
                    fill="none"
                    stroke={METRIC_META[m].color}
                    strokeWidth="2.1"
                  />
                );
              })}

              {/* X-axis sample labels */}
              {graphPoints.map((p, idx) => {
                const step = Math.max(1, Math.floor(graphPoints.length / 8));
                if (idx % step !== 0 && idx !== graphPoints.length - 1) return null;
                return (
                  <text key={`${p.date}-${idx}`} x={xAt(idx)} y={H - 6} textAnchor="middle" fontSize="9.5" fill="#6B6A64">
                    {p.label}
                  </text>
                );
              })}

              {/* Event Markers */}
              {showEventMarkers &&
                events.map((ev) => {
                  const idx = graphPoints.findIndex((p) => p.date >= ev.date);
                  if (idx === -1) return null;
                  const x = xAt(idx);
                  const isSel = ev.id === selectedEventId;
                  return (
                    <g
                      key={ev.id}
                      className="cursor-pointer"
                      onClick={() => {
                        setSelectedEventId(ev.id);
                        setTab("timeline");
                      }}
                    >
                      <line
                        x1={x}
                        y1={PAD_T}
                        x2={x}
                        y2={PAD_T + plotH}
                        stroke={isSel ? "#141413" : "#C98A12"}
                        strokeWidth={isSel ? "2" : "1.5"}
                        strokeDasharray="4 3"
                      />
                      <circle cx={x} cy={PAD_T - 5} r={isSel ? 5.5 : 4.5} fill={isSel ? "#141413" : "#C98A12"} />
                      <title>{`${ev.date}: ${ev.title}`}</title>
                    </g>
                  );
                })}
            </svg>
          </div>
        ) : (
          <div className="text-[12px] text-[#6B6A64] py-8 text-center">
            No time-series data recorded for this cohort yet.
          </div>
        )}

        {/* Mouse-friendly window pan slider for Daily view */}
        {granularity === "daily" && maxPan > 0 && (
          <div className="flex items-center gap-3 text-[11px] text-[#6B6A64]">
            <span>Earlier</span>
            <input
              type="range"
              min={0}
              max={maxPan}
              value={maxPan - windowOffset}
              onChange={(e) => setWindowOffset(maxPan - Number(e.target.value))}
              className="flex-1 accent-[#141413] cursor-pointer"
            />
            <span>Latest ({graphPoints[graphPoints.length - 1]?.date})</span>
          </div>
        )}
      </div>

      {/* 4 TABS BELOW THE PERSISTENT GRAPH */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E7E3DA] pb-2">
        <button
          type="button"
          onClick={() => setTab("cards")}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
            tab === "cards" ? "bg-[#141413] text-white" : "text-[#5C5B55] hover:bg-[#EFECE4]"
          }`}
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          Tracked Cards ({activeCards.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("timeline")}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
            tab === "timeline" ? "bg-[#141413] text-white" : "text-[#5C5B55] hover:bg-[#EFECE4]"
          }`}
        >
          <Activity className="h-3.5 w-3.5" />
          Timeline ({events.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("reporting")}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
            tab === "reporting" ? "bg-[#141413] text-white" : "text-[#5C5B55] hover:bg-[#EFECE4]"
          }`}
        >
          <Table2 className="h-3.5 w-3.5" />
          WoW & MoM Reporting
        </button>
        {!isClientShare && (
          <button
            type="button"
            onClick={() => setTab("insights")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
              tab === "insights" ? "bg-[#141413] text-white" : "text-[#5C5B55] hover:bg-[#EFECE4]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Insights ({evaluations.length})
          </button>
        )}
      </div>

      {/* TAB 1: TRACKED CARDS */}
      {tab === "cards" && (
        <div className="space-y-3.5">
          {!isClientShare && (
            <div className="flex items-center justify-between">
              <div className="text-[12px] text-[#5C5B55]">
                Modular cards customized for this report (visible on client share links).
              </div>
              <button
                type="button"
                onClick={() => setShowAddCard((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD7CA] bg-white px-3 py-1 text-[12px] font-medium text-[#141413] hover:border-[#141413]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add / Customize Cards
              </button>
            </div>
          )}

          {showAddCard && !isClientShare && (
            <div className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {AVAILABLE_CARDS.map((c) => {
                  const enabled = activeCards.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleToggleCard(c.id)}
                      className={`text-left rounded-xl border p-3 transition-colors ${
                        enabled ? "border-[#141413] bg-[#FAF8F4]" : "border-[#E7E3DA] bg-white opacity-70"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[12px] font-semibold text-[#141413]">
                        <span>{c.label}</span>
                        <span>{enabled ? "✓" : "+"}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-[#5C5B55]">{c.desc}</div>
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleAddCustomCard} className="pt-3 border-t border-[#EFECE4] grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                <div className="md:col-span-3">
                  <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">Custom Card Title</label>
                  <input
                    type="text"
                    placeholder="e.g. Hector EV Queries"
                    value={newCardTitle}
                    onChange={(e) => setNewCardTitle(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px]"
                    required
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">Source</label>
                  <select value={newCardSource} onChange={(e) => setNewCardSource(e.target.value as typeof newCardSource)} className="w-full rounded-lg border border-[#DCD7CA] px-2 py-1.5 text-[12px] bg-white">
                    <option value="gsc">GSC</option>
                    <option value="ga4">GA4</option>
                    <option value="bing">Bing</option>
                    <option value="cloudflare">Cloudflare</option>
                    <option value="combined">Combined</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">Dimension</label>
                  <select value={newCardDim} onChange={(e) => setNewCardDim(e.target.value as typeof newCardDim)} className="w-full rounded-lg border border-[#DCD7CA] px-2 py-1.5 text-[12px] bg-white">
                    <option value="query">Query</option>
                    <option value="page">Page</option>
                    <option value="intent">Intent</option>
                    <option value="brand">Brand Split</option>
                    <option value="device">Device</option>
                    <option value="country">Country</option>
                    <option value="channel">GA4 Channel</option>
                    <option value="bot">CF Bot</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">Presentation</label>
                  <select value={newCardPres} onChange={(e) => setNewCardPres(e.target.value as typeof newCardPres)} className="w-full rounded-lg border border-[#DCD7CA] px-2 py-1.5 text-[12px] bg-white">
                    <option value="ranked_bars">Ranked Bars</option>
                    <option value="table">Data Table</option>
                    <option value="kpi_grid">KPI Grid</option>
                    <option value="split_comparison">Split Comparison</option>
                    <option value="trend_line">Trend Sparkline</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">Filter Regex (opt)</label>
                  <input
                    type="text"
                    placeholder="hector|ev"
                    value={newCardRegex}
                    onChange={(e) => setNewCardRegex(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px]"
                  />
                </div>
                <div className="md:col-span-1">
                  <button type="submit" disabled={savingCard} className="w-full rounded-lg bg-[#141413] px-2.5 py-1.5 text-[12px] font-medium text-white">
                    {savingCard ? "…" : "Add"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Custom N-Variation Cards (Created by Claude MCP or Custom Card Builder) */}
          {evaluatedCustomCards.length > 0 && (
            <div className="grid grid-cols-12 gap-3.5">
              {evaluatedCustomCards.map(({ spec, totals, rows }) => {
                const primaryMetric = spec.metrics[0] ?? "clicks";
                const maxVal = Math.max(...rows.map((r) => Number(r[primaryMetric] ?? 0)), 1);
                return (
                  <div key={spec.id} className="col-span-12 md:col-span-6 bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono-label text-[10px] uppercase text-[#3B6FD8]">
                          {spec.source} · {spec.dimension} · {spec.presentation.replace("_", " ")}
                        </div>
                        <h4 className="text-[14px] font-semibold text-[#141413]">{spec.title}</h4>
                      </div>
                      {!isClientShare && (
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomCard(spec.id)}
                          className="text-[11px] text-[#6B6A64] hover:text-[#B33622]"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    {spec.presentation === "kpi_grid" && (
                      <div className="grid grid-cols-3 gap-2 text-[12px]">
                        {Object.entries(totals).slice(0, 3).map(([k, v]) => (
                          <div key={k} className="rounded-lg bg-[#FAF8F4] border border-[#EFECE4] p-2.5">
                            <div className="text-[10px] uppercase text-[#6B6A64]">{k}</div>
                            <div className="font-bold text-[16px] text-[#141413]">{formatCompact(Math.round(v))}</div>
                          </div>
                        ))}
                      </div>
                    )}

                    {(spec.presentation === "ranked_bars" || spec.presentation === "split_comparison") && (
                      <div className="space-y-1.5 text-[12px]">
                        {rows.map((r, idx) => {
                          const v = Number(r[primaryMetric] ?? 0);
                          const pct = Math.max(4, Math.round((v / maxVal) * 100));
                          return (
                            <div key={`${r.label}-${idx}`} className="space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-[#141413]">{String(r.label)}</span>
                                <span className="shrink-0 font-mono-label text-[11px] text-[#5C5B55]">
                                  {formatCompact(v)} {primaryMetric}
                                </span>
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-[#F1EDE4]">
                                <div className="h-1.5 rounded-full bg-[#3B6FD8]" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                        {rows.length === 0 && <div className="text-[12px] text-[#6B6A64]">No matching rows in this window.</div>}
                      </div>
                    )}

                    {(spec.presentation === "table" || spec.presentation === "trend_line") && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px]">
                          <thead>
                            <tr className="border-b border-[#EFECE4] text-left font-mono-label text-[10px] uppercase text-[#6B6A64]">
                              <th className="pb-1 pr-2">{spec.dimension}</th>
                              {spec.metrics.slice(0, 4).map((m) => (
                                <th key={m} className="pb-1 px-1.5 text-right">{m}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F4F1EA]">
                            {rows.map((r, idx) => (
                              <tr key={`${r.label}-${idx}`}>
                                <td className="py-1 pr-2 max-w-[180px] truncate text-[#141413]">{String(r.label)}</td>
                                {spec.metrics.slice(0, 4).map((m) => (
                                  <td key={m} className="py-1 px-1.5 text-right tabular-nums text-[#5C5B55]">
                                    {r[m] !== undefined ? String(r[m]) : "—"}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-12 gap-3.5">
            {activeCards.includes("branded_keywords") && cardData && (
              <div className="col-span-12 md:col-span-6 bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-2.5">
                <div className="font-mono-label text-[10px] uppercase text-[#3B6FD8]">Branded vs Non-Branded</div>
                <div className="grid grid-cols-2 gap-2.5 text-[12px]">
                  <div className="rounded-lg bg-[#FAF8F4] border border-[#EFECE4] p-3">
                    <div className="text-[#6B6A64] text-[11px]">Branded</div>
                    <div className="mt-1 text-[18px] font-bold text-[#141413]">
                      {formatCompact(cardData.brandedKeywords.brandedClicks)} clicks
                    </div>
                    <div className="text-[11px] text-[#5C5B55]">
                      {formatCompact(cardData.brandedKeywords.brandedImpr)} impr
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#FAF8F4] border border-[#EFECE4] p-3">
                    <div className="text-[#6B6A64] text-[11px]">Non-Branded</div>
                    <div className="mt-1 text-[18px] font-bold text-[#141413]">
                      {formatCompact(cardData.brandedKeywords.nonBrandedClicks)} clicks
                    </div>
                    <div className="text-[11px] text-[#5C5B55]">
                      {formatCompact(cardData.brandedKeywords.nonBrandedImpr)} impr
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeCards.includes("intent_split") && cardData && (
              <div className="col-span-12 md:col-span-6 bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-2.5">
                <div className="font-mono-label text-[10px] uppercase text-[#6A5ACD]">Search Intent Split</div>
                {cardData.intentSplit.length > 0 ? (
                  <div className="space-y-1.5 text-[12px]">
                    {cardData.intentSplit.slice(0, 5).map((row) => (
                      <div key={row.intent} className="flex items-center justify-between rounded bg-[#FAF8F4] px-2.5 py-1.5">
                        <span className="font-medium text-[#141413]">{row.intent}</span>
                        <span className="text-[#5C5B55]">
                          {row.queries} queries · <strong>{formatCompact(row.clicks)}</strong> clicks
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[12px] text-[#6B6A64]">No classified queries in this cohort yet.</div>
                )}
              </div>
            )}

            {activeCards.includes("conversion_events") && cardData && (
              <div className="col-span-12 md:col-span-6 bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-2.5">
                <div className="font-mono-label text-[10px] uppercase text-[#E07B2C]">Conversion Events (GA4)</div>
                <div className="grid grid-cols-3 gap-2 text-[12px]">
                  <div className="rounded-lg bg-[#FAF8F4] border border-[#EFECE4] p-2.5">
                    <div className="text-[10px] text-[#6B6A64]">Sessions</div>
                    <div className="font-bold text-[16px] text-[#141413]">
                      {formatCompact(cardData.conversionEvents.sessions)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#FAF8F4] border border-[#EFECE4] p-2.5">
                    <div className="text-[10px] text-[#6B6A64]">Engaged</div>
                    <div className="font-bold text-[16px] text-[#141413]">
                      {formatCompact(cardData.conversionEvents.engagedSessions)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#FAF8F4] border border-[#EFECE4] p-2.5">
                    <div className="text-[10px] text-[#6B6A64]">Key Events</div>
                    <div className="font-bold text-[16px] text-[#141413]">
                      {cardData.conversionEvents.keyEvents > 0
                        ? formatCompact(cardData.conversionEvents.keyEvents)
                        : "Not configured"}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeCards.includes("user_flow") && cardData && (
              <div className="col-span-12 md:col-span-6 bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-2.5">
                <div className="font-mono-label text-[10px] uppercase text-[#128C84]">User Flow by Landing Page</div>
                <div className="space-y-1.5 text-[12px]">
                  {cardData.userFlow.slice(0, 5).map((u) => (
                    <div key={u.path} className="flex items-center justify-between gap-2 rounded bg-[#FAF8F4] px-2.5 py-1.5">
                      <span className="truncate font-medium text-[#141413]">{u.path}</span>
                      <span className="shrink-0 text-[#5C5B55]">
                        {formatCompact(u.clicks)} clicks → {formatCompact(u.ga4Sessions)} visits
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeCards.includes("ai_visibility") && cardData && (
              <div className="col-span-12 md:col-span-6 bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-2.5">
                <div className="font-mono-label text-[10px] uppercase text-[#141413]">AI Visibility (CF + Bing AI + GA4)</div>
                <div className="grid grid-cols-3 gap-2 text-[12px]">
                  <div className="rounded-lg bg-[#FAF8F4] border border-[#EFECE4] p-2.5">
                    <div className="text-[10px] text-[#6B6A64]">AI Bot Reads</div>
                    <div className="font-bold text-[16px]">{formatCompact(cardData.aiVisibility.cfAiBotReads)}</div>
                  </div>
                  <div className="rounded-lg bg-[#FAF8F4] border border-[#EFECE4] p-2.5">
                    <div className="text-[10px] text-[#6B6A64]">Bing AI Citations</div>
                    <div className="font-bold text-[16px]">{formatCompact(cardData.aiVisibility.bingAiCitations)}</div>
                  </div>
                  <div className="rounded-lg bg-[#FAF8F4] border border-[#EFECE4] p-2.5">
                    <div className="text-[10px] text-[#6B6A64]">AI Visits</div>
                    <div className="font-bold text-[16px]">{formatCompact(cardData.aiVisibility.ga4AiSessions)}</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: TIMELINE */}
      {tab === "timeline" && (
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-[#E7E3DA] rounded-[18px] p-4">
            <div>
              <div className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
                RECENT UPDATES & IMPLEMENTATIONS
              </div>
              <div className="text-[14px] font-semibold text-[#141413]">
                {events.length} timeline marker{events.length === 1 ? "" : "s"} plotted on graph
              </div>
            </div>
            {!isClientShare && (
              <button
                type="button"
                onClick={() => setShowAddEvent((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#141413] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#2C2C2A]"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                + New Event
              </button>
            )}
          </div>

          {showAddEvent && !isClientShare && (
            <form
              onSubmit={handlePlotEvent}
              className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
            >
              <div className="md:col-span-2">
                <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">Date</label>
                <input
                  type="date"
                  value={evDate}
                  onChange={(e) => setEvDate(e.target.value)}
                  className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px]"
                  required
                />
              </div>
              <div className="md:col-span-4">
                <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">Implementation / Event</label>
                <input
                  type="text"
                  placeholder="e.g. Meta titles updated, Schema added"
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px]"
                  required
                />
              </div>
              <div className="md:col-span-2">
                <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">Category</label>
                <select
                  value={evCategory}
                  onChange={(e) => setEvCategory(e.target.value)}
                  className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px] bg-white"
                >
                  <option value="META_UPDATE">Meta Update</option>
                  <option value="CONTENT_UPDATE">Content Update</option>
                  <option value="NEW_CONTENT">Blog Published</option>
                  <option value="SCHEMA">Schema Implemented</option>
                  <option value="TECHNICAL_FIX">Technical Fix</option>
                  <option value="INTERNAL_LINKING">Internal Linking</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">Note</label>
                <input
                  type="text"
                  placeholder="Details..."
                  value={evNote}
                  onChange={(e) => setEvNote(e.target.value)}
                  className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px]"
                />
              </div>
              <div className="md:col-span-1">
                <button
                  type="submit"
                  disabled={savingEvent}
                  className="w-full rounded-lg bg-[#3B6FD8] px-3 py-1.5 text-[12px] font-medium text-white"
                >
                  {savingEvent ? "…" : "Plot"}
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2">
            {[...events].reverse().map((ev) => (
              <div
                key={ev.id}
                onClick={() => setSelectedEventId(ev.id)}
                className={`cursor-pointer rounded-xl border p-3.5 transition-colors bg-white ${
                  ev.id === selectedEventId ? "border-[#141413]" : "border-[#E7E3DA]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-label text-[11px] font-semibold text-[#141413]">{ev.date}</span>
                    <span className="text-[13px] font-semibold text-[#141413]">{ev.title}</span>
                    <span className="rounded bg-[#FAF8F4] border border-[#E3DFD4] px-2 py-0.5 text-[10px] font-mono-label text-[#5C5B55]">
                      {ev.category}
                    </span>
                  </div>
                  <span className="font-mono-label text-[10px] text-[#6B6A64]">{ev.source}</span>
                </div>
                {ev.note && <p className="mt-1 text-[12px] text-[#5C5B55]">{ev.note}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: WEEK-ON-WEEK & MONTH-ON-MONTH REPORTING */}
      {tab === "reporting" && (
        <div className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["wow", "Week-on-Week"],
                  ["mom", "Month-on-Month"],
                  ["blogs_keywords", "Blogs + Target Keywords"],
                  ["keywords", "Keywords Only"],
                  ["pages", "Pages Only"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setReportViewMode(id)}
                  className={`rounded-full border px-3 py-1 text-[11px] font-medium ${
                    reportViewMode === id
                      ? "border-[#141413] bg-[#141413] text-white"
                      : "border-[#E3DFD4] bg-[#FAF8F4] text-[#5C5B55]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleCopySheetTsv}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD7CA] bg-white px-3 py-1 text-[11px] font-medium text-[#141413] hover:border-[#141413]"
            >
              {copiedSheet ? <Check className="h-3.5 w-3.5 text-[#1E7A4C]" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedSheet ? "Copied for Sheets" : "Copy to Sheets"}
            </button>
          </div>

          <div className="overflow-x-auto">
            {reportViewMode === "wow" && (() => {
              const wowRows: Array<{ label: string; values: Array<string | number>; deltaPct?: number | null }> = [
                {
                  label: "GSC Clicks",
                  values: weeklySeries.map((w) => formatCompact(w.gscClicks)),
                  deltaPct: weeklySeries[weeklySeries.length - 1]?.clicksDeltaPct ?? null,
                },
                {
                  label: "GSC Impressions",
                  values: weeklySeries.map((w) => formatCompact(w.gscImpressions)),
                  deltaPct: weeklySeries[weeklySeries.length - 1]?.impressionsDeltaPct ?? null,
                },
                { label: "GSC CTR %", values: weeklySeries.map((w) => `${w.gscCtr}%`) },
                { label: "GSC Avg Position", values: weeklySeries.map((w) => w.gscPosition || "—") },
                {
                  label: "GA4 Sessions",
                  values: weeklySeries.map((w) => formatCompact(w.ga4Sessions)),
                  deltaPct: weeklySeries[weeklySeries.length - 1]?.sessionsDeltaPct ?? null,
                },
                { label: "GA4 Key Events", values: weeklySeries.map((w) => formatCompact(w.ga4KeyEvents)) },
                { label: "Bing Clicks", values: weeklySeries.map((w) => formatCompact(w.bingClicks)) },
                { label: "Bing Impressions", values: weeklySeries.map((w) => formatCompact(w.bingImpressions)) },
              ];
              return (
                <table className="w-full text-[12px]">
                  <thead>
                    <tr className="border-b border-[#EFECE4] text-left font-mono-label text-[10px] uppercase text-[#6B6A64]">
                      <th className="pb-2 pr-4 sticky left-0 bg-white">Metric (Col A)</th>
                      {weeklySeries.map((w) => (
                        <th key={w.weekLabel} className="pb-2 px-2.5 text-right whitespace-nowrap">
                          {w.weekLabel}
                        </th>
                      ))}
                      <th className="pb-2 pl-2.5 text-right">Latest WoW</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F4F1EA]">
                    {wowRows.map((row) => (
                      <tr key={row.label} className="hover:bg-[#FAF8F4]">
                        <td className="py-2 pr-4 font-medium text-[#141413] sticky left-0 bg-white">{row.label}</td>
                        {row.values.map((val, i) => (
                          <td key={i} className="py-2 px-2.5 text-right tabular-nums text-[#141413]">{val}</td>
                        ))}
                        <td className="py-2 pl-2.5 text-right tabular-nums">
                          {row.deltaPct !== undefined && row.deltaPct !== null ? (
                            <span className={row.deltaPct >= 0 ? "text-[#1E7A4C]" : "text-[#B33622]"}>
                              {row.deltaPct >= 0 ? "+" : ""}{row.deltaPct}%
                            </span>
                          ) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            })()}

            {reportViewMode === "mom" && (() => {
              const momRows: Array<{ label: string; values: Array<string | number>; deltaPct?: number | null }> = [
                {
                  label: "GSC Clicks",
                  values: monthlySeries.map((m) => formatCompact(m.gscClicks)),
                  deltaPct: monthlySeries[monthlySeries.length - 1]?.clicksDeltaPct ?? null,
                },
                { label: "GSC Impressions", values: monthlySeries.map((m) => formatCompact(m.gscImpressions)) },
                { label: "GSC CTR %", values: monthlySeries.map((m) => `${m.gscCtr}%`) },
                { label: "GSC Avg Position", values: monthlySeries.map((m) => m.gscPosition || "—") },
                {
                  label: "GA4 Sessions",
                  values: monthlySeries.map((m) => formatCompact(m.ga4Sessions)),
                  deltaPct: monthlySeries[monthlySeries.length - 1]?.sessionsDeltaPct ?? null,
                },
                { label: "GA4 Key Events", values: monthlySeries.map((m) => formatCompact(m.ga4KeyEvents)) },
                { label: "Bing Clicks", values: monthlySeries.map((m) => formatCompact(m.bingClicks)) },
                { label: "Bing Impressions", values: monthlySeries.map((m) => formatCompact(m.bingImpressions)) },
              ];
              return (
                <table className="w-full text-[12px]">
                  <thead>
                    <tr className="border-b border-[#EFECE4] text-left font-mono-label text-[10px] uppercase text-[#6B6A64]">
                      <th className="pb-2 pr-4 sticky left-0 bg-white">Metric (Col A)</th>
                      {monthlySeries.map((m) => (
                        <th key={m.month} className="pb-2 px-2.5 text-right whitespace-nowrap">{m.month}</th>
                      ))}
                      <th className="pb-2 pl-2.5 text-right">Latest MoM</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F4F1EA]">
                    {momRows.map((row) => (
                      <tr key={row.label} className="hover:bg-[#FAF8F4]">
                        <td className="py-2 pr-4 font-medium text-[#141413] sticky left-0 bg-white">{row.label}</td>
                        {row.values.map((val, i) => (
                          <td key={i} className="py-2 px-2.5 text-right tabular-nums text-[#141413]">{val}</td>
                        ))}
                        <td className="py-2 pl-2.5 text-right tabular-nums">
                          {row.deltaPct !== undefined && row.deltaPct !== null ? (
                            <span className={row.deltaPct >= 0 ? "text-[#1E7A4C]" : "text-[#B33622]"}>
                              {row.deltaPct >= 0 ? "+" : ""}{row.deltaPct}%
                            </span>
                          ) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            })()}

            {(reportViewMode === "blogs_keywords" || reportViewMode === "pages") && (
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="border-b border-[#EFECE4] text-left font-mono-label text-[10px] uppercase text-[#6B6A64]">
                    <th className="pb-2 pr-3">Page / Blog URL</th>
                    {reportViewMode === "blogs_keywords" && <th className="pb-2 px-2">Target Keywords</th>}
                    <th className="pb-2 px-2 text-right">Clicks</th>
                    <th className="pb-2 px-2 text-right">Impressions</th>
                    <th className="pb-2 px-2 text-right">Pos</th>
                    <th className="pb-2 px-2 text-right">GA4 Sessions</th>
                    <th className="pb-2 pl-2 text-right">Key Events</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F1EA]">
                  {(cardData?.trackedPages ?? []).map((p) => (
                    <tr key={p.path} className="hover:bg-[#FAF8F4]">
                      <td className="py-2 pr-3 max-w-[260px] truncate font-medium text-[#141413]">{p.path}</td>
                      {reportViewMode === "blogs_keywords" && (
                        <td className="py-2 px-2 text-[11px] text-[#5C5B55]">
                          {p.targetKeywords.length > 0
                            ? p.targetKeywords.map((k) => k.keyword).join(", ")
                            : "—"}
                        </td>
                      )}
                      <td className="py-2 px-2 text-right tabular-nums">{formatCompact(p.clicks)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{formatCompact(p.impressions)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{p.position || "—"}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{formatCompact(p.ga4Sessions)}</td>
                      <td className="py-2 pl-2 text-right tabular-nums">{formatCompact(p.ga4KeyEvents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {reportViewMode === "keywords" && (
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="border-b border-[#EFECE4] text-left font-mono-label text-[10px] uppercase text-[#6B6A64]">
                    <th className="pb-2 pr-3">Query</th>
                    <th className="pb-2 px-2">Intent</th>
                    <th className="pb-2 px-2 text-right">Clicks</th>
                    <th className="pb-2 px-2 text-right">Impressions</th>
                    <th className="pb-2 px-2 text-right">CTR %</th>
                    <th className="pb-2 pl-2 text-right">Avg Pos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4F1EA]">
                  {(cardData?.trackedQueries ?? []).map((q) => (
                    <tr key={q.query} className="hover:bg-[#FAF8F4]">
                      <td className="py-2 pr-3 font-medium text-[#141413]">{q.query}</td>
                      <td className="py-2 px-2 text-[11px] text-[#5C5B55]">{q.intent}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{formatCompact(q.clicks)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{formatCompact(q.impressions)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{q.ctr}%</td>
                      <td className="py-2 pl-2 text-right tabular-nums">{q.position || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: INSIGHTS (Hidden on client share links!) */}
      {tab === "insights" && !isClientShare && (
        <div className="space-y-3.5">
          {evaluations.length === 0 ? (
            <div className="bg-white border border-[#E7E3DA] rounded-[18px] p-6 text-center text-[13px] text-[#5C5B55]">
              No timeline events plotted on this report yet. Plot an event in the Timeline tab or via Claude MCP to see Before vs After impact insights.
            </div>
          ) : (
            evaluations.map((ev) => (
              <div key={ev.event.id} className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <VerdictBadge verdict={ev.verdict} />
                    <span className="font-mono-label text-[11px] text-[#6B6A64]">
                      {ev.event.date} · {ev.event.category} · Confidence {ev.confidence}
                    </span>
                  </div>
                  <span className="font-mono-label text-[11px] text-[#6B6A64]">
                    {ev.beforeRange} vs {ev.afterRange}
                  </span>
                </div>

                <h3 className="text-[15px] font-semibold text-[#141413]">{ev.event.title}</h3>
                <p className="text-[13px] text-[#3F3E39]">{ev.summary}</p>

                {ev.confounders.length > 0 && (
                  <div className="rounded-lg bg-[#FEF5E4] px-3 py-1.5 text-[11px] text-[#996609]">
                    Confounder overlap: {ev.confounders.join(", ")}
                  </div>
                )}

                {ev.snapshotDiff && (
                  <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F4] p-3 text-[12px] space-y-1">
                    <div className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
                      HTML Snapshot Diff · {ev.snapshotDiff.url}
                    </div>
                    <div>
                      Title: <span className="line-through text-[#6B6A64]">{ev.snapshotDiff.titleBefore ?? "—"}</span> →{" "}
                      <strong>{ev.snapshotDiff.titleAfter ?? "—"}</strong>
                    </div>
                  </div>
                )}

                {ev.topMovers.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[12px]">
                    {ev.topMovers.slice(0, 6).map((m) => (
                      <div key={m.label} className="flex items-center justify-between rounded border border-[#EFECE4] px-2.5 py-1">
                        <span className="truncate pr-2 text-[#141413]">{m.label}</span>
                        <span className={`shrink-0 font-mono-label text-[11px] ${m.deltaClicks > 0 ? "text-[#1E7A4C]" : "text-[#B33622]"}`}>
                          {m.beforeClicks} → {m.afterClicks} ({m.deltaClicks > 0 ? "+" : ""}{m.deltaClicks})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
