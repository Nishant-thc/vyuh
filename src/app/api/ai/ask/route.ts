import { NextResponse } from "next/server";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import { askLocalLlmAnalyst } from "@/lib/ai/local-llm";
import type { UploadedTemplate } from "@/lib/ai/template-filler";

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    const body = (await request.json()) as {
      siteId?: string;
      question?: string;
      days?: number;
      ollamaUrl?: string;
      ollamaModel?: string;
      ollamaApiKey?: string;
      templateFile?: UploadedTemplate | null;
      history?: Array<{ role: "user" | "assistant"; content: string }>;
      alertId?: string;
      opportunityId?: string;
      moduleContext?: string;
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
      ollamaUrl: body.ollamaUrl,
      ollamaModel: body.ollamaModel,
      ollamaApiKey: body.ollamaApiKey,
      templateFile: body.templateFile,
      history: body.history,
      alertId: body.alertId,
      opportunityId: body.opportunityId,
      moduleContext: body.moduleContext,
    });

    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId,
      channel: "AI_HELPER",
      toolName: result.mode === "LOCAL_LLM" ? `ollama:${result.model}` : "data_first_engine",
      action: "OLLAMA_AI_ANALYST_QUERY",
      target: body.siteId,
      metadata: {
        question: body.question.slice(0, 120),
        mode: result.mode,
        hasTemplate: Boolean(body.templateFile),
        hasWebRca: Boolean(result.webRca),
      },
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
