import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import {
  V4CustomReports,
  type SavedCustomReportItem,
} from "@/components/v4/V4CustomReports";
import { describeScope, ReportList } from "@/components/report/ReportList";
import { parseCustomReportConfig } from "@/lib/semantic/custom-report-config";

export const dynamic = "force-dynamic";

export default async function AgencyReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ siteId?: string }>;
}) {
  const [sp, user] = await Promise.all([searchParams, getCurrentUser()]);

  const [sites, reports] = await Promise.all([
    prisma.site.findMany({
      where: { clientId: { in: user.authorizedClientIds } },
      include: { client: true },
      orderBy: { hostname: "asc" },
    }),
    prisma.clientReport.findMany({
      where: { clientId: { in: user.authorizedClientIds }, deletedAt: null },
      include: {
        client: true,
        site: true,
        events: { select: { date: true, title: true }, orderBy: { date: "desc" } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const savedReports: SavedCustomReportItem[] = reports
    .map((r) => {
      const cfg = parseCustomReportConfig(r.modulesJson);
      if (!cfg) return null;
      return {
        id: r.id,
        siteId: r.siteId,
        clientName: r.client.name,
        title: r.title,
        createdAt: r.createdAt.toISOString().slice(0, 10),
        cadence: cfg.cadence,
        columns: cfg.columns,
        metricKeys: cfg.metricKeys,
        narrative: r.narrative,
      };
    })
    .filter((x): x is SavedCustomReportItem => Boolean(x));

  // Group reports by client
  const byClient = new Map<
    string,
    { clientId: string; clientName: string; items: typeof reports }
  >();
  for (const r of reports) {
    let bucket = byClient.get(r.clientId);
    if (!bucket) {
      bucket = { clientId: r.clientId, clientName: r.client.name, items: [] };
      byClient.set(r.clientId, bucket);
    }
    bucket.items.push(r);
  }
  const clientGroups = Array.from(byClient.values()).sort((a, b) =>
    a.clientName.localeCompare(b.clientName)
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif-display text-[34px] leading-tight text-[#141413]">Reports</h1>
        <p className="mt-0.5 text-[14px] text-[#5C5B55]">Each report shows the work done for a client and how search moved afterwards.</p>
      </div>
      {clientGroups.map((group) => (
        <section key={group.clientId} aria-label={group.clientName} className="space-y-2">
          <h2 className="text-[16px] font-semibold text-[#141413]">{group.clientName}</h2>
          <ReportList
            items={group.items.map((r) => ({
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
      ))}

      <V4CustomReports
        sites={sites.map((s) => ({
          id: s.id,
          clientName: s.client.name,
          hostname: s.hostname,
        }))}
        initialSiteId={sp.siteId}
        savedReports={savedReports}
      />
    </div>
  );
}
