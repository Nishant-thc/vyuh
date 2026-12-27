import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { getAdsStatus } from "@/lib/connectors/google-ads";
import { buildProjectReport } from "@/lib/semantic/project-report";
import { buildReportTimeline, toGscScope } from "@/lib/semantic/report-timeline";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { ReportWorkspace, type ReportTab } from "@/components/report/ReportWorkspace";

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

  // 4 months gives the weekly and monthly tables complete periods to compare.
  const days = Math.min(480, Math.max(28, Number(sp.days ?? 125) || 125));
  const timeline = await buildReportTimeline(reportId, { days });
  const scope = timeline.report.scope;
  const project = await buildProjectReport({
    siteId,
    reportId,
    scope: toGscScope(scope),
    activeCards: scope.cards,
    projectStart: scope.projectStart,
    audience: "team",
  });
  const ads = await getAdsStatus(user.orgId, project.demand.adsCustomerId ?? undefined);

  // Older links use the previous tab names.
  const tabs: Record<string, ReportTab> = { insights: "timeline", timeline: "timeline", cards: "cards", demand: "demand", reporting: "reporting", data: "reporting", wow: "reporting" };

  return (
    <div className="space-y-4">
      <ClientTopBar {...bundle.topBar} showPeriod={false} />

      <div>
        <Link
          href={`/sites/${siteId}/reports`}
          className="inline-flex items-center gap-1.5 text-[12px] text-[#5C5B55] hover:text-[#141413]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          All reports
        </Link>
      </div>

      <ReportWorkspace
        report={timeline.report}
        project={project}
        customCards={timeline.evaluatedCustomCards}
        weekBuckets={timeline.weekBuckets}
        monthBuckets={timeline.monthBuckets}
        ga4HasData={timeline.ga4HasData}
        bingHasData={timeline.bingHasData}
        trackedPages={timeline.cardData.trackedPages}
        ads={ads}
        initialTab={tabs[sp.tab ?? ""] ?? "timeline"}
      />
    </div>
  );
}
