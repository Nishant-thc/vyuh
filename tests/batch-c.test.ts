import { describe, expect, it } from "vitest";
import { buildAuthContextForUserId } from "@/lib/auth/rbac";
import { getBrandPresenceFull } from "@/lib/semantic/brand-presence";

describe("Batch C — Full Brand Presence: GBP Trends, Reply Permissions & Brand SERP Map (PRD §5, §6)", () => {
  it("returns multi-location GBP trends strictly >= coverageStartDate and Brand SERP Map", async () => {
    const owner = await buildAuthContextForUserId("user_owner_aarav");
    expect(owner).not.toBeNull();

    const data = await getBrandPresenceFull(owner!, "client_nayara");
    expect(data.gbp.locations.length).toBeGreaterThanOrEqual(2);
    expect(data.gbp.monthlyTrends.length).toBe(6);
    expect(data.gbp.earliestCoverageStartDate).toBe("2026-06-01");
    expect(data.gbp.monthlyTrends[0].month >= "2026-06").toBe(true);

    // Brand SERP Map & Social Opportunities
    expect(data.socialSerp.brandSerpMap.length).toBeGreaterThanOrEqual(2);
    expect(data.socialSerp.opportunities.length).toBeGreaterThanOrEqual(1);
  });

  it("enforces publish_replies permission separation (Contributor can draft, Owner can publish)", async () => {
    const priya = await buildAuthContextForUserId("user_am_priya");
    const owner = await buildAuthContextForUserId("user_owner_aarav");

    expect(priya?.permissions.has("manage_gbp")).toBe(true);
    expect(priya?.permissions.has("publish_replies")).toBe(false);
    expect(owner?.permissions.has("publish_replies")).toBe(true);
  });
});
