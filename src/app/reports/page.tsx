import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import {
  V4CustomReports,
  type SavedCustomReportItem,
} from "@/components/v4/V4CustomReports";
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
      where: { clientId: { in: user.authorizedClientIds } },
      include: { client: true, site: true },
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

  return (
    <V4CustomReports
      sites={sites.map((s) => ({
        id: s.id,
        clientName: s.client.name,
        hostname: s.hostname,
      }))}
      initialSiteId={sp.siteId}
      savedReports={savedReports}
    />
  );
}
