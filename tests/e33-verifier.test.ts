import { describe, expect, it } from "vitest";
import { verifyFindingE33 } from "@/lib/semantic/e33-verifier";

describe("E33 Deterministic Verification & False-Signal Prevention", () => {
  it("marks disconnected sources as UNAVAILABLE (never zero)", () => {
    const res = verifyFindingE33({
      source: "bing",
      isConnected: false,
      daysAvailable: 0,
      expectedDays: 28,
    });
    expect(res.state).toBe("UNAVAILABLE");
    expect(res.summaryChip).toBe("Not connected");
    expect(res.reasonCodes).toContain("SOURCE_NOT_CONNECTED");
  });

  it("hides comparison when baseline sync coverage is below 60%", () => {
    const res = verifyFindingE33({
      source: "gsc",
      isConnected: true,
      daysAvailable: 10,
      expectedDays: 28,
      impressions: 500,
      clicks: 25,
    });
    expect(res.state).toBe("PENDING");
    expect(res.baselineCoveragePct).toBe(36);
    expect(res.summaryChip).toContain("Baseline 36% synced");
  });

  it("suppresses low-denominator CTR candidates (<100 impressions)", () => {
    const res = verifyFindingE33({
      source: "gsc",
      isConnected: true,
      daysAvailable: 28,
      expectedDays: 28,
      impressions: 42,
      clicks: 1,
    });
    expect(res.state).toBe("SUPPRESSED");
    expect(res.reasonCodes).toContain("LOW_IMPRESSION_SAMPLE");
  });

  it("labels provisional-tail findings as QUALIFIED_HYPOTHESIS", () => {
    const res = verifyFindingE33({
      source: "gsc",
      isConnected: true,
      daysAvailable: 28,
      expectedDays: 28,
      hasProvisionalTail: true,
      impressions: 4200,
      clicks: 180,
    });
    expect(res.state).toBe("QUALIFIED_HYPOTHESIS");
    expect(res.summaryChip).toBe("Likely");
  });

  it("passes all 5 gates for finalized, high-sample observations", () => {
    const res = verifyFindingE33({
      source: "gsc",
      isConnected: true,
      daysAvailable: 28,
      expectedDays: 28,
      hasProvisionalTail: false,
      impressions: 12000,
      clicks: 640,
    });
    expect(res.state).toBe("VERIFIED_OBSERVATION");
    expect(res.gates.every((g) => g.passed)).toBe(true);
  });
});
