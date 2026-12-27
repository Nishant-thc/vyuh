"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Upload } from "lucide-react";
import { DEMAND_STORY_LABEL, type DemandStory } from "@/lib/semantic/keyword-demand";
import type { DemandBlock } from "@/lib/semantic/project-report";
import { formatCompact } from "@/components/v4/format";
import { btn, btnDark, DOWN, fmtDay, fmtInt, fmtMonth, fmtPct, panel, Sparkline, UP } from "./ui";

export interface AdsStatus {
  connected: boolean;
  ready: boolean;
  email: string | null;
  accountCount?: number;
  customerIds?: string[];
  activeCustomerId?: string | null;
  missing: string | null;
}

const GEOS: Array<[string, string]> = [["IN", "India"], ["US", "United States"], ["GB", "United Kingdom"], ["AE", "United Arab Emirates"], ["CA", "Canada"], ["AU", "Australia"]];
const STORY_COLOR: Record<DemandStory, { c: string; t: string }> = {
  WINNING_SHARE: { c: UP, t: "#E4F3EA" }, RIDING_DEMAND: { c: UP, t: "#F0F6F2" }, LOSING_SHARE: { c: DOWN, t: "#FBE8E3" }, MARKET_DIP: { c: "#7A5A0A", t: "#FDF3DC" },
  NOT_RANKING: { c: "#2F5BB7", t: "#E9EFFB" }, STEADY: { c: "#5C5B55", t: "#F1EDE4" }, NO_DATA: { c: "#6B6A64", t: "#F5F3EE" },
};

/** Keyword Planner saves UTF-16 files; browsers assume UTF-8. */
async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const b = new Uint8Array(buf);
  const enc = b[0] === 0xff && b[1] === 0xfe ? "utf-16le" : b[0] === 0xfe && b[1] === 0xff ? "utf-16be" : "utf-8";
  return new TextDecoder(enc).decode(buf);
}

export function SearchDemand({ demand, siteId, reportId, ads, readOnly }: { demand: DemandBlock; siteId: string; reportId?: string; ads: AdsStatus | null; readOnly: boolean }) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [geo, setGeo] = useState(demand.geo);
  const [busy, setBusy] = useState<"import" | "refresh" | "brand" | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [story, setStory] = useState<DemandStory | "ALL">("ALL");
  const [editBrand, setEditBrand] = useState(false);
  const [brandInput, setBrandInput] = useState((demand.brandTerms ?? []).join(", "));
  const [compInput, setCompInput] = useState(
    (demand.competitors ?? [])
      .map((c) => `${c.name}: ${c.terms.join(", ")}`)
      .join("\n")
  );
  const [customerIdInput, setCustomerIdInput] = useState(
    demand.adsCustomerId ?? ads?.activeCustomerId ?? ""
  );
  const geoName = GEOS.find(([g]) => g === demand.geo)?.[1] ?? demand.geo;

  async function saveBrandCompetitors(e: React.FormEvent) {
    e.preventDefault();
    setBusy("brand");
    setMessage(null);
    const brandTerms = brandInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const competitors = compInput
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [namePart, termsPart] = line.split(":");
        const name = (namePart ?? "").trim();
        const terms = (termsPart ?? namePart ?? "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);
        return { name, terms };
      })
      .filter((c) => c.name.length > 0);
    const res = await fetch(`/api/sites/${siteId}/demand`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_brand_competitors",
        brandTerms,
        competitors,
        adsCustomerId: customerIdInput,
      }),
    }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { error?: string } | null;
    setBusy(null);
    if (!res?.ok) {
      return setMessage({ ok: false, text: json?.error ?? "Couldn't save brand & competitor terms." });
    }
    setEditBrand(false);
    setMessage({
      ok: true,
      text: "Saved brand & competitor variations. Click Get from Google Ads or import a Keyword Planner file to compare demand.",
    });
    router.refresh();
  }

  async function send(action: "import" | "refresh", text?: string) {
    setBusy(action);
    setMessage(null);
    const res = await fetch(`/api/sites/${siteId}/demand`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, text, geo, reportId }) }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { error?: string; imported?: number; warnings?: string[] } | null;
    setBusy(null);
    if (!res?.ok) return setMessage({ ok: false, text: json?.error ?? "Couldn't reach Vyuh. Try again." });
    setMessage({ ok: true, text: [`Added volumes for ${json?.imported ?? 0} keywords.`, ...(json?.warnings ?? [])].join(" ") });
    router.refresh();
  }

  const controls = !readOnly && (
    <div className="no-print">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-[13px] text-[#5C5B55]">Market <select value={geo} onChange={(e) => setGeo(e.target.value)} className="ml-1 rounded-full border border-[#DCD7CA] bg-white px-3 py-1.5 text-[13px] text-[#141413]">{GEOS.map(([g, n]) => <option key={g} value={g}>{n}</option>)}</select></label>
        <input ref={file} type="file" accept=".csv,.tsv,.txt" className="hidden" aria-label="Keyword Planner file" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) await send("import", await readText(f)); }} />
        <button type="button" className={ads?.ready ? btn : btnDark} disabled={busy !== null} onClick={() => file.current?.click()}><Upload className="h-3.5 w-3.5" aria-hidden />{busy === "import" ? "Importing" : "Import file"}</button>
        {ads?.ready ? (
          <button type="button" className={btnDark} disabled={busy !== null} onClick={() => send("refresh")}><RefreshCw className="h-3.5 w-3.5" aria-hidden />{busy === "refresh" ? "Getting volumes" : "Get from Google Ads"}</button>
        ) : (
          <a className={btn} href="/api/auth/google?product=ads">{ads?.connected ? "Add / Reconnect Ads Account" : "Connect Google Ads"}</a>
        )}
        <button type="button" className={btn} disabled={busy !== null} onClick={() => setEditBrand((v) => !v)}>
          {editBrand ? "Close Brand & Competitors" : "Brand & Competitors"}
        </button>
      </div>
      {ads?.connected && ads.ready && (
        <p className="mt-1.5 text-[12px] text-[#6B6A64]">
          Connected: {ads.accountCount ?? 1} Google Ads account{(ads.accountCount ?? 1) === 1 ? "" : "s"}
          {ads.activeCustomerId ? ` · Customer ID ${ads.activeCustomerId}` : ""}
          {" · "}
          <a href="/api/auth/google?product=ads" className="underline hover:text-[#141413]">Add another Ads account</a>
        </p>
      )}
      {ads?.connected && !ads.ready && <p className="mt-2 text-[13px] text-[#7A5A0A]">{ads.missing}</p>}
      {message && <p role={message.ok ? "status" : "alert"} className="mt-2 max-w-[70ch] text-[13px]" style={{ color: message.ok ? UP : DOWN }}>{message.text}</p>}
      {demand.hasData && geo !== demand.geo && <p className="mt-2 text-[13px] text-[#7A5A0A]">Volumes for a new market replace the {geoName} volumes.</p>}
      {editBrand && (
        <form onSubmit={saveBrandCompetitors} className="mt-4 rounded-lg border border-[#E5E2D9] bg-[#FAF8F4] p-4 space-y-3 text-[13px]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block">
              <span className="block font-medium text-[#141413] mb-1">Your Brand Variations (comma-separated)</span>
              <input
                type="text"
                value={brandInput}
                onChange={(e) => setBrandInput(e.target.value)}
                placeholder="e.g. mg motor, mg hector, morris garages"
                className="w-full rounded-lg border border-[#DCD7CA] bg-white px-3 py-1.5 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="block font-medium text-[#141413] mb-1">Google Ads Customer ID (optional override)</span>
              <input
                type="text"
                value={customerIdInput}
                onChange={(e) => setCustomerIdInput(e.target.value)}
                placeholder={ads?.customerIds?.[0] ? `Auto: ${ads.customerIds[0]}` : "10-digit ID e.g. 1234567890"}
                className="w-full rounded-lg border border-[#DCD7CA] bg-white px-3 py-1.5 text-[13px]"
              />
            </label>
          </div>
          <label className="block">
            <span className="block font-medium text-[#141413] mb-1">Competitors &amp; Brand Variations (one per line: Name: term1, term2)</span>
            <textarea
              rows={3}
              value={compInput}
              onChange={(e) => setCompInput(e.target.value)}
              placeholder={"Hyundai: hyundai india, hyundai creta\nTata Motors: tata motors, tata nexxus"}
              className="w-full rounded-lg border border-[#DCD7CA] bg-white px-3 py-1.5 text-[13px]"
            />
          </label>
          <div className="flex items-center gap-2">
            <button type="submit" disabled={busy !== null} className={btnDark}>
              {busy === "brand" ? "Saving..." : "Save Brand & Competitors"}
            </button>
          </div>
        </form>
      )}
    </div>
  );

  if (!demand.hasData) {
    return (
      <section className={`${panel} px-6 py-9`} aria-label="Search demand">
        <p className="font-serif-display text-[24px] leading-tight text-[#141413]">Did the market move, or did the site?</p>
        <p className="mt-2 max-w-[66ch] text-[14px] leading-relaxed text-[#5C5B55]">Add monthly search volumes and Vyuh shows, keyword by keyword, whether clicks changed because fewer people searched or because the site lost ground.</p>
        <ol className="mt-4 max-w-[66ch] list-decimal space-y-1.5 pl-5 text-[14px] text-[#3D3C38]">
          <li>In Google Ads, open Keyword Planner and choose "Get search volume and forecasts".</li>
          <li>Paste this report's keywords and open the Saved keywords or Historical metrics view.</li>
          <li>Download historical metrics as .csv, then import the file here.</li>
        </ol>
        <div className="mt-5">{controls}</div>
      </section>
    );
  }

  const { summary, months } = demand;
  const stories = Array.from(new Set(demand.keywords.map((k) => k.story)));
  const rows = demand.keywords.filter((k) => story === "ALL" || k.story === story);
  const clickMonths = months.filter((m) => m.clicks !== null);
  return (
    <section className="space-y-3.5" aria-label="Search demand">
      <div className={`${panel} px-5 py-5 md:px-6`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-[60ch]">
            <p className="font-serif-display text-[24px] leading-[1.2] text-[#141413] text-balance">{summary?.headline ?? "Add monthly volumes to compare demand with clicks."}</p>
            <p className="mt-1.5 text-[13px] text-[#6B6A64]">
              {summary ? `${fmtMonth(summary.month)} against ${fmtMonth(summary.prevMonth)}, ${summary.keywordsUsed} keywords. ` : ""}{geoName}, Google Keyword Planner{demand.updatedAt ? `, updated ${fmtDay(demand.updatedAt.slice(0, 10), true)}` : ""}.
              {demand.bucketed && " Google has rounded these volumes, so small changes won't show."}
            </p>
          </div>
          {controls}
        </div>
        {months.length > 1 && (
          <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
            <MonthBars title="Searches on Google" items={months.map((m) => ({ month: m.month, v: m.searches }))} color="#A39C8B" />
            {clickMonths.length > 1 && <MonthBars title="Clicks to the site" items={months.map((m) => ({ month: m.month, v: m.clicks }))} color="#3B6FD8" />}
          </div>
        )}
      </div>

      <div className={`${panel} overflow-hidden`}>
        <div className="flex flex-wrap gap-1.5 border-b border-[#EFECE4] px-5 py-3 md:px-6" role="group" aria-label="Filter keywords">
          <Chip on={story === "ALL"} onClick={() => setStory("ALL")}>All {demand.keywords.length}</Chip>
          {stories.map((s) => <Chip key={s} on={story === s} onClick={() => setStory(s)} title={DEMAND_STORY_LABEL[s].meaning}>{DEMAND_STORY_LABEL[s].label} {demand.keywords.filter((k) => k.story === s).length}</Chip>)}
        </div>
        {story !== "ALL" && <p className="px-5 pt-3 text-[13px] text-[#5C5B55] md:px-6">{DEMAND_STORY_LABEL[story].meaning}.</p>}
        <div className="max-h-[560px] overflow-auto px-5 pb-3 md:px-6">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-white text-[12px] text-[#6B6A64]">
              <tr>{["Keyword", "Searches", "", "Demand", "Clicks", "Clicks change", "Position", "What it means"].map((h, i) => <th key={i} scope="col" className={`whitespace-nowrap py-2.5 font-normal ${i === 0 ? "text-left" : i === 7 || i === 2 ? "pl-4 text-left" : "pl-4 text-right"}`}>{h || <span className="sr-only">Trend</span>}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((k) => (
                <tr key={k.keyword} className="border-t border-[#F1EDE4]">
                  <td className="min-w-[160px] py-2 font-medium text-[#141413]">{k.keyword}</td>
                  <td className="pl-4 text-right tabular-nums">{k.volume !== null || k.avgMonthly !== null ? fmtInt(k.volume ?? k.avgMonthly!) : "–"}</td>
                  <td className="pl-4">{k.trend.some((t) => t > 0) && <Sparkline values={k.trend} color="#A39C8B" width={64} height={22} />}</td>
                  <td className="pl-4 text-right"><Pct v={k.demandPct} neutral /></td>
                  <td className="pl-4 text-right tabular-nums">{fmtInt(k.clicks)}</td>
                  <td className="pl-4 text-right"><Pct v={k.clicksPct} /></td>
                  <td className="pl-4 text-right tabular-nums">{k.position?.toFixed(1) ?? "–"}</td>
                  <td className="pl-4"><span className="inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-medium" title={DEMAND_STORY_LABEL[k.story].meaning} style={{ color: STORY_COLOR[k.story].c, backgroundColor: STORY_COLOR[k.story].t }}>{DEMAND_STORY_LABEL[k.story].label}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t border-[#EFECE4] bg-[#FAF8F4] px-5 py-2 text-[12px] text-[#6B6A64] md:px-6">Clicks are for these keywords across the whole site in {geoName}. Google groups close variants, so volumes are approximate.</p>
      </div>

      {(demand.competitorDemand?.length ?? 0) > 0 && (
        <div className={`${panel} px-5 py-5 md:px-6 space-y-3`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="font-serif-display text-[20px] text-[#141413]">Brand vs. Competitor Search Demand</p>
              <p className="text-[12px] text-[#6B6A64]">
                Combined monthly search demand across your brand variations and configured competitors in {geoName}.
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="border-b border-[#EFECE4] text-[12px] text-[#6B6A64]">
                <tr>
                  <th className="py-2 text-left font-normal">Brand / Competitor</th>
                  <th className="py-2 pl-4 text-left font-normal">Tracked Variations</th>
                  <th className="py-2 pl-4 text-right font-normal">Monthly Searches</th>
                  <th className="py-2 pl-4 text-right font-normal">Share of Demand</th>
                  <th className="py-2 pl-4 text-right font-normal">MoM Trend</th>
                </tr>
              </thead>
              <tbody>
                {demand.competitorDemand!.map((c) => (
                  <tr key={c.name} className="border-t border-[#F1EDE4]">
                    <td className="py-2.5 font-medium text-[#141413]">
                      {c.name}
                      {c.isOwnBrand && (
                        <span className="ml-2 rounded-full bg-[#E4F3EA] px-2 py-0.5 text-[10px] font-semibold text-[#186A3B]">
                          Your Brand
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pl-4 text-[12px] text-[#5C5B55]">
                      {c.terms.slice(0, 4).join(", ")}
                      {c.terms.length > 4 ? ` +${c.terms.length - 4}` : ""}
                    </td>
                    <td className="py-2.5 pl-4 text-right tabular-nums">
                      {c.latestSearches !== null ? fmtInt(c.latestSearches) : c.avgMonthly > 0 ? fmtInt(c.avgMonthly) : "–"}
                    </td>
                    <td className="py-2.5 pl-4 text-right tabular-nums">
                      {c.sharePct !== null ? `${c.sharePct.toFixed(1)}%` : "–"}
                    </td>
                    <td className="py-2.5 pl-4 text-right">
                      <Pct v={c.momPct} neutral />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function Chip({ on, onClick, title, children }: { on: boolean; onClick: () => void; title?: string; children: React.ReactNode }) {
  return <button type="button" aria-pressed={on} title={title} onClick={onClick} className={`cursor-pointer rounded-full border px-3 py-1 text-[12px] ${on ? "border-[#141413] bg-[#141413] text-white" : "border-[#E3DFD4] text-[#5C5B55] hover:border-[#141413]"}`}>{children}</button>;
}

function Pct({ v, neutral }: { v: number | null; neutral?: boolean }) {
  if (v === null) return <span className="text-[#8A8880]">–</span>;
  return <span className="tabular-nums" style={{ color: neutral || Math.abs(v) < 0.5 ? "#3D3C38" : v > 0 ? UP : DOWN }}>{v > 0 ? "+" : v < 0 ? "−" : ""}{fmtPct(v)}</span>;
}

function MonthBars({ title, items, color }: { title: string; items: Array<{ month: string; v: number | null }>; color: string }) {
  const [on, setOn] = useState<number | null>(null);
  const max = Math.max(...items.map((i) => i.v ?? 0), 1);
  const show = on ?? items.length - 1;
  return (
    <figure>
      <figcaption className="flex items-baseline justify-between text-[13px]"><span className="font-medium text-[#141413]">{title}</span><span className="tabular-nums text-[#5C5B55]">{fmtMonth(items[show].month)}: {items[show].v === null ? "no data" : formatCompact(items[show].v!)}</span></figcaption>
      <div className="mt-2 flex h-[110px] items-end gap-[3px] border-b border-[#CFC9BC]" onPointerLeave={() => setOn(null)}>
        {items.map((it, i) => (
          <div key={it.month} className="flex h-full flex-1 items-end" onPointerEnter={() => setOn(i)}>
            <div className="w-full rounded-t-[4px]" style={{ height: it.v === null ? 0 : `${Math.max(1, (it.v / max) * 100)}%`, backgroundColor: color, opacity: i === show ? 1 : 0.55 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[12px] text-[#6B6A64]"><span>{fmtMonth(items[0].month)}</span><span>{fmtMonth(items[items.length - 1].month)}</span></div>
    </figure>
  );
}
