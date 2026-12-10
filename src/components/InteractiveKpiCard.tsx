"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { formatDeltaPercent, formatNumber } from "@/lib/utils";

export interface SparkPoint {
  date: string;
  value: number;
}

export function InteractiveKpiCard({
  label,
  value,
  deltaPct,
  sublabel,
  href,
  series,
  color = "#0D9488",
  invertDeltaColor = false,
}: {
  label: string;
  value: string;
  deltaPct?: number | null;
  sublabel?: string;
  href: string;
  series?: SparkPoint[];
  color?: string;
  invertDeltaColor?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pts = series && series.length > 1 ? series : [];

  const hovered = hoverIdx !== null && pts[hoverIdx] ? pts[hoverIdx] : null;
  const max = pts.length > 0 ? Math.max(1, ...pts.map((p) => p.value)) : 1;
  const min = pts.length > 0 ? Math.min(...pts.map((p) => p.value)) : 0;
  const range = Math.max(1, max - min);

  const width = 200;
  const height = 44;
  const coords = pts.map((p, i) => {
    const x = (i / Math.max(1, pts.length - 1)) * width;
    const y = height - 4 - ((p.value - min) / range) * (height - 8);
    return { x, y, ...p };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    coords.length > 1
      ? `${linePath} L${width},${height} L0,${height} Z`
      : "";

  const isPositive =
    deltaPct !== undefined && deltaPct !== null
      ? invertDeltaColor
        ? deltaPct <= 0
        : deltaPct >= 0
      : true;

  return (
    <div className="group bg-white border border-slate-200 rounded-xl p-4 shadow-2xs hover:border-teal-500 hover:shadow-sm transition-all flex flex-col justify-between gap-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-medium text-slate-500">{label}</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-slate-900">
              {hovered ? formatNumber(Math.round(hovered.value)) : value}
            </span>
            {!hovered && deltaPct !== undefined && deltaPct !== null && (
              <span
                className={`text-xs font-semibold tabular-nums ${
                  isPositive ? "text-emerald-700" : "text-rose-700"
                }`}
              >
                {formatDeltaPercent(deltaPct)}
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums min-h-[16px]">
            {hovered ? `${hovered.date} · daily value` : sublabel ?? ""}
          </div>
        </div>

        <Link
          href={href}
          title={`Open full ${label} view`}
          className="p-1 rounded-md text-slate-400 group-hover:text-teal-700 group-hover:bg-teal-50 transition-colors shrink-0"
        >
          <ArrowUpRight className="h-4 w-4" />
        </Link>
      </div>

      {/* Interactive hoverable area sparkline */}
      {coords.length > 1 ? (
        <div
          className="relative h-11 w-full cursor-crosshair"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <svg
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            className="w-full h-full overflow-visible"
          >
            <path d={areaPath} fill={color} fillOpacity="0.1" />
            <path
              d={linePath}
              fill="none"
              stroke={color}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {hoverIdx !== null && coords[hoverIdx] && (
              <>
                <line
                  x1={coords[hoverIdx].x}
                  x2={coords[hoverIdx].x}
                  y1={0}
                  y2={height}
                  stroke="#94A3B8"
                  strokeDasharray="2 2"
                  strokeWidth="1"
                />
                <circle
                  cx={coords[hoverIdx].x}
                  cy={coords[hoverIdx].y}
                  r="3.2"
                  fill={color}
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
              </>
            )}
          </svg>
          {/* Invisible hover columns for crisp day-by-day scrubbing */}
          <div className="absolute inset-0 flex">
            {coords.map((c, idx) => (
              <div
                key={c.date}
                onMouseEnter={() => setHoverIdx(idx)}
                className="flex-1 h-full"
              />
            ))}
          </div>
        </div>
      ) : (
        <div className="h-6 flex items-center text-[11px] text-slate-400">
          <Link href={href} className="hover:text-teal-700 font-medium">
            Open full breakdown →
          </Link>
        </div>
      )}
    </div>
  );
}
