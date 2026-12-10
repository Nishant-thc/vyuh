import { describe, expect, it } from "vitest";
import {
  autoMatchBingSites,
  autoMatchGoogleProperties,
  normalizeHostname,
} from "@/lib/connectors/property-matcher";
import { parseServerLogPayload } from "@/lib/connectors/log-parser";

describe("Multi-Property Auto-Matcher & Multi-Domain Log Host Routing", () => {
  it("normalizes GSC sc-domain, URL-prefix, and www hostnames consistently", () => {
    expect(normalizeHostname("sc-domain:www.NayaraEnergy.com")).toBe("nayaraenergy.com");
    expect(normalizeHostname("https://www.aureliadiagnostics.in/blog/")).toBe(
      "aureliadiagnostics.in"
    );
  });

  it("auto-matches multiple discovered GSC properties to GA4 properties", () => {
    const matched = autoMatchGoogleProperties(
      [
        { siteUrl: "sc-domain:nayaraenergy.com", permissionLevel: "siteOwner" },
        { siteUrl: "https://kestrelcloud.io/", permissionLevel: "siteFullUser" },
      ],
      [
        { propertyId: "properties/111", displayName: "Nayara Energy — Prod GA4" },
        { propertyId: "properties/222", displayName: "kestrelcloud.io Web" },
      ]
    );
    expect(matched).toHaveLength(2);
    expect(matched[0].matchedGa4PropertyId).toBe("properties/111");
    expect(matched[1].matchedGa4PropertyId).toBe("properties/222");
  });

  it("auto-matches multiple verified Bing sites to existing O+ sites", () => {
    const bing = autoMatchBingSites(
      [
        { url: "https://www.nayaraenergy.com/", isVerified: true },
        { url: "https://newbrand.in/", isVerified: true },
      ],
      [{ id: "site_nayara", hostname: "nayaraenergy.com" }]
    );
    expect(bing[0].matchedExistingSiteId).toBe("site_nayara");
    expect(bing[1].matchedExistingSiteId).toBeNull();
  });

  it("extracts hostnames from multi-domain Cloudflare JSON for automatic site routing", () => {
    const payload = JSON.stringify([
      {
        EdgeStartTimestamp: "2026-12-02T10:00:00Z",
        ClientRequestHost: "www.nayaraenergy.com",
        ClientRequestURI: "/station-locator",
        EdgeResponseStatus: 200,
        ClientRequestUserAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)",
      },
      {
        EdgeStartTimestamp: "2026-12-02T10:01:00Z",
        ClientRequestHost: "kestrelcloud.io",
        ClientRequestURI: "/pricing",
        EdgeResponseStatus: 200,
        ClientRequestUserAgent: "ClaudeBot/1.0",
      },
    ]);
    const res = parseServerLogPayload(payload, "CLOUDFLARE");
    expect(res.hits[0].host).toBe("nayaraenergy.com");
    expect(res.hits[1].host).toBe("kestrelcloud.io");
  });
});
