import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { generateSitePromptLibrary } from "@/lib/semantic/prompt-library";
import { recordAuditEvent } from "@/lib/audit";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    const body = (await request.json()) as {
      siteId?: string;
      action?: "generate" | "create";
      promptText?: string;
      primaryIntent?: string;
      topic?: string;
      mappedUrl?: string;
    };

    if (!body.siteId) {
      return NextResponse.json({ error: "siteId is required" }, { status: 400 });
    }
    const { clientId } = await assertSiteAccess(user, body.siteId, "edit_rules");

    if (body.action === "create" && body.promptText?.trim()) {
      const created = await prisma.aiPromptLibraryItem.create({
        data: {
          siteId: body.siteId,
          promptText: body.promptText.trim(),
          sourceOfDiscovery: "MANUAL",
          primaryIntent: body.primaryIntent || "Informational",
          topic: body.topic || "General",
          mappedUrl: body.mappedUrl?.trim() || null,
          status: body.mappedUrl?.trim() ? "MAPPED" : "CONTENT_GAP",
          confidence: 1.0,
        },
      });
      return NextResponse.json({ ok: true, item: created });
    }

    const res = await generateSitePromptLibrary(user, body.siteId);
    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId,
      channel: "UI",
      action: "PROMPT_LIBRARY_GENERATED",
      target: body.siteId,
      metadata: res,
    });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Prompt library action failed" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await getCurrentUser();
    const body = (await request.json()) as {
      id?: string;
      status?: string;
      mappedUrl?: string | null;
      notes?: string | null;
      dismissReason?: string | null;
      primaryIntent?: string;
    };
    if (!body.id) {
      return NextResponse.json({ error: "id is required" }, { status: 400 });
    }
    const existing = await prisma.aiPromptLibraryItem.findUniqueOrThrow({
      where: { id: body.id },
    });
    await assertSiteAccess(user, existing.siteId, "edit_rules");

    const updated = await prisma.aiPromptLibraryItem.update({
      where: { id: body.id },
      data: {
        status: body.status ?? existing.status,
        mappedUrl: body.mappedUrl !== undefined ? body.mappedUrl : existing.mappedUrl,
        notes: body.notes !== undefined ? body.notes : existing.notes,
        dismissReason:
          body.dismissReason !== undefined ? body.dismissReason : existing.dismissReason,
        primaryIntent: body.primaryIntent ?? existing.primaryIntent,
      },
    });
    return NextResponse.json({ ok: true, item: updated });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Failed to update prompt item" }, { status: 500 });
  }
}
