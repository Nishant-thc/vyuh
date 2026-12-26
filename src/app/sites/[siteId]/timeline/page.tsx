import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { buildProjectReport } from "@/lib/semantic/project-report";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { ProjectSummary } from "@/components/report/ProjectSummary";
import { ProjectTimeline } from "@/components/report/ProjectTimeline";

export const dynamic = "force-dynamic";

/** Everything done for this client, across all reports, against the whole site's search history. */
export default async function ClientTimelinePage({ params }: { params: Promise<{ siteId: string }> }) {
  const [{ siteId }, user] = await Promise.all([params, getCurrentUser()]);
  let bundle;
  try {
    bundle = await getV4ClientBundle(user, siteId, 28);
  } catch {
    notFound();
  }
  const project = await buildProjectReport({ siteId, scope: { kind: "site" }, audience: "team" });
  return (
    <div className="space-y-4">
      <ClientTopBar {...bundle.topBar} showPeriod={false} />
      <ProjectSummary project={project} />
      <ProjectTimeline project={project} saveUrl={`/api/sites/${siteId}/events`} />
    </div>
  );
}
