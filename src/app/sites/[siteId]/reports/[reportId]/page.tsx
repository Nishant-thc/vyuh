import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { buildReportTimeline, evaluateReportEvents } from "@/lib/semantic/report-timeline";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { ReportTimelineWorkspace } from "@/components/v4/ReportTimelineWorkspace";

export const dynamic = "force-dynamic";

export default async function ReportDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; reportId: string }>;
  searchParams: Promise<{ tab?: string; days?: string }>;
}) {
  const [{ siteId, reportId }, sp, user] = await Promise.all([
    params,
    searchParams,
    getCurrentUser(),
  ]);

  let bundle;
  try {
    bundle = await getV4ClientBundle(user, siteId, 28);
  } catch {
    notFound();
  }

  const exists = await prisma.clientReport.findFirst({
    where: { id: reportId, siteId, deletedAt: null },
    select: { id: true },
  });
  if (!exists) notFound();

  const days = Number(sp.days ?? 60) || 60;
  const [timeline, insights] = await Promise.all([
    buildReportTimeline(reportId, { days }),
    evaluateReportEvents(reportId),
  ]);

  const initialTab =
    sp.tab === "insights"
      ? "insights"
      : sp.tab === "timeline"
        ? "timeline"
        : sp.tab === "reporting" || sp.tab === "data" || sp.tab === "wow"
          ? "reporting"
          : "cards";

  return (
    <div className="space-y-4">
      <ClientTopBar {...bundle.topBar} />

      <div>
        <Link
          href={`/sites/${siteId}/reports`}
          className="inline-flex items-center gap-1.5 text-[12px] text-[#5C5B55] hover:text-[#141413]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Reports
        </Link>
      </div>

      <ReportTimelineWorkspace
        report={timeline.report}
        series={timeline.series}
        weeklySeries={timeline.weeklySeries}
        monthlySeries={timeline.monthlySeries}
        weekBuckets={timeline.weekBuckets}
        monthBuckets={timeline.monthBuckets}
        ga4HasData={timeline.ga4HasData}
        bingHasData={timeline.bingHasData}
        cardData={timeline.cardData}
        evaluatedCustomCards={timeline.evaluatedCustomCards}
        events={timeline.events}
        evaluations={insights.evaluations}
        overallVerdict={insights.overallVerdict}
        initialTab={initialTab}
      />
    </div>
  );
}
