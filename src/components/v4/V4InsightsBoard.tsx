"use client";

import Link from "next/link";
import { useState } from "react";
import { formatCompact } from "./format";

export interface V4OpportunityItem {
  id: string;
  lane: "Grow" | "Protect" | "AI-first" | "Done";
  title: string;
  metricValue: number;
  metricLabel: string;
  effort: "Easy" | "Medium" | "Hard";
  sureness: "Sure" | "Likely" | "Worth checking";
  href: string;
  status: string;
  whyItMatters?: string;
  steps?: string[];
}

export function V4InsightsBoard({
  siteId,
  items,
}: {
  siteId: string;
  items: V4OpportunityItem[];
}) {
  const lanes: Array<V4OpportunityItem["lane"]> = ["Grow", "Protect", "AI-first", "Done"];
  const [activeLane, setActiveLane] = useState<V4OpportunityItem["lane"]>("Grow");
  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.id ?? null);
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [assignedIds, setAssignedIds] = useState<Record<string, boolean>>({});
  const [doneIds, setDoneIds] = useState<Record<string, boolean>>({});

  const effectiveItems = items.map((i) =>
    doneIds[i.id] ? { ...i, lane: "Done" as const } : i
  );
  const filtered = effectiveItems.filter((i) => i.lane === activeLane);
  const selected = filtered.find((i) => i.id === selectedId) ?? filtered[0] ?? null;

  const laneDot = {
    Grow: "bg-[#2E9E66]",
    Protect: "bg-[#D9442B]",
    "AI-first": "bg-[#7357E8]",
    Done: "bg-[#6B6A64]",
  };

  const laneBadge = {
    Grow: "bg-[#E4F3EA] text-[#17683F]",
    Protect: "bg-[#FBE8E3] text-[#A3301B]",
    "AI-first": "bg-[#EDE9FE] text-[#5B21B6]",
    Done: "bg-[#F5F3EE] text-[#5C5B55]",
  };

  const surenessPct = (s: V4OpportunityItem["sureness"]) =>
    s === "Sure" ? 88 : s === "Likely" ? 72 : 55;

  const defaultSteps = (item: V4OpportunityItem) =>
    item.steps ?? [
      `Open the affected rows in ${item.title}.`,
      "Update title, H1, or internal links on the highest-impression URLs.",
      "Verify bot access and canonical tags are clean.",
      "Track clicks and impressions over the next 28 days.",
    ];

  return (
    <div className="space-y-4">
      {/* Lane Tabs + Sort Label */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {lanes.map((lane) => {
            const cnt = effectiveItems.filter((i) => i.lane === lane).length;
            const active = activeLane === lane;
            return (
              <button
                key={lane}
                type="button"
                onClick={() => setActiveLane(lane)}
                className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[13px] font-medium cursor-pointer transition-colors ${
                  active
                    ? "bg-white border-2 border-[#141413] text-[#141413]"
                    : "bg-white border border-[#E7E3DA] text-[#5C5B55] hover:text-[#141413]"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${laneDot[lane]}`} />
                {lane}
                <span className="font-mono-label text-[11px] opacity-75">{cnt}</span>
              </button>
            );
          })}
        </div>

        <span className="font-mono-label text-[11px] uppercase tracking-[0.06em] text-[#6B6A64]">
          Sorted by impact × confidence ÷ effort
        </span>
      </div>

      {/* Master-Detail Playbook Layout (Page 3) */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-[#E7E3DA] rounded-[22px] p-8 text-center text-[13px] text-[#5C5B55]">
          No qualifying items in <strong>{activeLane}</strong> for this date window.
        </div>
      ) : (
        <div className="grid grid-cols-12 gap-4 items-start">
          {/* Left 2x2 Card Grid */}
          <div className="col-span-12 lg:col-span-7 grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filtered.map((item) => {
              const isSelected = selected?.id === item.id;
              const pct = surenessPct(item.sureness);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`text-left bg-white rounded-[22px] p-[18px] flex flex-col justify-between transition-all cursor-pointer ${
                    isSelected
                      ? "border-2 border-[#141413]"
                      : "border border-[#E7E3DA] hover:border-[#CFC9BC]"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span
                        className={`font-mono-label text-[10px] uppercase tracking-[0.06em] px-2.5 py-0.5 rounded-full ${laneBadge[item.lane]}`}
                      >
                        {item.lane}
                      </span>
                      <span className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
                        {item.effort}
                      </span>
                    </div>

                    <h3 className="text-[15px] font-semibold text-[#141413] leading-snug">
                      {item.title}
                    </h3>

                    <div className="mt-4">
                      <span className="font-doto text-[30px] font-black leading-none text-[#141413]">
                        {formatCompact(item.metricValue)}
                      </span>
                      <div className="mt-1 text-[11px] text-[#5C5B55]">
                        {item.metricLabel}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 flex items-center gap-3">
                    <div className="flex-1 h-1.5 rounded-full bg-[#F5F3EE] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#141413]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="font-mono-label text-[10px] uppercase text-[#6B6A64] shrink-0">
                      {pct}% {item.sureness}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right Playbook Detail Panel */}
          {selected && (
            <div className="col-span-12 lg:col-span-5 bg-white border border-[#E7E3DA] rounded-[22px] p-5 space-y-4 sticky top-6">
              <div>
                <span
                  className={`inline-block font-mono-label text-[10px] uppercase tracking-[0.08em] px-2.5 py-0.5 rounded-full ${laneBadge[selected.lane]}`}
                >
                  {selected.lane} · PLAYBOOK
                </span>
                <h3 className="mt-2.5 text-[18px] font-semibold text-[#141413] leading-snug">
                  {selected.title}
                </h3>

                <div className="mt-3 flex items-center gap-6">
                  <div>
                    <div className="font-doto text-[28px] font-black leading-none text-[#141413]">
                      {formatCompact(selected.metricValue)}
                    </div>
                    <div className="mt-1 font-mono-label text-[10px] uppercase text-[#6B6A64]">
                      Impact
                    </div>
                  </div>
                  <div>
                    <div className="font-doto text-[28px] font-black leading-none text-[#141413]">
                      {surenessPct(selected.sureness)}%
                    </div>
                    <div className="mt-1 font-mono-label text-[10px] uppercase text-[#6B6A64]">
                      Confidence
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-[#FAF9F5] border border-[#E7E3DA] p-3.5">
                <div className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#6B6A64] mb-1">
                  Why it matters
                </div>
                <p className="text-[13px] text-[#3D3C38] leading-relaxed">
                  {selected.whyItMatters ??
                    `${selected.metricLabel}: ${formatCompact(selected.metricValue)} measured across your connected sources.`}
                </p>
              </div>

              <div>
                <div className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#6B6A64] mb-2">
                  Fix it, step by step
                </div>
                <div className="space-y-2">
                  {defaultSteps(selected).map((step, idx) => {
                    const key = `${selected.id}-${idx}`;
                    return (
                      <label
                        key={key}
                        className="flex items-start gap-2.5 text-[13px] text-[#141413] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={Boolean(checkedSteps[key])}
                          onChange={(e) =>
                            setCheckedSteps((prev) => ({
                              ...prev,
                              [key]: e.target.checked,
                            }))
                          }
                        />
                        <span className={checkedSteps[key] ? "line-through text-[#6B6A64]" : ""}>
                          <span className="font-mono-label text-[11px] text-[#6B6A64] mr-1.5">
                            0{idx + 1}
                          </span>
                          {step}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setAssignedIds((prev) => ({ ...prev, [selected.id]: true }))
                  }
                  className="px-4 py-2 rounded-full bg-[#141413] text-white text-[12px] font-medium hover:bg-[#2C2B28] cursor-pointer"
                >
                  {assignedIds[selected.id] ? "Assigned ✓" : "Assign to me"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDoneIds((prev) => ({ ...prev, [selected.id]: true }))
                  }
                  className="px-4 py-2 rounded-full border border-[#E7E3DA] bg-white text-[12px] font-medium text-[#141413] hover:bg-[#FAF9F5] cursor-pointer"
                >
                  Mark done · track 28 days
                </button>
                <Link
                  href={selected.href}
                  className="ml-auto font-mono-label text-[11px] text-[#3B6FD8] hover:underline"
                >
                  Full detail →
                </Link>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="text-[11px] font-mono-label text-[#6B6A64]">
        Scoped to site {siteId} · Verified through E33 deterministic gates
      </div>
    </div>
  );
}
