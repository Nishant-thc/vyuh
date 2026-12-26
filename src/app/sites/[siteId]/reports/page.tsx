import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import {
  V4CustomReports,
  type SavedCustomReportItem,
} from "@/components/v4/V4CustomReports";
import { describeScope, ReportList } from "@/components/report/ReportList";
import { parseCustomReportConfig } from "@/lib/semantic/custom-report-config";

export const dynamic = "force-dynamic";

export default async function ClientReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ groupId?: string; preset?: string }>;
}) {
  const [{ siteId }, sp, user] = await Promise.all([params, searchParams, getCurrentUser()]);

  let bundle;
  try {
    bundle = await getV4ClientBundle(user, siteId, 28);
  } catch {
    notFound();
  }

  const [reports, groups] = await Promise.all([
    prisma.clientReport.findMany({
      where: { siteId, deletedAt: null },
      include: { client: true, events: { select: { date: true, title: true }, orderBy: { date: "desc" } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.trackedGroup.findMany({
      where: { siteId, deletedAt: null },
      orderBy: { name: "asc" },
    }),
  ]);

  const savedReports: SavedCustomReportItem[] = reports.flatMap((r) => {
    const cfg = parseCustomReportConfig(r.modulesJson);
    if (!cfg) return [];
    return [
      {
        id: r.id,
        siteId: r.siteId,
        clientName: r.client.name,
        title: r.title,
        createdAt: r.createdAt.toISOString().slice(0, 10),
        cadence: cfg.cadence,
        columns: cfg.columns,
        metricKeys: cfg.metricKeys,
        groupId: cfg.groupId,
        groupName: cfg.groupName,
        narrative: r.narrative,
      },
    ];
  });

  const trackedGroupOptions = groups.map((g) => {
    let count = 0;
    try {
      count = (JSON.parse(g.itemsJson) as unknown[]).length;
    } catch {
      count = 0;
    }
    return {
      id: g.id,
      siteId: g.siteId,
      name: g.name,
      groupType: g.groupType,
      itemCount: count,
    };
  });

  return (
    <div className="space-y-4">
      <ClientTopBar {...bundle.topBar} showPeriod={false} />

      {reports.length > 0 && (
        <section aria-label="Saved reports" className="space-y-2">
          <h2 className="font-serif-display text-[24px] text-[#141413]">Saved reports</h2>
          <ReportList
            items={reports.map((r) => ({
              id: r.id,
              siteId: r.siteId,
              title: r.title,
              covers: describeScope(r.scopeJson, parseCustomReportConfig(r.modulesJson)?.groupName ?? null),
              workCount: r.events.length,
              lastWork: r.events[0] ?? null,
              createdAt: r.createdAt.toISOString().slice(0, 10),
            }))}
          />
        </section>
      )}

      <V4CustomReports
        sites={[
          {
            id: bundle.site.id,
            clientName: bundle.site.client.name,
            hostname: bundle.site.hostname,
          },
        ]}
        initialSiteId={siteId}
        savedReports={savedReports}
        trackedGroups={trackedGroupOptions}
        initialGroupId={sp.groupId}
        initialPreset={sp.preset === "wow" || sp.preset === "mom" ? sp.preset : undefined}
      />
    </div>
  );
}
