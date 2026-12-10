"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { All12InsightsSummary } from "@/lib/semantic/insights";
import {
  DEFAULT_VISIBLE_SLUGS,
  INSIGHT_CATALOG,
  INSIGHT_CATEGORIES,
  getHowInsightWorks,
  type CatalogInsightDef,
  type InsightCategory,
} from "@/lib/semantic/insight-catalog";
import { formatDeltaPercent, formatNumber } from "@/lib/utils";
import {
  ArrowRight,
  Bot,
  CalendarDays,
  Check,
  Equal,
  FileSpreadsheet,
  FlaskConical,
  Gauge,
  GitMerge,
  Info,
  LayoutGrid,
  Link2Off,
  Percent,
  RotateCcw,
  Search,
  ShoppingBag,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";

const ICON_BY_SLUG: Record<string, React.ComponentType<{ className?: string }>> = {
  "striking-distance": Target,
  "low-ctr": Percent,
  cannibalization: GitMerge,
  "content-decay": TrendingDown,
  "google-updates": Sparkles,
  "core-web-vitals": Gauge,
  "trending-pages": TrendingUp,
  "flat-traffic": Equal,
  heatmap: CalendarDays,
  "performance-audit": FileSpreadsheet,
  "not-found-pages": Link2Off,
  "seo-tests": FlaskConical,
  "ecom-products-pricing": ShoppingBag,
  "ecom-collections": ShoppingBag,
  "ecom-faceted-bloat": ShoppingBag,
  "ai-crawler-visibility": Bot,
  "ai-training-vs-search-bots": Bot,
  "ai-bot-blocked-pages": Bot,
  "ai-bot-uncrawled-pages": Bot,
  "ai-crawler-velocity": Bot,
  "verified-vs-spoofed-bots": Bot,
};

function getHeroForCard(
  def: CatalogInsightDef,
  data: All12InsightsSummary
): { hero: string; caption: string } {
  switch (def.slug) {
    case "striking-distance":
      return {
        hero: `≈ +${formatNumber(data.strikingDistance.estimatedMonthlyClicks)}`,
        caption: `est. clicks/mo across ${data.strikingDistance.count} queries`,
      };
    case "low-ctr":
      return {
        hero: `≈ +${formatNumber(data.lowCtr.estimatedWinBackClicks)}`,
        caption: `est. clicks/mo to win back (${data.lowCtr.count} queries)`,
      };
    case "cannibalization":
      return {
        hero: String(data.cannibalization.splitKeywordsCount),
        caption: "keywords / clusters split",
      };
    case "content-decay":
      return {
        hero: String(data.contentDecay.count),
        caption: `pages losing clicks (-${formatNumber(data.contentDecay.totalLostClicks)}/28d)`,
      };
    case "google-updates":
      return {
        hero: String(data.googleUpdateImpact.updatesCount),
        caption: `updates · ${data.googleUpdateImpact.hurtCount} hurt, ${data.googleUpdateImpact.helpedCount} helped`,
      };
    case "core-web-vitals":
      return {
        hero:
          data.coreWebVitals.lcpMs > 0
            ? `${data.coreWebVitals.mobilePassSharePct}%`
            : "—",
        caption:
          data.coreWebVitals.lcpMs > 0
            ? `of clicks pass on mobile (LCP ${(data.coreWebVitals.lcpMs / 1000).toFixed(2)}s)`
            : data.coreWebVitals.dataSource,
      };
    case "trending-pages":
      return {
        hero: String(data.trendingPages.count),
        caption: "pages trending up >10%",
      };
    case "flat-traffic":
      return {
        hero: String(data.flatTraffic.count),
        caption: "pages holding steady",
      };
    case "heatmap":
      return {
        hero: data.heatmap.bestWeekday,
        caption: `best day for clicks (${formatDeltaPercent(data.heatmap.bestWeekdayBoostPct)} vs avg)`,
      };
    case "performance-audit":
      return {
        hero: String(data.pagesByMonth.totalPages),
        caption: `pages tracked across ${data.pagesByMonth.monthsTracked} ${
          data.pagesByMonth.monthsTracked === 1 ? "month" : "months"
        }`,
      };
    case "not-found-pages":
      return {
        hero: String(data.brokenAndAiUrls.notFoundCount),
        caption: `404/failed URLs · ${formatNumber(data.brokenAndAiUrls.aiReferredCount)} AI sessions`,
      };
    case "seo-tests":
      return {
        hero: String(data.seoTests.runningCount),
        caption: "annotated experiments tracked",
      };
    default:
      return {
        hero: def.category.split(" ")[0],
        caption: "Live report · click to inspect",
      };
  }
}

export function Insights12Grid({ data }: { data: All12InsightsSummary }) {
  const storageKey = `oplus_visible_insights_${data.siteId}`;
  const [visibleSlugs, setVisibleSlugs] = useState<string[]>(DEFAULT_VISIBLE_SLUGS);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<InsightCategory | "ALL">("ALL");
  const [search, setSearch] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setVisibleSlugs(parsed);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [storageKey]);

  function saveSlugs(next: string[]) {
    setVisibleSlugs(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore
    }
  }

  function toggleSlug(slug: string) {
    if (visibleSlugs.includes(slug)) {
      if (visibleSlugs.length <= 1) return; // keep at least 1 card
      saveSlugs(visibleSlugs.filter((s) => s !== slug));
    } else {
      saveSlugs([...visibleSlugs, slug]);
    }
  }

  function applyPreset(preset: "default" | "ecommerce" | "paid_ga4" | "ai_crawlers") {
    if (preset === "default") {
      saveSlugs(DEFAULT_VISIBLE_SLUGS);
    } else if (preset === "ecommerce") {
      saveSlugs(
        Array.from(
          new Set([
            ...DEFAULT_VISIBLE_SLUGS,
            "ecom-products-pricing",
            "ecom-collections",
            "ecom-faceted-bloat",
            "seasonal-festive",
          ])
        )
      );
    } else if (preset === "ai_crawlers") {
      saveSlugs(
        Array.from(
          new Set([
            ...DEFAULT_VISIBLE_SLUGS,
            "ai-crawler-visibility",
            "ai-training-vs-search-bots",
            "ai-bot-blocked-pages",
            "ai-bot-uncrawled-pages",
          ])
        )
      );
    } else {
      saveSlugs(
        Array.from(
          new Set([
            ...DEFAULT_VISIBLE_SLUGS,
            "paid-cannibalization",
            "ga4-events-impact",
            "ai-assistant-conversions",
          ])
        )
      );
    }
  }

  const visibleCards = INSIGHT_CATALOG.filter((c) => visibleSlugs.includes(c.slug));

  const drawerCards = INSIGHT_CATALOG.filter((c) => {
    if (activeCategory !== "ALL" && c.category !== activeCategory) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        c.title.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <span>
          Showing <strong className="text-slate-800">{visibleCards.length}</strong> focused
          insight cards out of <strong className="text-slate-800">{INSIGHT_CATALOG.length}</strong>{" "}
          available · Window: {data.dateRange}
        </span>

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-300 bg-teal-50 text-teal-800 font-semibold hover:bg-teal-100 transition-colors cursor-pointer"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          More insight cards ({INSIGHT_CATALOG.length})
        </button>
      </div>

      {/* Visible Insight Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {visibleCards.map((c) => {
          const Icon = ICON_BY_SLUG[c.slug] ?? Sparkles;
          const { hero, caption } = getHeroForCard(c, data);
          return (
            <Link
              key={c.slug}
              href={`/sites/${data.siteId}/insights/${c.slug}`}
              className="group flex flex-col justify-between text-left bg-white border border-slate-200 rounded-xl p-5 shadow-2xs hover:border-teal-500 hover:shadow-sm transition-all"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 group-hover:text-teal-800 transition-colors">
                    <span className="p-1.5 rounded-lg bg-slate-100 text-slate-700 group-hover:bg-teal-50 group-hover:text-teal-700 transition-colors">
                      <Icon className="h-4 w-4" />
                    </span>
                    {c.title}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Hover Info Card: explains in plain English how this insight works */}
                    <div
                      className="relative group/info"
                      onClick={(e) => e.preventDefault()}
                    >
                      <span
                        className="inline-flex items-center justify-center h-5 w-5 rounded-full text-slate-400 hover:text-teal-700 hover:bg-teal-50 transition-colors"
                        aria-label={`How ${c.title} works`}
                      >
                        <Info className="h-3.5 w-3.5" />
                      </span>
                      <div className="pointer-events-none opacity-0 group-hover/info:opacity-100 transition-opacity absolute right-0 top-full mt-1.5 z-30 w-64 rounded-xl bg-slate-900 text-white p-3 shadow-xl text-[11px] leading-relaxed font-normal">
                        <div className="font-semibold text-teal-300 mb-1">
                          How this insight works
                        </div>
                        {getHowInsightWorks(c)}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-300 group-hover:text-teal-600 group-hover:translate-x-0.5 transition-all" />
                  </div>
                </div>
                <p className="text-xs text-slate-500 mt-1.5">{c.subtitle}</p>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100">
                <div className={`text-2xl font-semibold tabular-nums ${c.tone}`}>
                  {hero}
                </div>
                <div className="flex items-center justify-between gap-2 mt-0.5">
                  <span className="text-xs text-slate-500">{caption}</span>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 shrink-0">
                    {c.category}
                  </span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* More Insight Cards Drawer / Modal (54 Insights Library) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex justify-end">
          <div className="w-full max-w-2xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Insight Card Library ({INSIGHT_CATALOG.length} Cards)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Check the cards you want visible for this project. Default keeps the 12 most critical cards active.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Search + Presets + Categories */}
            <div className="px-6 py-3.5 border-b border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search 54 insights (e.g. e-commerce, paid, color, GA4, AI)..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs focus:border-teal-500 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => applyPreset("ecommerce")}
                  className="px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
                >
                  + E-Commerce Pack
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("ai_crawlers")}
                  className="px-2.5 py-1.5 rounded-lg border border-purple-200 bg-purple-50 text-[11px] font-semibold text-purple-800 hover:bg-purple-100 cursor-pointer"
                >
                  + AI Crawlers Pack
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("paid_ga4")}
                  className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                >
                  + Paid & GA4 Pack
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset("default")}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" /> Reset 12
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveCategory("ALL")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                    activeCategory === "ALL"
                      ? "bg-slate-900 text-white"
                      : "bg-white border border-slate-200 text-slate-600"
                  }`}
                >
                  All ({INSIGHT_CATALOG.length})
                </button>
                {INSIGHT_CATEGORIES.map((cat) => {
                  const cnt = INSIGHT_CATALOG.filter((c) => c.category === cat).length;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setActiveCategory(cat)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        activeCategory === cat
                          ? "bg-teal-600 text-white"
                          : "bg-white border border-slate-200 text-slate-600"
                      }`}
                    >
                      {cat} ({cnt})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Checkable Cards List */}
            <div className="flex-1 overflow-y-auto p-6 space-y-2">
              {drawerCards.map((c) => {
                const checked = visibleSlugs.includes(c.slug);
                return (
                  <label
                    key={c.slug}
                    className={`flex items-start justify-between gap-3 p-3 rounded-xl border transition-colors cursor-pointer ${
                      checked
                        ? "border-teal-500 bg-teal-50/40"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 h-4 w-4 rounded flex items-center justify-center border shrink-0 ${
                          checked
                            ? "bg-teal-600 border-teal-600 text-white"
                            : "bg-white border-slate-300"
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSlug(c.slug)}
                        className="sr-only"
                      />
                      <div>
                        <div className="text-xs font-semibold text-slate-900">{c.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{c.subtitle}</div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium shrink-0">
                      {c.category}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
              <span className="text-slate-600">
                <strong className="text-slate-900">{visibleSlugs.length}</strong> cards selected
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="px-4 py-2 rounded-lg bg-teal-600 text-white font-semibold hover:bg-teal-700 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
