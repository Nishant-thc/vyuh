import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteHeader } from "@/lib/semantic/queries";
import { getBingAnalytics } from "@/lib/semantic/analytics";
import { SiteSubNav } from "@/components/SiteSubNav";
import { BingNativeWorkspace } from "@/components/bing/BingNativeWorkspace";

export default async function SiteBingPage({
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
  let bing;
  try {
    [header, bing] = await Promise.all([
      getSiteHeader(user, siteId),
      getBingAnalytics(user, siteId, { days }),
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
        activeTab="bing"
      />

      <BingNativeWorkspace
        siteId={siteId}
        days={days}
        dateRange={bing.dateRange}
        comparisonRange={bing.comparisonRange}
        current={bing.current}
        deltas={bing.deltas}
        dailySeries={bing.dailySeries}
        issues={bing.issues}
      />
    </div>
  );
}
