import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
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
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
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
      addUrls?: string[];
      addQueries?: string[];
      urlRegex?: string;
      cards?: string[];
      customCards?: unknown[];
      addCustomCard?: { id?: string; [k: string]: unknown };
      removeCustomCardId?: string;
    };

    const existing = await prisma.clientReport.findFirst({
      where: { id: reportId, deletedAt: null },
    });
    if (!existing) {
      return NextResponse.json({ error: "Report not found" }, { status: 404 });
    }
    await assertSiteAccess(user, existing.siteId, "edit_rules");

    let nextScope: Record<string, unknown> = {};
    try {
      nextScope = JSON.parse(existing.scopeJson) as Record<string, unknown>;
    } catch {
      nextScope = {};
    }
    if (body.scope !== undefined) nextScope = { ...nextScope, ...body.scope };
    if (body.addUrls?.length) {
      const curUrls = Array.isArray(nextScope.urls) ? (nextScope.urls as string[]) : [];
      nextScope.urls = Array.from(new Set([...curUrls, ...body.addUrls]));
    }
    if (body.addQueries?.length) {
      const curQueries = Array.isArray(nextScope.queries) ? (nextScope.queries as string[]) : [];
      nextScope.queries = Array.from(new Set([...curQueries, ...body.addQueries]));
    }
    if (body.urlRegex !== undefined) nextScope.urlRegex = body.urlRegex;
    if (Array.isArray(body.cards)) nextScope.cards = body.cards;
    if (Array.isArray(body.customCards)) nextScope.customCards = body.customCards;
    if (body.addCustomCard) {
      const cur = Array.isArray(nextScope.customCards) ? (nextScope.customCards as Array<{ id?: string }>) : [];
      const card = { ...body.addCustomCard, id: body.addCustomCard.id || `card_${Date.now().toString(36)}` };
      nextScope.customCards = [...cur.filter((c) => c.id !== card.id), card];
    }
    if (body.removeCustomCardId) {
      const cur = Array.isArray(nextScope.customCards) ? (nextScope.customCards as Array<{ id?: string }>) : [];
      nextScope.customCards = cur.filter((c) => c.id !== body.removeCustomCardId);
    }

    const updated = await prisma.clientReport.update({
      where: { id: existing.id },
      data: {
        ...(body.title !== undefined ? { title: body.title.trim() } : {}),
        ...(body.narrative !== undefined ? { narrative: body.narrative } : {}),
        ...(body.siloId !== undefined ? { siloId: body.siloId } : {}),
        ...(body.scope !== undefined || body.addUrls?.length || body.addQueries?.length || body.urlRegex !== undefined || Array.isArray(body.cards) || Array.isArray(body.customCards) || body.addCustomCard || body.removeCustomCardId
          ? { scopeJson: JSON.stringify(nextScope) }
          : {}),
      },
    });
    return NextResponse.json({ ok: true, report: updated });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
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
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    const message = err instanceof Error ? err.message : "Failed to delete report";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
