import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";

export async function POST(
  request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { reportId } = await context.params;
    const body = (await request.json()) as {
      date: string;
      title: string;
      category?: string;
      note?: string;
      affectedUrls?: string[];
      affectedQueries?: string[];
      trackedMetrics?: string[];
    };

    if (!body.date || !body.title) {
      return NextResponse.json({ error: "date and title are required" }, { status: 400 });
    }

    const report = await prisma.clientReport.findFirst({
      where: { id: reportId, deletedAt: null },
      select: { id: true, siteId: true },
    });
    if (!report) {
      return NextResponse.json({ error: "Report not found" }, { status: 404 });
    }
    await assertSiteAccess(user, report.siteId, "edit_rules");

    const created = await prisma.reportEvent.create({
      data: {
        siteId: report.siteId,
        reportId: report.id,
        date: body.date,
        title: body.title.trim(),
        category: body.category ?? "OTHER",
        note: body.note ?? "",
        affectedUrlsJson: JSON.stringify(body.affectedUrls ?? []),
        affectedQueriesJson: JSON.stringify(body.affectedQueries ?? []),
        trackedMetricsJson: JSON.stringify(
          body.trackedMetrics?.length
            ? body.trackedMetrics
            : ["gsc_clicks", "gsc_impressions", "gsc_ctr", "gsc_position"]
        ),
        source: "UI",
        createdByUserId: user.id,
      },
    });

    return NextResponse.json({ ok: true, event: created });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    const message = err instanceof Error ? err.message : "Failed to plot timeline event";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { reportId } = await context.params;
    const { searchParams } = new URL(request.url);
    const eventId = searchParams.get("eventId");
    if (!eventId) {
      return NextResponse.json({ error: "eventId is required" }, { status: 400 });
    }

    const report = await prisma.clientReport.findFirst({
      where: { id: reportId, deletedAt: null },
      select: { siteId: true },
    });
    // Site-level work (reportId null) also shows on this report, so it can be deleted from here too.
    const ev = report
      ? await prisma.reportEvent.findFirst({
          where: { id: eventId, siteId: report.siteId, OR: [{ reportId }, { reportId: null }] },
        })
      : null;
    if (!ev) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }
    await assertSiteAccess(user, ev.siteId, "edit_rules");

    await prisma.reportEvent.delete({ where: { id: ev.id } });
    return NextResponse.json({ ok: true, deletedId: ev.id });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    const message = err instanceof Error ? err.message : "Failed to delete event";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
