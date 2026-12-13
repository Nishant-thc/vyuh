import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";

const VALID_STATUSES = [
  "DETECTED",
  "REVIEWED",
  "ACCEPTED",
  "ASSIGNED",
  "IN_PROGRESS",
  "IMPLEMENTED",
  "VALIDATED",
  "DISMISSED",
] as const;

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const user = await getCurrentUser();
    const existing = await prisma.opportunity.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Opportunity not found" }, { status: 404 });
    }

    const { clientId } = await assertSiteAccess(user, existing.siteId, "manage_alerts");
    const body = (await request.json()) as {
      status?: string;
      assignedToUserId?: string | null;
      dueDate?: string | null;
      notes?: string | null;
      dismissReason?: string | null;
    };

    if (
      body.status &&
      !VALID_STATUSES.includes(body.status as (typeof VALID_STATUSES)[number])
    ) {
      return NextResponse.json({ error: "Invalid opportunity status" }, { status: 400 });
    }

    const updated = await prisma.opportunity.update({
      where: { id },
      data: {
        status: body.status ?? existing.status,
        assignedToUserId:
          body.assignedToUserId !== undefined ? body.assignedToUserId : existing.assignedToUserId,
        dueDate: body.dueDate !== undefined ? body.dueDate : existing.dueDate,
        notes: body.notes !== undefined ? body.notes : existing.notes,
        dismissReason:
          body.dismissReason !== undefined ? body.dismissReason : existing.dismissReason,
      },
    });

    // When marked IMPLEMENTED, log an Annotation automatically so 14/28/56d verification is tracked!
    if (body.status === "IMPLEMENTED" && existing.status !== "IMPLEMENTED") {
      await prisma.annotation.create({
        data: {
          siteId: existing.siteId,
          date: new Date().toISOString().slice(0, 10),
          title: `Implemented: ${existing.title}`,
          description: body.notes || existing.explanation,
          category: "SEO_TEST",
          authorUserId: user.id,
        },
      });
    }

    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId,
      channel: "UI",
      action: `OPPORTUNITY_${(body.status ?? "UPDATED").toUpperCase()}`,
      target: id,
      metadata: { title: existing.title, status: updated.status },
    });

    return NextResponse.json({ ok: true, opportunity: updated });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Failed to update opportunity" }, { status: 500 });
  }
}
