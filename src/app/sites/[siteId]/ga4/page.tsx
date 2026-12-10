import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteHeader } from "@/lib/semantic/queries";
import { getGa4Analytics } from "@/lib/semantic/analytics";
import { SiteSubNav } from "@/components/SiteSubNav";
import { Ga4SnapshotHome } from "@/components/ga4/Ga4SnapshotHome";

export default async function SiteGa4Page({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const parsed = Number(sp.days);
  const days = parsed >= 7 && parsed <= 480 ? parsed : 28;
  const user = await getCurrentUser();

  let header;
  let ga4;
  try {
    [header, ga4] = await Promise.all([
      getSiteHeader(user, siteId),
      getGa4Analytics(user, siteId, { days }),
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
        activeTab="ga4"
      />

      <Ga4SnapshotHome
        siteId={siteId}
        days={days}
        dateRange={ga4.dateRange}
        comparisonRange={ga4.comparisonRange}
        ga4Property={header.ga4Property}
        current={ga4.current}
        deltas={ga4.deltas}
        dailyMetrics={ga4.dailyMetrics}
        channels={ga4.channels}
        sourceMediums={ga4.sourceMediums}
        landingPages={ga4.landingPages}
        notFoundPages={ga4.notFoundPages}
        aiReferralSessions={ga4.aiReferralSessions}
      />
    </div>
  );
}
