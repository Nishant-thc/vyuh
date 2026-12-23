"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, TrendingUp, TrendingDown, Minus, Clock, Sparkles, Table2, Activity, PlusCircle, CalendarRange } from "lucide-react";
import type {
  TimelinePoint,
  PlottedReportEvent,
  EventImpactEvaluation,
  EventImpactVerdict,
} from "@/lib/semantic/report-timeline";
import { formatCompact } from "@/components/v4/format";

type MetricKey =
  | "gscClicks"
  | "gscImpressions"
  | "gscCtr"
  | "gscPosition"
  | "ga4Sessions"
  | "ga4KeyEvents"
  | "bingClicks";

const METRIC_META: Record<MetricKey, { label: string; color: string; suffix?: string }> = {
  gscClicks: { label: "GSC Clicks", color: "#3B6FD8" },
  gscImpressions: { label: "GSC Impressions", color: "#6A5ACD" },
  gscCtr: { label: "GSC CTR %", color: "#128C84", suffix: "%" },
  gscPosition: { label: "Avg Position", color: "#C98A12" },
  ga4Sessions: { label: "GA4 Sessions", color: "#E07B2C" },
  ga4KeyEvents: { label: "GA4 Key Events", color: "#2E9E66" },
  bingClicks: { label: "Bing Clicks", color: "#0D9488" },
};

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

export function ReportTimelineWorkspace({
  report,
  series,
  weeklySeries = [],
  events,
  evaluations,
  overallVerdict,
  initialTab = "timeline",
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
  events: PlottedReportEvent[];
  evaluations: EventImpactEvaluation[];
  overallVerdict: EventImpactVerdict;
  initialTab?: "timeline" | "wow" | "insights" | "data";
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"timeline" | "wow" | "insights" | "data">(initialTab);
  const [metric, setMetric] = useState<MetricKey>("gscClicks");
  const [selectedEventId, setSelectedEventId] = useState<string | null>(events[0]?.id ?? null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showScopeForm, setShowScopeForm] = useState(false);

  const [evDate, setEvDate] = useState(new Date().toISOString().slice(0, 10));
  const [evTitle, setEvTitle] = useState("");
  const [evCategory, setEvCategory] = useState("META_UPDATE");
  const [evNote, setEvNote] = useState("");
  const [saving, setSaving] = useState(false);

  const [addUrlsText, setAddUrlsText] = useState("");
  const [addQueriesText, setAddQueriesText] = useState("");
  const [urlRegexInput, setUrlRegexInput] = useState(report.scope.urlRegex ?? "");
  const [savingScope, setSavingScope] = useState(false);

  const selectedEval = useMemo(
    () => evaluations.find((e) => e.event.id === selectedEventId) ?? evaluations[0] ?? null,
    [evaluations, selectedEventId]
  );

  // Compute SVG chart geometry
  const W = 900;
  const H = 240;
  const PAD_L = 44;
  const PAD_R = 16;
  const PAD_T = 22;
  const PAD_B = 28;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const vals = series.map((p) => Number(p[metric] ?? 0));
  const maxVal = Math.max(...vals, 1);
  const minVal = metric === "gscPosition" ? Math.min(...vals.filter((v) => v > 0), maxVal) : 0;
  const span = Math.max(maxVal - minVal, 1);

  const xAt = (idx: number) =>
    series.length <= 1 ? PAD_L : PAD_L + (idx / (series.length - 1)) * plotW;
  const yAt = (v: number) => {
    if (metric === "gscPosition") {
      // Lower position is higher on chart
      return v <= 0 ? PAD_T + plotH : PAD_T + ((v - minVal) / span) * plotH;
    }
    return PAD_T + plotH - ((v - minVal) / span) * plotH;
  };

  const pathD = series
    .map((p, idx) => `${idx === 0 ? "M" : "L"}${xAt(idx).toFixed(1)},${yAt(Number(p[metric] ?? 0)).toFixed(1)}`)
    .join(" ");

  const dateToIndex = new Map(series.map((p, i) => [p.date, i]));

  async function handlePlotEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!evTitle.trim() || !evDate) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/reports/${report.id}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: evDate,
          title: evTitle.trim(),
          category: evCategory,
          note: evNote.trim(),
          trackedMetrics: [metric, "gsc_clicks", "gsc_ctr", "gsc_position"],
        }),
      });
      if (res.ok) {
        setEvTitle("");
        setEvNote("");
        setShowAddForm(false);
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateScope(e: React.FormEvent) {
    e.preventDefault();
    setSavingScope(true);
    try {
      const addUrls = addUrlsText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const addQueries = addQueriesText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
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

  return (
    <div className="space-y-4">
      {/* Report Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 bg-white border border-[#E7E3DA] rounded-[18px] p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#6B6A64]">
              {report.reportType} · {report.hostname}
            </span>
            <span className="rounded-full border border-[#E3DFD4] bg-[#FAF8F4] px-2 py-0.5 text-[10px] font-mono-label text-[#5C5B55]">
              {report.createdVia === "MCP" ? "Created by Claude MCP" : "Created in Vyuh"}
            </span>
            {events.length > 0 && <VerdictBadge verdict={overallVerdict} />}
          </div>
          <h1 className="mt-1 font-serif-display text-[24px] text-[#141413]">{report.title}</h1>
          <div className="mt-1 text-[12px] text-[#5C5B55]">
            {report.scope.queries.length > 0
              ? `Tracking ${report.scope.queries.length} queries`
              : report.scope.urls.length > 0
                ? `Tracking ${report.scope.urls.length} URLs`
                : report.scope.urlRegex
                  ? `Dynamic URL rule: ${report.scope.urlRegex}`
                  : "Site-wide cohort"}{" "}
            · {events.length} plotted timeline event{events.length === 1 ? "" : "s"}
          </div>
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowScopeForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD7CA] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#141413] hover:border-[#141413]"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            Add Blogs / Edit Scope
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#141413] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#2C2C2A]"
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            Plot Event
          </button>
        </div>
      </div>

      {/* Inline Add Blogs / Edit Scope Form */}
      {showScopeForm && (
        <form
          onSubmit={handleUpdateScope}
          className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-4">
            <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">
              Append Blog / Page URLs (comma or newline)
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
              Append Queries (comma or newline)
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
              Auto-Match URL Regex (optional)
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
              className="w-full rounded-lg bg-[#141413] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#2C2C2A] disabled:opacity-60"
            >
              {savingScope ? "…" : "Update"}
            </button>
          </div>
        </form>
      )}

      {/* Inline Plot Event Form */}
      {showAddForm && (
        <form
          onSubmit={handlePlotEvent}
          className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-2">
            <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">
              Date
            </label>
            <input
              type="date"
              value={evDate}
              onChange={(e) => setEvDate(e.target.value)}
              className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px]"
              required
            />
          </div>
          <div className="md:col-span-4">
            <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">
              Event Title
            </label>
            <input
              type="text"
              placeholder="e.g. MG Motors Meta Tags Updated"
              value={evTitle}
              onChange={(e) => setEvTitle(e.target.value)}
              className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px]"
              required
            />
          </div>
          <div className="md:col-span-2">
            <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">
              Category
            </label>
            <select
              value={evCategory}
              onChange={(e) => setEvCategory(e.target.value)}
              className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px] bg-white"
            >
              <option value="META_UPDATE">Meta Update</option>
              <option value="CONTENT_UPDATE">Content Update</option>
              <option value="NEW_CONTENT">New Content</option>
              <option value="TECHNICAL_FIX">Technical Fix</option>
              <option value="SCHEMA">Schema</option>
              <option value="INTERNAL_LINKING">Internal Linking</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
          <div className="md:col-span-3">
            <label className="block font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">
              Note
            </label>
            <input
              type="text"
              placeholder="Optional context..."
              value={evNote}
              onChange={(e) => setEvNote(e.target.value)}
              className="w-full rounded-lg border border-[#DCD7CA] px-2.5 py-1.5 text-[12px]"
            />
          </div>
          <div className="md:col-span-1">
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-lg bg-[#3B6FD8] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#2F5EC0] disabled:opacity-60"
            >
              {saving ? "…" : "Save"}
            </button>
          </div>
        </form>
      )}

      {/* 4 Primary Tabs: Timeline | Week-on-Week | Insights | Data */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E7E3DA] pb-2">
        <button
          type="button"
          onClick={() => setTab("timeline")}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
            tab === "timeline"
              ? "bg-[#141413] text-white"
              : "text-[#5C5B55] hover:bg-[#EFECE4]"
          }`}
        >
          <Activity className="h-3.5 w-3.5" />
          Timeline ({events.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("wow")}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
            tab === "wow"
              ? "bg-[#141413] text-white"
              : "text-[#5C5B55] hover:bg-[#EFECE4]"
          }`}
        >
          <CalendarRange className="h-3.5 w-3.5" />
          Week-on-Week ({weeklySeries.length}w)
        </button>
        <button
          type="button"
          onClick={() => setTab("insights")}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
            tab === "insights"
              ? "bg-[#141413] text-white"
              : "text-[#5C5B55] hover:bg-[#EFECE4]"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          Insights ({evaluations.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("data")}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
            tab === "data"
              ? "bg-[#141413] text-white"
              : "text-[#5C5B55] hover:bg-[#EFECE4]"
          }`}
        >
          <Table2 className="h-3.5 w-3.5" />
          Data ({series.length}d)
        </button>
      </div>

      {/* TAB 1: TIMELINE */}
      {tab === "timeline" && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(METRIC_META) as MetricKey[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setMetric(k)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      metric === k
                        ? "border-[#141413] bg-[#141413] text-white"
                        : "border-[#E3DFD4] bg-[#FAF8F4] text-[#5C5B55] hover:border-[#141413]"
                    }`}
                  >
                    {METRIC_META[k].label}
                  </button>
                ))}
              </div>
              <div className="font-mono-label text-[11px] text-[#6B6A64]">
                Click any plotted pin to inspect Before vs After impact
              </div>
            </div>

            {series.length > 0 ? (
              <div className="w-full overflow-x-auto">
                <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[240px] min-w-[600px]">
                  {/* Before/After shaded bands for selected event */}
                  {selectedEval && (() => {
                    const [bStart, bEnd] = selectedEval.beforeRange.split("..");
                    const [aStart, aEnd] = selectedEval.afterRange.split("..");
                    const bi1 = series.findIndex((p) => p.date >= bStart);
                    const bi2 = series.findIndex((p) => p.date >= bEnd);
                    const ai1 = series.findIndex((p) => p.date >= aStart);
                    const ai2 = [...series].reverse().findIndex((p) => p.date <= aEnd);
                    const aEndIdx = ai2 >= 0 ? series.length - 1 - ai2 : -1;
                    return (
                      <>
                        {bi1 >= 0 && bi2 >= bi1 && (
                          <rect
                            x={xAt(bi1)}
                            y={PAD_T}
                            width={Math.max(4, xAt(bi2) - xAt(bi1))}
                            height={plotH}
                            fill="#EFECE4"
                            opacity={0.55}
                          />
                        )}
                        {ai1 >= 0 && aEndIdx >= ai1 && (
                          <rect
                            x={xAt(ai1)}
                            y={PAD_T}
                            width={Math.max(4, xAt(aEndIdx) - xAt(ai1))}
                            height={plotH}
                            fill={
                              selectedEval.verdict === "POSITIVE"
                                ? "#DCFCE7"
                                : selectedEval.verdict === "NEGATIVE"
                                  ? "#FEE2E2"
                                  : "#FEF3C7"
                            }
                            opacity={0.55}
                          />
                        )}
                      </>
                    );
                  })()}

                  {/* Gridlines */}
                  {[0, 0.5, 1].map((t) => {
                    const y = PAD_T + t * plotH;
                    const v =
                      metric === "gscPosition"
                        ? minVal + t * span
                        : maxVal - t * span;
                    return (
                      <g key={t}>
                        <line x1={PAD_L} y1={y} x2={W - PAD_R} y2={y} stroke="#EFECE4" strokeWidth="1" />
                        <text x={PAD_L - 6} y={y + 3} textAnchor="end" fontSize="10" fill="#6B6A64">
                          {metric === "gscCtr" || metric === "gscPosition" ? v.toFixed(1) : formatCompact(Math.round(v))}
                        </text>
                      </g>
                    );
                  })}

                  {/* Main Metric Line */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke={METRIC_META[metric].color}
                    strokeWidth="2.2"
                  />

                  {/* Event Pins */}
                  {events.map((ev) => {
                    const idx = dateToIndex.get(ev.date);
                    if (idx === undefined) return null;
                    const x = xAt(idx);
                    const isSel = ev.id === selectedEventId;
                    return (
                      <g
                        key={ev.id}
                        className="cursor-pointer"
                        onClick={() => setSelectedEventId(ev.id)}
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
                        <circle
                          cx={x}
                          cy={PAD_T - 4}
                          r={isSel ? 6 : 4.5}
                          fill={isSel ? "#141413" : "#C98A12"}
                        />
                        <text x={x} y={H - 8} textAnchor="middle" fontSize="9" fill="#141413" fontWeight="600">
                          {ev.date.slice(5)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-8 text-center">
                No daily time-series rows recorded for this cohort in the selected window yet.
              </div>
            )}

            {/* Selected Event Impact Strip */}
            {selectedEval && (
              <div className="rounded-xl border border-[#E7E3DA] bg-[#FAF8F4] p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-label text-[11px] font-semibold text-[#141413]">
                      {selectedEval.event.date}
                    </span>
                    <span className="text-[13px] font-semibold text-[#141413]">
                      {selectedEval.event.title}
                    </span>
                    <VerdictBadge verdict={selectedEval.verdict} />
                  </div>
                  <span className="font-mono-label text-[10px] text-[#6B6A64]">
                    Before {selectedEval.beforeRange} vs After {selectedEval.afterRange}
                  </span>
                </div>
                <p className="text-[12px] text-[#141413]">{selectedEval.summary}</p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 text-[12px]">
                  <div className="rounded-lg bg-white border border-[#EFECE4] p-2">
                    <div className="text-[10px] text-[#6B6A64]">GSC Clicks</div>
                    <div className="font-semibold text-[#141413]">
                      {formatCompact(selectedEval.metrics.gscClicks.before)} →{" "}
                      {formatCompact(selectedEval.metrics.gscClicks.after)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-[#EFECE4] p-2">
                    <div className="text-[10px] text-[#6B6A64]">Impressions</div>
                    <div className="font-semibold text-[#141413]">
                      {formatCompact(selectedEval.metrics.gscImpressions.before)} →{" "}
                      {formatCompact(selectedEval.metrics.gscImpressions.after)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-[#EFECE4] p-2">
                    <div className="text-[10px] text-[#6B6A64]">CTR %</div>
                    <div className="font-semibold text-[#141413]">
                      {selectedEval.metrics.gscCtr.before}% → {selectedEval.metrics.gscCtr.after}%
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-[#EFECE4] p-2">
                    <div className="text-[10px] text-[#6B6A64]">Avg Position</div>
                    <div className="font-semibold text-[#141413]">
                      {selectedEval.metrics.gscPosition.before || "—"} →{" "}
                      {selectedEval.metrics.gscPosition.after || "—"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-[#EFECE4] p-2">
                    <div className="text-[10px] text-[#6B6A64]">GA4 Sessions</div>
                    <div className="font-semibold text-[#141413]">
                      {formatCompact(selectedEval.metrics.ga4Sessions.before)} →{" "}
                      {formatCompact(selectedEval.metrics.ga4Sessions.after)}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: WEEK-ON-WEEK */}
      {tab === "wow" && (
        <div className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 overflow-x-auto">
          <div className="mb-3 flex items-center justify-between">
            <div className="font-mono-label text-[11px] uppercase text-[#6B6A64]">
              Week-on-Week Performance Scorecard (GSC + GA4 + Bing)
            </div>
          </div>
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-[#EFECE4] text-left font-mono-label text-[10px] uppercase text-[#6B6A64]">
                <th className="pb-2 pr-3">Week</th>
                <th className="pb-2 px-2 text-right">GSC Clicks</th>
                <th className="pb-2 px-2 text-right">WoW</th>
                <th className="pb-2 px-2 text-right">Impressions</th>
                <th className="pb-2 px-2 text-right">CTR</th>
                <th className="pb-2 px-2 text-right">Avg Pos</th>
                <th className="pb-2 px-2 text-right">GA4 Sessions</th>
                <th className="pb-2 px-2 text-right">WoW</th>
                <th className="pb-2 pl-2 text-right">Bing Clicks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4F1EA]">
              {[...weeklySeries].reverse().map((w) => (
                <tr key={w.weekLabel} className="hover:bg-[#FAF8F4]">
                  <td className="py-2 pr-3 font-mono-label text-[#141413]">{w.weekLabel}</td>
                  <td className="py-2 px-2 text-right tabular-nums font-medium">{formatCompact(w.gscClicks)}</td>
                  <td className="py-2 px-2 text-right tabular-nums">
                    {w.clicksDeltaPct !== null ? (
                      <span className={w.clicksDeltaPct >= 0 ? "text-[#1E7A4C]" : "text-[#B33622]"}>
                        {w.clicksDeltaPct >= 0 ? "+" : ""}{w.clicksDeltaPct}%
                      </span>
                    ) : "—"}
                  </td>
                  <td className="py-2 px-2 text-right tabular-nums">{formatCompact(w.gscImpressions)}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{w.gscCtr}%</td>
                  <td className="py-2 px-2 text-right tabular-nums">{w.gscPosition || "—"}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{formatCompact(w.ga4Sessions)}</td>
                  <td className="py-2 px-2 text-right tabular-nums">
                    {w.sessionsDeltaPct !== null ? (
                      <span className={w.sessionsDeltaPct >= 0 ? "text-[#1E7A4C]" : "text-[#B33622]"}>
                        {w.sessionsDeltaPct >= 0 ? "+" : ""}{w.sessionsDeltaPct}%
                      </span>
                    ) : "—"}
                  </td>
                  <td className="py-2 pl-2 text-right tabular-nums">{formatCompact(w.bingClicks)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: INSIGHTS */}
      {tab === "insights" && (
        <div className="space-y-3.5">
          {evaluations.length === 0 ? (
            <div className="bg-white border border-[#E7E3DA] rounded-[18px] p-6 text-center text-[13px] text-[#5C5B55]">
              No timeline events plotted on this report yet. Plot an event (via Claude MCP or{" "}
              <strong>+ Plot Event</strong>) to measure Positive vs Negative post-change impact.
            </div>
          ) : (
            evaluations.map((ev) => (
              <div
                key={ev.event.id}
                className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-3"
              >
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
                    <div>Word count delta: {ev.snapshotDiff.wordDelta >= 0 ? `+${ev.snapshotDiff.wordDelta}` : ev.snapshotDiff.wordDelta}</div>
                  </div>
                )}

                {ev.topMovers.length > 0 && (
                  <div>
                    <div className="font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1.5">
                      Top Query Movers After Change
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[12px]">
                      {ev.topMovers.slice(0, 6).map((m) => (
                        <div
                          key={m.label}
                          className="flex items-center justify-between rounded border border-[#EFECE4] px-2.5 py-1"
                        >
                          <span className="truncate pr-2 text-[#141413]">{m.label}</span>
                          <span
                            className={`shrink-0 font-mono-label text-[11px] ${
                              m.deltaClicks > 0 ? "text-[#1E7A4C]" : "text-[#B33622]"
                            }`}
                          >
                            {m.beforeClicks} → {m.afterClicks} ({m.deltaClicks > 0 ? "+" : ""}
                            {m.deltaClicks})
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: DATA */}
      {tab === "data" && (
        <div className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-[#EFECE4] text-left font-mono-label text-[10px] uppercase text-[#6B6A64]">
                <th className="pb-2 pr-3">Date</th>
                <th className="pb-2 px-2 text-right">GSC Clicks</th>
                <th className="pb-2 px-2 text-right">GSC Impr</th>
                <th className="pb-2 px-2 text-right">CTR %</th>
                <th className="pb-2 px-2 text-right">Avg Pos</th>
                <th className="pb-2 px-2 text-right">GA4 Sessions</th>
                <th className="pb-2 pl-2 text-right">Bing Clicks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4F1EA]">
              {[...series].reverse().slice(0, 60).map((row) => (
                <tr key={row.date} className="hover:bg-[#FAF8F4]">
                  <td className="py-1.5 pr-3 font-mono-label text-[#141413]">{row.date}</td>
                  <td className="py-1.5 px-2 text-right tabular-nums">{formatCompact(row.gscClicks)}</td>
                  <td className="py-1.5 px-2 text-right tabular-nums">{formatCompact(row.gscImpressions)}</td>
                  <td className="py-1.5 px-2 text-right tabular-nums">{row.gscCtr}%</td>
                  <td className="py-1.5 px-2 text-right tabular-nums">{row.gscPosition || "—"}</td>
                  <td className="py-1.5 px-2 text-right tabular-nums">{formatCompact(row.ga4Sessions)}</td>
                  <td className="py-1.5 pl-2 text-right tabular-nums">{formatCompact(row.bingClicks)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
