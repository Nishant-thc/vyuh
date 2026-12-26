"use client";

import type { KpiValue, ProjectReport } from "@/lib/semantic/project-report";
import { formatCompact } from "@/components/v4/format";
import { Change, fmtDay, panel, Sparkline } from "./ui";

/** The answer first: one sentence, then the four numbers behind it. */
export function ProjectSummary({ project }: { project: ProjectReport }) {
  const { kpis, period } = project;
  const spark = project.weeks.slice(-26);
  const items: Array<{ label: string; k: KpiValue; text: string; kind: "percent" | "points" | "places"; lower?: boolean; trend: number[] }> = [
    { label: "Clicks", k: kpis.clicks, text: formatCompact(kpis.clicks.value), kind: "percent", trend: spark.map((w) => w.clicks) },
    { label: "Impressions", k: kpis.impressions, text: formatCompact(kpis.impressions.value), kind: "percent", trend: spark.map((w) => w.impressions) },
    { label: "Click rate", k: kpis.ctr, text: `${kpis.ctr.value.toFixed(2)}%`, kind: "points", trend: spark.map((w) => w.ctr) },
    { label: "Average position", k: kpis.position, text: kpis.position.value ? kpis.position.value.toFixed(1) : "–", kind: "places", lower: true, trend: [] },
  ];
  return (
    <section className={`${panel} overflow-hidden`} aria-label="Summary">
      <div className="px-5 pt-5 pb-4 md:px-6">
        <p className="font-serif-display text-[26px] leading-[1.2] text-[#141413] text-balance">{project.headline}</p>
        {project.subline && <p className="mt-1.5 max-w-[75ch] text-[14px] leading-relaxed text-[#5C5B55]">{project.subline}</p>}
      </div>
      <dl className="grid grid-cols-2 border-t border-[#E7E3DA] lg:grid-cols-4">
        {items.map((it, i) => (
          <div key={it.label} className={`px-5 py-4 md:px-6 ${i % 2 ? "border-l" : ""} ${i > 1 ? "border-t lg:border-t-0" : ""} ${i === 2 ? "lg:border-l" : ""} border-[#EFECE4]`}>
            <dt className="text-[13px] text-[#5C5B55]">{it.label}</dt>
            <dd className="mt-1.5">
              <div className="flex items-end justify-between gap-2">
                <span className="text-[30px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[#141413]">{it.text}</span>
                {it.trend.length > 1 && <span className="hidden sm:block"><Sparkline values={it.trend} /></span>}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px]">
                <Change now={it.k.value} before={it.k.prev} kind={it.kind} lowerIsBetter={it.lower} suffix={`vs previous ${period.days} days`} />
                {it.k.lastYear !== null && <Change now={it.k.value} before={it.k.lastYear} kind={it.kind} lowerIsBetter={it.lower} suffix="vs last year" />}
              </div>
            </dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-[#EFECE4] bg-[#FAF8F4] px-5 py-2 text-[12px] text-[#6B6A64] md:px-6">
        Google Search, {fmtDay(period.start)} to {fmtDay(period.end, true)}.
        {project.coverage.source === "stored" && ` Search Console couldn't be reached, so this uses saved data from ${fmtDay(project.coverage.start, true)}.`}
      </p>
    </section>
  );
}
