import { describe, expect, it } from "vitest";
import { autoMatchCloudflareZones } from "@/lib/connectors/cloudflare";
import { detectSynchronizedEvents } from "@/lib/semantic/industry-intelligence";

describe("Cloudflare Multi-Zone Auto-Matcher & Cross-Client Industry Events", () => {
  it("auto-matches active Cloudflare zones to existing O+ sites by hostname", () => {
    const matched = autoMatchCloudflareZones(
      [
        { zoneId: "z1", name: "nayaraenergy.com", status: "active", planName: "Pro" },
        { zoneId: "z2", name: "brandnewsite.io", status: "active", planName: "Free" },
      ],
      [{ id: "site_nayara", hostname: "www.nayaraenergy.com" }]
    );
    expect(matched[0].matchedExistingSiteId).toBe("site_nayara");
    expect(matched[1].matchedExistingSiteId).toBeNull();
  });

  it("detects synchronized multi-client traffic drops across industries", () => {
    const baselineDays = [
      "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04",
      "2026-11-05", "2026-11-06", "2026-11-07",
    ];
    const dailyBySite = new Map([
      [
        "site_a",
        {
          industry: "Healthcare",
          rows: [
            ...baselineDays.map((date) => ({ date, clicks: 1000 })),
            { date: "2026-11-08", clicks: 750 }, // -25% drop
          ],
        },
      ],
      [
        "site_b",
        {
          industry: "Energy",
          rows: [
            ...baselineDays.map((date) => ({ date, clicks: 2000 })),
            { date: "2026-11-08", clicks: 1600 }, // -20% drop
          ],
        },
      ],
    ]);

    const events = detectSynchronizedEvents(dailyBySite, 8);
    expect(events).toHaveLength(1);
    expect(events[0].date).toBe("2026-11-08");
    expect(events[0].direction).toBe("DROP");
    expect(events[0].affectedSiteCount).toBe(2);
    expect(events[0].affectedIndustries).toEqual(["Healthcare", "Energy"]);
    expect(events[0].avgShiftPct).toBeCloseTo(-22.5, 1);
  });
});
