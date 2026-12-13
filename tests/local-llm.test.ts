import { describe, expect, it } from "vitest";
import { AuthorizationError, buildAuthContextForUserId } from "@/lib/auth/rbac";
import { askLocalLlmAnalyst } from "@/lib/ai/local-llm";

describe("Local LLM Data-First & Source-Backed Analyst", () => {
  it("grounds answers in Supabase semantic evidence and enforces strict client isolation", async () => {
    const priya = await buildAuthContextForUserId("user_am_priya");
    expect(priya).not.toBeNull();

    // Authorized site returns source-backed answer + citations
    const res = await askLocalLlmAnalyst({
      user: priya!,
      siteId: "site_nayara",
      question: "Summarize 28-day search performance and top decay risk.",
      days: 28,
      ollamaUrl: "http://127.0.0.1:1", // deterministic test without waiting on local CPU inference
    });
    expect(res.answer).toContain("Nayara Energy");
    expect(res.citations.length).toBeGreaterThanOrEqual(4);
    expect(res.evidenceSummary).toHaveProperty("dateRange");

    // Unauthorized site MUST be blocked with 403
    await expect(
      askLocalLlmAnalyst({
        user: priya!,
        siteId: "site_kestrel",
        question: "Give me Kestrel Cloud metrics.",
        days: 28,
      })
    ).rejects.toThrow(AuthorizationError);
  });
});
