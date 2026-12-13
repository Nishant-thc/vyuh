import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { classifyAndPersistSiteQueries } from "@/lib/semantic/query-classifier";
import { recordAuditEvent } from "@/lib/audit";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    const body = (await request.json()) as { siteId?: string; days?: number };
    if (!body.siteId) {
      return NextResponse.json({ error: "siteId is required" }, { status: 400 });
    }
    const { clientId } = await assertSiteAccess(user, body.siteId, "edit_rules");
    const result = await classifyAndPersistSiteQueries(user, body.siteId, body.days ?? 90);

    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId,
      channel: "UI",
      action: "QUERY_CLASSIFICATION_RUN",
      target: body.siteId,
      metadata: result,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Classification failed" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await getCurrentUser();
    const body = (await request.json()) as {
      id?: string;
      brandClassification?: string;
      primaryIntent?: string;
      funnelStage?: string;
      commercialPriority?: string;
      topicCategory?: string;
    };
    if (!body.id) {
      return NextResponse.json({ error: "id is required" }, { status: 400 });
    }
    const existing = await prisma.queryClassification.findUniqueOrThrow({
      where: { id: body.id },
    });
    const { clientId } = await assertSiteAccess(user, existing.siteId, "edit_rules");

    const updated = await prisma.queryClassification.update({
      where: { id: body.id },
      data: {
        brandClassification: body.brandClassification ?? existing.brandClassification,
        primaryIntent: body.primaryIntent ?? existing.primaryIntent,
        funnelStage: body.funnelStage ?? existing.funnelStage,
        commercialPriority: body.commercialPriority ?? existing.commercialPriority,
        topicCategory: body.topicCategory ?? existing.topicCategory,
        manuallyVerified: true,
        classificationMethod: "MANUAL",
        overriddenByUserId: user.id,
        confidence: 1.0,
      },
    });

    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId,
      channel: "UI",
      action: "QUERY_CLASSIFICATION_OVERRIDDEN",
      target: updated.query,
    });

    return NextResponse.json({ ok: true, item: updated });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Override failed" }, { status: 500 });
  }
}
