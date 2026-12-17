"use client";

import { useState } from "react";
import { formatCompact } from "./format";

/**
 * Page 2 Hero Chart: "Search and site, together"
 * Daily blue bars (Google clicks) + orange line (Organic sessions)
 * + hatched provisional trailing days + ◆ release/annotation markers + hover tooltip.
 */
export function V4ComboChart({
  series,
  provisionalTailDays = 3,
}: {
  series: Array<{
    date: string;
    clicks: number;
    sessions?: number;
    isProvisional?: boolean;
    eventLabel?: string;
  }>;
  provisionalTailDays?: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <div className="h-[190px] flex items-center justify-center text-[12px] text-[#6B6A64] bg-[#FAF9F5] rounded-xl border border-[#E7E3DA]">
        No daily data in this window
      </div>
    );
  }

  const W = 860;
  const H = 200;
  const padL = 42;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const hasSessions = series.some((d) => typeof d.sessions === "number" && d.sessions > 0);
  const maxClicks = Math.max(...series.map((d) => d.clicks), 1);
  const maxSessions = Math.max(...series.map((d) => d.sessions ?? 0), 1);

  const barStep = plotW / Math.max(1, series.length);
  const barW = Math.max(4, Math.min(18, barStep * 0.65));

  const toX = (i: number) => padL + i * barStep + barStep / 2;
  const toClickY = (v: number) => padT + plotH - (v / maxClicks) * plotH;
  const toSessY = (v: number) => padT + plotH - (v / maxSessions) * plotH;

  // Only plot continuous segments where GA4 sessions exist (never drop missing/not-final trailing days to 0)
  const sessSegments: string[] = [];
  if (hasSessions) {
    let curSeg: string[] = [];
    series.forEach((d, i) => {
      if (typeof d.sessions === "number") {
        curSeg.push(`${toX(i).toFixed(1)},${toSessY(d.sessions).toFixed(1)}`);
      } else if (curSeg.length > 0) {
        sessSegments.push(curSeg.join(" "));
        curSeg = [];
      }
    });
    if (curSeg.length > 0) sessSegments.push(curSeg.join(" "));
  }

  const active = hoverIdx !== null ? series[hoverIdx] : null;
  const midIdx = Math.floor((series.length - 1) / 2);

  return (
    <div className="relative w-full" onMouseLeave={() => setHoverIdx(null)}>
      {active && hoverIdx !== null && (
        <div
          className="absolute top-1 z-10 pointer-events-none bg-[#141413] text-[#F5F3EE] rounded-xl px-3 py-1.5 text-[11px] font-mono-label"
          style={{
            left: `${Math.min(74, Math.max(6, (hoverIdx / Math.max(1, series.length - 1)) * 82))}%`,
          }}
        >
          <div className="text-[#A8A69E]">{active.date}</div>
          <div>Google clicks: {active.clicks.toLocaleString("en-US")}</div>
          {hasSessions && (
            <div>
              Org. sessions:{" "}
              {typeof active.sessions === "number"
                ? active.sessions.toLocaleString("en-US")
                : "Not final yet"}
            </div>
          )}
          {active.eventLabel && <div className="text-[#E8A33A]">◆ {active.eventLabel}</div>}
        </div>
      )}

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible">
        <defs>
          <pattern
            id="combo-prov-hatch"
            width="5"
            height="5"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <rect width="5" height="5" fill="#7FA3EE" fillOpacity="0.4" />
            <line x1="0" y1="0" x2="0" y2="5" stroke="#3B6FD8" strokeWidth="1.5" />
          </pattern>
        </defs>

        {[0, 0.5, 1].map((f) => {
          const y = padT + plotH - f * plotH;
          return (
            <g key={f}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke="#E7E3DA"
                strokeDasharray={f === 0 ? undefined : "3 3"}
              />
              <text
                x={padL - 6}
                y={y + 3}
                textAnchor="end"
                fontSize="10"
                fill="#6B6A64"
                fontFamily="var(--font-mono-code), monospace"
              >
                {formatCompact(Math.round(maxClicks * f))}
              </text>
            </g>
          );
        })}

        {/* Daily Blue Bars */}
        {series.map((d, i) => {
          const x = toX(i) - barW / 2;
          const y = toClickY(d.clicks);
          const h = Math.max(2, padT + plotH - y);
          const isProv = d.isProvisional || i >= series.length - provisionalTailDays;
          return (
            <g key={d.date}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={h}
                rx="2"
                fill={isProv ? "url(#combo-prov-hatch)" : "#3B6FD8"}
                fillOpacity={hoverIdx === i ? "1" : "0.88"}
              />
              {d.eventLabel && (
                <>
                  <line
                    x1={toX(i)}
                    y1={padT}
                    x2={toX(i)}
                    y2={padT + plotH}
                    stroke="#141413"
                    strokeOpacity="0.25"
                    strokeDasharray="2 2"
                  />
                  <polygon
                    points={`${toX(i)},${padT - 5} ${toX(i) + 5},${padT} ${toX(i)},${padT + 5} ${toX(i) - 5},${padT}`}
                    fill="#D97757"
                    stroke="#FFFFFF"
                    strokeWidth="1"
                  />
                </>
              )}
            </g>
          );
        })}

        {/* Organic Sessions Orange Line (gaps on missing/not-final days) */}
        {sessSegments.map((pts, idx) => (
          <polyline
            key={`sess-seg-${idx}`}
            fill="none"
            stroke="#E07B2C"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={pts}
          />
        ))}

        {/* X-Axis ticks */}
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

        {/* Interactive hit areas */}
        {series.map((d, i) => (
          <rect
            key={`hit-${d.date}`}
            x={padL + i * barStep}
            y={padT}
            width={barStep}
            height={plotH}
            fill="transparent"
            onMouseEnter={() => setHoverIdx(i)}
          />
        ))}
      </svg>
    </div>
  );
}
