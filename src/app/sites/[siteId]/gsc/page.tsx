import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import {
  getKeywordIntelligence,
  getPageIntelligence,
  getSiteOverview,
} from "@/lib/semantic/queries";
import { getSiteDimensions } from "@/lib/semantic/analytics";
import { SiteSubNav } from "@/components/SiteSubNav";
import { GscNativeWorkspace } from "@/components/gsc/GscNativeWorkspace";

export default async function SiteGscPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{
    days?: string;
    start?: string;
    end?: string;
    compare?: "prev" | "dod" | "wow" | "mom" | "custom";
    cStart?: string;
    cEnd?: string;
  }>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const days = Math.min(480, Math.max(1, Number(sp.days ?? "28") || 28));
  const user = await getCurrentUser();

  let overview;
  let keywords;
  let pages;
  let dimensions;
  let rawSilos;

  try {
    [overview, keywords, pages, dimensions, rawSilos] = await Promise.all([
      getSiteOverview(user, siteId, {
        days,
        start: sp.start,
        end: sp.end,
        compare: sp.compare,
        compareStart: sp.cStart,
        compareEnd: sp.cEnd,
        includeProvisional: false,
      }),
      getKeywordIntelligence(user, siteId, { days, limit: 25000 }),
      getPageIntelligence(user, siteId, { days, limit: 25000 }),
      getSiteDimensions(user, siteId, { days }),
      prisma.trackedGroup.findMany({
        where: { siteId },
        orderBy: { createdAt: "desc" },
      }),
    ]);
  } catch {
    notFound();
  }

  const silos = rawSilos.map((s) => {
    let items: string[] = [];
    try {
      items = JSON.parse(s.itemsJson);
    } catch {
      items = [];
    }
    return {
      id: s.id,
      name: s.name,
      groupType: (s.groupType === "PAGE_GROUP" ? "PAGE_GROUP" : "KEYWORD_GROUP") as
        | "KEYWORD_GROUP"
        | "PAGE_GROUP",
      items,
      matchMode: (s.matchMode === "EXACT" ? "EXACT" : "CONTAINS") as "EXACT" | "CONTAINS",
    };
  });

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={overview.site.clientName}
        hostname={overview.site.hostname}
        gscProperty={overview.site.gscProperty}
        openAlertsCount={overview.openAlerts.length}
        activeTab="gsc"
      />

      <GscNativeWorkspace
        siteId={siteId}
        days={days}
        dateRange={overview.provenance.dateRange}
        comparisonRange={overview.provenance.comparisonRange}
        current={overview.current}
        previous={overview.previous}
        deltas={overview.deltas}
        brandedClicks={overview.brandedSplit.branded.clicks}
        nonBrandedClicks={overview.brandedSplit.nonBranded.clicks}
        hiddenClicks={overview.hiddenTermGap.hiddenClicks}
        hiddenClicksShare={overview.hiddenTermGap.hiddenClicksShare}
        dailySeries={overview.dailySeries}
        queries={keywords.rows}
        pages={pages.topPages}
        silos={silos}
        devices={dimensions.devices}
        countries={dimensions.countries}
      />
    </div>
  );
}
