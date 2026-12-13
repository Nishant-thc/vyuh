/**
 * Multi-Property Hostname Normalizer & Auto-Matcher
 * Automatically pairs GSC properties, GA4 properties, Bing verified sites,
 * and incoming multi-domain server log hostnames.
 */

export function normalizeHostname(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^sc-domain:/, "")
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
}

export function deriveBrandTermFromHostname(hostname: string): string {
  const clean = normalizeHostname(hostname);
  const firstLabel = clean.split(".")[0] ?? clean;
  return firstLabel.replace(/[-_]+/g, " ").trim();
}

export function deriveClientNameFromHostname(hostname: string): string {
  const brand = deriveBrandTermFromHostname(hostname);
  return brand
    .split(" ")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export interface DiscoveredGscProperty {
  siteUrl: string;
  permissionLevel: string;
  accountEmail?: string;
}

export interface DiscoveredGa4Property {
  propertyId: string;
  displayName: string;
  accountName?: string;
  accountEmail?: string;
}

export interface MatchedGoogleProperty {
  gscSiteUrl: string;
  hostname: string;
  suggestedClientName: string;
  suggestedBrandTerm: string;
  matchedGa4PropertyId: string | null;
  matchedGa4DisplayName: string | null;
}

/**
 * Matches each discovered GSC property to the best GA4 property by hostname/brand similarity.
 */
export function autoMatchGoogleProperties(
  gscSites: DiscoveredGscProperty[],
  ga4Properties: DiscoveredGa4Property[]
): MatchedGoogleProperty[] {
  const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

  return gscSites.map((gsc) => {
    const hostname = normalizeHostname(gsc.siteUrl);
    const brand = deriveBrandTermFromHostname(hostname);
    const brandCompact = compact(brand);

    const exactOrContains = ga4Properties.find((p) => {
      const nameNorm = normalizeHostname(p.displayName);
      const nameCompact = compact(p.displayName);
      return (
        nameNorm.includes(hostname) ||
        hostname.includes(nameNorm) ||
        (brandCompact.length >= 3 && nameCompact.includes(brandCompact))
      );
    });

    return {
      gscSiteUrl: gsc.siteUrl,
      hostname,
      suggestedClientName: deriveClientNameFromHostname(hostname),
      suggestedBrandTerm: brand,
      matchedGa4PropertyId: exactOrContains?.propertyId ?? null,
      matchedGa4DisplayName: exactOrContains?.displayName ?? null,
    };
  });
}

export interface MatchedBingSite {
  bingUrl: string;
  hostname: string;
  isVerified: boolean;
  matchedExistingSiteId: string | null;
}

/**
 * Matches verified Bing Webmaster sites against already-imported O+ sites by normalized hostname.
 */
export function autoMatchBingSites(
  bingSites: Array<{ url: string; isVerified: boolean }>,
  existingSites: Array<{ id: string; hostname: string }>
): MatchedBingSite[] {
  const byHost = new Map<string, string>();
  for (const s of existingSites) {
    byHost.set(normalizeHostname(s.hostname), s.id);
  }

  return bingSites.map((b) => {
    const hostname = normalizeHostname(b.url);
    return {
      bingUrl: b.url,
      hostname,
      isVerified: b.isVerified,
      matchedExistingSiteId: byHost.get(hostname) ?? null,
    };
  });
}
