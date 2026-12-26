"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Check, Minus, SlidersHorizontal } from "lucide-react";
import { CARD_CATALOG, type CardFormat, type CardInsight, type CardTable } from "@/lib/semantic/card-insights";
import type { EvaluatedCustomCard } from "@/lib/semantic/report-timeline";
import { formatCompact } from "@/components/v4/format";
import { btn, btnDark, Change, DOWN, Field, field, fmtInt, panel, UP } from "./ui";

const SOURCE: Record<string, string> = { gsc: "Search Console", ga4: "Analytics", ai: "Cloudflare, Bing and Analytics", combined: "Search Console and Analytics", ads: "Keyword Planner", bing: "Bing", cloudflare: "Cloudflare" };

function Cell({ v, format }: { v: string | number | null; format: CardFormat }) {
  if (v === null || v === undefined || v === "") return <span className="text-[#8A8880]">–</span>;
  if (format === "text") return <>{v}</>;
  const n = Number(v);
  if (format === "delta") return <span className="font-medium" style={{ color: n > 0 ? UP : n < 0 ? DOWN : "#6B6A64" }}>{n > 0 ? "+" : n < 0 ? "−" : ""}{fmtInt(Math.abs(n))}</span>;
  if (format === "position") return <>{n.toFixed(1)}</>;
  if (format === "percent") return <>{n.toFixed(2)}%</>;
  return <>{fmtInt(n)}</>;
}

export function DataTable({ table, limit }: { table: CardTable; limit?: number }) {
  const rows = limit ? table.rows.slice(0, limit) : table.rows;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-[12px] text-[#6B6A64]">
            {table.columns.map((c, i) => <th key={c.key} scope="col" className={`pb-1.5 font-normal ${i === 0 ? "text-left" : c.format === "text" ? "pl-4 text-left" : "pl-4 text-right"} whitespace-nowrap`}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri} className="border-t border-[#F1EDE4]">
              {table.columns.map((c, i) => (
                <td key={c.key} title={i === 0 ? String(r[c.key]) : undefined} className={`py-1.5 ${i === 0 ? `font-medium text-[#141413] ${limit ? "max-w-[210px] truncate" : "min-w-[220px] break-words"}` : `pl-4 whitespace-nowrap tabular-nums text-[#3D3C38] ${c.format === "text" ? "text-left" : "text-right"}`}`}>
                  <Cell v={r[c.key] ?? null} format={c.format} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FullList({ title, table }: { title: string; table: CardTable }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  async function copy() {
    const tsv = [table.columns.map((c) => c.label), ...table.rows.map((r) => table.columns.map((c) => r[c.key] ?? ""))].map((r) => r.join("\t")).join("\n");
    await navigator.clipboard.writeText(tsv).then(() => setCopied(true), () => null);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <>
      <button type="button" onClick={() => ref.current?.showModal()} className="no-print mt-2 cursor-pointer text-[13px] font-medium text-[#2F5BB7] underline-offset-2 hover:underline">Show all {table.rows.length}</button>
      <dialog ref={ref} aria-label={title} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} className="m-auto w-[min(860px,94vw)] rounded-[18px] border border-[#E7E3DA] bg-white p-0 backdrop:bg-black/30">
        <div className="flex max-h-[84vh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-[#EFECE4] px-5 py-3">
            <h3 className="text-[15px] font-semibold">{title}</h3>
            <div className="flex gap-2">
              <button type="button" className={btn} onClick={copy}>{copied ? <><Check className="h-3.5 w-3.5" aria-hidden />Copied</> : "Copy for Sheets"}</button>
              <button type="button" className={btnDark} onClick={() => ref.current?.close()}>Close</button>
            </div>
          </div>
          <div className="overflow-y-auto px-5 py-3"><DataTable table={table} /></div>
        </div>
      </dialog>
    </>
  );
}

const TONE = {
  good: { color: UP, tint: "#E4F3EA", Icon: ArrowUp, label: "Improving" },
  bad: { color: DOWN, tint: "#FBE8E3", Icon: ArrowDown, label: "Needs attention" },
  flat: { color: "#5C5B55", tint: "#F1EDE4", Icon: Minus, label: "Steady" },
};

function Card({ card }: { card: CardInsight }) {
  const tone = card.tone === "info" ? null : TONE[card.tone];
  const barMax = Math.max(...(card.bars?.items.flatMap((b) => [b.current, b.previous]) ?? []), 1);
  return (
    <article className={`${panel} flex flex-col px-5 py-4`}>
      <header className="flex items-center justify-between gap-3">
        <h3 className="text-[13px] font-medium text-[#5C5B55]">{card.title}</h3>
        {tone && <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium" style={{ backgroundColor: tone.tint, color: tone.color }}><tone.Icon className="h-3 w-3" aria-hidden />{tone.label}</span>}
      </header>
      <p className="mt-1.5 font-serif-display text-[20px] leading-[1.25] text-[#141413] text-pretty">{card.headline}</p>
      {card.detail && <p className="mt-1 text-[13px] leading-relaxed text-[#5C5B55]">{card.detail}</p>}

      {card.stats.length > 0 && (
        <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-[repeat(auto-fit,minmax(110px,1fr))]">
          {card.stats.map((s) => (
            <div key={s.label}>
              <dt className="text-[12px] text-[#6B6A64]">{s.label}</dt>
              <dd className="mt-0.5 text-[20px] font-semibold tabular-nums leading-tight text-[#141413]">
                {s.value === null ? "–" : s.format === "percent" ? `${s.value.toFixed(1)}%` : formatCompact(s.value)}
                {s.value !== null && <span className="mt-0.5 block text-[12px] font-normal"><Change now={s.value} before={s.prev} kind={s.format === "percent" ? "points" : "percent"} /></span>}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {card.bars && card.bars.items.length > 0 && (
        <div className="mt-4 space-y-2.5">
          {card.bars.items.map((b) => (
            <div key={b.label} className="grid grid-cols-[minmax(90px,140px)_1fr_auto] items-center gap-3 text-[13px]" title={`${b.label}: ${fmtInt(b.current)} now, ${fmtInt(b.previous)} before`}>
              <span className="truncate text-[#3D3C38]">{b.label}</span>
              <span className="block space-y-[2px]">
                <span className="block h-[9px] rounded-r-[3px] bg-[#3B6FD8]" style={{ width: `${Math.max(0.8, (b.current / barMax) * 100)}%` }} />
                <span className="block h-[5px] rounded-r-[3px] bg-[#CFC9BC]" style={{ width: `${Math.max(0.8, (b.previous / barMax) * 100)}%` }} />
              </span>
              <span className="min-w-[64px] text-right"><span className="block font-medium tabular-nums">{formatCompact(b.current)}</span><span className="block text-[12px]"><Change now={b.current} before={b.previous || null} /></span></span>
            </div>
          ))}
          <p className="flex gap-4 text-[12px] text-[#6B6A64]"><span className="inline-flex items-center gap-1.5"><i className="h-2 w-3 rounded-sm bg-[#3B6FD8]" />This period</span><span className="inline-flex items-center gap-1.5"><i className="h-2 w-3 rounded-sm bg-[#CFC9BC]" />Previous</span></p>
        </div>
      )}

      {card.table && card.table.rows.length > 0 && (
        <div className="mt-4"><DataTable table={card.table} limit={6} />{card.table.rows.length > 6 && <FullList title={card.title} table={card.table} />}</div>
      )}

      <footer className="mt-auto pt-4 text-[13px] leading-relaxed">
        {card.action && <p className="border-t border-[#EFECE4] pt-3 text-[#141413]"><span className="font-semibold">Next: </span>{card.action}</p>}
        <p className={`text-[12px] text-[#6B6A64] ${card.action ? "mt-1.5" : ""}`}>From {SOURCE[card.source]}</p>
      </footer>
    </article>
  );
}

const METRIC: Record<string, { label: string; format: "number" | "percent" | "position" }> = {
  clicks: { label: "Clicks", format: "number" }, impressions: { label: "Impressions", format: "number" }, ctr: { label: "Click rate", format: "percent" }, position: { label: "Position", format: "position" },
  sessions: { label: "Visits", format: "number" }, keyEvents: { label: "Conversions", format: "number" }, revenue: { label: "Revenue", format: "number" }, requests: { label: "Requests", format: "number" }, urlsCrawled: { label: "Pages read", format: "number" }, errors: { label: "Errors", format: "number" }, queries: { label: "Queries", format: "number" }, bingClicks: { label: "Bing clicks", format: "number" },
};
const metric = (k: string) => METRIC[k] ?? { label: k, format: "number" as const };

/** Custom cards use the same shell: a finding on top, then the view the user chose. */
function toInsight({ spec, totals, rows }: EvaluatedCustomCard): CardInsight {
  const m = spec.metrics[0] ?? "clicks";
  const { label, format } = metric(m);
  const top = rows[0];
  const compared = rows.filter((r) => r.prev !== undefined);
  const additive = format === "number";
  const now = compared.reduce((s, r) => s + Number(r[m] ?? 0), 0);
  const before = compared.reduce((s, r) => s + Number(r.prev ?? 0), 0);
  const pct = additive && compared.length && before > 0 ? (now / before - 1) * 100 : null;
  const share = additive && top && totals[m] > 0 ? Math.round((Number(top[m]) / totals[m]) * 100) : null;
  const headline = !top
    ? "Nothing matches this card's filter in the last 28 days."
    : pct !== null
      ? `${label} here are ${Math.abs(pct) < 1 ? "steady" : `${pct > 0 ? "up" : "down"} ${Math.abs(pct) >= 10 ? Math.round(Math.abs(pct)) : Math.abs(pct).toFixed(1)}%`}. ${top.label} leads${share ? ` with ${share}%` : ""}.`
      : `${top.label} leads${share ? ` with ${share}% of ${label.toLowerCase()} shown` : ""}.`;
  const cols = spec.metrics.slice(0, 4);
  const asBars = additive && (spec.presentation === "ranked_bars" || spec.presentation === "split_comparison") && compared.length === rows.length && rows.length > 0;
  return {
    id: spec.id,
    title: spec.title,
    source: spec.source as CardInsight["source"],
    tone: pct === null ? "info" : pct >= 3 ? "good" : pct <= -3 ? "bad" : "flat",
    headline,
    stats: spec.presentation === "kpi_grid" ? cols.map((k) => ({ label: metric(k).label, value: totals[k] ?? null, prev: k === m && pct !== null ? before : null, format: metric(k).format })) : [],
    bars: asBars ? { unit: label, items: rows.slice(0, 8).map((r) => ({ label: String(r.label), current: Number(r[m] ?? 0), previous: Number(r.prev ?? 0) })) } : undefined,
    table: !asBars && spec.presentation !== "kpi_grid" && rows.length
      ? { columns: [{ key: "label", label: spec.dimension[0].toUpperCase() + spec.dimension.slice(1), format: "text" }, ...cols.map((k) => ({ key: k, label: metric(k).label, format: metric(k).format }))], rows }
      : undefined,
  };
}

export function InsightCards({ cards, customCards, activeIds, reportId, period, readOnly }: { cards: CardInsight[]; customCards: EvaluatedCustomCard[]; activeIds: string[]; reportId: string; period: string; readOnly: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [ids, setIds] = useState(activeIds);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: "", source: "gsc", dimension: "query", metric: "clicks", filter: "", view: "ranked_bars" });
  const set = (k: keyof typeof draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  async function patch(body: Record<string, unknown>) {
    setError(null);
    const res = await fetch(`/api/reports/${reportId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!res?.ok) setError("That change wasn't saved. Try again.");
    else router.refresh();
    return Boolean(res?.ok);
  }
  async function toggle(id: string) {
    const next = ids.includes(id) ? ids.filter((c) => c !== id) : [...ids, id];
    if (next.length === 0) return setError("Keep at least one card on the report.");
    const prev = ids;
    setIds(next);
    if (!(await patch({ cards: next }))) setIds(prev);
  }
  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (draft.filter) new RegExp(draft.filter);
    } catch {
      return setError("The filter isn't valid. To match either word, write hector|windsor.");
    }
    const filters = draft.filter ? { filters: draft.dimension === "page" ? { urlRegex: draft.filter } : { queryRegex: draft.filter } } : {};
    const metrics = draft.dimension === "channel" ? ["sessions", "keyEvents"] : draft.dimension === "bot" ? ["requests", "urlsCrawled"] : Array.from(new Set([draft.metric, "clicks", "impressions", "ctr", "position"]));
    if (await patch({ addCustomCard: { title: draft.title, source: draft.dimension === "channel" ? "ga4" : draft.dimension === "bot" ? "cloudflare" : draft.source, dimension: draft.dimension, metrics, limit: 10, presentation: draft.view, ...filters } }))
      setDraft((d) => ({ ...d, title: "", filter: "" }));
  }

  return (
    <section className="space-y-3.5" aria-label="Tracked cards">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-[#5C5B55]">{period}</p>
        {!readOnly && <button type="button" className={`${btn} no-print`} aria-expanded={editing} onClick={() => setEditing((v) => !v)}><SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />{editing ? "Done" : "Choose cards"}</button>}
      </div>
      {editing && !readOnly && (
        <div className={`${panel} no-print space-y-5 p-5`}>
          <fieldset>
            <legend className="mb-2 text-[14px] font-semibold">Cards on this report</legend>
            <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2">
              {CARD_CATALOG.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-start gap-2.5 text-[13px]">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#141413]" checked={ids.includes(c.id)} onChange={() => toggle(c.id)} />
                  <span><span className="font-medium text-[#141413]">{c.label}</span><span className="block text-[#6B6A64]">{c.desc}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <form onSubmit={add} className="border-t border-[#EFECE4] pt-4">
            <p className="mb-2 text-[14px] font-semibold">Make your own card</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Field label="Name"><input required className={field} value={draft.title} onChange={set("title")} placeholder="Hector queries" /></Field>
              <Field label="Show"><select className={field} value={draft.dimension} onChange={set("dimension")}><option value="query">Queries</option><option value="page">Pages</option><option value="device">Devices</option><option value="country">Countries</option><option value="channel">Traffic channels</option><option value="bot">Bots</option></select></Field>
              <Field label="Sort by"><select className={field} value={draft.metric} onChange={set("metric")} disabled={["channel", "bot"].includes(draft.dimension)}><option value="clicks">Clicks</option><option value="impressions">Impressions</option></select></Field>
              <Field label="Contains (optional)"><input className={field} value={draft.filter} onChange={set("filter")} placeholder="hector|windsor" /></Field>
              <Field label="View as"><select className={field} value={draft.view} onChange={set("view")}><option value="ranked_bars">Bars</option><option value="table">Table</option><option value="kpi_grid">Totals</option></select></Field>
            </div>
            <button type="submit" className={`${btnDark} mt-3`}>Add card</button>
          </form>
          {customCards.length > 0 && (
            <div className="border-t border-[#EFECE4] pt-4 text-[13px]">
              <p className="mb-1.5 text-[14px] font-semibold">Your own cards</p>
              {customCards.map((c) => <p key={c.spec.id} className="flex items-center justify-between gap-3 py-1"><span>{c.spec.title}</span><button type="button" className="cursor-pointer text-[#A3301B] hover:underline" onClick={() => patch({ removeCustomCardId: c.spec.id })}>Remove</button></p>)}
            </div>
          )}
          {error && <p role="alert" className="text-[13px] text-[#A3301B]">{error}</p>}
        </div>
      )}
      {cards.length + customCards.length === 0 && <div className={`${panel} px-6 py-10 text-center text-[14px] text-[#5C5B55]`}>No search data for this report in the last 28 days. Check that its pages and queries are right.</div>}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        {customCards.map((c) => <Card key={c.spec.id} card={toInsight(c)} />)}
        {cards.map((c) => <Card key={c.id} card={c} />)}
      </div>
    </section>
  );
}
