"use client";

import { formatNumber } from "@/lib/utils";

export function MiniSparkline({
  values,
  color = "#0D9488",
}: {
  values: number[];
  color?: string;
}) {
  if (!values || values.length < 2) {
    return <span className="text-[11px] text-slate-400">—</span>;
  }
  const width = 76;
  const height = 22;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(1, max - min);
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - 2 - ((v - min) / range) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="inline-block overflow-visible"
      aria-label="Trend sparkline"
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
}

export function TopOpportunityBars({
  title,
  items,
  accentClass = "bg-teal-600",
  valueSuffix = "/mo",
}: {
  title: string;
  items: Array<{ label: string; value: number; sublabel?: string }>;
  accentClass?: string;
  valueSuffix?: string;
}) {
  if (items.length === 0) return null;
  const max = Math.max(1, ...items.map((i) => i.value));
  const top = items[0];

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {top && (
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-50 border border-teal-200 text-xs text-teal-800">
            <span className="font-semibold">#1 Opportunity:</span>
            <span className="truncate max-w-[220px]">{top.label}</span>
            <span className="font-semibold tabular-nums">
              +{formatNumber(top.value)}
              {valueSuffix}
            </span>
          </div>
        )}
      </div>

      <div className="space-y-2.5">
        {items.map((item) => {
          const pct = Math.max(4, Math.round((item.value / max) * 100));
          return (
            <div key={item.label} className="grid grid-cols-12 items-center gap-3 text-xs">
              <div className="col-span-5 sm:col-span-4 truncate font-medium text-slate-800" title={item.label}>
                {item.label}
                {item.sublabel && (
                  <span className="ml-1.5 text-[11px] text-slate-400 font-normal">
                    {item.sublabel}
                  </span>
                )}
              </div>
              <div className="col-span-5 sm:col-span-6">
                <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${accentClass}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
              <div className="col-span-2 text-right font-semibold tabular-nums text-slate-800">
                +{formatNumber(item.value)}
                <span className="text-[10px] font-normal text-slate-400">{valueSuffix}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function BeforeAfterBars({
  series,
  rolloutDate,
}: {
  series: Array<{ date: string; clicks: number; phase: "before" | "after" }>;
  rolloutDate: string;
}) {
  if (series.length === 0) {
    return (
      <p className="text-xs text-slate-500">
        Not enough finalized daily GSC totals around {rolloutDate} to render a before/after chart.
      </p>
    );
  }
  const max = Math.max(1, ...series.map((s) => s.clicks));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-slate-400" /> Before ({rolloutDate})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-xs bg-teal-600" /> After
          </span>
        </div>
        <span className="tabular-nums">Peak day: {formatNumber(max)} clicks</span>
      </div>
      <div className="h-24 flex items-end gap-1 pt-2 border-b border-slate-200">
        {series.map((d) => {
          const h = Math.max(6, Math.round((d.clicks / max) * 100));
          return (
            <div
              key={d.date}
              title={`${d.date}: ${formatNumber(d.clicks)} clicks (${d.phase})`}
              className="flex-1 flex flex-col justify-end h-full group"
            >
              <div
                className={`w-full rounded-t-xs transition-opacity group-hover:opacity-80 ${
                  d.phase === "before" ? "bg-slate-300" : "bg-teal-600"
                }`}
                style={{ height: `${h}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex justify-between text-[10px] text-slate-400 tabular-nums">
        <span>{series[0]?.date}</span>
        <span className="font-medium text-amber-700">Rollout: {rolloutDate}</span>
        <span>{series[series.length - 1]?.date}</span>
      </div>
    </div>
  );
}

export function CalendarHeatmapGrid({
  cells,
  metric,
}: {
  cells: Array<{
    date: string;
    weekday: string;
    value: number;
    clicks: number;
    impressions: number;
    level: 0 | 1 | 2 | 3 | 4;
  }>;
  metric: string;
}) {
  if (cells.length === 0) {
    return (
      <p className="text-xs text-slate-500">No finalized daily GSC records available yet.</p>
    );
  }

  const levelColors: Record<0 | 1 | 2 | 3 | 4, string> = {
    0: "bg-slate-100 border-slate-200",
    1: "bg-teal-100 border-teal-200",
    2: "bg-teal-300 border-teal-400",
    3: "bg-teal-500 border-teal-600",
    4: "bg-teal-700 border-teal-800",
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {cells.map((c) => (
          <div
            key={c.date}
            title={`${c.date} (${c.weekday}) — ${metric}: ${c.value} | Clicks: ${formatNumber(c.clicks)} | Impr: ${formatNumber(c.impressions)}`}
            className={`h-5 w-5 rounded-xs border transition-transform hover:scale-125 cursor-default ${levelColors[c.level]}`}
          />
        ))}
      </div>
      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <span>
          {cells[0]?.date} → {cells[cells.length - 1]?.date} ({cells.length} finalized days)
        </span>
        <div className="flex items-center gap-1.5">
          <span>Lower</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span key={lvl} className={`h-3 w-3 rounded-xs border ${levelColors[lvl]}`} />
          ))}
          <span>Higher</span>
        </div>
      </div>
    </div>
  );
}
