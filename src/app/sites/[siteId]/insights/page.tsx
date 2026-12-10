import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteHeader } from "@/lib/semantic/queries";
import { getSiteAll12Insights } from "@/lib/semantic/insights";
import { SiteSubNav } from "@/components/SiteSubNav";
import { Insights12Grid } from "@/components/Insights12Grid";

export default async function SiteInsightsPage({
  params,
}: {
  params: Promise<{ siteId: string }>;
}) {
  const { siteId } = await params;
  const user = await getCurrentUser();

  let header;
  let insights;
  try {
    [header, insights] = await Promise.all([
      getSiteHeader(user, siteId),
      getSiteAll12Insights(user, siteId),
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
          SEO Insights — {header.clientName}
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Click any insight card below to inspect actionable queries, pages, and
          technical evidence from the canonical O+ query layer.
        </p>
      </div>

      <Insights12Grid data={insights} />
    </div>
  );
}
