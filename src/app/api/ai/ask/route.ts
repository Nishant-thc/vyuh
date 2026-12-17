import { NextResponse } from "next/server";
import {
  AuthorizationError,
  assertActiveUser,
  assertPermission,
  assertSiteAccess,
  getCurrentUser,
} from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import {
  askGeminiAnalyst,
  getGeminiConfigStatus,
  type GeminiErrorCode,
} from "@/lib/ai/gemini";
import { askLocalLlmAnalyst } from "@/lib/ai/local-llm";
import type { UploadedTemplate } from "@/lib/ai/template-filler";

function mapGeminiStatusCode(
  code: GeminiErrorCode
): "missing_key" | "invalid_key" | "rate_limited" | "error" {
  if (code === "MISSING_API_KEY") return "missing_key";
  if (code === "INVALID_API_KEY") return "invalid_key";
  if (code === "RATE_LIMITED") return "rate_limited";
  return "error";
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    assertActiveUser(user);
    assertPermission(user, "use_ai_mcp");

    const body = (await request.json()) as {
      siteId?: string;
      question?: string;
      days?: number;
      provider?: "auto" | "gemini" | "ollama";
      ollamaUrl?: string;
      ollamaModel?: string;
      ollamaApiKey?: string;
      templateFile?: UploadedTemplate | null;
      history?: Array<{ role: "user" | "assistant"; content: string }>;
      alertId?: string;
      opportunityId?: string;
      moduleContext?: string;
      screenContext?: {
        page?: string;
        cardOpen?: string | null;
        filters?: Record<string, string | number | boolean | undefined>;
      };
    };

    if (!body.siteId || !body.question?.trim()) {
      return NextResponse.json(
        { error: "siteId and question are required" },
        { status: 400 }
      );
    }

    const { clientId } = await assertSiteAccess(user, body.siteId, "use_ai_mcp");
    const provider = body.provider ?? "auto";
    const geminiConfig = getGeminiConfigStatus();

    // Primary path: Google Gemini grounded in `src/lib/semantic/` via function calling
    let geminiNotice: {
      status: "connected" | "missing_key" | "invalid_key" | "rate_limited" | "error";
      model: string;
      message: string;
    } | null = null;

    const shouldTryGemini =
      provider !== "ollama" &&
      !body.templateFile &&
      (provider === "gemini" || geminiConfig.configured);

    if (shouldTryGemini) {
      const geminiRes = await askGeminiAnalyst({
        user,
        siteId: body.siteId,
        question: body.question.trim(),
        days: body.days ?? 28,
        history: body.history,
        alertId: body.alertId,
        opportunityId: body.opportunityId,
        moduleContext: body.moduleContext,
        screenContext: body.screenContext,
      });

      if (geminiRes.ok) {
        await recordAuditEvent({
          orgId: user.orgId,
          userId: user.id,
          clientId,
          channel: "AI_HELPER",
          toolName: `gemini:${geminiRes.model}`,
          action: "GEMINI_AI_ANALYST_QUERY",
          target: body.siteId,
          metadata: {
            question: body.question.slice(0, 120),
            mode: "GEMINI",
            intent: geminiRes.intent,
            model: geminiRes.model,
            toolsCalled: geminiRes.toolsCalled.map((t) => t.tool),
          },
        });

        return NextResponse.json({
          answer: geminiRes.answer,
          intent: geminiRes.intent,
          envelope: geminiRes.envelope,
          mode: "GEMINI",
          model: geminiRes.model,
          endpoint: "google-gemini",
          citations: geminiRes.citations,
          executionPlan: geminiRes.executionPlan,
          toolsCalled: geminiRes.toolsCalled,
          suggestedFollowUps: geminiRes.suggestedFollowUps,
          webRca: null,
          populatedTable: null,
          hypothesisRca: null,
          platformHealth: null,
          geminiStatus: {
            status: "connected",
            model: geminiRes.model,
            message: `Answered by Google Gemini (${geminiRes.model}) grounded in O+ semantic layer.`,
          },
        });
      }

      geminiNotice = {
        status: mapGeminiStatusCode(geminiRes.errorCode),
        model: geminiRes.model,
        message: geminiRes.message,
      };
    } else if (!geminiConfig.configured && provider !== "ollama") {
      geminiNotice = {
        status: "missing_key",
        model: geminiConfig.model,
        message:
          "GEMINI_API_KEY is not configured on the server — using deterministic O+ semantic reasoning fallback.",
      };
    }

    // Graceful fallback: deterministic semantic reasoning / optional local Ollama / template filler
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
      action: "AI_ANALYST_FALLBACK_QUERY",
      target: body.siteId,
      metadata: {
        question: body.question.slice(0, 120),
        mode: result.mode,
        geminiFallbackStatus: geminiNotice?.status ?? null,
        hasTemplate: Boolean(body.templateFile),
        hasWebRca: Boolean(result.webRca),
      },
    });

    return NextResponse.json({
      ...result,
      geminiStatus: geminiNotice,
    });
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
