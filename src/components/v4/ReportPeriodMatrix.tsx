"use client";

import { useEffect, useRef } from "react";
import { formatCompact } from "@/components/v4/format";

export interface PeriodBucket {
  key: string; // unique id (week label / YYYY-MM)
  label: string; // short header e.g. "W52" or "Dec 2026"
  range: string; // sub label e.g. "Dec 17 – Dec 23"
  days: number;
  expectedDays: number;
  /** Days inside this period that Analytics / Bing have data for. */
  ga4Days: number;
  bingDays: number;
  gscClicks: number;
  gscImpressions: number;
  gscCtr: number;
  gscPosition: number;
  ga4Sessions: number;
  ga4KeyEvents: number;
  bingClicks: number;
  bingImpressions: number;
}

type Source = "gsc" | "ga4" | "bing";

interface MetricDef {
  id: string;
  label: string;
  source: Source;
  get: (b: PeriodBucket) => number;
  fmt: (v: number) => string;
  kind: "count" | "rate" | "position";
}

const SOURCE_META: Record<Source, { label: string; dot: string; tint: string }> = {
  gsc: { label: "Google Search Console", dot: "#3B6FD8", tint: "#F3F6FD" },
  ga4: { label: "Google Analytics 4", dot: "#E07B2C", tint: "#FEF6EE" },
  bing: { label: "Bing Webmaster", dot: "#128C84", tint: "#EEF8F7" },
};

const METRICS: MetricDef[] = [
  { id: "gscClicks", label: "Clicks", source: "gsc", get: (b) => b.gscClicks, fmt: (v) => formatCompact(Math.round(v)), kind: "count" },
  { id: "gscImpressions", label: "Impressions", source: "gsc", get: (b) => b.gscImpressions, fmt: (v) => formatCompact(Math.round(v)), kind: "count" },
  { id: "gscCtr", label: "CTR", source: "gsc", get: (b) => b.gscCtr, fmt: (v) => `${v.toFixed(2)}%`, kind: "rate" },
  { id: "gscPosition", label: "Avg position", source: "gsc", get: (b) => b.gscPosition, fmt: (v) => (v > 0 ? v.toFixed(1) : "—"), kind: "position" },
  { id: "ga4Sessions", label: "Sessions", source: "ga4", get: (b) => b.ga4Sessions, fmt: (v) => formatCompact(Math.round(v)), kind: "count" },
  { id: "ga4KeyEvents", label: "Key events", source: "ga4", get: (b) => b.ga4KeyEvents, fmt: (v) => formatCompact(Math.round(v)), kind: "count" },
  { id: "bingClicks", label: "Clicks", source: "bing", get: (b) => b.bingClicks, fmt: (v) => formatCompact(Math.round(v)), kind: "count" },
  { id: "bingImpressions", label: "Impressions", source: "bing", get: (b) => b.bingImpressions, fmt: (v) => formatCompact(Math.round(v)), kind: "count" },
];

function isComplete(b: PeriodBucket) {
  return b.days >= b.expectedDays;
}

/** Days of data this source has in the period. Zero means unknown, which is not the same as none. */
const coveredDays = (src: Source, b: PeriodBucket) => (src === "ga4" ? b.ga4Days : src === "bing" ? b.bingDays : b.days);

/** Returns { text, tone } describing change vs previous complete period. */
function deltaFor(def: MetricDef, cur: PeriodBucket, prev: PeriodBucket | undefined) {
  if (!prev || coveredDays(def.source, cur) < cur.expectedDays || coveredDays(def.source, prev) < prev.expectedDays) return null;
  const a = def.get(cur);
  const b = def.get(prev);
  if (def.kind === "rate") {
    const d = a - b;
    if (Math.abs(d) < 0.005) return { text: "0.00 pp", tone: "flat" as const };
    return { text: `${d > 0 ? "+" : ""}${d.toFixed(2)} pp`, tone: d > 0 ? ("good" as const) : ("bad" as const) };
  }
  if (def.kind === "position") {
    if (a <= 0 || b <= 0) return null;
    const d = a - b;
    if (Math.abs(d) < 0.05) return { text: "0.0", tone: "flat" as const };
    // lower position number is better
    return { text: `${d > 0 ? "+" : ""}${d.toFixed(1)}`, tone: d < 0 ? ("good" as const) : ("bad" as const) };
  }
  if (b <= 0) return a > 0 ? { text: "new", tone: "good" as const } : null;
  const pct = ((a - b) / b) * 100;
  if (Math.abs(pct) < 0.05) return { text: "0%", tone: "flat" as const };
  return { text: `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`, tone: pct > 0 ? ("good" as const) : ("bad" as const) };
}

const TONE_CLASS = {
  good: "text-[#1E7A4C]",
  bad: "text-[#B33622]",
  flat: "text-[#9A9890]",
} as const;

export function buildMatrixTsv(buckets: PeriodBucket[], connected: { ga4: boolean; bing: boolean }) {
  const rows: string[] = [["Metric", ...buckets.map((b) => `${b.label} (${b.range})`)].join("\t")];
  for (const def of METRICS) {
    if ((def.source === "ga4" && !connected.ga4) || (def.source === "bing" && !connected.bing)) continue;
    const prefix = def.source === "gsc" ? "GSC" : def.source === "ga4" ? "GA4" : "Bing";
    rows.push(
      [`${prefix} ${def.label}`, ...buckets.map((b) => {
        const v = def.get(b);
        if (coveredDays(def.source, b) === 0) return "";
        return def.kind === "rate" ? `${v.toFixed(2)}%` : def.kind === "position" ? (v > 0 ? v.toFixed(1) : "") : Math.round(v);
      })].join("\t")
    );
  }
  return rows.join("\n");
}

export function ReportPeriodMatrix({
  buckets,
  mode,
  ga4Connected,
  bingConnected,
}: {
  buckets: PeriodBucket[];
  mode: "week" | "month";
  ga4Connected: boolean;
  bingConnected: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  // Open on the latest period; earlier ones are a scroll to the left.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [mode, buckets.length]);

  if (buckets.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#E3DFD4] p-8 text-center text-[12px] text-[#6B6A64]">
        Not enough daily history yet to build a {mode === "week" ? "week-on-week" : "month-on-month"} view.
      </div>
    );
  }

  const visible = METRICS.filter(
    (m) => !(m.source === "ga4" && !ga4Connected) && !(m.source === "bing" && !bingConnected)
  );
  const sources = (["gsc", "ga4", "bing"] as Source[]).filter((s) => visible.some((m) => m.source === s));
  const lastIdx = buckets.length - 1;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#6B6A64]">
        <span>
          Change is against the previous complete {mode}. Scroll left for earlier {mode}s.
        </span>
        <span className="inline-flex items-center gap-3">
          <span><span className="text-[#1E7A4C] font-semibold">Green</span> = improving</span>
          <span><span className="text-[#B33622] font-semibold">Red</span> = declining</span>
          <span className="rounded bg-[#FEF5E4] px-1.5 py-0.5 text-[#996609]">Partial</span>
        </span>
      </div>

      <div ref={scroller} className="overflow-x-auto rounded-xl border border-[#E7E3DA]">
        <table className="w-full border-separate border-spacing-0 text-[12px]">
          <thead>
            <tr>
              <th className="sticky left-0 z-20 min-w-[170px] border-b border-r border-[#E7E3DA] bg-[#FAF8F4] px-3 py-2.5 text-left text-[12px] font-normal text-[#6B6A64]">
                Metric
              </th>
              {buckets.map((b, i) => (
                <th
                  key={b.key}
                  className={`min-w-[108px] border-b border-[#E7E3DA] px-3 py-2 text-right align-bottom ${
                    i === lastIdx ? "bg-[#F1EDE4]" : "bg-[#FAF8F4]"
                  }`}
                >
                  <div className="text-[12px] font-semibold text-[#141413]">{b.label}</div>
                  <div className="text-[12px] font-normal text-[#6B6A64] whitespace-nowrap">{b.range}</div>
                  {!isComplete(b) && (
                    <div className="mt-0.5 inline-block rounded bg-[#FEF5E4] px-1.5 py-px text-[11px] font-medium text-[#996609]">
                      Partial · {b.days}/{b.expectedDays}d
                    </div>
                  )}
                  {i === lastIdx && isComplete(b) && (
                    <div className="mt-0.5 inline-block rounded bg-[#141413] px-1.5 py-px text-[11px] font-medium text-white">Latest</div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sources.map((src) => (
              <SourceGroup key={src} src={src} metrics={visible.filter((m) => m.source === src)} buckets={buckets} lastIdx={lastIdx} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SourceGroup({
  src,
  metrics,
  buckets,
  lastIdx,
}: {
  src: Source;
  metrics: MetricDef[];
  buckets: PeriodBucket[];
  lastIdx: number;
}) {
  const meta = SOURCE_META[src];
  return (
    <>
      <tr>
        <td
          className="sticky left-0 z-10 whitespace-nowrap border-b border-[#E7E3DA] px-3 py-1.5 text-[12px] font-medium text-[#3D3C38]"
          style={{ backgroundColor: meta.tint }}
        >
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ backgroundColor: meta.dot }} />
          {meta.label}
        </td>
        <td colSpan={buckets.length} className="border-b border-[#E7E3DA]" style={{ backgroundColor: meta.tint }} />
      </tr>
      {metrics.map((def) => (
        <tr key={def.id} className="group">
          <td className="sticky left-0 z-10 border-b border-r border-[#F1EDE4] bg-white px-3 py-2 font-medium text-[#141413] group-hover:bg-[#FAF8F4]">
            {def.label}
          </td>
          {buckets.map((b, i) => {
            const d = deltaFor(def, b, buckets[i - 1]);
            const has = coveredDays(src, b);
            return (
              <td
                key={b.key}
                className={`border-b border-[#F1EDE4] px-3 py-1.5 text-right align-top group-hover:bg-[#FAF8F4] ${
                  i === lastIdx ? "bg-[#FBF9F5]" : "bg-white"
                }`}
              >
                <div className="tabular-nums text-[13px] font-semibold text-[#141413]">{has === 0 ? <span className="font-normal text-[#8A8880]">–</span> : def.fmt(def.get(b))}</div>
                <div className={`text-[12px] tabular-nums ${d ? TONE_CLASS[d.tone] : "text-transparent"}`}>
                  {d ? d.text : src !== "gsc" && has > 0 && has < b.expectedDays ? <span className="text-[#996609]">{has} of {b.expectedDays} days</span> : "·"}
                </div>
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}
