"use client";

import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, CircleDashed, Clock, Minus, Sparkle } from "lucide-react";
import { fmtPct } from "./fmt";
import type { ImpactVerdict } from "@/lib/semantic/impact-model";

export * from "./fmt";

export const panel = "bg-white border border-[#E7E3DA] rounded-[18px]";
export const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-full border border-[#DCD7CA] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#141413] hover:border-[#141413] disabled:opacity-50 cursor-pointer disabled:cursor-default";
export const btnDark =
  "inline-flex items-center justify-center gap-1.5 rounded-full border border-[#141413] bg-[#141413] px-3.5 py-1.5 text-[13px] font-medium text-white hover:bg-[#2C2B28] disabled:opacity-50 cursor-pointer disabled:cursor-default";
export const field = "w-full rounded-lg border border-[#DCD7CA] bg-white px-3 py-2 text-[13px] text-[#141413] placeholder:text-[#8A8880]";

export const UP = "#17683F";
export const DOWN = "#A3301B";

/** Change with an arrow, so meaning never depends on colour alone. `lowerIsBetter` is for position. */
export function Change({ now, before, kind = "percent", lowerIsBetter = false, suffix }: { now: number; before: number | null; kind?: "percent" | "points" | "places"; lowerIsBetter?: boolean; suffix?: string }) {
  if (before === null || (kind === "percent" && before <= 0)) return <span className="text-[#6B6A64]">No earlier data</span>;
  const diff = kind === "percent" ? (now / before - 1) * 100 : now - before;
  const text = kind === "percent" ? fmtPct(diff) : kind === "points" ? `${Math.abs(diff).toFixed(2)} pts` : Math.abs(diff).toFixed(1);
  const flat = Math.abs(diff) < (kind === "percent" ? 0.5 : 0.05);
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  // For position, "up" means a better (smaller) number, which is how people talk about rankings.
  const pointsUp = lowerIsBetter ? diff < 0 : diff > 0;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-0.5 tabular-nums" style={{ color: flat ? "#6B6A64" : good ? UP : DOWN }}>
      {flat ? <Minus className="h-3 w-3" aria-hidden /> : pointsUp ? <ArrowUp className="h-3 w-3" aria-label="up" /> : <ArrowDown className="h-3 w-3" aria-label="down" />}
      <span className="font-medium">{flat ? "Same" : text}</span>
      {suffix && <span className="ml-1 font-normal text-[#6B6A64]">{suffix}</span>}
    </span>
  );
}

export const VERDICT: Record<ImpactVerdict, { label: string; color: string; tint: string; Icon: typeof ArrowUp }> = {
  POSITIVE: { label: "Better than expected", color: UP, tint: "#E4F3EA", Icon: ArrowUp },
  NEGATIVE: { label: "Worse than expected", color: DOWN, tint: "#FBE8E3", Icon: ArrowDown },
  NEUTRAL: { label: "No clear change", color: "#5C5B55", tint: "#F1EDE4", Icon: Minus },
  NEW: { label: "New page", color: "#2F5BB7", tint: "#E9EFFB", Icon: Sparkle },
  TOO_EARLY: { label: "Too early", color: "#6B6A64", tint: "#F5F3EE", Icon: Clock },
  NO_BASELINE: { label: "Can't measure", color: "#6B6A64", tint: "#F5F3EE", Icon: CircleDashed },
};

export function VerdictTag({ verdict }: { verdict: ImpactVerdict }) {
  const v = VERDICT[verdict];
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-medium" style={{ backgroundColor: v.tint, color: v.color }}>
      <v.Icon className="h-3 w-3" aria-hidden />
      {v.label}
    </span>
  );
}

export function Sparkline({ values, color = "#3B6FD8", width = 88, height = 26 }: { values: number[]; color?: string; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * (width - 4) + 2).toFixed(1)},${(height - 3 - (v / max) * (height - 6)).toFixed(1)}`);
  const [lx, ly] = pts[pts.length - 1].split(",");
  return (
    <svg width={width} height={height} aria-hidden className="shrink-0">
      <polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r="2.25" fill={color} />
    </svg>
  );
}

export function Field({ label, hint, className = "", children }: { label: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[12px] font-medium text-[#3D3C38]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] text-[#6B6A64]">{hint}</span>}
    </label>
  );
}

/** "Nice" axis maximum and ticks starting at zero. */
export function axisTicks(max: number, count = 3): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / count;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rough) ?? 10 * mag;
  const out: number[] = [];
  for (let v = 0; v < max + step; v += step) out.push(v);
  return out;
}
