import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteHeader } from "@/lib/semantic/queries";
import { getSiteAll12Insights } from "@/lib/semantic/insights";
import { getMultiHorizonAnomalyRadar } from "@/lib/semantic/multi-horizon-radar";
import { SiteSubNav } from "@/components/SiteSubNav";
import { Insights12Grid } from "@/components/Insights12Grid";
import { MultiHorizonAnomalyRadar } from "@/components/insights/MultiHorizonAnomalyRadar";

export default async function SiteInsightsPage({
  params,
}: {
  params: Promise<{ siteId: string }>;
}) {
  const { siteId } = await params;
  const user = await getCurrentUser();

  let header;
  let insights;
  let radar;
  try {
    [header, insights, radar] = await Promise.all([
      getSiteHeader(user, siteId),
      getSiteAll12Insights(user, siteId),
      getMultiHorizonAnomalyRadar(user, siteId),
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
          SEO Insights &amp; Anomaly Radar — {header.clientName}
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Automatically scans 7-day, 28-day, and 90-day windows across GSC, GA4, Bing, and
          live Google Search signals to surface early warnings, positive momentum, and
          low-hanging opportunities.
        </p>
      </div>

      <MultiHorizonAnomalyRadar data={radar} />

      <Insights12Grid data={insights} />
    </div>
  );
}
