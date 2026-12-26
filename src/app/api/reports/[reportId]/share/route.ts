import crypto from "crypto";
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
    const body = (await request.json().catch(() => ({}))) as { label?: string };

    const report = await prisma.clientReport.findFirst({
      where: { id: reportId, deletedAt: null },
      select: { id: true, clientId: true, siteId: true, title: true },
    });
    if (!report) {
      return NextResponse.json({ error: "Report not found" }, { status: 404 });
    }
    await assertSiteAccess(user, report.siteId, "edit_rules");

    const existing = await prisma.shareLink.findFirst({
      where: { reportId: report.id, revokedAt: null },
      orderBy: { createdAt: "desc" },
    });
    if (existing) {
      return NextResponse.json({
        ok: true,
        shareLink: existing,
        sharePath: `/share/${existing.token}`,
      });
    }

    const token = crypto.randomBytes(20).toString("hex");
    const created = await prisma.shareLink.create({
      data: {
        reportId: report.id,
        clientId: report.clientId,
        token,
        label: body.label ?? `${report.title} — Client View`,
        createdByUserId: user.id,
      },
    });

    return NextResponse.json({
      ok: true,
      shareLink: created,
      sharePath: `/share/${created.token}`,
    });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    const message = err instanceof Error ? err.message : "Failed to create share link";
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
    const report = await prisma.clientReport.findFirst({
      where: { id: reportId, deletedAt: null },
      select: { id: true, siteId: true },
    });
    if (!report) {
      return NextResponse.json({ error: "Report not found" }, { status: 404 });
    }
    await assertSiteAccess(user, report.siteId, "edit_rules");

    await prisma.shareLink.updateMany({
      where: { reportId: report.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    const message = err instanceof Error ? err.message : "Failed to revoke share link";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
