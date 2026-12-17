import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteHeader } from "@/lib/semantic/queries";
import { listSiteTrackedGroups } from "@/lib/semantic/tracked-groups";
import { SiteSubNav } from "@/components/SiteSubNav";
import { TrackedGroupsManager } from "@/components/groups/TrackedGroupsManager";

export default async function SiteTrackedGroupsPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const { siteId } = await params;
  const sp = await searchParams;
  const days = [7, 28, 60, 90].includes(Number(sp.days)) ? Number(sp.days) : 28;
  const user = await getCurrentUser();

  let header;
  let silos;
  try {
    [header, silos] = await Promise.all([
      getSiteHeader(user, siteId),
      listSiteTrackedGroups(user, siteId, days),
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
        activeTab="groups"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Custom Tracked Silos — {header.clientName}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Create isolated Keyword Groups (e.g. product launch terms) and Page Groups (e.g. agency-published blogs) to highlight quick wins, surface early alerts, and prove campaign ROI.
          </p>
        </div>
        {silos.groups.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/sites/${siteId}/reports?groupId=${silos.groups[0].id}&preset=wow`}
              className="px-3.5 py-1.5 rounded-full bg-white border border-[#E7E3DA] text-[12px] font-medium text-[#141413] hover:bg-[#FAF9F5]"
            >
              Week-on-Week Report →
            </a>
            <a
              href={`/sites/${siteId}/reports?groupId=${silos.groups[0].id}&preset=mom`}
              className="px-3.5 py-1.5 rounded-full bg-[#141413] text-white text-[12px] font-medium hover:bg-[#2C2B28]"
            >
              Month-on-Month Report →
            </a>
          </div>
        )}
      </div>

      <TrackedGroupsManager
        siteId={siteId}
        groups={silos.groups}
        dateRange={silos.dateRange}
      />
    </div>
  );
}
