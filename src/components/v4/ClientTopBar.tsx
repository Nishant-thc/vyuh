"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MessageSquare } from "lucide-react";

export interface ClientTopBarSourceChip {
  key: "gsc" | "ga4" | "bing" | "cloudflare";
  label: string;
  connected: boolean;
  lastUpdate: string | null;
  dotColor: string;
}

export interface ClientTopBarProps {
  siteId: string;
  clientName: string;
  hostname: string;
  industry?: string | null;
  market?: string | null;
  sources: ClientTopBarSourceChip[];
  health: "green" | "amber" | "red";
  healthSummary: string;
  days?: number;
}

export function ClientTopBar({
  siteId,
  clientName,
  hostname,
  industry,
  market,
  sources,
  health,
  healthSummary,
  days = 28,
}: ClientTopBarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  const tabs = [
    { href: `/sites/${siteId}`, label: "Overview", exact: true },
    { href: `/sites/${siteId}/gsc`, label: "Search" },
    { href: `/sites/${siteId}/ga4`, label: "Analytics" },
    { href: `/sites/${siteId}/bing`, label: "Bing" },
    { href: `/sites/${siteId}/crawlers`, label: "Crawlers" },
    { href: `/sites/${siteId}/ai`, label: "AI" },
    { href: `/sites/${siteId}/keywords`, label: "Keywords & Prompts" },
    { href: `/sites/${siteId}/insights`, label: "Insights" },
    { href: `/sites/${siteId}/reports`, label: "Reports" },
    { href: `/sites/${siteId}/settings`, label: "Settings" },
  ];

  const isTabActive = (href: string, exact?: boolean) => {
    const base = href.split("?")[0];
    if (exact) return pathname === base;
    return pathname === base || pathname.startsWith(`${base}/`);
  };

  const healthColor =
    health === "green"
      ? "bg-[#2E9E66]"
      : health === "amber"
        ? "bg-[#C98A12]"
        : "bg-[#D9442B]";

  const currentDays = Number(searchParams.get("days") ?? days);
  const currentCompare = searchParams.get("compare") ?? "prev";

  const updateParam = (key: string, val: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set(key, val);
    router.push(`${pathname}?${params.toString()}`);
  };

  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="h-11 w-11 rounded-xl bg-[#141413] text-[#F5F3EE] font-serif-display text-[20px] flex items-center justify-center shrink-0">
            {clientName.slice(0, 1).toUpperCase()}
          </div>
          <div>
            <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
              CLIENTS / {industry ? `${industry} · ` : ""}
              {market ? `${market} · ` : ""}
              {hostname}
            </div>
            <h1 className="font-serif-display text-[34px] leading-[1.05] text-[#141413] mt-0.5">
              {clientName}
            </h1>
          </div>
        </div>

        {/* Right: Source chips + Date / Compare + Data Health + Ask Vyuh */}
        <div className="flex flex-wrap items-center gap-2">
          {sources.map((s) => (
            <Link
              key={s.key}
              href="/connect"
              title={
                s.connected
                  ? `${s.label}: Last update ${s.lastUpdate ?? "Ready"}`
                  : `${s.label}: Not connected — click to connect`
              }
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-medium ${
                s.connected
                  ? "bg-white border border-[#E7E3DA] text-[#141413]"
                  : "bg-transparent border border-dashed border-[#CFC9BC] text-[#6B6A64]"
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: s.connected ? s.dotColor : "#A8A69E" }}
              />
              {s.label}
            </Link>
          ))}

          <select
            aria-label="Date range"
            value={String(currentDays)}
            onChange={(e) => updateParam("days", e.target.value)}
            className="text-[12px] px-3 py-1 rounded-full bg-white border border-[#E7E3DA] text-[#141413]"
          >
            <option value="7">7d</option>
            <option value="28">28d</option>
            <option value="90">3m</option>
            <option value="365">12m</option>
            <option value="480">16m</option>
          </select>

          <select
            aria-label="Comparison period"
            value={currentCompare}
            onChange={(e) => updateParam("compare", e.target.value)}
            className="text-[12px] px-3 py-1 rounded-full bg-white border border-[#E7E3DA] text-[#141413]"
          >
            <option value="prev">Previous period</option>
            <option value="yoy">Last year</option>
          </select>

          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-[#E7E3DA] text-[11px] font-mono-label text-[#5C5B55]"
            title={healthSummary}
          >
            <span className={`h-2 w-2 rounded-full ${healthColor}`} />
            {health === "green" ? "Final" : health === "amber" ? "Provisional" : "Sync issue"}
          </div>

          <button
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.dispatchEvent(new CustomEvent("vyuh:open-ai", { detail: { siteId } }));
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#141413] text-white text-[12px] font-medium hover:bg-[#2C2B28] cursor-pointer"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Ask Vyuh
          </button>
        </div>
      </div>

      {/* Horizontal 10-tab navigation with #D97757 terracotta underline */}
      <nav className="mt-4 border-b border-[#E7E3DA] flex items-center gap-5 overflow-x-auto">
        {tabs.map((tab) => {
          const active = isTabActive(tab.href, tab.exact);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`pb-2.5 text-[14px] whitespace-nowrap border-b-2 transition-colors ${
                active
                  ? "border-[#D97757] text-[#141413] font-semibold"
                  : "border-transparent text-[#5C5B55] hover:text-[#141413]"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
