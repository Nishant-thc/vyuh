"use client";

import { useState } from "react";
import { DeltaChip, SOURCE_META, type V4Source } from "./primitives";
import { formatCompact } from "./format";

/**
 * Trend Chart (Area/Line with Y/X axes, interactive hover tooltip, provisional hatched tail & ◆ markers)
 */
export function V4TrendChart({
  series,
  primaryColor = "#3B6FD8",
  secondaryColor = "#128C84",
  provisionalTailDays = 2,
  height = 175,
  primaryLabel = "Google",
  secondaryLabel = "Bing",
}: {
  series: Array<{
    date: string;
    primary: number;
    secondary?: number;
    eventLabel?: string;
  }>;
  primaryColor?: string;
  secondaryColor?: string;
  provisionalTailDays?: number;
  height?: number;
  primaryLabel?: string;
  secondaryLabel?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div className="h-[150px] flex items-center justify-center text-[12px] text-[#6B6A64] bg-[#FAF9F5] rounded-xl border border-[#E7E3DA]">
        No daily trend points in this window
      </div>
    );
  }

  const W = 660;
  const H = height;
  const padL = 44;
  const padR = 12;
  const padT = 14;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const hasSecondary = series.some((d) => typeof d.secondary === "number" && d.secondary > 0);
  const maxVal = Math.max(
    ...series.map((d) => Math.max(d.primary, d.secondary ?? 0)),
    1
  );

  const toX = (i: number) =>
    series.length === 1 ? padL + plotW / 2 : padL + (i / (series.length - 1)) * plotW;
  const toY = (v: number) => padT + plotH - (v / maxVal) * plotH;

  const linePts = series.map((d, i) => `${toX(i).toFixed(1)},${toY(d.primary).toFixed(1)}`).join(" ");
  const areaPts = `${toX(0).toFixed(1)},${(padT + plotH).toFixed(1)} ${linePts} ${toX(
    series.length - 1
  ).toFixed(1)},${(padT + plotH).toFixed(1)}`;

  const secPts = hasSecondary
    ? series
        .map((d, i) => `${toX(i).toFixed(1)},${toY(d.secondary ?? 0).toFixed(1)}`)
        .join(" ")
    : null;

  const provStartIdx = Math.max(0, series.length - provisionalTailDays);
  const provX = series.length > 1 ? toX(provStartIdx) : W - padR;
  const activePoint = hoverIdx !== null ? series[hoverIdx] : null;
  const midIdx = Math.floor((series.length - 1) / 2);

  return (
    <div className="w-full relative" onMouseLeave={() => setHoverIdx(null)}>
      {activePoint && hoverIdx !== null && (
        <div
          className="absolute top-1 z-10 pointer-events-none bg-[#141413] text-[#F5F3EE] rounded-xl px-3 py-1.5 text-[11px] font-mono-label shadow-sm"
          style={{
            left: `${Math.min(72, Math.max(8, (hoverIdx / Math.max(1, series.length - 1)) * 80))}%`,
          }}
        >
          <div className="text-[#A8A69E]">{activePoint.date}</div>
          <div className="font-semibold">
            {primaryLabel}: {activePoint.primary.toLocaleString("en-US")}
          </div>
          {hasSecondary && (
            <div>
              {secondaryLabel}: {(activePoint.secondary ?? 0).toLocaleString("en-US")}
            </div>
          )}
          {activePoint.eventLabel && (
            <div className="text-[#E8A33A] mt-0.5">◆ {activePoint.eventLabel}</div>
          )}
        </div>
      )}

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible">
        <defs>
          <linearGradient id={`grad-${primaryColor.replace("#", "")}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={primaryColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={primaryColor} stopOpacity="0.01" />
          </linearGradient>
          <pattern id="prov-hatch" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="6" stroke="#141413" strokeOpacity="0.12" strokeWidth="1.5" />
          </pattern>
        </defs>

        {/* Y-Axis gridlines & labels */}
        {[0, 0.5, 1].map((frac) => {
          const y = padT + plotH - frac * plotH;
          const val = Math.round(maxVal * frac);
          return (
            <g key={frac}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="#E7E3DA"
                strokeDasharray={frac === 0 ? undefined : "3 3"}
                strokeWidth="1"
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="10"
                fill="#6B6A64"
                fontFamily="var(--font-mono-code), monospace"
              >
                {formatCompact(val)}
              </text>
            </g>
          );
        })}

        {/* Provisional tail hatched zone */}
        {provisionalTailDays > 0 && series.length > 3 && (
          <rect
            x={provX}
            y={padT}
            width={Math.max(0, W - padR - provX)}
            height={plotH}
            fill="url(#prov-hatch)"
            rx="4"
          />
        )}

        <polygon points={areaPts} fill={`url(#grad-${primaryColor.replace("#", "")})`} />
        <polyline
          fill="none"
          stroke={primaryColor}
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={linePts}
        />

        {secPts && (
          <polyline
            fill="none"
            stroke={secondaryColor}
            strokeWidth="1.75"
            strokeDasharray="4 3"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={secPts}
          />
        )}

        {/* X-Axis date ticks */}
        {[0, midIdx, series.length - 1]
          .filter((v, i, a) => a.indexOf(v) === i)
          .map((idx) => (
            <text
              key={idx}
              x={toX(idx)}
              y={H - 5}
              textAnchor={idx === 0 ? "start" : idx === series.length - 1 ? "end" : "middle"}
              fontSize="10"
              fill="#6B6A64"
              fontFamily="var(--font-mono-code), monospace"
            >
              {series[idx]?.date.slice(5)}
            </text>
          ))}

        {/* Event markers (◆) */}
        {series.map((d, i) =>
          d.eventLabel ? (
            <g key={`${d.date}-${i}`} transform={`translate(${toX(i)}, ${toY(d.primary)})`}>
              <polygon
                points="0,-6 5,0 0,6 -5,0"
                fill="#141413"
                stroke="#FFFFFF"
                strokeWidth="1.5"
              />
            </g>
          ) : null
        )}

        {/* Hover crosshair + interactive hit targets */}
        {hoverIdx !== null && (
          <>
            <line
              x1={toX(hoverIdx)}
              y1={padT}
              x2={toX(hoverIdx)}
              y2={padT + plotH}
              stroke="#141413"
              strokeOpacity="0.3"
              strokeDasharray="2 2"
            />
            <circle
              cx={toX(hoverIdx)}
              cy={toY(series[hoverIdx].primary)}
              r="4.5"
              fill={primaryColor}
              stroke="#FFFFFF"
              strokeWidth="2"
            />
          </>
        )}

        {series.map((d, i) => {
          const sliceW = plotW / Math.max(1, series.length);
          return (
            <rect
              key={`hit-${d.date}-${i}`}
              x={toX(i) - sliceW / 2}
              y={padT}
              width={Math.max(8, sliceW)}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
            />
          );
        })}
      </svg>

      <div className="mt-1 flex items-center justify-between text-[11px] font-mono-label text-[#6B6A64]">
        <span>{series[0]?.date}</span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: primaryColor }} />
            {primaryLabel}
          </span>
          {hasSecondary && (
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: secondaryColor }} />
              {secondaryLabel}
            </span>
          )}
          {provisionalTailDays > 0 && <span className="text-[#6B6A64]">▨ Provisional</span>}
        </div>
        <span>{series[series.length - 1]?.date}</span>
      </div>
    </div>
  );
}

/**
 * Split Bar (Share of a whole <= 6 parts)
 */
export function V4SplitBar({
  segments,
}: {
  segments: Array<{ label: string; value: number; color: string }>;
}) {
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  if (total === 0) {
    return <div className="text-[12px] text-[#6B6A64]">No breakdown data</div>;
  }

  return (
    <div>
      <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-[#F5F3EE] gap-0.5">
        {segments.map((seg) => {
          const pct = (Math.max(0, seg.value) / total) * 100;
          if (pct <= 0) return null;
          return (
            <div
              key={seg.label}
              style={{ width: `${pct}%`, backgroundColor: seg.color }}
              title={`${seg.label}: ${pct.toFixed(1)}%`}
              className="h-full first:rounded-l-full last:rounded-r-full"
            />
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {segments.map((seg) => {
          const pct = Math.round((Math.max(0, seg.value) / total) * 100);
          return (
            <div key={seg.label} className="flex items-center gap-1.5 text-[12px]">
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: seg.color }}
              />
              <span className="text-[#5C5B55]">{seg.label}</span>
              <span className="font-mono-label font-semibold text-[#141413] tabular-nums">
                {pct}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Donut Chart (Ring + total in middle + legend)
 */
export function V4Donut({
  segments,
  centerLabel = "Total",
}: {
  segments: Array<{ label: string; value: number; color: string }>;
  centerLabel?: string;
}) {
  const total = segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  const r = 42;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex items-center gap-5">
      <div className="relative h-28 w-28 shrink-0 flex items-center justify-center">
        <svg viewBox="0 0 110 110" className="h-full w-full -rotate-90">
          <circle cx="55" cy="55" r={r} fill="none" stroke="#F5F3EE" strokeWidth="14" />
          {total > 0 &&
            segments.map((seg) => {
              const frac = Math.max(0, seg.value) / total;
              const len = frac * c;
              const el = (
                <circle
                  key={seg.label}
                  cx="55"
                  cy="55"
                  r={r}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="14"
                  strokeDasharray={`${len} ${c - len}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += len;
              return el;
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-doto text-[18px] font-black leading-none text-[#141413]">
            {formatCompact(total)}
          </span>
          <span className="font-mono-label text-[9px] uppercase text-[#6B6A64] mt-0.5">
            {centerLabel}
          </span>
        </div>
      </div>

      <div className="flex-1 min-w-0 space-y-1.5">
        {segments.slice(0, 6).map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          return (
            <div key={seg.label} className="flex items-center justify-between gap-2 text-[12px]">
              <span className="flex items-center gap-1.5 min-w-0">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
                <span className="text-[#3D3C38] truncate">{seg.label}</span>
              </span>
              <span className="font-mono-label text-[#141413] font-medium tabular-nums shrink-0">
                {pct}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Ranked Bars (name, bar, value, delta chip)
 */
export function V4RankedBars({
  rows,
  barColor = "#3B6FD8",
}: {
  rows: Array<{
    label: string;
    value: number;
    displayValue?: string;
    deltaPct?: number | null;
    highlight?: boolean;
  }>;
  barColor?: string;
}) {
  const max = Math.max(...rows.map((r) => r.value), 1);

  return (
    <div className="space-y-2.5">
      {rows.map((row) => {
        const widthPct = Math.max(4, Math.round((row.value / max) * 100));
        return (
          <div key={row.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="text-[#141413] font-medium truncate" title={row.label}>
                {row.label}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-label text-[#141413] font-semibold tabular-nums">
                  {row.displayValue ?? formatCompact(row.value)}
                </span>
                {row.deltaPct !== undefined && <DeltaChip deltaPct={row.deltaPct} />}
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#F5F3EE] overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${widthPct}%`,
                  backgroundColor: row.highlight ? "#D9442B" : barColor,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Paired Bars (Before grey vs Now colored per row — used in cards & Card Detail)
 */
export function V4PairedBars({
  rows,
  nowColor = "#3B6FD8",
  beforeLabel = "Before",
  nowLabel = "Now",
}: {
  rows: Array<{ label: string; before: number; now: number }>;
  nowColor?: string;
  beforeLabel?: string;
  nowLabel?: string;
}) {
  const max = Math.max(...rows.flatMap((r) => [r.before, r.now]), 1);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 text-[11px] font-mono-label text-[#6B6A64]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-[#CFC9BC]" />
          {beforeLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: nowColor }} />
          {nowLabel}
        </span>
      </div>

      <div className="space-y-2.5">
        {rows.map((row) => (
          <div key={row.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="text-[#141413] truncate" title={row.label}>
                {row.label}
              </span>
              <span className="font-mono-label text-[11px] text-[#5C5B55] tabular-nums shrink-0">
                {formatCompact(row.before)} → <strong className="text-[#141413]">{formatCompact(row.now)}</strong>
              </span>
            </div>
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-full bg-[#F5F3EE] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#CFC9BC]"
                  style={{ width: `${Math.max(2, (row.before / max) * 100)}%` }}
                />
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#F5F3EE] overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(2, (row.now / max) * 100)}%`,
                    backgroundColor: nowColor,
                  }}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Funnel (Step-by-step drop: Seen -> Clicked -> Visited -> Signed up)
 */
export function V4Funnel({
  steps,
}: {
  steps: Array<{ label: string; value: number; color?: string }>;
}) {
  const top = Math.max(...steps.map((s) => s.value), 1);

  return (
    <div className="space-y-2.5">
      {steps.map((step, i) => {
        const pct = Math.min(100, Math.max(6, Math.round((step.value / top) * 100)));
        const prevVal = i > 0 ? steps[i - 1].value : 0;
        const rawRatio = prevVal > 0 ? (step.value / prevVal) * 100 : null;
        const convFromPrev =
          rawRatio !== null && rawRatio <= 100 ? rawRatio.toFixed(1) : null;
        return (
          <div key={step.label} className="space-y-1">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[#3D3C38] font-medium">{step.label}</span>
              <span className="font-mono-label text-[#141413] font-semibold tabular-nums">
                {formatCompact(step.value)}
                {convFromPrev && (
                  <span className="ml-1.5 text-[10px] text-[#6B6A64]">
                    ({convFromPrev}%)
                  </span>
                )}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-md bg-[#F5F3EE] overflow-hidden">
              <div
                className="h-full rounded-md"
                style={{
                  width: `${pct}%`,
                  backgroundColor: step.color ?? (i < 2 ? "#3B6FD8" : "#E07B2C"),
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Column Chart (Ranking spread buckets or Mobile vs Desktop dual columns)
 */
export function V4ColumnChart({
  columns,
  primaryColor = "#3B6FD8",
  secondaryColor = "#E07B2C",
}: {
  columns: Array<{
    label: string;
    value: number;
    secondaryValue?: number;
    color?: string;
  }>;
  primaryColor?: string;
  secondaryColor?: string;
}) {
  const max = Math.max(
    ...columns.flatMap((c) => [c.value, c.secondaryValue ?? 0]),
    1
  );

  return (
    <div className="grid gap-3 items-end pt-3" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
      {columns.map((col) => {
        const h1 = Math.max(6, Math.round((col.value / max) * 96));
        const hasSec = typeof col.secondaryValue === "number";
        const h2 = hasSec
          ? Math.max(6, Math.round(((col.secondaryValue ?? 0) / max) * 96))
          : 0;

        return (
          <div key={col.label} className="flex flex-col items-center gap-1.5">
            <div className="font-mono-label text-[11px] font-semibold text-[#141413] tabular-nums">
              {formatCompact(col.value)}
              {hasSec ? ` / ${formatCompact(col.secondaryValue ?? 0)}` : ""}
            </div>
            <div className="h-24 flex items-end gap-1.5">
              <div
                className="w-6 rounded-t-md transition-all"
                style={{
                  height: `${h1}px`,
                  backgroundColor: col.color ?? primaryColor,
                }}
              />
              {hasSec && (
                <div
                  className="w-6 rounded-t-md transition-all"
                  style={{
                    height: `${h2}px`,
                    backgroundColor: secondaryColor,
                  }}
                />
              )}
            </div>
            <div className="font-mono-label text-[11px] text-[#5C5B55] text-center truncate w-full">
              {col.label}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Treemap Grid (Topics or Query Types — size = share, color = growth/quality)
 */
export function V4Treemap({
  tiles,
}: {
  tiles: Array<{
    label: string;
    value: number;
    deltaPct?: number | null;
    subtitle?: string;
  }>;
}) {
  const sorted = [...tiles].sort((a, b) => b.value - a.value).slice(0, 8);
  const total = sorted.reduce((s, t) => s + Math.max(1, t.value), 0);

  if (sorted.length === 0) {
    return <div className="text-[12px] text-[#6B6A64]">No topic clusters yet</div>;
  }

  return (
    <div className="grid grid-cols-12 gap-1.5 min-h-[156px]">
      {sorted.map((tile, idx) => {
        const share = Math.round((tile.value / total) * 100);
        const span = idx === 0 ? "col-span-6" : idx === 1 ? "col-span-6" : idx < 5 ? "col-span-4" : "col-span-4";
        const delta = tile.deltaPct ?? 0;
        const bg =
          delta >= 10
            ? "bg-[#E4F3EA] text-[#17683F] border-[#CBE6D6]"
            : delta <= -10
              ? "bg-[#FBE8E3] text-[#A3301B] border-[#F4CEC4]"
              : "bg-[#F5F3EE] text-[#141413] border-[#E7E3DA]";

        return (
          <div
            key={tile.label}
            className={`${span} rounded-xl border p-2.5 flex flex-col justify-between ${bg}`}
          >
            <div className="text-[12px] font-semibold truncate" title={tile.label}>
              {tile.label}
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-1 font-mono-label text-[11px] tabular-nums">
              <span>{formatCompact(tile.value)}</span>
              <span>{share}%</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Heatmap (Bots x Sections/Topics colored by OK / Some errors / Blocked)
 */
export function V4Heatmap({
  rows,
  columns,
  cells,
}: {
  rows: string[];
  columns: string[];
  cells: Array<{
    row: string;
    col: string;
    status: "ok" | "warn" | "blocked" | "none";
    count: number;
  }>;
}) {
  const statusStyle: Record<"ok" | "warn" | "blocked" | "none", string> = {
    ok: "bg-[#2E9E66] text-white",
    warn: "bg-[#E8A33A] text-[#141413]",
    blocked: "bg-[#D9442B] text-white",
    none: "bg-[#F5F3EE] text-[#6B6A64]",
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[11px]">
        <thead>
          <tr>
            <th className="text-left py-1 pr-2 font-mono-label text-[#6B6A64] font-normal">
              Bot
            </th>
            {columns.map((c) => (
              <th
                key={c}
                className="py-1 px-1 text-center font-mono-label text-[#6B6A64] font-normal truncate max-w-[80px]"
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F5F3EE]">
          {rows.map((r) => (
            <tr key={r}>
              <td className="py-1.5 pr-2 font-medium text-[#141413] whitespace-nowrap">
                {r}
              </td>
              {columns.map((c) => {
                const cell = cells.find((x) => x.row === r && x.col === c);
                const status = cell?.status ?? "none";
                return (
                  <td key={c} className="p-0.5 text-center">
                    <div
                      className={`rounded-md py-1 px-1.5 font-mono-label text-[10px] tabular-nums ${statusStyle[status]}`}
                      title={`${r} on ${c}: ${cell?.count ?? 0} (${status})`}
                    >
                      {cell && cell.count > 0 ? formatCompact(cell.count) : "—"}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Scatter Plot with Y/X axes & interactive hover tooltip
 */
export function V4Scatter({
  points,
  xLabel,
  yLabel,
  source = "gsc",
}: {
  points: Array<{
    label: string;
    x: number;
    y: number;
    flag?: "good" | "warn" | "bad";
  }>;
  xLabel: string;
  yLabel: string;
  source?: V4Source;
}) {
  const [hovered, setHovered] = useState<(typeof points)[number] | null>(null);

  if (points.length === 0) {
    return <div className="text-[12px] text-[#6B6A64]">No scatter points available</div>;
  }

  const W = 440;
  const H = 190;
  const padL = 38;
  const padR = 14;
  const padT = 14;
  const padB = 26;
  const maxX = Math.max(...points.map((p) => p.x), 1);
  const maxY = Math.max(...points.map((p) => p.y), 1);
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  return (
    <div className="relative" onMouseLeave={() => setHovered(null)}>
      {hovered && (
        <div className="mb-1.5 px-3 py-1.5 rounded-xl bg-[#141413] text-[#F5F3EE] text-[11px] font-mono-label flex items-center justify-between gap-3">
          <span className="truncate font-semibold">{hovered.label}</span>
          <span className="shrink-0 text-[#A8A69E]">
            {xLabel}: {hovered.x} · {yLabel}: {hovered.y}
          </span>
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto bg-[#FAF9F5] rounded-xl border border-[#E7E3DA]">
        {[0, 0.5, 1].map((f) => {
          const y = padT + plotH - f * plotH;
          return (
            <g key={`y-${f}`}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#E7E3DA" strokeDasharray="3 3" />
              <text
                x={padL - 5}
                y={y + 3}
                textAnchor="end"
                fontSize="9"
                fill="#6B6A64"
                fontFamily="var(--font-mono-code), monospace"
              >
                {formatCompact(Math.round(maxY * f))}
              </text>
            </g>
          );
        })}
        {[0, 0.5, 1].map((f) => {
          const x = padL + f * plotW;
          return (
            <g key={`x-${f}`}>
              <line x1={x} y1={padT} x2={x} y2={padT + plotH} stroke="#E7E3DA" strokeDasharray="3 3" />
              <text
                x={x}
                y={H - 7}
                textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}
                fontSize="9"
                fill="#6B6A64"
                fontFamily="var(--font-mono-code), monospace"
              >
                {formatCompact(Math.round(maxX * f))}
              </text>
            </g>
          );
        })}
        {points.slice(0, 120).map((p, idx) => {
          const cx = padL + (p.x / maxX) * plotW;
          const cy = padT + plotH - (p.y / maxY) * plotH;
          const fill =
            p.flag === "bad"
              ? "#D9442B"
              : p.flag === "good"
                ? "#2E9E66"
                : SOURCE_META[source].hex;
          const isHov = hovered?.label === p.label;
          return (
            <circle
              key={`${p.label}-${idx}`}
              cx={cx}
              cy={cy}
              r={isHov ? "6.5" : "4.5"}
              fill={fill}
              fillOpacity={isHov ? "1" : "0.82"}
              stroke={isHov ? "#141413" : "none"}
              strokeWidth="1.5"
              className="cursor-pointer"
              onMouseEnter={() => setHovered(p)}
            />
          );
        })}
      </svg>
      <div className="mt-1.5 flex items-center justify-between font-mono-label text-[10px] text-[#6B6A64] uppercase">
        <span>{xLabel} →</span>
        <span>↑ {yLabel}</span>
      </div>
    </div>
  );
}
