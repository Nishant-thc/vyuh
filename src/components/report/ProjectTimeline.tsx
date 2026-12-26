"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import type { ProjectReport, WorkItem } from "@/lib/semantic/project-report";
import { categoryLabel, LANE_ORDER, WORK_CATEGORIES } from "@/lib/semantic/work-lanes";
import { formatCompact } from "@/components/v4/format";
import { axisTicks, btn, btnDark, Change, Field, field, fmtDay, fmtInt, panel, VERDICT, VerdictTag } from "./ui";

const DAY = 86_400_000;
const ts = (d: string) => Date.parse(`${d}T00:00:00Z`);
const LEFT = 92;
const RIGHT = 14;
const PLOT_H = 230;
const LANE_H = 32;
const GOOGLE_H = 30;

/** 4,000 reads as 4K on an axis, not 4.00K. */
const axisLabel = (v: number) => (v >= 1e6 ? `${Number((v / 1e6).toFixed(1))}M` : v >= 1000 ? `${Number((v / 1000).toFixed(1))}K` : String(v));

type Range = "project" | "3m" | "6m" | "all";

export function ProjectTimeline({
  project,
  saveUrl,
  readOnly = false,
}: {
  project: ProjectReport;
  /** Where new work is posted. Omit on client links. */
  saveUrl?: string;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const { weeks, work, updates, coverage, impactVisible } = project;
  const firstMeasured = work.find((w) => w.impact && ["POSITIVE", "NEGATIVE", "NEW", "NEUTRAL"].includes(w.impact.verdict));
  const [selectedId, setSelectedId] = useState<string | null>(firstMeasured?.id ?? work[0]?.id ?? null);
  const [range, setRange] = useState<Range>("project");
  const [ownPages, setOwnPages] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [width, setWidth] = useState(1000);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(560, e.contentRect.width)));
    ro.observe(el);
    const scroll = el.parentElement;
    if (scroll) scroll.scrollLeft = scroll.scrollWidth;
    return () => ro.disconnect();
  }, []);

  const selected = work.find((w) => w.id === selectedId) ?? null;

  const from = useMemo(() => {
    const end = ts(coverage.end);
    const wanted =
      range === "3m" ? end - 91 * DAY : range === "6m" ? end - 182 * DAY : range === "project" && project.projectStart ? Math.min(ts(project.projectStart) - 56 * DAY, end - 91 * DAY) : 0;
    return Math.max(wanted, weeks[0] ? ts(weeks[0].start) : end - 91 * DAY);
  }, [range, coverage.end, project.projectStart, weeks]);
  const to = ts(coverage.end) + DAY;

  const x = (d: number) => LEFT + ((d - from) / (to - from)) * (width - LEFT - RIGHT);
  const visible = weeks.map((w, i) => ({ ...w, i })).filter((w) => ts(w.start) >= from - DAY);
  const usingOwn = Boolean(selected?.weekly && ownPages && impactVisible);
  const value = (w: { i: number; clicks: number }) => (usingOwn ? selected!.weekly![w.i] : w.clicks);

  const impact = selected?.impact && !["TOO_EARLY", "NO_BASELINE"].includes(selected.impact.verdict) ? selected.impact : null;
  const windowWeeks = impact ? impact.windowDays / 7 : 1;
  // Levels only make sense on the same line the score was measured on.
  const levelsFit = Boolean(impact) && (usingOwn || !selected?.weekly);
  const levels = levelsFit && impact ? { before: impact.before.clicks / windowWeeks, expected: impact.expectedClicks === null ? null : impact.expectedClicks / windowWeeks } : null;

  const ticks = axisTicks(Math.max(...visible.map(value), levels?.expected ?? 0, levels?.before ?? 0, 1));
  const top = GOOGLE_H + 12;
  const yMax = ticks[ticks.length - 1];
  const y = (v: number) => top + PLOT_H - (v / yMax) * PLOT_H;
  const mid = (w: { start: string }) => x(ts(w.start) + 3.5 * DAY);

  const lanes = LANE_ORDER.filter((l) => work.some((w) => w.lane === l));
  const lanesTop = top + PLOT_H + 30;
  const height = lanesTop + Math.max(1, lanes.length) * LANE_H + 6;

  const marks = useMemo(() => {
    const out: Array<{ w: WorkItem; left: number; row: number }> = [];
    lanes.forEach((lane, row) => {
      let last = -Infinity;
      for (const w of work.filter((k) => k.lane === lane && ts(k.date) >= from && ts(k.date) < to).sort((a, b) => a.date.localeCompare(b.date))) {
        // Same-week items sit side by side instead of hiding each other.
        const left = Math.min(Math.max(x(ts(w.date)), last + 23), width - RIGHT);
        last = left;
        out.push({ w, left, row });
      }
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work, from, to, width, lanes.join()]);

  const monthTicks = useMemo(() => {
    const out: Array<{ t: number; label: string }> = [];
    const d = new Date(from);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + 1);
    const total = (to - from) / (30.4 * DAY);
    const step = Math.max(1, Math.ceil(total / Math.max(3, Math.floor((width - LEFT) / 78))));
    for (let i = 0; d.getTime() < to; i++, d.setUTCMonth(d.getUTCMonth() + 1)) {
      if (i % step === 0) out.push({ t: d.getTime(), label: d.toLocaleDateString("en-GB", { month: "short", ...(d.getUTCMonth() === 0 || i === 0 ? { year: "numeric" } : {}), timeZone: "UTC" }) });
    }
    return out;
  }, [from, to, width]);

  const line = visible.map((w, i) => `${i ? "L" : "M"}${mid(w).toFixed(1)},${y(value(w)).toFixed(1)}`).join("");
  const hovered = hover !== null ? visible[hover] : null;
  const shade = impact ? { b0: x(Math.max(from, ts(impact.before.start))), split: x(ts(impact.after.start)), a1: x(Math.min(to, ts(impact.after.end) + DAY)) } : null;

  async function remove(w: WorkItem) {
    if (!saveUrl) return false;
    const res = await fetch(`${saveUrl}?eventId=${encodeURIComponent(w.id)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return false;
    setSelectedId(work.find((o) => o.id !== w.id)?.id ?? null);
    router.refresh();
    return true;
  }

  return (
    <section className="space-y-3.5" aria-label="Project timeline">
      <div className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 md:px-6">
          <div>
            <h2 className="text-[15px] font-semibold text-[#141413]">
              {usingOwn ? `Weekly clicks on ${selected!.urls.length ? "the pages" : "the queries"} in "${selected!.title}"` : "Weekly clicks from Google, and the work behind them"}
            </h2>
            {selected?.weekly && impactVisible && (
              <button type="button" onClick={() => setOwnPages((v) => !v)} className="mt-0.5 cursor-pointer text-[13px] text-[#2F5BB7] underline-offset-2 hover:underline">
                {ownPages ? "Show the whole report instead" : `Show only this change's ${selected.urls.length ? "pages" : "queries"}`}
              </button>
            )}
          </div>
          <div className="no-print flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full border border-[#E3DFD4] bg-[#FAF8F4] p-0.5" role="group" aria-label="Time range">
              {([["project", "Project"], ["3m", "3 months"], ["6m", "6 months"], ["all", "All"]] as Array<[Range, string]>).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={range === id} onClick={() => setRange(id)} className={`cursor-pointer rounded-full px-3 py-1 text-[12px] ${range === id ? "bg-[#141413] text-white" : "text-[#5C5B55] hover:text-[#141413]"}`}>
                  {label}
                </button>
              ))}
            </div>
            {!readOnly && saveUrl && (
              <button type="button" className={btnDark} onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
                <Plus className="h-3.5 w-3.5" aria-hidden /> Add work
              </button>
            )}
          </div>
        </div>

        {adding && saveUrl && <AddWork saveUrl={saveUrl} onDone={() => { setAdding(false); router.refresh(); }} onCancel={() => setAdding(false)} />}

        <div className="overflow-x-auto px-2 pb-3 pt-3 md:px-3">
          <div ref={box} className="relative min-w-[560px]" style={{ height }}>
            <svg width={width} height={height} className="absolute inset-0" role="img" aria-label={`Weekly clicks, ${visible[0] ? fmtDay(visible[0].start, true) : ""} to ${fmtDay(coverage.end, true)}`}>
              {/* Before / after windows for the selected change */}
              {shade && shade.split >= LEFT && (
                <>
                  <rect x={shade.b0} y={top} width={Math.max(0, shade.split - shade.b0)} height={height - top - 6} fill="#F5F3EE" />
                  <rect x={shade.split} y={top} width={Math.max(0, shade.a1 - shade.split)} height={height - top - 6} fill={VERDICT[impact!.verdict].tint} opacity={0.75} />
                </>
              )}
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={LEFT} x2={width - RIGHT} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#CFC9BC" : "#EFECE4"} />
                  <text x={LEFT - 10} y={y(t) + 4} textAnchor="end" fontSize="12" fill="#6B6A64" className="tabular-nums">{axisLabel(t)}</text>
                </g>
              ))}
              {monthTicks.map((m) => (
                <text key={m.t} x={x(m.t)} y={top + PLOT_H + 19} fontSize="12" fill="#6B6A64" textAnchor={x(m.t) > width - 40 ? "end" : "middle"}>{m.label}</text>
              ))}
              {/* Google updates: context, never coloured like a result */}
              <text x={LEFT - 10} y={18} textAnchor="end" fontSize="12" fill="#6B6A64">Google</text>
              {updates.filter((u) => ts(u.end) >= from).map((u) => {
                const a = Math.max(LEFT, x(ts(u.date)));
                const b = Math.max(a + 5, x(ts(u.end) + DAY));
                const nested = updates.some((o) => o !== u && o.date <= u.date && o.end >= u.end);
                return (
                  <g key={u.name + u.date}>
                    <title>{`${u.name}: ${fmtDay(u.date)} to ${fmtDay(u.end, true)}`}</title>
                    <rect x={a} y={nested ? 25 : 6} width={b - a} height={nested ? 4 : 17} rx={nested ? 2 : 4} fill={u.category === "Core" ? "#D8D3C6" : nested ? "#A39C8B" : "#ECE8DD"} />
                    {b - a > 34 && !nested && <text x={a + 6} y={18.5} fontSize="11" fill="#3D3C38">{u.category}</text>}
                    {u.category === "Core" && <line x1={a} x2={a} y1={23} y2={top + PLOT_H} stroke="#D8D3C6" strokeDasharray="2 4" />}
                  </g>
                );
              })}
              {project.projectStart && ts(project.projectStart) >= from && (
                <g>
                  <line x1={x(ts(project.projectStart))} x2={x(ts(project.projectStart))} y1={top - 4} y2={top + PLOT_H} stroke="#141413" strokeDasharray="4 3" />
                  <text x={x(ts(project.projectStart)) - 6} y={top + 8} fontSize="12" fill="#141413" textAnchor="end">Work began</text>
                </g>
              )}
              {visible.length > 1 && (
                <>
                  <path d={`${line}L${mid(visible[visible.length - 1])},${y(0)}L${mid(visible[0])},${y(0)}Z`} fill="#3B6FD8" opacity={0.08} />
                  <path d={line} fill="none" stroke="#3B6FD8" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                </>
              )}
              {/* Weekly average before, and what the after weeks were expected to reach */}
              {levels && shade && (
                <>
                  {shade.split > LEFT && <line x1={Math.max(LEFT, shade.b0)} x2={shade.split} y1={y(levels.before)} y2={y(levels.before)} stroke="#5C5B55" strokeWidth={1.5} />}
                  {levels.expected !== null && shade.a1 > shade.split && (
                    <line x1={Math.max(LEFT, shade.split)} x2={shade.a1} y1={y(levels.expected)} y2={y(levels.expected)} stroke="#141413" strokeWidth={1.75} strokeDasharray="5 4" />
                  )}
                </>
              )}
              {lanes.map((l, i) => (
                <g key={l}>
                  <line x1={LEFT} x2={width - RIGHT} y1={lanesTop + i * LANE_H + LANE_H / 2} y2={lanesTop + i * LANE_H + LANE_H / 2} stroke="#EFECE4" />
                  <text x={LEFT - 10} y={lanesTop + i * LANE_H + LANE_H / 2 + 4} textAnchor="end" fontSize="12" fill="#3D3C38">{l}</text>
                </g>
              ))}
              {hovered && (
                <g pointerEvents="none">
                  <line x1={mid(hovered)} x2={mid(hovered)} y1={top} y2={top + PLOT_H} stroke="#A8A69E" />
                  <circle cx={mid(hovered)} cy={y(value(hovered))} r={4.5} fill="#3B6FD8" stroke="#fff" strokeWidth={2} />
                </g>
              )}
              <rect
                x={LEFT}
                y={top}
                width={Math.max(0, width - LEFT - RIGHT)}
                height={PLOT_H}
                fill="transparent"
                onPointerMove={(e) => {
                  const px = e.clientX - e.currentTarget.ownerSVGElement!.getBoundingClientRect().left;
                  let best = 0;
                  visible.forEach((w, i) => {
                    if (Math.abs(mid(w) - px) < Math.abs(mid(visible[best]) - px)) best = i;
                  });
                  setHover(visible.length ? best : null);
                }}
                onPointerLeave={() => setHover(null)}
              />
            </svg>

            {marks.map(({ w, left, row }) => {
              const v = w.impact ? VERDICT[w.impact.verdict] : null;
              const on = w.id === selectedId;
              return (
                <button
                  key={w.id}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${fmtDay(w.date, true)}: ${w.title}${v ? `. ${v.label}` : ""}`}
                  title={`${fmtDay(w.date)}: ${w.title}`}
                  onClick={() => { setSelectedId(w.id); setOwnPages(true); }}
                  className="absolute flex h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-2 border-white"
                  style={{
                    left,
                    top: lanesTop + row * LANE_H + LANE_H / 2,
                    backgroundColor: v ? (w.impact!.verdict === "TOO_EARLY" || w.impact!.verdict === "NO_BASELINE" ? "#CFC9BC" : v.color) : "#141413",
                    boxShadow: on ? "0 0 0 2px #141413" : undefined,
                    zIndex: on ? 2 : 1,
                  }}
                >
                  {v && <v.Icon className="h-3 w-3 text-white" strokeWidth={3} aria-hidden />}
                </button>
              );
            })}

            {hovered && (
              <div className="pointer-events-none absolute z-10 w-[172px] rounded-xl border border-[#E7E3DA] bg-white px-3 py-2 text-[12px] shadow-[0_6px_20px_rgba(20,20,19,0.10)]" style={{ top: top + 6, left: mid(hovered) > width - 200 ? mid(hovered) - 184 : mid(hovered) + 12 }}>
                <div className="text-[#6B6A64]">{fmtDay(hovered.start)} to {fmtDay(hovered.end)}</div>
                <div className="mt-0.5 text-[15px] font-semibold tabular-nums text-[#141413]">{fmtInt(value(hovered))} clicks</div>
                {!usingOwn && (
                  <div className="tabular-nums text-[#5C5B55]">
                    {formatCompact(hovered.impressions)} impressions{hovered.position ? `, position ${hovered.position.toFixed(1)}` : ""}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {levels && (
          <p className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-[#EFECE4] px-5 py-2 text-[12px] text-[#5C5B55] md:px-6">
            <span className="inline-flex items-center gap-1.5"><svg width="22" height="6" aria-hidden><line x1="0" x2="22" y1="3" y2="3" stroke="#5C5B55" strokeWidth="1.5" /></svg>Weekly average before</span>
            {levels.expected !== null && <span className="inline-flex items-center gap-1.5"><svg width="22" height="6" aria-hidden><line x1="0" x2="22" y1="3" y2="3" stroke="#141413" strokeWidth="1.75" strokeDasharray="5 4" /></svg>Expected, had it moved like {impact!.comparedWith}</span>}
          </p>
        )}
      </div>

      {work.length === 0 ? (
        <div className={`${panel} px-6 py-10 text-center`}>
          <p className="font-serif-display text-[20px] text-[#141413]">No work recorded yet</p>
          <p className="mx-auto mt-1 max-w-[52ch] text-[14px] text-[#5C5B55]">
            {readOnly ? "Completed work will appear here with its date." : "Add what the team shipped and when. List the pages it touched and Vyuh compares them with pages you left alone."}
          </p>
          {!readOnly && saveUrl && <button type="button" className={`${btnDark} mt-4`} onClick={() => setAdding(true)}>Add the first one</button>}
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <WorkList work={work} selectedId={selectedId} onSelect={(id) => { setSelectedId(id); setOwnPages(true); }} />
          {selected && <WorkDetail key={selected.id} item={selected} onDelete={!readOnly && saveUrl && selected.origin === "event" ? () => remove(selected) : undefined} />}
        </div>
      )}
    </section>
  );
}

function WorkList({ work, selectedId, onSelect }: { work: WorkItem[]; selectedId: string | null; onSelect: (id: string) => void }) {
  return (
    <div className={`${panel} flex max-h-[560px] flex-col overflow-hidden`}>
      <h3 className="border-b border-[#EFECE4] px-5 py-3 text-[14px] font-semibold text-[#141413]">Work done ({work.length})</h3>
      <ul className="overflow-y-auto">
        {work.map((w) => (
          <li key={w.id}>
            <button
              type="button"
              onClick={() => onSelect(w.id)}
              aria-pressed={w.id === selectedId}
              className={`flex w-full cursor-pointer items-start gap-3 border-b border-[#F1EDE4] px-5 py-3 text-left ${w.id === selectedId ? "bg-[#F5F3EE]" : "hover:bg-[#FAF8F4]"}`}
            >
              <span className="w-[52px] shrink-0 pt-px text-[13px] tabular-nums text-[#6B6A64]">{fmtDay(w.date)}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-medium leading-snug text-[#141413]">{w.title}</span>
                <span className="block text-[12px] text-[#6B6A64]">{categoryLabel(w.category)}, {w.scopeLabel.toLowerCase()}</span>
              </span>
              {w.impact && <ShortResult item={w} />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ShortResult({ item }: { item: WorkItem }) {
  const i = item.impact!;
  const v = VERDICT[i.verdict];
  const text =
    i.verdict === "NEW" ? `${fmtInt(i.extraClicks ?? 0)} clicks`
    : i.verdict === "POSITIVE" || i.verdict === "NEGATIVE" ? `${i.liftPct! > 0 ? "+" : "−"}${Math.abs(i.liftPct!) >= 10 ? Math.round(Math.abs(i.liftPct!)) : Math.abs(i.liftPct!)}%`
    : i.verdict === "NEUTRAL" ? "No change"
    : v.label;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 pt-px text-[13px] font-medium tabular-nums" style={{ color: v.color }}>
      <v.Icon className="h-3 w-3" aria-hidden />{text}
    </span>
  );
}

function WorkDetail({ item, onDelete }: { item: WorkItem; onDelete?: () => Promise<boolean> }) {
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const i = item.impact;
  const measured = i && ["POSITIVE", "NEGATIVE", "NEUTRAL"].includes(i.verdict);
  const bars = measured
    ? [
        { label: "Before", v: i.before.clicks, fill: "#CFC9BC" },
        ...(i.expectedClicks !== null ? [{ label: "Expected", v: i.expectedClicks, fill: "transparent" }] : []),
        { label: "Actual", v: i.after.clicks, fill: "#3B6FD8" },
      ]
    : [];
  const max = Math.max(...bars.map((b) => b.v), 1);
  const targets = item.urls.length ? item.urls : item.queries;
  return (
    <article className={`${panel} px-5 py-4 md:px-6`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[16px] font-semibold leading-snug text-[#141413]">{item.title}</h3>
          <p className="mt-0.5 text-[13px] text-[#6B6A64]">{fmtDay(item.date, true)}, {categoryLabel(item.category).toLowerCase()}, {item.scopeLabel.toLowerCase()}</p>
        </div>
        {i && <VerdictTag verdict={i.verdict} />}
      </div>
      {i && <p className="mt-3 font-serif-display text-[22px] leading-[1.25] text-[#141413] text-balance">{i.headline}</p>}
      {item.note && item.note !== item.title && <p className="mt-2 max-w-[70ch] whitespace-pre-line text-[14px] leading-relaxed text-[#3D3C38]">{item.note}</p>}

      {measured && (
        <>
          <div className="mt-4 space-y-2" role="img" aria-label={bars.map((b) => `${b.label} ${fmtInt(b.v)} clicks`).join(", ")}>
            {bars.map((b) => (
              <div key={b.label} className="grid grid-cols-[72px_1fr_72px] items-center gap-3 text-[13px]">
                <span className="text-[#5C5B55]">{b.label}</span>
                <span className="block h-[14px]">
                  <span className="block h-full rounded-r-[4px]" style={{ width: `${Math.max(1, (b.v / max) * 100)}%`, backgroundColor: b.fill, border: b.fill === "transparent" ? "1.5px dashed #141413" : undefined }} />
                </span>
                <span className="text-right font-medium tabular-nums text-[#141413]">{fmtInt(b.v)}</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-[#6B6A64]">
            Clicks over {i.windowDays} days before ({fmtDay(i.before.start)} to {fmtDay(i.before.end)}) and after ({fmtDay(i.after.start)} to {fmtDay(i.after.end)}).
            {i.restOfSitePct !== null && ` ${i.comparedWith === "untouched pages" ? "Pages left alone" : "The rest of the site"} moved ${i.restOfSitePct > 0 ? "+" : i.restOfSitePct < 0 ? "−" : ""}${Math.abs(i.restOfSitePct)}% over the same weeks.`}
          </p>
          <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-[#EFECE4] pt-3 text-[13px]">
            {[
              { l: "Impressions", a: i.after.impressions, b: i.before.impressions, t: formatCompact(i.after.impressions), k: "percent" as const },
              { l: "Click rate", a: i.after.ctr, b: i.before.ctr, t: `${i.after.ctr.toFixed(2)}%`, k: "points" as const },
              { l: "Position", a: i.after.position, b: i.before.position || null, t: i.after.position ? i.after.position.toFixed(1) : "–", k: "places" as const },
            ].map((m) => (
              <div key={m.l}>
                <dt className="text-[#6B6A64]">{m.l}</dt>
                <dd className="mt-0.5"><span className="mr-2 text-[15px] font-semibold tabular-nums">{m.t}</span><Change now={m.a} before={m.b} kind={m.k} lowerIsBetter={m.l === "Position"} /></dd>
              </div>
            ))}
          </dl>
        </>
      )}

      {i && i.caveats.length > 0 && (
        <div className="mt-4 rounded-xl bg-[#FAF8F4] px-4 py-3 text-[13px] leading-relaxed text-[#3D3C38]">
          <p className="font-medium">Read this with care</p>
          <ul className="mt-1 list-disc space-y-1 pl-4">{i.caveats.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
      )}

      {item.pageChange && (item.pageChange.titleBefore !== item.pageChange.titleAfter || item.pageChange.metaBefore !== item.pageChange.metaAfter) && (
        <div className="mt-4 border-t border-[#EFECE4] pt-3 text-[13px]">
          <p className="font-medium text-[#141413]">What changed on the page</p>
          {[["Title", item.pageChange.titleBefore, item.pageChange.titleAfter], ["Description", item.pageChange.metaBefore, item.pageChange.metaAfter]].filter(([, a, b]) => a !== b).map(([l, a, b]) => (
            <div key={l} className="mt-1.5 grid grid-cols-[76px_1fr] gap-x-3">
              <span className="text-[#6B6A64]">{l}</span>
              <span><del className="text-[#6B6A64]">{a ?? "None"}</del><br /><ins className="text-[#141413] no-underline">{b ?? "None"}</ins></span>
            </div>
          ))}
        </div>
      )}

      {targets.length > 0 && (
        <details className="mt-4 border-t border-[#EFECE4] pt-3 text-[13px]" open={targets.length <= 3}>
          <summary className="cursor-pointer font-medium text-[#141413]">{item.urls.length ? "Pages" : "Queries"} in this change ({targets.length})</summary>
          <ul className="mt-1.5 max-h-[180px] space-y-1 overflow-y-auto break-all text-[#3D3C38]">{targets.map((t) => <li key={t}>{t}</li>)}</ul>
        </details>
      )}

      {onDelete && (
        <div className="no-print mt-4 flex items-center gap-2 border-t border-[#EFECE4] pt-3">
          {confirm ? (
            <>
              <span className="text-[13px] text-[#3D3C38]">Delete this from the timeline?</span>
              <button type="button" className={btn} onClick={async () => setFailed(!(await onDelete()))}>Delete</button>
              <button type="button" className={btn} onClick={() => setConfirm(false)}>Keep</button>
              {failed && <span role="alert" className="text-[13px] text-[#A3301B]">Couldn't delete it. Try again.</span>}
            </>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] text-[#6B6A64] hover:text-[#A3301B]"><Trash2 className="h-3.5 w-3.5" aria-hidden />Delete</button>
          )}
        </div>
      )}
    </article>
  );
}

const lines = (s: string) => s.split(/[\n,]+/).map((v) => v.trim()).filter(Boolean);

function AddWork({ saveUrl, onDone, onCancel }: { saveUrl: string; onDone: () => void; onCancel: () => void }) {
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), title: "", category: "CONTENT_UPDATE", pages: "", queries: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch(saveUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: form.date, title: form.title, category: form.category, note: form.note, affectedUrls: lines(form.pages), affectedQueries: lines(form.queries) }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) return onDone();
    const json = (await res?.json().catch(() => null)) as { error?: string } | null;
    setError(json?.error ?? "Couldn't reach Vyuh. Check your connection and try again.");
  }

  return (
    <form onSubmit={submit} className="no-print mx-5 mt-4 grid grid-cols-1 gap-3 rounded-xl border border-[#E7E3DA] bg-[#FAF8F4] p-4 md:mx-6 md:grid-cols-6">
      <Field label="What was done" className="md:col-span-3"><input required autoFocus className={field} value={form.title} onChange={set("title")} placeholder="Rewrote titles on EV comparison blogs" /></Field>
      <Field label="Type" className="md:col-span-2"><select className={field} value={form.category} onChange={set("category")}>{WORK_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
      <Field label="Date live"><input required type="date" className={field} value={form.date} onChange={set("date")} /></Field>
      <Field label="Pages it touched" hint="One per line. This is what makes the result measurable." className="md:col-span-3"><textarea rows={3} className={field} value={form.pages} onChange={set("pages")} placeholder="https://www.example.com/blogs/ev-range" /></Field>
      <Field label="Note" hint="Visible to the client if the report is shared." className="md:col-span-3"><textarea rows={3} className={field} value={form.note} onChange={set("note")} /></Field>
      {error && <p role="alert" className="text-[13px] text-[#A3301B] md:col-span-6">{error}</p>}
      <div className="flex gap-2 md:col-span-6">
        <button type="submit" disabled={busy} className={btnDark}>{busy ? "Adding" : "Add work"}</button>
        <button type="button" onClick={onCancel} className={btn}>Cancel</button>
      </div>
    </form>
  );
}
