import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteHeader } from "@/lib/semantic/queries";
import { getSiteAll12Insights } from "@/lib/semantic/insights";
import { detectAndPersistSiteOpportunities } from "@/lib/semantic/opportunity-engine";
import { getCrossSourceAiVisibility } from "@/lib/semantic/ai-visibility-v2";
import { getAgencyIntelligence } from "@/lib/semantic/agency-intelligence";
import { SiteSubNav } from "@/components/SiteSubNav";
import { VyuhInsightsHub } from "@/components/insights/VyuhInsightsHub";

export default async function SiteInsightsPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const days = Math.min(365, Math.max(7, Number(sp.days ?? "28") || 28));
  const user = await getCurrentUser();

  let header;
  let insights12;
  let opportunities;
  let aiVisibility;
  let agency;

  try {
    [header, insights12, opportunities, aiVisibility, agency] =
      await Promise.all([
        getSiteHeader(user, siteId),
        getSiteAll12Insights(user, siteId),
        detectAndPersistSiteOpportunities(user, siteId, days),
        getCrossSourceAiVisibility(user, siteId, days),
        getAgencyIntelligence(user, days),
      ]);
  } catch {
    notFound();
  }

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={header.clientName}
        hostname={header.hostname}
        gscProperty={header.gscProperty}
        openAlertsCount={header.openAlertsCount}
        activeTab="insights"
      />

      <div>
        <h1 className="text-xl font-semibold text-slate-900">
          Insights — {header.clientName}
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Filter positive or negative opportunities below. Click any card to view the visual trend, full data breakdown, and AI Root Cause Analysis.
        </p>
      </div>

      <VyuhInsightsHub
        siteId={siteId}
        clientName={header.clientName}
        hostname={header.hostname}
        insights12={insights12}
        opportunities={opportunities}
        aiVisibility={aiVisibility}
        agency={agency}
      />
    </div>
  );
}
