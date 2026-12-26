"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MessageSquare } from "lucide-react";
import { formatGscPropertyInfo } from "./format";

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
  gscProperty?: string | null;
  industry?: string | null;
  market?: string | null;
  sources: ClientTopBarSourceChip[];
  health: "green" | "amber" | "red";
  healthSummary: string;
  days?: number;
  periodLine?: string;
  lateSyncSources?: Array<{ label: string; lastSync: string | null }>;
  authorizedClients?: Array<{ siteId: string; clientName: string; hostname: string }>;
  /** Off on pages that set their own dates, so two different periods never show at once. */
  showPeriod?: boolean;
}

export function ClientTopBar({
  siteId,
  clientName,
  hostname,
  gscProperty,
  industry,
  market,
  sources,
  health,
  healthSummary,
  days = 28,
  periodLine,
  lateSyncSources = [],
  authorizedClients = [],
  showPeriod = true,
}: ClientTopBarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();

  const currentDays = Number(searchParams.get("days") ?? days);
  const currentCompare = searchParams.get("compare") ?? "prev";
  const tabQuery = currentDays !== 28 ? `?days=${currentDays}` : "";

  const tabs = [
    { href: `/sites/${siteId}${tabQuery}`, label: "Overview", exact: true },
    { href: `/sites/${siteId}/gsc${tabQuery}`, label: "Search" },
    { href: `/sites/${siteId}/ga4${tabQuery}`, label: "Analytics" },
    { href: `/sites/${siteId}/bing${tabQuery}`, label: "Bing" },
    { href: `/sites/${siteId}/crawlers${tabQuery}`, label: "Crawlers" },
    { href: `/sites/${siteId}/ai${tabQuery}`, label: "AI" },
    { href: `/sites/${siteId}/keywords${tabQuery}`, label: "Keywords & Prompts" },
    { href: `/sites/${siteId}/timeline${tabQuery}`, label: "Timeline" },
    { href: `/sites/${siteId}/insights${tabQuery}`, label: "Insights" },
    { href: `/sites/${siteId}/reports${tabQuery}`, label: "Reports" },
    { href: `/sites/${siteId}/settings${tabQuery}`, label: "Settings" },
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
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-[#6B6A64]">
              <span>{[hostname, industry, market].filter(Boolean).join(", ")}</span>
              {gscProperty && (() => {
                const propInfo = formatGscPropertyInfo(gscProperty);
                return (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full normal-case tracking-normal text-[10px] font-medium border ${
                      propInfo.isDomain
                        ? "bg-[#EDF2FC] text-[#3B6FD8] border-[#C7D7F5]"
                        : "bg-[#FAF9F5] text-[#5C5B55] border-[#E7E3DA]"
                    }`}
                    title={propInfo.label}
                  >
                    {propInfo.kind}: {propInfo.label}
                  </span>
                );
              })()}
            </div>
            <div className="flex flex-wrap items-center gap-2.5 mt-0.5">
              <h1 className="font-serif-display text-[32px] leading-[1.05] text-[#141413]">
                {clientName}
              </h1>
              {authorizedClients.length > 1 && (
                <select
                  aria-label="Switch client"
                  value={siteId}
                  onChange={(e) => {
                    const nextSiteId = e.target.value;
                    if (!nextSiteId || nextSiteId === siteId) return;
                    const suffix = pathname.replace(`/sites/${siteId}`, "");
                    const qs = searchParams.toString();
                    router.push(`/sites/${nextSiteId}${suffix}${qs ? `?${qs}` : ""}`);
                  }}
                  className="text-[12px] px-2.5 py-1 rounded-full bg-white border border-[#E7E3DA] text-[#3D3C38] hover:border-[#CFC9BC] cursor-pointer"
                >
                  {authorizedClients.map((c) => (
                    <option key={c.siteId} value={c.siteId}>
                      {c.clientName}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {showPeriod && periodLine && (
              <div className="mt-1 text-[12px] text-[#5C5B55]">
                {periodLine}
              </div>
            )}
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

          {showPeriod && (
            <>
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
            </>
          )}

          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-[#E7E3DA] text-[12px] text-[#5C5B55]"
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

      {/* Horizontal tab navigation with #D97757 terracotta underline */}
      <nav aria-label="Client sections" className="mt-3.5 border-b border-[#E7E3DA] flex items-center gap-5 overflow-x-auto">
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

      {/* Full-width amber late-sync banner (>48h) */}
      {lateSyncSources.length > 0 && (
        <div className="mt-3 bg-[#FEF6E6] border border-[#E7D4A8] rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#5C4818]">
          <span>
            <strong>Data sync behind (&gt;48h):</strong>{" "}
            {lateSyncSources
              .map((s) => `${s.label} (last: ${s.lastSync ?? "Never"})`)
              .join(" · ")}
          </span>
          <Link
            href="/connect"
            className="px-3.5 py-1 rounded-full bg-[#141413] text-white text-[12px] font-medium hover:bg-[#2C2B28] shrink-0"
          >
            Resync
          </Link>
        </div>
      )}
    </div>
  );
}
