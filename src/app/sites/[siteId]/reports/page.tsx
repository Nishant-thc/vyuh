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
      where: { siteId },
      include: { client: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.trackedGroup.findMany({
      where: { siteId },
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
      <ClientTopBar {...bundle.topBar} />

      {/* Report Templates Strip (Page 18) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { title: "Monthly SEO", desc: "Clicks, rankings, top pages & wins across GSC + GA4." },
          { title: "Weekly KPI", desc: "7-day movement across Google, Bing, GA4 & bots." },
          { title: "AI visibility", desc: "AI bot reads, Copilot citations & AI referral conversions." },
          { title: "Tracked group report", desc: "Silo or keyword-cohort progress vs baseline." },
          { title: "Technical health", desc: "Indexation, 4xx/5xx crawler errors & tracking ratio." },
        ].map((tpl) => (
          <div
            key={tpl.title}
            className="bg-white border border-[#E7E3DA] rounded-[18px] p-3.5 flex flex-col justify-between"
          >
            <div>
              <div className="font-mono-label text-[10px] uppercase tracking-[0.06em] text-[#6B6A64]">
                Template
              </div>
              <div className="mt-1 text-[13px] font-semibold text-[#141413]">{tpl.title}</div>
              <p className="mt-1 text-[11px] text-[#5C5B55] leading-snug">{tpl.desc}</p>
            </div>
          </div>
        ))}
      </div>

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
