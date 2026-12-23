import Link from "next/link";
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
      where: { clientId: { in: user.authorizedClientIds }, deletedAt: null },
      include: {
        client: true,
        site: true,
        _count: { select: { events: true } },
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

  // Group all reports by Client so each client's reports appear in one horizontal scrollable row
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
      {clientGroups.length > 0 && (
        <div className="space-y-4">
          <div>
            <div className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#6B6A64]">
              ALL PROJECT REPORTS · BY CLIENT
            </div>
            <h1 className="font-serif-display text-[24px] text-[#141413]">
              Custom Reports, Event Timelines & WoW Trackers
            </h1>
          </div>

          {clientGroups.map((group) => (
            <div
              key={group.clientId}
              className="bg-white border border-[#E7E3DA] rounded-[18px] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-[15px] font-semibold text-[#141413]">
                    {group.clientName}
                  </h2>
                  <span className="rounded-full bg-[#F1EDE4] px-2 py-0.5 font-mono-label text-[10px] text-[#5C5B55]">
                    {group.items.length} report{group.items.length === 1 ? "" : "s"}
                  </span>
                </div>
                <span className="font-mono-label text-[10px] text-[#6B6A64]">
                  Scroll left → right to view all project reports
                </span>
              </div>

              <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
                {group.items.map((r) => (
                  <Link
                    key={r.id}
                    href={`/sites/${r.siteId}/reports/${r.id}`}
                    className="snap-start shrink-0 w-[290px] rounded-xl border border-[#E7E3DA] bg-[#FAF8F4] hover:border-[#141413] p-3.5 transition-colors flex flex-col justify-between gap-2.5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono-label uppercase text-[#6B6A64]">
                        <span className="truncate">{r.site.hostname}</span>
                        <span className="shrink-0 rounded-full bg-white border border-[#E3DFD4] px-2 py-0.5 text-[#141413]">
                          {r.createdVia === "MCP" ? "Claude MCP" : "Vyuh UI"}
                        </span>
                      </div>
                      <div className="mt-1.5 text-[14px] font-semibold text-[#141413] line-clamp-2">
                        {r.title}
                      </div>
                      <div className="mt-1 text-[11px] text-[#5C5B55]">
                        {r.reportType} · {r.dateRangeDays}d window
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] pt-1 border-t border-[#EFECE4]">
                      <span className="text-[#5C5B55]">
                        {r._count.events} timeline event{r._count.events === 1 ? "" : "s"}
                      </span>
                      <span className="text-[#3B6FD8] font-medium">Open →</span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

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
