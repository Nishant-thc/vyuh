import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";

describe("Batch B — Custom Alert Rules, Client Reports & Share Links (PRD §4.7, §10.1)", () => {
  it("loads seeded custom alert rules scoped to authorized sites", async () => {
    const nayaraRules = await prisma.alertRule.findMany({
      where: { siteId: "site_nayara" },
    });
    expect(nayaraRules.length).toBeGreaterThanOrEqual(2);
    expect(nayaraRules[0].enabled).toBe(true);
  });

  it("loads active client-branded reports and revocable share links", async () => {
    const link = await prisma.shareLink.findUnique({
      where: { token: "nayara-nov-2026-exec-portal" },
      include: { report: true, client: true },
    });
    expect(link).not.toBeNull();
    expect(link?.revokedAt).toBeNull();
    expect(link?.clientId).toBe("client_nayara");
    expect(link?.report.siteId).toBe("site_nayara");
  });
});
