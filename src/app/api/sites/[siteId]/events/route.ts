import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSiteAccess, AuthorizationError, getCurrentUser } from "@/lib/auth/rbac";

const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 500) : []);

/** Site-level work: shows on the client's timeline and on every report for the site. */
export async function POST(request: Request, context: { params: Promise<{ siteId: string }> }) {
  try {
    const user = await getCurrentUser();
    const { siteId } = await context.params;
    await assertSiteAccess(user, siteId, "edit_rules");
    const body = (await request.json()) as Record<string, unknown>;
    const title = String(body.title ?? "").trim();
    const date = String(body.date ?? "");
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json({ error: "Add a title and a date." }, { status: 400 });
    }
    const event = await prisma.reportEvent.create({
      data: {
        siteId,
        reportId: null,
        date,
        title,
        category: String(body.category ?? "OTHER"),
        note: String(body.note ?? ""),
        affectedUrlsJson: JSON.stringify(list(body.affectedUrls)),
        affectedQueriesJson: JSON.stringify(list(body.affectedQueries)),
        trackedMetricsJson: JSON.stringify(["gsc_clicks", "gsc_impressions", "gsc_ctr", "gsc_position"]),
        source: "UI",
        createdByUserId: user.id,
      },
    });
    return NextResponse.json({ ok: true, event });
  } catch (err) {
    const status = err instanceof AuthorizationError ? err.statusCode : 500;
    return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't add this work" }, { status });
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ siteId: string }> }) {
  try {
    const user = await getCurrentUser();
    const { siteId } = await context.params;
    await assertSiteAccess(user, siteId, "edit_rules");
    const eventId = new URL(request.url).searchParams.get("eventId") ?? "";
    const { count } = await prisma.reportEvent.deleteMany({ where: { id: eventId, siteId } });
    return count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (err) {
    const status = err instanceof AuthorizationError ? err.statusCode : 500;
    return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't delete this work" }, { status });
  }
}
