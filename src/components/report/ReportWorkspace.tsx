"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Pencil, Printer, Share2 } from "lucide-react";
import type { ProjectReport } from "@/lib/semantic/project-report";
import type { EvaluatedCustomCard } from "@/lib/semantic/report-timeline";
import { buildMatrixTsv, ReportPeriodMatrix, type PeriodBucket } from "@/components/v4/ReportPeriodMatrix";
import type { CardTable } from "@/lib/semantic/card-insights";
import { DataTable, InsightCards } from "./InsightCards";
import { ProjectSummary } from "./ProjectSummary";
import { ProjectTimeline } from "./ProjectTimeline";
import { SearchDemand, type AdsStatus } from "./SearchDemand";
import { btn, btnDark, Field, field, fmtDay, panel } from "./ui";

export type ReportTab = "timeline" | "cards" | "demand" | "reporting";

export interface ReportMeta {
  id: string;
  siteId: string;
  title: string;
  clientName: string;
  hostname: string;
  scope: { queries: string[]; urls: string[]; urlRegex?: string; queryRegex?: string; projectStart?: string | null; showImpactToClient?: boolean };
}

export interface TrackedPage { path: string; pageUrl: string; clicks: number; impressions: number; position: number; ga4Sessions: number; ga4KeyEvents: number; targetKeywords: Array<{ keyword: string }> }

export function ReportWorkspace({ report, project, customCards, weekBuckets, monthBuckets, ga4HasData, bingHasData, trackedPages, ads, initialTab = "timeline", isClientShare = false }: {
  report: ReportMeta;
  project: ProjectReport;
  customCards: EvaluatedCustomCard[];
  weekBuckets: PeriodBucket[];
  monthBuckets: PeriodBucket[];
  ga4HasData: boolean;
  bingHasData: boolean;
  trackedPages: TrackedPage[];
  ads: AdsStatus | null;
  initialTab?: ReportTab;
  isClientShare?: boolean;
}) {
  const [tab, setTab] = useState<ReportTab>(initialTab);
  const [open, setOpen] = useState<"share" | "edit" | null>(null);
  const s = report.scope;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const covers =
    s.queries.length || s.queryRegex ? (s.queries.length ? count(s.queries.length, "query", "queries") : `queries matching ${s.queryRegex}`)
    : s.urls.length || s.urlRegex ? (s.urls.length ? count(s.urls.length, "page", "pages") : `pages matching ${s.urlRegex}`)
    : "the whole site";

  const tabs: Array<[ReportTab, string]> = [
    ["timeline", "Project timeline"],
    ["cards", "Tracked cards"],
    ...(!isClientShare || project.demand.hasData ? ([["demand", "Search demand"]] as Array<[ReportTab, string]>) : []),
    ["reporting", "Weekly and monthly"],
  ];

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4 pt-1">
        <div>
          <h1 className="font-serif-display text-[34px] leading-[1.1] text-[#141413] text-balance">{report.title}</h1>
          <p className="mt-1 text-[14px] text-[#5C5B55]">{isClientShare ? `${report.clientName}, ` : ""}{report.hostname}. Covers {covers}{project.projectStart ? `. Work began ${fmtDay(project.projectStart, true)}` : ""}.</p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => window.print()}><Printer className="h-3.5 w-3.5" aria-hidden />Print or save PDF</button>
          {!isClientShare && (
            <>
              <button type="button" className={btn} aria-expanded={open === "edit"} onClick={() => setOpen(open === "edit" ? null : "edit")}><Pencil className="h-3.5 w-3.5" aria-hidden />Edit report</button>
              <button type="button" className={btnDark} aria-expanded={open === "share"} onClick={() => setOpen(open === "share" ? null : "share")}><Share2 className="h-3.5 w-3.5" aria-hidden />Share with client</button>
            </>
          )}
        </div>
      </header>

      {open === "share" && <SharePanel report={report} />}
      {open === "edit" && <EditPanel report={report} onDone={() => setOpen(null)} />}

      <ProjectSummary project={project} />

      <div className="no-print flex gap-6 overflow-x-auto border-b border-[#E7E3DA]" role="tablist" aria-label="Report sections">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls="report-panel" onClick={() => setTab(id)} className={`cursor-pointer whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[15px] ${tab === id ? "border-[#D97757] font-semibold text-[#141413]" : "border-transparent text-[#5C5B55] hover:text-[#141413]"}`}>{label}</button>
        ))}
      </div>

      <div role="tabpanel" id="report-panel" aria-labelledby={`tab-${tab}`}>
        {tab === "timeline" && <ProjectTimeline project={project} saveUrl={isClientShare ? undefined : `/api/reports/${report.id}/events`} readOnly={isClientShare} />}
        {tab === "cards" && <InsightCards cards={project.cards} customCards={customCards} activeIds={project.activeCardIds} reportId={report.id} readOnly={isClientShare} period={`${fmtDay(project.period.start)} to ${fmtDay(project.period.end, true)}, compared with the ${project.period.days} days before.`} />}
        {tab === "demand" && <SearchDemand demand={project.demand} siteId={report.siteId} reportId={report.id} ads={ads} readOnly={isClientShare} />}
        {tab === "reporting" && <Periods weekBuckets={weekBuckets} monthBuckets={monthBuckets} ga4={ga4HasData} bing={bingHasData} pages={trackedPages} />}
      </div>
    </div>
  );
}

function Periods({ weekBuckets, monthBuckets, ga4, bing, pages }: { weekBuckets: PeriodBucket[]; monthBuckets: PeriodBucket[]; ga4: boolean; bing: boolean; pages: TrackedPage[] }) {
  const [view, setView] = useState<"week" | "month" | "pages">("week");
  const [copied, setCopied] = useState(false);
  const buckets = view === "week" ? weekBuckets : monthBuckets;
  const table: CardTable = {
    columns: [
      { key: "label", label: "Page", format: "text" }, { key: "keywords", label: "Target keywords", format: "text" }, { key: "clicks", label: "Clicks", format: "number" }, { key: "impressions", label: "Impressions", format: "number" }, { key: "position", label: "Position", format: "position" },
      ...(ga4 ? [{ key: "visits", label: "Visits", format: "number" as const }, { key: "conversions", label: "Conversions", format: "number" as const }] : []),
    ],
    rows: pages.map((p) => ({ label: p.path, keywords: p.targetKeywords.map((k) => k.keyword).join(", "), clicks: p.clicks, impressions: p.impressions, position: p.position || null, visits: p.ga4Sessions, conversions: p.ga4KeyEvents })),
  };
  async function copy() {
    const tsv = view === "pages" ? [table.columns.map((c) => c.label), ...table.rows.map((r) => table.columns.map((c) => r[c.key] ?? ""))].map((r) => r.join("\t")).join("\n") : buildMatrixTsv(buckets, { ga4, bing });
    await navigator.clipboard.writeText(tsv).then(() => setCopied(true), () => null);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <section className={`${panel} space-y-4 p-5`}>
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-full border border-[#E3DFD4] bg-[#FAF8F4] p-0.5" role="group" aria-label="View">
          {([["week", "Week by week"], ["month", "Month by month"], ["pages", "By page"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`cursor-pointer rounded-full px-3.5 py-1 text-[13px] ${view === id ? "bg-[#141413] text-white" : "text-[#5C5B55]"}`}>{label}</button>)}
        </div>
        <button type="button" className={btn} onClick={copy}>{copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}{copied ? "Copied" : "Copy for Sheets"}</button>
      </div>
      {view === "pages" ? (pages.length ? <DataTable table={table} /> : <p className="py-8 text-center text-[14px] text-[#5C5B55]">No page data for this report.</p>) : <ReportPeriodMatrix buckets={buckets} mode={view} ga4Connected={ga4} bingConnected={bing} />}
    </section>
  );
}

function useSave(reportId: string) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  async function save(body: Record<string, unknown>) {
    setState("busy");
    const res = await fetch(`/api/reports/${reportId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setState(res?.ok ? "idle" : "error");
    if (res?.ok) router.refresh();
    return Boolean(res?.ok);
  }
  return { state, save };
}

function SharePanel({ report }: { report: ReportMeta }) {
  const { state, save } = useSave(report.id);
  const [show, setShow] = useState(Boolean(report.scope.showImpactToClient));
  const [link, setLink] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  async function create() {
    setStatus(null);
    const res = await fetch(`/api/reports/${report.id}/share`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ label: `${report.title} client view` }) }).catch(() => null);
    if (!res?.ok) return setStatus("Couldn't create the link. Try again.");
    const { sharePath } = (await res.json()) as { sharePath: string };
    const url = `${window.location.origin}${sharePath}`;
    setLink(url);
    await navigator.clipboard.writeText(url).then(() => setStatus("Copied"), () => setStatus("Copy the link below."));
  }
  return (
    <div className={`${panel} no-print space-y-3 p-5`}>
      <label className="flex cursor-pointer items-start gap-2.5 text-[14px]">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#141413]" checked={show} disabled={state === "busy"} onChange={async (e) => { const v = e.target.checked; setShow(v); if (!(await save({ scope: { showImpactToClient: v } }))) setShow(!v); }} />
        <span><span className="font-medium">Show results for each piece of work</span><span className="block text-[13px] text-[#5C5B55]">The client sees what did better, what did worse, and why. Off, they see the work and dates only. Change-log entries and next steps are never shared.</span></span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnDark} onClick={create}>Copy client link</button>
        {status && <span role="status" className="text-[13px] text-[#5C5B55]">{status}</span>}
        {state === "error" && <span role="alert" className="text-[13px] text-[#A3301B]">That setting wasn't saved. Try again.</span>}
      </div>
      {link && <p className="break-all text-[13px] text-[#2F5BB7]">{link}</p>}
    </div>
  );
}

function EditPanel({ report, onDone }: { report: ReportMeta; onDone: () => void }) {
  const { state, save } = useSave(report.id);
  const [f, setF] = useState({ title: report.title, start: report.scope.projectStart ?? "", urls: "", queries: "", regex: report.scope.urlRegex ?? "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [k]: e.target.value }));
  const split = (v: string) => v.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await save({ title: f.title, scope: { projectStart: f.start || null }, ...(split(f.urls).length ? { addUrls: split(f.urls) } : {}), ...(split(f.queries).length ? { addQueries: split(f.queries) } : {}), ...(f.regex.trim() !== (report.scope.urlRegex ?? "") ? { urlRegex: f.regex.trim() } : {}) });
    if (ok) onDone();
  }
  return (
    <form onSubmit={submit} className={`${panel} no-print grid grid-cols-1 gap-4 p-5 md:grid-cols-2`}>
      <Field label="Report name"><input required className={field} value={f.title} onChange={set("title")} /></Field>
      <Field label="Work began" hint="Used for the before and after comparison. Left empty, it's the date of the first recorded work."><input type="date" className={field} value={f.start} onChange={set("start")} /></Field>
      <Field label="Add pages" hint="One per line"><textarea rows={3} className={field} value={f.urls} onChange={set("urls")} /></Field>
      <Field label="Add queries" hint="One per line. If a report has both, queries decide what it covers."><textarea rows={3} className={field} value={f.queries} onChange={set("queries")} /></Field>
      <Field label="Include every page matching" hint="For example ^/blogs/ covers all blogs, including new ones."><input className={field} value={f.regex} onChange={set("regex")} /></Field>
      <div className="flex items-end gap-2">
        <button type="submit" className={btnDark} disabled={state === "busy"}>{state === "busy" ? "Saving" : "Save changes"}</button>
        <button type="button" className={btn} onClick={onDone}>Cancel</button>
        {state === "error" && <span role="alert" className="text-[13px] text-[#A3301B]">Changes weren't saved. Try again.</span>}
      </div>
    </form>
  );
}
