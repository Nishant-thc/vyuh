import Link from "next/link";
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
      where: { siteId, deletedAt: null },
      include: { client: true, _count: { select: { events: true } } },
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

      {/* Saved Reports & Event Timelines (Claude MCP + Vyuh UI) */}
      {reports.length > 0 && (
        <div className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#6B6A64]">
                REPORTS & EVENT TIMELINES
              </div>
              <h2 className="font-serif-display text-[18px] text-[#141413]">
                Saved Custom Reports ({reports.length})
              </h2>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {reports.map((r) => (
              <Link
                key={r.id}
                href={`/sites/${siteId}/reports/${r.id}`}
                className="rounded-xl border border-[#E7E3DA] bg-[#FAF8F4] hover:border-[#141413] p-3.5 transition-colors flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono-label uppercase text-[#6B6A64]">
                    <span>{r.reportType}</span>
                    <span className="rounded-full bg-white border border-[#E3DFD4] px-2 py-0.5 text-[#141413]">
                      {r.createdVia === "MCP" ? "Claude MCP" : "Vyuh UI"}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[14px] font-semibold text-[#141413]">{r.title}</div>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#5C5B55]">
                  <span>{r._count.events} timeline event{r._count.events === 1 ? "" : "s"}</span>
                  <span className="text-[#3B6FD8] font-medium">Open Timeline & Insights →</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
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
