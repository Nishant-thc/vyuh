import { describe, expect, it } from "vitest";
import { checkRateLimit } from "../src/lib/rate-limit";
import { resolveDatePreset } from "../src/lib/mcp/client-rules";

describe("Audit Hardening & Regression Fixes", () => {
  it("enforces sliding-window rate limits cleanly", () => {
    const key = `test:${Date.now()}`;
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    const third = checkRateLimit(key, 2, 10_000);
    expect(third.allowed).toBe(false);
    expect(third.remaining).toBe(0);
    expect(third.retryAfterSec).toBeGreaterThan(0);
  });

  it("computes Saturday-to-Friday SEP weeks when weekStartsOn=6", () => {
    const sep = resolveDatePreset("last_complete_week", 6);
    const startDay = new Date(`${sep.startDate}T00:00:00Z`).getUTCDay();
    const endDay = new Date(`${sep.endDate}T00:00:00Z`).getUTCDay();
    expect(startDay).toBe(6); // Saturday
    expect(endDay).toBe(5); // Friday
  });

  it("computes Monday-to-Sunday weeks by default", () => {
    const mon = resolveDatePreset("last_complete_week", 1);
    const startDay = new Date(`${mon.startDate}T00:00:00Z`).getUTCDay();
    const endDay = new Date(`${mon.endDate}T00:00:00Z`).getUTCDay();
    expect(startDay).toBe(1); // Monday
    expect(endDay).toBe(0); // Sunday
  });
});
