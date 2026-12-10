import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteOverview } from "@/lib/semantic/queries";
import {
  INSIGHT_META,
  INSIGHT_SLUGS,
  isValidInsightSlug,
  type InsightSlug,
} from "@/lib/semantic/insight-slugs";
import {
  getCatalogInsight,
  getHowInsightWorks,
} from "@/lib/semantic/insight-catalog";
import {
  getAiCrawlerInsightDetail,
  type AiCrawlerInsightSlug,
} from "@/lib/semantic/ai-crawler-insights";
import { AiCrawlerInsightView } from "@/components/insights/AiCrawlerInsightView";
import {
  getCatalogInsightDetail,
  getEcommerceInsightDetail,
  getGa4EventsImpactDetail,
  getPaidCannibalizationDetail,
} from "@/lib/semantic/paid-ecommerce-insights";
import {
  EcommerceInsightView,
  Ga4EventsImpactView,
  GenericCatalogInsightView,
  PaidCannibalizationView,
} from "@/components/insights/PaidEcomViews";
import type { CardDataset } from "@/components/CardExportButtons";
import {
  getCannibalizationDetail,
  getContentDecayDetail,
  getCoreWebVitalsDetail,
  getFlatTrafficDetail,
  getGoogleUpdatesDetail,
  getHeatmapDetail,
  getLowCtrDetail,
  getNotFoundPagesDetail,
  getPerformanceAuditDetail,
  getSeoTestsDetail,
  getStrikingDistanceDetail,
  getTrendingPagesDetail,
  type InsightDetailParams,
} from "@/lib/semantic/insights-detail";
import { SiteSubNav } from "@/components/SiteSubNav";
import { CardExportButtons } from "@/components/CardExportButtons";
import {
  InsightControlsBar,
  type ControlItem,
} from "@/components/insights/InsightControlsBar";
import {
  CannibalizationView,
  ContentDecayView,
  CoreWebVitalsView,
  GoogleUpdatesView,
  LowCtrView,
  StrikingDistanceView,
} from "@/components/insights/InsightDetailPartA";
import {
  FlatTrafficView,
  HeatmapView,
  NotFoundPagesView,
  PerformanceAuditView,
  SeoTestsView,
  TrendingPagesView,
} from "@/components/insights/InsightDetailPartB";
import { SeasonalFestiveView } from "@/components/insights/SeasonalFestiveView";
import { getSeasonalFestiveIntelligence } from "@/lib/semantic/seasonal-festive";

function parseSearchParams(
  sp: Record<string, string | string[] | undefined>
): InsightDetailParams {
  const str = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const num = (k: string) => {
    const v = str(k);
    if (!v) return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  return {
    days: num("days"),
    minPos: num("minPos"),
    maxPos: num("maxPos"),
    minImpressions: num("minImpressions"),
    climbSteps: num("climbSteps"),
    excludeBranded: str("excludeBranded") === "true",
    bucket: str("bucket"),
    gapPct: num("gapPct"),
    curveMode: str("curveMode") === "benchmark" ? "benchmark" : "site",
    pageType: str("pageType"),
    minDecayPct: num("minDecayPct"),
    direction: str("direction") === "gained" ? "gained" : "lost",
    windowDays: num("windowDays"),
    device: str("device") === "DESKTOP" ? "DESKTOP" : "PHONE",
    minGrowthPct: num("minGrowthPct"),
    maxVariancePct: num("maxVariancePct"),
    minPriorClicks: num("minPriorClicks"),
    metric: str("metric") as InsightDetailParams["metric"],
    months: num("months"),
    sourceFilter: str("sourceFilter") as InsightDetailParams["sourceFilter"],
  };
}

export default async function SiteInsightDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { siteId, slug } = await params;
  const catalogDef = getCatalogInsight(slug);
  if (!catalogDef && !isValidInsightSlug(slug)) {
    notFound();
  }

  const sp = await searchParams;
  const opts = parseSearchParams(sp);
  const user = await getCurrentUser();
  const meta = isValidInsightSlug(slug)
    ? INSIGHT_META[slug]
    : {
        slug,
        title: catalogDef!.title,
        shortTitle: catalogDef!.shortTitle,
        subtitle: catalogDef!.subtitle,
        description: catalogDef!.description,
        exportDataset: (catalogDef!.exportDataset as CardDataset) || "queries",
      };

  let overview;
  try {
    overview = await getSiteOverview(user, siteId, { days: 28 });
  } catch {
    notFound();
  }

  let controls: ControlItem[] = [];
  let content: React.ReactNode = null;
  let exportDays = opts.days ?? 28;

  switch (slug as InsightSlug) {
    case "striking-distance": {
      const data = await getStrikingDistanceDetail(user, siteId, opts);
      exportDays = data.days;
      controls = [
        {
          type: "select",
          param: "days",
          label: "Window",
          value: String(data.days),
          options: [
            { label: "Last 28 days", value: "28" },
            { label: "Last 60 days", value: "60" },
            { label: "Last 90 days", value: "90" },
          ],
        },
        {
          type: "select",
          param: "maxPos",
          label: "Position",
          value: String(data.maxPos),
          options: [
            { label: "Pos 4 – 10", value: "10" },
            { label: "Pos 4 – 15", value: "15" },
            { label: "Pos 4 – 20", value: "20" },
          ],
        },
        {
          type: "select",
          param: "minImpressions",
          label: "Min impr.",
          value: String(data.minImpressions),
          options: [
            { label: "≥ 50", value: "50" },
            { label: "≥ 100", value: "100" },
            { label: "≥ 250", value: "250" },
            { label: "≥ 500", value: "500" },
          ],
        },
        {
          type: "select",
          param: "climbSteps",
          label: "If climbing",
          value: String(data.climbSteps),
          options: [
            { label: "+1 place", value: "1" },
            { label: "+2 places", value: "2" },
            { label: "+3 places", value: "3" },
            { label: "+5 places", value: "5" },
          ],
        },
        {
          type: "select",
          param: "bucket",
          label: "Bucket",
          value: data.selectedBucket,
          options: [
            { label: "All buckets", value: "ALL" },
            ...data.buckets.map((b) => ({ label: b, value: b })),
          ],
        },
        {
          type: "toggle",
          param: "excludeBranded",
          label: "Exclude branded",
          checked: data.excludeBranded,
        },
      ];
      content = <StrikingDistanceView data={data} />;
      break;
    }

    case "low-ctr": {
      const data = await getLowCtrDetail(user, siteId, opts);
      exportDays = data.days;
      controls = [
        {
          type: "select",
          param: "days",
          label: "Window",
          value: String(data.days),
          options: [
            { label: "Last 28 days", value: "28" },
            { label: "Last 60 days", value: "60" },
            { label: "Last 90 days", value: "90" },
          ],
        },
        {
          type: "select",
          param: "maxPos",
          label: "Top positions",
          value: String(data.maxPos),
          options: [
            { label: "Top 5", value: "5" },
            { label: "Top 10", value: "10" },
            { label: "Top 15", value: "15" },
          ],
        },
        {
          type: "select",
          param: "minImpressions",
          label: "Min impr.",
          value: String(data.minImpressions),
          options: [
            { label: "≥ 100", value: "100" },
            { label: "≥ 250", value: "250" },
            { label: "≥ 500", value: "500" },
            { label: "≥ 1,000", value: "1000" },
          ],
        },
        {
          type: "select",
          param: "gapPct",
          label: "Below usual by",
          value: String(data.gapPct),
          options: [
            { label: "≥ 15%", value: "15" },
            { label: "≥ 20%", value: "20" },
            { label: "≥ 30%", value: "30" },
          ],
        },
        {
          type: "select",
          param: "curveMode",
          label: "Baseline",
          value: data.curveMode,
          options: [
            { label: "Site empirical curve", value: "site" },
            { label: "Search benchmark", value: "benchmark" },
          ],
        },
        {
          type: "toggle",
          param: "excludeBranded",
          label: "Exclude branded",
          checked: data.excludeBranded,
        },
      ];
      content = <LowCtrView data={data} />;
      break;
    }

    case "cannibalization": {
      const data = await getCannibalizationDetail(user, siteId, opts);
      exportDays = data.days;
      controls = [
        {
          type: "select",
          param: "days",
          label: "Window",
          value: String(data.days),
          options: [
            { label: "Last 28 days", value: "28" },
            { label: "Last 60 days", value: "60" },
            { label: "Last 90 days", value: "90" },
          ],
        },
        {
          type: "select",
          param: "minImpressions",
          label: "Min impr.",
          value: String(data.minImpressions),
          options: [
            { label: "≥ 100", value: "100" },
            { label: "≥ 200", value: "200" },
            { label: "≥ 500", value: "500" },
          ],
        },
        {
          type: "toggle",
          param: "excludeBranded",
          label: "Exclude branded",
          checked: data.excludeBranded,
        },
      ];
      content = <CannibalizationView data={data} />;
      break;
    }

    case "content-decay": {
      const data = await getContentDecayDetail(user, siteId, opts);
      controls = [
        {
          type: "select",
          param: "direction",
          label: "Show pages that",
          value: data.direction,
          options: [
            { label: "Lost clicks vs peak", value: "lost" },
            { label: "Gained clicks vs prior", value: "gained" },
          ],
        },
        {
          type: "select",
          param: "minDecayPct",
          label: "Min change",
          value: String(data.minDecayPct),
          options: [
            { label: "≥ 10%", value: "10" },
            { label: "≥ 12%", value: "12" },
            { label: "≥ 20%", value: "20" },
            { label: "≥ 30%", value: "30" },
          ],
        },
        {
          type: "select",
          param: "pageType",
          label: "Page type",
          value: data.selectedPageType,
          options: [
            { label: "All page types", value: "ALL" },
            ...data.pageTypes.map((pt) => ({ label: pt, value: pt })),
          ],
        },
      ];
      content = <ContentDecayView data={data} />;
      break;
    }

    case "google-updates": {
      const data = await getGoogleUpdatesDetail(user, siteId, opts);
      controls = [
        {
          type: "select",
          param: "windowDays",
          label: "Comparison window",
          value: String(data.windowDays),
          options: [
            { label: "14d before vs 14d after", value: "14" },
            { label: "28d before vs 28d after", value: "28" },
          ],
        },
      ];
      content = <GoogleUpdatesView data={data} />;
      break;
    }

    case "core-web-vitals": {
      const data = await getCoreWebVitalsDetail(user, siteId, opts);
      controls = [
        {
          type: "select",
          param: "device",
          label: "Device",
          value: data.device,
          options: [
            { label: "Mobile (Phone)", value: "PHONE" },
            { label: "Desktop", value: "DESKTOP" },
          ],
        },
      ];
      content = <CoreWebVitalsView data={data} />;
      break;
    }

    case "trending-pages": {
      const data = await getTrendingPagesDetail(user, siteId, opts);
      exportDays = data.days;
      controls = [
        {
          type: "select",
          param: "days",
          label: "Period",
          value: String(data.days),
          options: [
            { label: "Last 7 days", value: "7" },
            { label: "Last 28 days", value: "28" },
          ],
        },
        {
          type: "select",
          param: "minGrowthPct",
          label: "Min growth",
          value: String(data.minGrowthPct),
          options: [
            { label: "≥ 10%", value: "10" },
            { label: "≥ 20%", value: "20" },
            { label: "≥ 50%", value: "50" },
          ],
        },
        {
          type: "select",
          param: "pageType",
          label: "Page type",
          value: data.selectedPageType,
          options: [
            { label: "All page types", value: "ALL" },
            ...data.pageTypes.map((pt) => ({ label: pt, value: pt })),
          ],
        },
      ];
      content = <TrendingPagesView data={data} />;
      break;
    }

    case "flat-traffic": {
      const data = await getFlatTrafficDetail(user, siteId, opts);
      exportDays = data.days;
      controls = [
        {
          type: "select",
          param: "days",
          label: "Period",
          value: String(data.days),
          options: [
            { label: "Last 28 days", value: "28" },
            { label: "Last 60 days", value: "60" },
          ],
        },
        {
          type: "select",
          param: "maxVariancePct",
          label: "Within band",
          value: String(data.maxVariancePct),
          options: [
            { label: "± 5%", value: "5" },
            { label: "± 10%", value: "10" },
            { label: "± 15%", value: "15" },
          ],
        },
        {
          type: "select",
          param: "minPriorClicks",
          label: "Min clicks",
          value: String(data.minPriorClicks),
          options: [
            { label: "≥ 10", value: "10" },
            { label: "≥ 20", value: "20" },
            { label: "≥ 50", value: "50" },
          ],
        },
        {
          type: "select",
          param: "pageType",
          label: "Page type",
          value: data.selectedPageType,
          options: [
            { label: "All page types", value: "ALL" },
            ...data.pageTypes.map((pt) => ({ label: pt, value: pt })),
          ],
        },
      ];
      content = <FlatTrafficView data={data} />;
      break;
    }

    case "heatmap": {
      const data = await getHeatmapDetail(user, siteId, opts);
      exportDays = data.days;
      controls = [
        {
          type: "select",
          param: "metric",
          label: "Metric",
          value: data.metric,
          options: [
            { label: "Clicks", value: "clicks" },
            { label: "Impressions", value: "impressions" },
            { label: "CTR (%)", value: "ctr" },
            { label: "Avg Position", value: "position" },
          ],
        },
        {
          type: "select",
          param: "days",
          label: "Range",
          value: String(data.days),
          options: [
            { label: "Last 60 days", value: "60" },
            { label: "Last 90 days", value: "90" },
            { label: "Last 365 days", value: "365" },
          ],
        },
      ];
      content = <HeatmapView data={data} />;
      break;
    }

    case "performance-audit": {
      const data = await getPerformanceAuditDetail(user, siteId, opts);
      controls = [
        {
          type: "select",
          param: "metric",
          label: "Metric",
          value: data.metric,
          options: [
            { label: "GSC Clicks", value: "clicks" },
            { label: "GSC Impressions", value: "impressions" },
            { label: "GA4 Sessions", value: "sessions" },
          ],
        },
        {
          type: "select",
          param: "months",
          label: "Months",
          value: String(data.maxMonths),
          options: [
            { label: "Last 3 months", value: "3" },
            { label: "Last 6 months", value: "6" },
            { label: "Last 12 months", value: "12" },
            { label: "Last 16 months", value: "16" },
          ],
        },
        {
          type: "select",
          param: "pageType",
          label: "Page type",
          value: data.selectedPageType,
          options: [
            { label: "All page types", value: "ALL" },
            ...data.pageTypes.map((pt) => ({ label: pt, value: pt })),
          ],
        },
      ];
      content = <PerformanceAuditView data={data} />;
      break;
    }

    case "not-found-pages": {
      const data = await getNotFoundPagesDetail(user, siteId, opts);
      exportDays = data.days;
      controls = [
        {
          type: "select",
          param: "days",
          label: "Window",
          value: String(data.days),
          options: [
            { label: "Last 28 days", value: "28" },
            { label: "Last 90 days", value: "90" },
          ],
        },
        {
          type: "select",
          param: "sourceFilter",
          label: "Source",
          value: data.sourceFilter,
          options: [
            { label: "All sources", value: "all" },
            { label: "AI-referred URLs only", value: "ai" },
            { label: "GSC URL Inspection fails", value: "gsc" },
          ],
        },
      ];
      content = <NotFoundPagesView data={data} hostname={overview.site.hostname} />;
      break;
    }

    case "seo-tests": {
      const data = await getSeoTestsDetail(user, siteId, opts);
      controls = [
        {
          type: "select",
          param: "windowDays",
          label: "Measurement window",
          value: String(data.windowDays),
          options: [
            { label: "14d either side", value: "14" },
            { label: "28d either side", value: "28" },
            { label: "56d either side", value: "56" },
          ],
        },
      ];
      content = <SeoTestsView data={data} siteId={siteId} />;
      break;
    }

    case "seasonal-festive": {
      const data = await getSeasonalFestiveIntelligence(user, siteId);
      content = <SeasonalFestiveView data={data} />;
      break;
    }

    default: {
      if (catalogDef) {
        exportDays = opts.days ?? 28;
        controls = [
          {
            type: "select",
            param: "days",
            label: "Window",
            value: String(exportDays),
            options: [
              { label: "Last 7 days", value: "7" },
              { label: "Last 28 days", value: "28" },
              { label: "Last 60 days", value: "60" },
              { label: "Last 90 days", value: "90" },
            ],
          },
        ];
        if (catalogDef.engine === "ai-crawler") {
          const data = await getAiCrawlerInsightDetail(
            user,
            siteId,
            catalogDef.slug as AiCrawlerInsightSlug,
            exportDays
          );
          content = <AiCrawlerInsightView data={data} />;
        } else if (catalogDef.engine === "paid-cannibalization") {
          const data = await getPaidCannibalizationDetail(user, siteId, exportDays);
          content = <PaidCannibalizationView data={data} />;
        } else if (catalogDef.engine === "ga4-events") {
          const data = await getGa4EventsImpactDetail(user, siteId, exportDays);
          content = <Ga4EventsImpactView data={data} />;
        } else if (
          catalogDef.engine === "ecom-products" ||
          catalogDef.engine === "ecom-collections" ||
          catalogDef.engine === "ecom-faceted"
        ) {
          const data = await getEcommerceInsightDetail(
            user,
            siteId,
            catalogDef.engine,
            exportDays
          );
          content = <EcommerceInsightView data={data} />;
        } else {
          const data = await getCatalogInsightDetail(
            user,
            siteId,
            catalogDef,
            exportDays
          );
          content = <GenericCatalogInsightView data={data} />;
        }
      }
      break;
    }
  }

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={overview.site.clientName}
        hostname={overview.site.hostname}
        gscProperty={overview.site.gscProperty}
        openAlertsCount={overview.openAlerts.length}
        activeTab="insights"
      />

      {/* Breadcrumb + Quick Switcher */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Link
              href={`/sites/${siteId}/insights`}
              className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> All 12 Insights
            </Link>
            <span>/</span>
            <span className="font-semibold text-slate-800">{meta.title}</span>
          </div>

          <CardExportButtons
            siteId={siteId}
            dataset={meta.exportDataset}
            days={exportDays}
          />
        </div>

        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold text-slate-900">
              {catalogDef?.title ?? meta.title} — {overview.site.clientName}
            </h1>
            {catalogDef && (
              <div className="relative group/how inline-flex">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 hover:bg-teal-50 hover:text-teal-800 text-[11px] font-medium cursor-help">
                  <Info className="h-3 w-3" /> How it works
                </span>
                <div className="pointer-events-none opacity-0 group-hover/how:opacity-100 transition-opacity absolute left-0 top-full mt-1.5 z-40 w-80 rounded-xl bg-slate-900 text-white p-3.5 shadow-xl text-xs leading-relaxed">
                  <div className="font-semibold text-teal-300 mb-1">How this insight works</div>
                  {getHowInsightWorks(catalogDef)}
                </div>
              </div>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">{catalogDef?.description ?? meta.description}</p>
        </div>

        {/* Compact 12-Report Switcher */}
        <div className="flex flex-wrap gap-1.5">
          {INSIGHT_SLUGS.map((s) => {
            const m = INSIGHT_META[s];
            const active = s === slug;
            return (
              <Link
                key={s}
                href={`/sites/${siteId}/insights/${s}`}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                  active
                    ? "bg-teal-600 text-white border-teal-600"
                    : "bg-white text-slate-600 border-slate-200 hover:border-teal-400 hover:text-teal-700"
                }`}
              >
                {m.shortTitle}
              </Link>
            );
          })}
        </div>
      </div>

      {controls.length > 0 && <InsightControlsBar controls={controls} />}

      {content}
    </div>
  );
}
