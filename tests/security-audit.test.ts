import { afterEach, describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { GET as getReport } from "@/app/api/reports/[reportId]/route";
import { POST as shareReport } from "@/app/api/reports/[reportId]/share/route";
import { POST as createReportEvent } from "@/app/api/reports/[reportId]/events/route";
import { GET as getCustomMetrics } from "@/app/api/reports/custom/route";
import { POST as ingestLogs } from "@/app/api/ingest/logs/route";

describe("Production Security & Reliability Audit Gates", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalEncKey = process.env.TOKEN_ENCRYPTION_KEY;

  afterEach(() => {
    (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
    if (originalEncKey === undefined) {
      delete process.env.TOKEN_ENCRYPTION_KEY;
    } else {
      process.env.TOKEN_ENCRYPTION_KEY = originalEncKey;
    }
  });

  it("encrypts and decrypts secrets in dev/test and fails closed in production without TOKEN_ENCRYPTION_KEY", () => {
    const sample = JSON.stringify({ refreshToken: "1//0gTestToken" });
    const encrypted = encryptSecret(sample);
    expect(encrypted).not.toContain("1//0gTestToken");
    expect(decryptSecret(encrypted)).toBe(sample);

    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.TOKEN_ENCRYPTION_KEY;
    expect(() => encryptSecret(sample)).toThrow(/TOKEN_ENCRYPTION_KEY/);
  });

  it("returns 401/403 AuthorizationError status codes (not 500) on report routes when unauthenticated in production", async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";

    const r1 = await getReport(new Request("http://localhost/api/reports/fake_id"), {
      params: Promise.resolve({ reportId: "fake_id" }),
    });
    expect(r1.status).toBe(401);

    const r2 = await shareReport(
      new Request("http://localhost/api/reports/fake_id/share", { method: "POST" }),
      { params: Promise.resolve({ reportId: "fake_id" }) }
    );
    expect(r2.status).toBe(401);

    const r3 = await createReportEvent(
      new Request("http://localhost/api/reports/fake_id/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: "2026-12-20", title: "Test" }),
      }),
      { params: Promise.resolve({ reportId: "fake_id" }) }
    );
    expect(r3.status).toBe(401);

    const r4 = await getCustomMetrics(
      new Request("http://localhost/api/reports/custom?siteId=fake&start=2026-12-01&end=2026-12-07")
    );
    expect(r4.status).toBe(401);
  });

  it("rejects oversized crawler log payloads (> 10 MB) with 413 Payload Too Large", async () => {
    const oversized = "a".repeat(10 * 1024 * 1024 + 10);
    const res = await ingestLogs(
      new Request("http://localhost/api/ingest/logs?siteId=fake_site", {
        method: "POST",
        body: oversized,
      })
    );
    expect(res.status).toBe(413);
  });
});
