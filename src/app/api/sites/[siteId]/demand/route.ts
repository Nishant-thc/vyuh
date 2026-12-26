import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSiteAccess, AuthorizationError, getCurrentUser } from "@/lib/auth/rbac";
import { DEMAND_GEOS } from "@/lib/connectors/google-ads";
import type { GscScope } from "@/lib/connectors/gsc-history";
import { importDemandCsv, refreshDemandFromAds } from "@/lib/semantic/keyword-demand-store";
import { demandKeywordCandidates } from "@/lib/semantic/project-report";
import { resolveReportScope, toGscScope } from "@/lib/semantic/report-timeline";

export const maxDuration = 60;
const MAX_FILE_CHARS = 5_000_000;

/** POST { action: "import", text, geo } or { action: "refresh", reportId?, geo } */
export async function POST(request: Request, context: { params: Promise<{ siteId: string }> }) {
  try {
    const user = await getCurrentUser();
    const { siteId } = await context.params;
    await assertSiteAccess(user, siteId, "edit_rules");
    const body = (await request.json()) as { action?: string; text?: string; geo?: string; reportId?: string };
    const geo = body.geo && DEMAND_GEOS[body.geo] ? body.geo : undefined;

    if (body.action === "import") {
      if (typeof body.text !== "string" || !body.text.trim()) return NextResponse.json({ error: "The file is empty." }, { status: 400 });
      if (body.text.length > MAX_FILE_CHARS) return NextResponse.json({ error: "This file is too large. Split it into smaller exports." }, { status: 413 });
      return NextResponse.json({ ok: true, ...(await importDemandCsv(user, siteId, body.text, { geo })) });
    }
    if (body.action === "refresh") {
      let scope: GscScope = { kind: "site" };
      if (body.reportId) {
        const report = await prisma.clientReport.findFirst({ where: { id: body.reportId, siteId, deletedAt: null } });
        if (!report) return NextResponse.json({ error: "Report not found" }, { status: 404 });
        scope = toGscScope(await resolveReportScope(report));
      }
      const keywords = await demandKeywordCandidates(siteId, scope);
      return NextResponse.json({ ok: true, ...(await refreshDemandFromAds(user, siteId, keywords, { geo })) });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    const status = err instanceof AuthorizationError ? err.statusCode : 422;
    return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't save search demand" }, { status });
  }
}
