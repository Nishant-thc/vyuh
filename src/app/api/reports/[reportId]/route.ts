import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { buildReportTimeline, evaluateReportEvents } from "@/lib/semantic/report-timeline";

export async function GET(
  request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { reportId } = await context.params;
    const { searchParams } = new URL(request.url);
    const days = Number(searchParams.get("days") ?? 60) || 60;
    const windowDays = Number(searchParams.get("windowDays") ?? 14) || 14;

    const report = await prisma.clientReport.findFirst({
      where: { id: reportId, deletedAt: null },
      select: { id: true, siteId: true },
    });
    if (!report) {
      return NextResponse.json({ error: "Report not found" }, { status: 404 });
    }
    await assertSiteAccess(user, report.siteId, "view_analytics");

    const [timeline, insights] = await Promise.all([
      buildReportTimeline(reportId, { days }),
      evaluateReportEvents(reportId, { windowDays }),
    ]);

    return NextResponse.json({ timeline, insights });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load report";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { reportId } = await context.params;
    const body = (await request.json()) as {
      title?: string;
      narrative?: string;
      siloId?: string | null;
      scope?: Record<string, unknown>;
    };

    const existing = await prisma.clientReport.findFirst({
      where: { id: reportId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: "Report not found" }, { status: 404 });
    }
    await assertSiteAccess(user, existing.siteId, "edit_rules");

    const updated = await prisma.clientReport.update({
      where: { id: existing.id },
      data: {
        ...(body.title !== undefined ? { title: body.title.trim() } : {}),
        ...(body.narrative !== undefined ? { narrative: body.narrative } : {}),
        ...(body.siloId !== undefined ? { siloId: body.siloId } : {}),
        ...(body.scope !== undefined ? { scopeJson: JSON.stringify(body.scope) } : {}),
      },
    });
    return NextResponse.json({ ok: true, report: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update report";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { reportId } = await context.params;
    const existing = await prisma.clientReport.findFirst({
      where: { id: reportId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: "Report not found" }, { status: 404 });
    }
    await assertSiteAccess(user, existing.siteId, "edit_rules");

    await prisma.clientReport.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });
    return NextResponse.json({ ok: true, deletedId: existing.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete report";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
