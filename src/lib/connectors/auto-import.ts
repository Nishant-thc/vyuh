import crypto from "crypto";
import { prisma } from "@/lib/db";
import {
  autoMatchGoogleProperties,
  normalizeHostname,
  type DiscoveredGa4Property,
  type DiscoveredGscProperty,
} from "@/lib/connectors/property-matcher";

/**
 * Automatically imports newly discovered GSC + GA4 properties for an organisation
 * whenever a Google account (primary or additional) is connected via OAuth.
 * Skips exact duplicate gscProperty entries and inferior http:// duplicates when
 * https:// or sc-domain: already exists for that hostname.
 */
export async function autoImportGoogleSitesForOrg(
  orgId: string,
  gscSites: DiscoveredGscProperty[],
  ga4Properties: DiscoveredGa4Property[]
): Promise<{ createdCount: number; skippedCount: number }> {
  const verifiedGsc = gscSites.filter((s) => s.permissionLevel !== "siteUnverifiedUser");
  if (verifiedGsc.length === 0) return { createdCount: 0, skippedCount: 0 };

  const existingSites = await prisma.site.findMany({
    where: { client: { orgId } },
    select: { id: true, gscProperty: true, hostname: true },
  });

  const existingProps = new Set(existingSites.map((s) => s.gscProperty.toLowerCase()));
  const strongHosts = new Set(
    existingSites
      .filter((s) => s.gscProperty.startsWith("https://") || s.gscProperty.startsWith("sc-domain:"))
      .map((s) => normalizeHostname(s.hostname))
  );

  const matched = autoMatchGoogleProperties(verifiedGsc, ga4Properties);
  let createdCount = 0;
  let skippedCount = 0;

  for (const item of matched) {
    const propLower = item.gscSiteUrl.toLowerCase();
    const isHttpOnly = propLower.startsWith("http://");

    if (existingProps.has(propLower)) {
      skippedCount++;
      continue;
    }
    if (isHttpOnly && strongHosts.has(item.hostname)) {
      skippedCount++;
      continue;
    }

    const baseSlug = item.hostname.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "site";
    const slugCollision = await prisma.client.findUnique({ where: { slug: baseSlug }, select: { id: true } });
    const slug = slugCollision ? `${baseSlug}-${crypto.randomBytes(2).toString("hex")}` : baseSlug;

    await prisma.client.create({
      data: {
        orgId,
        name: item.suggestedClientName,
        slug,
        industry: "General",
        sites: {
          create: {
            hostname: item.hostname,
            gscProperty: item.gscSiteUrl,
            ga4Property: item.matchedGa4PropertyId,
            syncStatus: "HEALTHY",
          },
        },
      },
    });

    existingProps.add(propLower);
    if (!isHttpOnly) strongHosts.add(item.hostname);
    createdCount++;
  }

  return { createdCount, skippedCount };
}
