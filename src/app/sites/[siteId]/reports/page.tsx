import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import {
  V4CustomReports,
  type SavedCustomReportItem,
} from "@/components/v4/V4CustomReports";
import { parseCustomReportConfig } from "@/lib/semantic/custom-report-config";

export const dynamic = "force-dynamic";

export default async function ClientReportsPage({
  params,
}: {
  params: Promise<{ siteId: string }>;
}) {
  const [{ siteId }, user] = await Promise.all([params, getCurrentUser()]);

  let bundle;
  try {
    bundle = await getV4ClientBundle(user, siteId, 28);
  } catch {
    notFound();
  }

  const reports = await prisma.clientReport.findMany({
    where: { siteId },
    include: { client: true },
    orderBy: { createdAt: "desc" },
  });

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
    <div className="space-y-4">
      <ClientTopBar {...bundle.topBar} />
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
      />
    </div>
  );
}
