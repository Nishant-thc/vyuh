import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DateRangePicker } from "@/components/DateRangePicker";
import { AutoSyncWatcher } from "@/components/AutoSyncWatcher";

export type SiteTabKey =
  | "overview"
  | "gsc"
  | "ga4"
  | "bing"
  | "crawlers"
  | "ai"
  | "insights"
  | "groups"
  | "keywords"
  | "indexing"
  | "alerts"
  | "settings";

export function SiteSubNav({
  siteId,
  clientName,
  hostname,
  gscProperty,
  openAlertsCount,
  activeTab,
}: {
  siteId: string;
  clientName: string;
  hostname: string;
  gscProperty: string;
  openAlertsCount?: number;
  activeTab: SiteTabKey;
}) {
  const tabs: Array<{ key: SiteTabKey; label: string; href: string; badge?: number }> = [
    { key: "overview", label: "Overview", href: `/sites/${siteId}` },
    { key: "gsc", label: "GSC", href: `/sites/${siteId}/gsc` },
    { key: "ga4", label: "GA4", href: `/sites/${siteId}/ga4` },
    { key: "bing", label: "Bing", href: `/sites/${siteId}/bing` },
    { key: "crawlers", label: "Crawlers", href: `/sites/${siteId}/crawlers` },
    { key: "ai", label: "AI / LLM", href: `/sites/${siteId}/ai` },
    { key: "insights", label: "Insights (60)", href: `/sites/${siteId}/insights` },
    { key: "groups", label: "Tracked Silos", href: `/sites/${siteId}/groups` },
    { key: "keywords", label: "Keywords & Positions", href: `/sites/${siteId}/keywords` },
    { key: "indexing", label: "Indexing", href: `/sites/${siteId}/indexing` },
    {
      key: "alerts",
      label: "Alerts",
      href: `/sites/${siteId}/alerts`,
      badge: openAlertsCount,
    },
    { key: "settings", label: "Brand & Settings", href: `/sites/${siteId}/settings` },
  ];

  return (
    <div className="space-y-3 border-b border-slate-200 pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Link
            href="/"
            className="inline-flex items-center gap-1 font-medium hover:text-teal-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Portfolio
          </Link>
          <span>/</span>
          <span className="font-semibold text-slate-900">{clientName}</span>
          <span className="text-slate-400">({hostname})</span>
          <AutoSyncWatcher siteId={siteId} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DateRangePicker />
          <code className="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
            {gscProperty}
          </code>
        </div>
      </div>

      <nav className="flex items-center gap-1 overflow-x-auto -mb-px">
        {tabs.map((t) => {
          const active = t.key === activeTab;
          return (
            <Link
              key={t.key}
              href={t.href}
              className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap transition-colors ${
                active
                  ? "border-teal-600 text-teal-800 font-semibold"
                  : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
              }`}
            >
              {t.label}
              {typeof t.badge === "number" && t.badge > 0 && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700">
                  {t.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
