import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/rbac";
import {
  getKeywordIntelligence,
  getPageIntelligence,
  getSiteHeader,
  getSiteOverview,
} from "@/lib/semantic/queries";
import { getSiteDimensions } from "@/lib/semantic/analytics";
import { SiteSubNav } from "@/components/SiteSubNav";
import { TrendChart } from "@/components/TrendChart";
import { CardExportButtons } from "@/components/CardExportButtons";
import { DataExplorerTable } from "@/components/DataExplorerTable";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";

const GSC_CARDS = [
  { slug: "performance", title: "GSC Clicks, Impressions, CTR & Average Position" },
  { slug: "branded-split", title: "GSC Branded vs Non-Branded Queries" },
  { slug: "hidden-gap", title: "GSC Hidden / Anonymised Query Gap" },
  { slug: "keywords", title: "GSC Keywords Explorer" },
  { slug: "urls", title: "GSC URLs / Pages Explorer" },
  { slug: "devices", title: "GSC Device Performance" },
  { slug: "countries", title: "GSC Country Performance" },
] as const;

export default async function SiteGscCardDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; card: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const { siteId, card } = await params;
  const cardMeta = GSC_CARDS.find((c) => c.slug === card);
  if (!cardMeta) notFound();

  const sp = await searchParams;
  const days = Math.min(480, Math.max(1, Number(sp.days ?? "28") || 28));
  const user = await getCurrentUser();

  let header;
  try {
    header = await getSiteHeader(user, siteId);
  } catch {
    notFound();
  }

  // Only load the exact GSC dataset needed for this card (fast!)
  const needOverview = card === "performance" || card === "hidden-gap";
  const needKeywords = card === "keywords" || card === "branded-split";
  const needPages = card === "urls";
  const needDims = card === "devices" || card === "countries";

  const [overview, keywords, pages, dimensions] = await Promise.all([
    needOverview ? getSiteOverview(user, siteId, { days }) : Promise.resolve(null),
    needKeywords ? getKeywordIntelligence(user, siteId, { days, limit: 1000 }) : Promise.resolve(null),
    needPages ? getPageIntelligence(user, siteId, { days, limit: 1000 }) : Promise.resolve(null),
    needDims ? getSiteDimensions(user, siteId, { days }) : Promise.resolve(null),
  ]);

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={header.clientName}
        hostname={header.hostname}
        gscProperty={header.gscProperty}
        openAlertsCount={header.openAlertsCount}
        activeTab="gsc"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Link
            href={`/sites/${siteId}/gsc?days=${days}`}
            className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> GSC Explorer
          </Link>
          <span>/</span>
          <span className="font-semibold text-slate-900">{cardMeta.title}</span>
        </div>
        <CardExportButtons
          siteId={siteId}
          dataset={card === "urls" ? "pages" : "queries"}
          days={days}
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {GSC_CARDS.map((c) => (
          <Link
            key={c.slug}
            href={`/sites/${siteId}/gsc/${c.slug}?days=${days}`}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
              c.slug === card
                ? "bg-teal-600 text-white border-teal-600"
                : "bg-white text-slate-600 border-slate-200 hover:border-teal-400"
            }`}
          >
            {c.title.replace("GSC ", "")}
          </Link>
        ))}
      </div>

      <div>
        <h1 className="text-xl font-semibold text-slate-900">{cardMeta.title}</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Source: <strong>Google Search Console (GSC)</strong> only · Use <strong>+ Columns</strong> to add secondary dimensions, filter, and sort.
        </p>
      </div>

      {overview && (card === "performance" || card === "hidden-gap") && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Clicks</div>
              <div className="text-2xl font-semibold tabular-nums mt-1">{formatNumber(overview.current.clicks)}</div>
              <div className="text-xs font-semibold text-emerald-700">{formatDeltaPercent(overview.deltas.clicksPct)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Impressions</div>
              <div className="text-2xl font-semibold tabular-nums mt-1">{formatNumber(overview.current.impressions)}</div>
              <div className="text-xs font-semibold text-emerald-700">{formatDeltaPercent(overview.deltas.impressionsPct)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Average CTR</div>
              <div className="text-2xl font-semibold tabular-nums mt-1">{formatPercent(overview.current.ctr, 2)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Average Position</div>
              <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">{formatPosition(overview.current.weightedPosition)}</div>
            </div>
          </div>
          {card === "hidden-gap" && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-950">
              <strong>Hidden / Anonymised Query Gap:</strong> {formatNumber(overview.hiddenTermGap.hiddenClicks)} clicks (
              {formatPercent(overview.hiddenTermGap.hiddenClicksShare, 1)} of site total) are omitted from individual GSC query rows by Google for privacy.
            </div>
          )}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Daily GSC Clicks Trend</h2>
            <TrendChart data={overview.dailySeries} />
          </div>
        </div>
      )}

      {keywords && (
        <DataExplorerTable
          title="GSC Keywords"
          defaultSortKey="clicks"
          searchPlaceholder="Filter keywords or bucket..."
          exportFilename={`oplus-gsc-keywords-${days}d.csv`}
          filterPills={[
            { id: "branded", label: "Branded", field: "segment", op: "eq", value: "Branded" },
            { id: "nonbranded", label: "Non-Branded", field: "segment", op: "eq", value: "Non-Branded" },
            { id: "rising", label: "Rising", field: "clicksDeltaPct", op: "gt", value: 0 },
            { id: "top10", label: "Top 10", field: "weightedPosition", op: "lt", value: 10.5 },
          ]}
          columns={[
            { key: "query", label: "Keyword", align: "left" },
            { key: "clicks", label: "Clicks", align: "right", format: "number" },
            { key: "impressions", label: "Impressions", align: "right", format: "number" },
            { key: "ctr", label: "CTR", align: "right", format: "percent" },
            { key: "weightedPosition", label: "Avg Position", align: "right", format: "position" },
            { key: "clicksDeltaPct", label: "Change %", align: "right", format: "delta", secondary: true },
            { key: "previousClicks", label: "Prior Clicks", align: "right", format: "number", secondary: true },
            { key: "segment", label: "Branded Split", align: "left", secondary: true },
            { key: "bucketName", label: "Keyword Bucket", align: "left", secondary: true },
          ]}
          rows={keywords.rows.map((q) => ({
            query: q.query,
            clicks: q.clicks,
            impressions: q.impressions,
            ctr: q.ctr,
            weightedPosition: q.weightedPosition,
            clicksDeltaPct: q.clicksDeltaPct,
            previousClicks: q.previousClicks,
            segment: q.isBranded ? "Branded" : "Non-Branded",
            bucketName: q.bucketName ?? "Unclassified",
          }))}
        />
      )}

      {pages && (
        <DataExplorerTable
          title="GSC URLs / Pages"
          defaultSortKey="clicks"
          searchPlaceholder="Filter URL or page type..."
          exportFilename={`oplus-gsc-urls-${days}d.csv`}
          filterPills={[
            { id: "rising", label: "Rising", field: "clicksDeltaPct", op: "gt", value: 0 },
            { id: "declining", label: "Declining", field: "clicksDeltaPct", op: "lt", value: 0 },
          ]}
          columns={[
            { key: "pageUrl", label: "URL", align: "left", format: "mono" },
            { key: "clicks", label: "Clicks", align: "right", format: "number" },
            { key: "impressions", label: "Impressions", align: "right", format: "number" },
            { key: "ctr", label: "CTR", align: "right", format: "percent" },
            { key: "weightedPosition", label: "Avg Position", align: "right", format: "position" },
            { key: "clicksDeltaPct", label: "Change %", align: "right", format: "delta", secondary: true },
            { key: "previousClicks", label: "Prior Clicks", align: "right", format: "number", secondary: true },
            { key: "pageType", label: "Page Type", align: "left", secondary: true },
          ]}
          rows={pages.topPages.map((p) => ({
            pageUrl: p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
            clicks: p.clicks,
            impressions: p.impressions,
            ctr: p.ctr,
            weightedPosition: p.weightedPosition,
            clicksDeltaPct: p.clicksDeltaPct,
            previousClicks: p.previousClicks,
            pageType: p.pageType,
          }))}
        />
      )}

      {dimensions && (
        <DataExplorerTable
          title={card === "devices" ? "GSC Devices" : "GSC Countries"}
          defaultSortKey="clicks"
          searchPlaceholder={card === "devices" ? "Filter device..." : "Filter country..."}
          exportFilename={`oplus-gsc-${card}-${days}d.csv`}
          columns={[
            { key: "value", label: card === "devices" ? "Device" : "Country", align: "left" },
            { key: "clicks", label: "Clicks", align: "right", format: "number" },
            { key: "share", label: "Share", align: "right", format: "percent" },
            { key: "impressions", label: "Impressions", align: "right", format: "number" },
            { key: "ctr", label: "CTR", align: "right", format: "percent", secondary: true },
            { key: "weightedPosition", label: "Avg Position", align: "right", format: "position", secondary: true },
            { key: "clicksDeltaPct", label: "Change %", align: "right", format: "delta", secondary: true },
          ]}
          rows={(card === "devices" ? dimensions.devices : dimensions.countries).map((r) => ({
            value: r.value,
            clicks: r.clicks,
            share: r.share,
            impressions: r.impressions,
            ctr: r.ctr,
            weightedPosition: r.weightedPosition,
            clicksDeltaPct: r.clicksDeltaPct,
          }))}
        />
      )}
    </div>
  );
}
