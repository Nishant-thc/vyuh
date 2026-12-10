import { NextResponse } from "next/server";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import { askLocalLlmAnalyst } from "@/lib/ai/local-llm";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    const body = (await request.json()) as {
      siteId?: string;
      question?: string;
      days?: number;
    };

    if (!body.siteId || !body.question?.trim()) {
      return NextResponse.json(
        { error: "siteId and question are required" },
        { status: 400 }
      );
    }

    const { clientId } = await assertSiteAccess(user, body.siteId, "use_ai_mcp");
    const result = await askLocalLlmAnalyst({
      user,
      siteId: body.siteId,
      question: body.question.trim(),
      days: body.days ?? 28,
    });

    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId,
      channel: "AI_HELPER",
      toolName: result.mode === "LOCAL_LLM" ? `local_llm:${result.model}` : "data_first_engine",
      action: "LOCAL_AI_ANALYST_QUERY",
      target: body.siteId,
      metadata: { question: body.question.slice(0, 120), mode: result.mode },
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "AI query failed" },
      { status: 500 }
    );
  }
}
