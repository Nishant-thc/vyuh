import { describe, expect, it } from "vitest";
import { AuthorizationError, buildAuthContextForUserId } from "@/lib/auth/rbac";
import {
  askGeminiAnalyst,
  DEFAULT_GEMINI_MODEL,
  executeGeminiSemanticTool,
  getGeminiConfigStatus,
  resolveGeminiModel,
  type GeminiClientFactory,
} from "@/lib/ai/gemini";
import { checkGeminiConnectivity } from "@/lib/connectivity";

describe("Google Gemini AI Assistant (@google/genai + Semantic Layer + RBAC)", () => {
  it("defaults GEMINI_MODEL to gemini-4-hydrogen, supports env overrides, and never exposes API keys", () => {
    expect(resolveGeminiModel(undefined, {})).toBe(DEFAULT_GEMINI_MODEL);
    expect(resolveGeminiModel(undefined, {})).toBe("gemini-4-hydrogen");
    expect(resolveGeminiModel(undefined, { GEMINI_MODEL: "gemini-4-neon" })).toBe(
      "gemini-4-neon"
    );
    expect(resolveGeminiModel(undefined, { GEMINI_MODEL: "gemini-4-carbon" })).toBe(
      "gemini-4-carbon"
    );

    const secretKey = "AIzaSyTEST_SECRET_NEVER_EXPOSE_12345";
    const status = getGeminiConfigStatus({
      GEMINI_API_KEY: secretKey,
      GEMINI_MODEL: "gemini-4-neon",
    });
    expect(status.configured).toBe(true);
    expect(status.model).toBe("gemini-4-neon");
    expect(JSON.stringify(status)).not.toContain(secretKey);
  });

  it("executes grounded multi-step function calls into src/lib/semantic/ (4 tools, metric reasoning, two-sided alerts)", async () => {
    const owner = await buildAuthContextForUserId("user_owner_aarav");
    expect(owner).not.toBeNull();

    let callCount = 0;
    let capturedModel = "";
    let capturedSystemInstruction = "";
    let capturedToolResponses: Array<Record<string, unknown>> = [];

    const mockFactory: GeminiClientFactory = () => ({
      models: {
        generateContent: async ({ model, contents, config }) => {
          callCount += 1;
          capturedModel = model;
          capturedSystemInstruction = config?.systemInstruction ?? "";

          if (callCount === 1) {
            return {
              functionCalls: [
                {
                  name: "get_four_tool_overview",
                  args: { siteId: "site_nayara", days: 28, includePreliminary: true },
                },
                {
                  name: "explain_metric_change",
                  args: { siteId: "site_nayara", metric: "clicks", days: 28 },
                },
                {
                  name: "get_seo_alerts",
                  args: { siteId: "site_nayara", status: "OPEN", limit: 5 },
                },
              ],
            };
          }

          // Inspect tool outputs fed back to Gemini on round 2
          const lastUserTurn = contents[contents.length - 1];
          for (const part of lastUserTurn.parts ?? []) {
            if (part.functionResponse?.response) {
              capturedToolResponses.push(
                part.functionResponse.response as Record<string, unknown>
              );
            }
          }

          return {
            text: "### Nayara Energy Diagnosis\n- GSC finalized clicks vs baseline dropped due to non-brand ranking declines while 3 fresh/preliminary days are labeled separately.\n- Open SEO alerts include both valid reasoning and false-positive checks.",
          };
        },
      },
    });

    const outcome = await askGeminiAnalyst({
      user: owner!,
      siteId: "site_nayara",
      question: "Why did clicks move for Nayara Energy across all 4 tools and what do open alerts say?",
      days: 28,
      apiKeyOverride: "AIzaSyMOCK_VALID_KEY_999999",
      modelOverride: "gemini-4-hydrogen",
      clientFactory: mockFactory,
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    expect(outcome.mode).toBe("GEMINI");
    expect(outcome.model).toBe("gemini-4-hydrogen");
    expect(capturedModel).toBe("gemini-4-hydrogen");
    expect(capturedSystemInstruction).toContain("Finalized");
    expect(capturedSystemInstruction).toContain("validReasoning");
    expect(capturedSystemInstruction).toContain("incorrectReasoning");
    expect(callCount).toBe(2);
    expect(outcome.toolsCalled.map((t) => t.tool)).toEqual([
      "get_four_tool_overview",
      "explain_metric_change",
      "get_seo_alerts",
    ]);
    expect(outcome.toolsCalled.every((t) => t.status === "ok")).toBe(true);
    expect(outcome.executionPlan.length).toBe(3);

    // Verify all 3 semantic payloads were grounded with live DB data
    const [fourToolPayload, reasoningPayload, alertsPayload] = capturedToolResponses;
    expect(fourToolPayload).toHaveProperty("gsc");
    expect(fourToolPayload).toHaveProperty("ga4");
    expect(fourToolPayload).toHaveProperty("cloudflare");
    expect(fourToolPayload).toHaveProperty("bing");
    const gscData = fourToolPayload.gsc as {
      dataState: string;
      finalized: { clicks: number };
      preliminary: { daysCount: number; clicks: number };
    };
    expect(gscData.dataState).toBe("finalized_and_preliminary");
    expect(gscData.finalized.clicks).toBeGreaterThan(0);
    expect(gscData.preliminary.daysCount).toBe(3);

    expect(reasoningPayload).toHaveProperty("factor_breakdown");
    expect(reasoningPayload).toHaveProperty("primary_drivers");

    const alertsList = alertsPayload.alerts as Array<{
      validReasoning: { signals: unknown[] };
      incorrectReasoning: { signals: unknown[] };
      validityAssessment: { confidence: string };
    }>;
    expect(alertsList.length).toBeGreaterThanOrEqual(1);
    expect(alertsList[0].validReasoning.signals.length).toBeGreaterThanOrEqual(1);
    expect(alertsList[0].incorrectReasoning.signals.length).toBeGreaterThanOrEqual(1);
  }, 15_000);

  it("enforces strict per-user RBAC isolation (Priya, Rohan) and rejects revoked Vikram with 401", async () => {
    const priya = await buildAuthContextForUserId("user_am_priya");
    const rohan = await buildAuthContextForUserId("user_local_rohan");
    const vikram = await buildAuthContextForUserId("user_revoked_ex");
    expect(priya).not.toBeNull();
    expect(rohan).not.toBeNull();
    expect(vikram).not.toBeNull();

    let geminiWasCalledForUnauthorized = false;
    const guardFactory: GeminiClientFactory = () => ({
      models: {
        generateContent: async () => {
          geminiWasCalledForUnauthorized = true;
          return { text: "Should never run" };
        },
      },
    });

    // 1. Revoked user Vikram rejected immediately with 401 BEFORE calling Gemini
    await expect(
      askGeminiAnalyst({
        user: vikram!,
        siteId: "site_nayara",
        question: "Give me Nayara clicks",
        apiKeyOverride: "AIzaSyMOCK_KEY_123456",
        clientFactory: guardFactory,
      })
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(geminiWasCalledForUnauthorized).toBe(false);

    // 2. Priya directly requesting unauthorized site_aurelia rejected with 403 BEFORE calling Gemini
    await expect(
      askGeminiAnalyst({
        user: priya!,
        siteId: "site_aurelia",
        question: "Give me Aurelia metrics",
        apiKeyOverride: "AIzaSyMOCK_KEY_123456",
        clientFactory: guardFactory,
      })
    ).rejects.toBeInstanceOf(AuthorizationError);
    expect(geminiWasCalledForUnauthorized).toBe(false);

    // 3. Even if Gemini attempts to call a tool with an unauthorized siteId during Priya's session,
    //    the semantic tool executor blocks it cleanly with ACCESS_DENIED (zero cross-client leakage!)
    const deniedTool = await executeGeminiSemanticTool(
      priya!,
      "get_four_tool_overview",
      { siteId: "site_kestrel", days: 28 },
      "site_nayara"
    );
    expect(deniedTool.ok).toBe(false);
    expect(deniedTool.status).toBe("denied");
    expect((deniedTool.data as { error?: string }).error).toBe("ACCESS_DENIED");
    expect(JSON.stringify(deniedTool.data).toLowerCase()).not.toContain("kestrelcloud.io");

    // 4. Rohan listing authorized clients sees ONLY Aurelia & Veda
    const rohanClients = await executeGeminiSemanticTool(
      rohan!,
      "list_authorized_clients",
      { days: 28 }
    );
    expect(rohanClients.ok).toBe(true);
    const rohanSites = (
      rohanClients.data as { sites: Array<{ siteId: string }> }
    ).sites.map((s) => s.siteId);
    expect(rohanSites.sort()).toEqual(["site_aurelia", "site_veda"]);
    expect(JSON.stringify(rohanClients.data).toLowerCase()).not.toContain("nayara");
    expect(JSON.stringify(rohanClients.data).toLowerCase()).not.toContain("kestrel");
  });

  it("handles missing, invalid (401), and rate-limited (429) GEMINI_API_KEY gracefully without leaking keys", async () => {
    const owner = await buildAuthContextForUserId("user_owner_aarav");
    expect(owner).not.toBeNull();

    // Missing API key
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const missingRes = await askGeminiAnalyst({
        user: owner!,
        siteId: "site_nayara",
        question: "Summarize performance",
        apiKeyOverride: "",
      });
      expect(missingRes.ok).toBe(false);
      if (!missingRes.ok) {
        expect(missingRes.errorCode).toBe("MISSING_API_KEY");
        expect(missingRes.message).toContain("GEMINI_API_KEY");
      }
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }

    // Invalid API key (401) — secret key must NOT appear in error message
    const secretBadKey = "AIzaSyBAD_SECRET_KEY_NEVER_LEAK_777";
    const invalidRes = await askGeminiAnalyst({
      user: owner!,
      siteId: "site_nayara",
      question: "Summarize performance",
      apiKeyOverride: secretBadKey,
      clientFactory: () => ({
        models: {
          generateContent: async () => {
            const err = new Error(`API_KEY_INVALID for key ${secretBadKey}`);
            (err as Error & { status?: number }).status = 401;
            throw err;
          },
        },
      }),
    });
    expect(invalidRes.ok).toBe(false);
    if (!invalidRes.ok) {
      expect(invalidRes.errorCode).toBe("INVALID_API_KEY");
      expect(invalidRes.message).not.toContain(secretBadKey);
    }

    // Rate limited (429)
    const rateRes = await askGeminiAnalyst({
      user: owner!,
      siteId: "site_nayara",
      question: "Summarize performance",
      apiKeyOverride: "AIzaSyRATE_LIMITED_KEY_888",
      clientFactory: () => ({
        models: {
          generateContent: async () => {
            const err = new Error("RESOURCE_EXHAUSTED: Quota exceeded");
            (err as Error & { status?: number }).status = 429;
            throw err;
          },
        },
      }),
    });
    expect(rateRes.ok).toBe(false);
    if (!rateRes.ok) {
      expect(rateRes.errorCode).toBe("RATE_LIMITED");
    }
  });

  it("verifies Google Gemini connectivity across connected, missing/demo, invalid key, rate-limit, and timeout states", async () => {
    const fakeKey = "AIzaSyCONNECTIVITY_SECRET_KEY_999";

    const missing = await checkGeminiConnectivity({ env: {} });
    expect(missing.id).toBe("gemini");
    expect(missing.status).toBe("demo_mode");
    expect(missing.details.configuredModel).toBe("gemini-4-hydrogen");

    const healthy = await checkGeminiConnectivity({
      env: { GEMINI_API_KEY: fakeKey, GEMINI_MODEL: "gemini-4-carbon" },
      fetchFn: async (_url, init) => {
        const headers = init?.headers as Record<string, string> | undefined;
        expect(headers?.["x-goog-api-key"]).toBe(fakeKey);
        return new Response(
          JSON.stringify({ models: [{ name: "models/gemini-4-carbon" }] }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    });
    expect(healthy.status).toBe("connected");
    expect(healthy.details.configuredModel).toBe("gemini-4-carbon");
    expect(JSON.stringify(healthy)).not.toContain(fakeKey);

    const invalid = await checkGeminiConnectivity({
      env: { GEMINI_API_KEY: fakeKey },
      fetchFn: async () => new Response("Unauthorized", { status: 401 }),
    });
    expect(invalid.status).toBe("misconfigured");
    expect(JSON.stringify(invalid)).not.toContain(fakeKey);

    const rateLimited = await checkGeminiConnectivity({
      env: { GEMINI_API_KEY: fakeKey },
      fetchFn: async () => new Response("Too Many Requests", { status: 429 }),
    });
    expect(rateLimited.status).toBe("degraded");

    const timedOut = await checkGeminiConnectivity({
      env: { GEMINI_API_KEY: fakeKey },
      timeoutMs: 100,
      fetchFn: async () => {
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        throw err;
      },
    });
    expect(timedOut.status).toBe("unreachable");
    expect(timedOut.details.timedOut).toBe(true);
  });
});
