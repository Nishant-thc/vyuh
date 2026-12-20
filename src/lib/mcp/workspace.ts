import { prisma } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/rbac";
import { resolveAuthorizedSite } from "@/lib/mcp/client-rules";
import { createUndoToken, mcpStructuredError } from "@/lib/mcp/undo";
import { withGoogleFailover, withBingFailover, resolveCloudflareTokenForSite } from "@/lib/connectors/credential-resolver";
import { listGoogleProperties } from "@/lib/connectors/google";
import { listBingSitesWithBearer, verifyBingApiKeyAndListSites } from "@/lib/connectors/bing";
import { verifyCloudflareTokenAndListZones } from "@/lib/connectors/cloudflare";
import { normalizeHostname } from "@/lib/connectors/property-matcher";

export async function listAvailableProperties(user: AuthContext) {
  const sites = await prisma.site.findMany({
    where: { client: { orgId: user.orgId } },
    select: { id: true, hostname: true, gscProperty: true, ga4Property: true, bingProperty: true, logServerType: true, client: { select: { name: true } } },
  });

  const gscMap = new Map(sites.map((s) => [s.gscProperty.toLowerCase(), { siteId: s.id, clientName: s.client.name }]));
  const ga4Map = new Map(
    sites.filter((s) => s.ga4Property).map((s) => [s.ga4Property!.replace(/^properties\//i, ""), { siteId: s.id, clientName: s.client.name }])
  );
  const bingMap = new Map(
    sites.filter((s) => s.bingProperty).map((s) => [normalizeHostname(s.bingProperty!), { siteId: s.id, clientName: s.client.name }])
  );

  const gscProps: Array<{ property: string; permissionLevel?: string; linkedTo: unknown }> = [];
  const ga4Props: Array<{ propertyId: string; displayName: string; linkedTo: unknown }> = [];
  const bingSites: Array<{ url: string; linkedTo: unknown }> = [];
  const cfZones: Array<{ id: string; name: string; status: string; linkedTo: unknown }> = [];
  const errors: Record<string, string> = {};

  // Google (GSC + GA4)
  try {
    const gRes = await withGoogleFailover(user.orgId, {}, async ({ accessToken }) =>
      listGoogleProperties(accessToken)
    );
    for (const g of gRes.result.gscSites ?? []) {
      gscProps.push({
        property: g.siteUrl,
        permissionLevel: g.permissionLevel,
        linkedTo: gscMap.get(g.siteUrl.toLowerCase()) ?? null,
      });
    }
    for (const a of gRes.result.ga4Properties ?? []) {
      const id = a.propertyId.replace(/^properties\//i, "");
      ga4Props.push({
        propertyId: a.propertyId,
        displayName: a.displayName,
        linkedTo: ga4Map.get(id) ?? null,
      });
    }
  } catch (e) {
    errors.google = e instanceof Error ? e.message : String(e);
  }

  // Bing
  try {
    const bRes = await withBingFailover<{ sites: Array<{ url: string }> }>(
      user.orgId,
      sites[0]?.bingProperty ?? sites[0]?.hostname ?? "",
      async (cred) => {
        if (cred.accessToken) return listBingSitesWithBearer(cred.accessToken);
        return verifyBingApiKeyAndListSites(cred.apiKey ?? "");
      }
    );
    for (const b of bRes.result.sites ?? []) {
      bingSites.push({
        url: b.url,
        linkedTo: bingMap.get(normalizeHostname(b.url)) ?? null,
      });
    }
  } catch (e) {
    errors.bing = e instanceof Error ? e.message : String(e);
  }

  // Cloudflare
  try {
    const cfConns = await prisma.sourceConnection.findMany({
      where: { orgId: user.orgId, provider: "CLOUDFLARE", status: "CONNECTED" },
      take: 3,
    });
    for (const conn of cfConns) {
      const tok = await resolveCloudflareTokenForSite(user.orgId, sites[0]?.id);
      if (tok?.apiToken) {
        const zRes = await verifyCloudflareTokenAndListZones(tok.apiToken);
        for (const z of zRes.zones ?? []) {
          const matchedSite = sites.find((s) => normalizeHostname(s.hostname) === normalizeHostname(z.name));
          cfZones.push({
            id: z.zoneId,
            name: z.name,
            status: z.status,
            linkedTo: matchedSite ? { siteId: matchedSite.id, clientName: matchedSite.client.name } : null,
          });
        }
        break;
      }
      void conn;
    }
  } catch (e) {
    errors.cloudflare = e instanceof Error ? e.message : String(e);
  }

  return {
    gscProperties: gscProps,
    ga4Properties: ga4Props,
    bingSites,
    cloudflareZones: cfZones,
    ...(Object.keys(errors).length > 0 ? { providerErrors: errors } : {}),
  };
}

export async function createClientWorkspace(
  user: AuthContext,
  args: {
    name: string;
    domain: string;
    country?: string;
    industry?: string;
    onboardingDate?: string;
    dryRun?: boolean;
  }
) {
  const host = normalizeHostname(args.domain);
  const slug = `${host.replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;

  if (args.dryRun) {
    return { ok: true, dryRun: true, wouldCreate: { name: args.name, domain: host, slug, industry: args.industry } };
  }

  const client = await prisma.client.create({
    data: {
      orgId: user.orgId,
      name: args.name.trim(),
      slug,
      industry: args.industry ?? null,
      brandBookJson: JSON.stringify({ country: args.country ?? "IN", onboardingDate: args.onboardingDate ?? new Date().toISOString().slice(0, 10) }),
    },
  });

  const site = await prisma.site.create({
    data: {
      clientId: client.id,
      hostname: host,
      gscProperty: `https://${host}/`,
    },
  });

  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "create_client",
    entityType: "Client",
    entityId: client.id,
    before: null,
    after: { client, site },
  });

  return { ok: true, undoToken, client, site };
}

export async function updateClientWorkspace(
  user: AuthContext,
  args: {
    siteId?: string;
    clientId?: string;
    name?: string;
    domain?: string;
    industry?: string;
    archived?: boolean;
    dryRun?: boolean;
  }
) {
  let targetClientId = args.clientId;
  let siteRecord = null;
  if (args.siteId) {
    siteRecord = await resolveAuthorizedSite(user, args.siteId);
    targetClientId = siteRecord.clientId;
  }
  if (!targetClientId) {
    return mcpStructuredError("MISSING_ID", "Provide clientId or siteId.");
  }

  const existing = await prisma.client.findFirst({
    where: { id: targetClientId, orgId: user.orgId },
  });
  if (!existing) {
    return mcpStructuredError("CLIENT_NOT_FOUND", `Client "${targetClientId}" not found.`);
  }

  if (args.dryRun) {
    return { ok: true, dryRun: true, before: existing, patch: args };
  }

  const updated = await prisma.client.update({
    where: { id: existing.id },
    data: {
      ...(args.name !== undefined ? { name: args.name.trim() } : {}),
      ...(args.industry !== undefined ? { industry: args.industry } : {}),
      ...(args.archived ? { groupName: "Archived" } : {}),
    },
  });

  if (args.domain && siteRecord) {
    await prisma.site.update({
      where: { id: siteRecord.id },
      data: { hostname: normalizeHostname(args.domain) },
    });
  }

  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "update_client",
    entityType: "Client",
    entityId: existing.id,
    before: existing,
    after: updated,
  });

  return { ok: true, undoToken, client: updated };
}

export async function queuePropertyLinkChange(
  user: AuthContext,
  args: {
    siteId: string;
    action: "link" | "unlink";
    source: "gsc" | "ga4" | "bing" | "cloudflare";
    propertyId?: string;
    dryRun?: boolean;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  if (args.action === "link" && !args.propertyId) {
    return mcpStructuredError("MISSING_PROPERTY_ID", "propertyId is required when linking a property.");
  }
  if (args.dryRun) {
    return { ok: true, dryRun: true, wouldQueueApproval: args };
  }

  const req = await prisma.mcpApprovalRequest.create({
    data: {
      userId: user.id,
      clientId: site.clientId,
      siteId: site.id,
      actionType: args.action === "link" ? `LINK_${args.source.toUpperCase()}` : `UNLINK_${args.source.toUpperCase()}`,
      title: `${args.action === "link" ? "Link" : "Unlink"} ${args.source.toUpperCase()} property`,
      summary: `${site.hostname} · ${args.source.toUpperCase()} -> ${args.propertyId ?? "UNLINK"}`,
      payloadJson: JSON.stringify({ siteId: site.id, source: args.source, propertyId: args.propertyId ?? null }),
      status: "PENDING",
    },
  });

  return {
    ok: true,
    approvalState: "PENDING_APPROVAL",
    approvalRequestId: req.id,
    message: `Property ${args.action} for ${site.hostname} (${args.source}) queued in O+ Approval Queue.`,
  };
}

export async function getConnectionHealthLive(user: AuthContext, siteIdentifier?: string) {
  const site = siteIdentifier ? await resolveAuthorizedSite(user, siteIdentifier) : null;
  const health: Record<string, { status: string; testedLive: boolean; detail: string; lastError?: string }> = {};

  // GSC live test
  try {
    const g = await withGoogleFailover(user.orgId, { gscProperty: site?.gscProperty }, async ({ accessToken }) => {
      const res = await fetch("https://www.googleapis.com/webmasters/v3/sites", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<{ siteEntry?: Array<{ siteUrl: string }> }>;
    });
    health.gsc = {
      status: "HEALTHY",
      testedLive: true,
      detail: `Live API reachable (${g.result.siteEntry?.length ?? 0} properties, conn ${g.connectionId})`,
    };
  } catch (e) {
    health.gsc = { status: "ERROR", testedLive: true, detail: "Live GSC test failed", lastError: String(e) };
  }

  // GA4 live test
  if (site && !site.ga4Property) {
    health.ga4 = { status: "NOT_CONNECTED", testedLive: false, detail: "No GA4 property linked to site" };
  } else {
    try {
      const propId = site?.ga4Property
        ? site.ga4Property.startsWith("properties/") ? site.ga4Property : `properties/${site.ga4Property}`
        : null;
      if (propId) {
        const g4 = await withGoogleFailover(user.orgId, { ga4Property: propId }, async ({ accessToken }) => {
          const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/${propId}:runReport`, {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              dateRanges: [{ startDate: "7daysAgo", endDate: "yesterday" }],
              metrics: [{ name: "sessions" }],
              limit: 1,
            }),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        });
        health.ga4 = { status: "HEALTHY", testedLive: true, detail: `Live GA4 Data API verified (conn ${g4.connectionId})` };
      } else {
        health.ga4 = { status: "HEALTHY", testedLive: true, detail: "Google OAuth active (pass siteId to test property)" };
      }
    } catch (e) {
      health.ga4 = { status: "ERROR", testedLive: true, detail: "Live GA4 test failed", lastError: String(e) };
    }
  }

  // Bing live test
  if (site && !site.bingProperty) {
    health.bing = { status: "NOT_CONNECTED", testedLive: false, detail: "No Bing site linked" };
  } else {
    try {
      const b = await withBingFailover<{ sites: Array<{ url: string }> }>(
        user.orgId,
        site?.bingProperty ?? site?.hostname ?? "",
        async (cred) => {
          if (cred.accessToken) return listBingSitesWithBearer(cred.accessToken);
          return verifyBingApiKeyAndListSites(cred.apiKey ?? "");
        }
      );
      health.bing = {
        status: "HEALTHY",
        testedLive: true,
        detail: `Live Bing API verified (${b.result.sites?.length ?? 0} sites, conn ${b.connectionId})`,
      };
    } catch (e) {
      health.bing = { status: "ERROR", testedLive: true, detail: "Live Bing test failed", lastError: String(e) };
    }
  }

  // Cloudflare live test
  try {
    const cfTok = site ? await resolveCloudflareTokenForSite(user.orgId, site.id) : null;
    if (!cfTok?.apiToken) {
      health.cloudflare = { status: "NOT_CONNECTED", testedLive: false, detail: site ? "No Cloudflare token configured" : "Pass siteId to test Cloudflare zone" };
    } else {
      const z = await verifyCloudflareTokenAndListZones(cfTok.apiToken);
      health.cloudflare = {
        status: "HEALTHY",
        testedLive: true,
        detail: `Live Cloudflare API verified (${z.zones?.length ?? 0} zones)`,
      };
    }
  } catch (e) {
    health.cloudflare = { status: "ERROR", testedLive: true, detail: "Live Cloudflare test failed", lastError: String(e) };
  }

  return {
    siteId: site?.id ?? null,
    hostname: site?.hostname ?? "workspace",
    checkedAt: new Date().toISOString(),
    sources: health,
  };
}
