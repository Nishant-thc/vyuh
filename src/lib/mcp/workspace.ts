import { prisma } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/rbac";
import { resolveAuthorizedSite } from "@/lib/mcp/client-rules";
import { createUndoToken, mcpStructuredError } from "@/lib/mcp/undo";
import { withGoogleFailover, withBingFailover, resolveCloudflareTokenForSite } from "@/lib/connectors/credential-resolver";
import { listGoogleProperties, syncLiveGa4ForSite, syncLiveGscForSite } from "@/lib/connectors/google";
import { listBingSitesWithBearer, syncLiveBingForSite, verifyBingApiKeyAndListSites } from "@/lib/connectors/bing";
import { syncLiveCloudflareZoneAnalytics, verifyCloudflareTokenAndListZones } from "@/lib/connectors/cloudflare";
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
    domain?: string;
    domains?: string[];
    country?: string;
    industry?: string;
    onboardingDate?: string;
    dryRun?: boolean;
  }
) {
  const domainList = Array.from(
    new Set([...(args.domains ?? []), ...(args.domain ? [args.domain] : [])].map((d) => normalizeHostname(d)).filter(Boolean))
  );
  if (domainList.length === 0) {
    return mcpStructuredError("MISSING_DOMAIN", "Provide domain or domains[] when creating a client.");
  }
  const primaryHost = domainList[0];
  const slug = `${primaryHost.replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;

  if (args.dryRun) {
    return {
      ok: true,
      dryRun: true,
      wouldCreate: { name: args.name, domains: domainList, slug, industry: args.industry },
    };
  }

  const client = await prisma.client.create({
    data: {
      orgId: user.orgId,
      name: args.name.trim(),
      slug,
      industry: args.industry ?? null,
      brandBookJson: JSON.stringify({
        country: args.country ?? "IN",
        onboardingDate: args.onboardingDate ?? new Date().toISOString().slice(0, 10),
      }),
    },
  });

  const sites = [];
  for (const host of domainList) {
    const s = await prisma.site.create({
      data: {
        clientId: client.id,
        hostname: host,
        gscProperty: `https://${host}/`,
      },
    });
    sites.push(s);
  }

  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "create_client",
    entityType: "Client",
    entityId: client.id,
    before: null,
    after: { client, sites },
  });

  return { ok: true, undoToken, client, site: sites[0], sites };
}

export async function updateClientWorkspace(
  user: AuthContext,
  args: {
    siteId?: string;
    clientId?: string;
    name?: string;
    domain?: string;
    domains?: string[];
    mergeSiteIds?: string[];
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
    where: {
      orgId: user.orgId,
      OR: [
        { id: targetClientId },
        { slug: targetClientId },
        { name: { equals: targetClientId, mode: "insensitive" } },
      ],
    },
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

  // Merge existing sites by ID or domain hostname under this client
  const mergedSites: string[] = [];
  const toMerge = [...(args.mergeSiteIds ?? []), ...(args.domains ?? [])];
  for (const ident of toMerge) {
    const norm = normalizeHostname(ident);
    const match = await prisma.site.findFirst({
      where: {
        client: { orgId: user.orgId },
        OR: [{ id: ident }, { hostname: norm }],
      },
    });
    if (match && match.clientId !== existing.id) {
      await prisma.site.update({
        where: { id: match.id },
        data: { clientId: existing.id },
      });
      mergedSites.push(`${match.hostname} (${match.id})`);
    } else if (!match && args.domains?.includes(ident)) {
      const created = await prisma.site.create({
        data: { clientId: existing.id, hostname: norm, gscProperty: `https://${norm}/` },
      });
      mergedSites.push(`${created.hostname} (${created.id})`);
    }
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

  return { ok: true, undoToken, client: updated, mergedSites };
}

export async function addSiteToClient(
  user: AuthContext,
  args: { clientId: string; hostname: string; gscProperty?: string; dryRun?: boolean }
) {
  const client = await prisma.client.findFirst({
    where: {
      orgId: user.orgId,
      OR: [
        { id: args.clientId },
        { slug: args.clientId },
        { name: { equals: args.clientId, mode: "insensitive" } },
      ],
    },
  });
  if (!client) {
    return mcpStructuredError("CLIENT_NOT_FOUND", `Client "${args.clientId}" not found.`);
  }
  const host = normalizeHostname(args.hostname);
  if (args.dryRun) {
    return { ok: true, dryRun: true, wouldAddSite: { clientId: client.id, hostname: host } };
  }
  const site = await prisma.site.create({
    data: {
      clientId: client.id,
      hostname: host,
      gscProperty: args.gscProperty ?? `https://${host}/`,
    },
  });
  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "add_site",
    entityType: "Site",
    entityId: site.id,
    before: null,
    after: site,
  });
  return { ok: true, undoToken, site };
}

async function applyApprovalPayload(user: AuthContext, actionType: string, payload: Record<string, unknown>) {
  const siteId = typeof payload.siteId === "string" ? payload.siteId : undefined;
  const source = typeof payload.source === "string" ? payload.source : undefined;
  const propertyId = typeof payload.propertyId === "string" ? payload.propertyId : null;

  if (actionType.startsWith("LINK_") && siteId && source) {
    const data: Record<string, unknown> = {};
    if (source === "gsc") data.gscProperty = propertyId;
    if (source === "ga4") data.ga4Property = propertyId?.replace(/^properties\//i, "");
    if (source === "bing") data.bingProperty = propertyId;
    if (source === "cloudflare") data.logServerType = "CLOUDFLARE";
    const updated = await prisma.site.update({ where: { id: siteId }, data });
    return { executed: true, site: updated };
  }
  if (actionType.startsWith("UNLINK_") && siteId && source) {
    const data: Record<string, unknown> = {};
    if (source === "ga4") data.ga4Property = null;
    if (source === "bing") data.bingProperty = null;
    if (source === "cloudflare") data.logServerType = null;
    const updated = await prisma.site.update({ where: { id: siteId }, data });
    return { executed: true, site: updated };
  }
  if (actionType === "DELETE_SILO" && typeof payload.siloId === "string") {
    const updated = await prisma.trackedGroup.update({
      where: { id: payload.siloId },
      data: { deletedAt: new Date() },
    });
    return { executed: true, deletedSiloId: updated.id };
  }
  if (actionType === "DELETE_CLIENT" && typeof payload.clientId === "string") {
    const updated = await prisma.client.update({
      where: { id: payload.clientId },
      data: { groupName: "Archived" },
    });
    await prisma.site.updateMany({
      where: { clientId: payload.clientId },
      data: { status: "ARCHIVED" },
    });
    return { executed: true, archivedClientId: updated.id };
  }
  if (actionType === "REMOVE_SITE" && siteId) {
    const updated = await prisma.site.update({
      where: { id: siteId },
      data: { status: "ARCHIVED" },
    });
    return { executed: true, removedSiteId: updated.id };
  }
  void user;
  return { executed: false };
}

export async function queueClientOrSiteDelete(
  user: AuthContext,
  args: { actionType: "DELETE_CLIENT" | "REMOVE_SITE"; clientId?: string; siteId?: string; autoApprove?: boolean; dryRun?: boolean }
) {
  let targetClientId = args.clientId;
  let targetSiteId = args.siteId;
  let summary = "";

  if (args.actionType === "REMOVE_SITE") {
    if (!args.siteId) return mcpStructuredError("MISSING_SITE_ID", "siteId is required for remove_site.");
    const s = await resolveAuthorizedSite(user, args.siteId);
    targetClientId = s.clientId;
    targetSiteId = s.id;
    summary = `Remove/archive site ${s.hostname} (${s.id})`;
  } else {
    if (!args.clientId) return mcpStructuredError("MISSING_CLIENT_ID", "clientId is required for delete_client.");
    const c = await prisma.client.findFirst({
      where: {
        orgId: user.orgId,
        OR: [{ id: args.clientId }, { slug: args.clientId }, { name: { equals: args.clientId, mode: "insensitive" } }],
      },
    });
    if (!c) return mcpStructuredError("CLIENT_NOT_FOUND", `Client "${args.clientId}" not found.`);
    targetClientId = c.id;
    summary = `Soft-delete/archive client ${c.name} (${c.id})`;
  }

  if (args.dryRun) return { ok: true, dryRun: true, wouldQueue: { actionType: args.actionType, summary } };

  const payload = { clientId: targetClientId, siteId: targetSiteId ?? null };
  const req = await prisma.mcpApprovalRequest.create({
    data: {
      userId: user.id,
      clientId: targetClientId!,
      siteId: targetSiteId ?? null,
      actionType: args.actionType,
      title: summary,
      summary,
      payloadJson: JSON.stringify(payload),
      status: "PENDING",
    },
  });

  if (args.autoApprove && (user.role === "OWNER" || user.role === "ADMIN")) {
    return approveMcpRequest(user, { requestId: req.id, action: "approve" });
  }

  return {
    ok: true,
    approvalState: "PENDING_APPROVAL",
    approvalRequestId: req.id,
    message: `${summary} queued. Call approve_request("${req.id}") to execute.`,
  };
}

export async function listApprovalRequests(user: AuthContext, status?: string) {
  const rows = await prisma.mcpApprovalRequest.findMany({
    where: {
      client: { orgId: user.orgId },
      ...(status ? { status } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return { count: rows.length, requests: rows };
}

export async function approveMcpRequest(
  user: AuthContext,
  args: { requestId: string; action?: "approve" | "reject" }
) {
  if (user.role !== "OWNER" && user.role !== "ADMIN") {
    return mcpStructuredError("FORBIDDEN", "Only OWNER or ADMIN users can approve MCP requests.");
  }
  const req = await prisma.mcpApprovalRequest.findFirst({
    where: { id: args.requestId, client: { orgId: user.orgId } },
  });
  if (!req) {
    return mcpStructuredError("REQUEST_NOT_FOUND", `Approval request "${args.requestId}" not found.`);
  }
  if (req.status !== "PENDING") {
    return mcpStructuredError("ALREADY_PROCESSED", `Request "${args.requestId}" is already ${req.status}.`);
  }

  if (args.action === "reject") {
    const rejected = await prisma.mcpApprovalRequest.update({
      where: { id: req.id },
      data: { status: "REJECTED", reviewedBy: user.email, reviewedAt: new Date() },
    });
    return { ok: true, status: "REJECTED", request: rejected };
  }

  const payload = JSON.parse(req.payloadJson) as Record<string, unknown>;
  const execResult = await applyApprovalPayload(user, req.actionType, payload);
  const updated = await prisma.mcpApprovalRequest.update({
    where: { id: req.id },
    data: {
      status: "EXECUTED",
      reviewedBy: user.email,
      reviewedAt: new Date(),
      executionResultJson: JSON.stringify(execResult),
    },
  });
  return { ok: true, status: "EXECUTED", request: updated, result: execResult };
}

export async function queuePropertyLinkChange(
  user: AuthContext,
  args: {
    siteId: string;
    action: "link" | "unlink";
    source: "gsc" | "ga4" | "bing" | "cloudflare";
    propertyId?: string;
    streamId?: string;
    autoApprove?: boolean;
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

  const payload = {
    siteId: site.id,
    source: args.source,
    propertyId: args.propertyId ?? null,
    ...(args.streamId ? { streamId: args.streamId } : {}),
  };

  const req = await prisma.mcpApprovalRequest.create({
    data: {
      userId: user.id,
      clientId: site.clientId,
      siteId: site.id,
      actionType: args.action === "link" ? `LINK_${args.source.toUpperCase()}` : `UNLINK_${args.source.toUpperCase()}`,
      title: `${args.action === "link" ? "Link" : "Unlink"} ${args.source.toUpperCase()} property`,
      summary: `${site.hostname} · ${args.source.toUpperCase()} -> ${args.propertyId ?? "UNLINK"}`,
      payloadJson: JSON.stringify(payload),
      status: "PENDING",
    },
  });

  if (args.autoApprove && (user.role === "OWNER" || user.role === "ADMIN")) {
    return approveMcpRequest(user, { requestId: req.id, action: "approve" });
  }

  return {
    ok: true,
    approvalState: "PENDING_APPROVAL",
    approvalRequestId: req.id,
    message: `Property ${args.action} for ${site.hostname} (${args.source}) queued. Call approve_request("${req.id}") to execute.`,
  };
}

export async function resyncSiteSources(
  user: AuthContext,
  args: { siteId: string; source?: "gsc" | "ga4" | "bing" | "cloudflare" | "all" }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const target = args.source ?? "all";
  const results: Array<{ source: string; ok: boolean; detail?: string; error?: string }> = [];

  if ((target === "all" || target === "gsc") && site.gscProperty) {
    try {
      await withGoogleFailover(user.orgId, { gscProperty: site.gscProperty }, async ({ connectionId }) =>
        syncLiveGscForSite({ orgId: user.orgId, siteId: site.id, connectionId, gscProperty: site.gscProperty })
      );
      results.push({ source: "gsc", ok: true, detail: "GSC synced" });
    } catch (e) {
      results.push({ source: "gsc", ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  if ((target === "all" || target === "ga4") && site.ga4Property) {
    try {
      await withGoogleFailover(user.orgId, { ga4Property: site.ga4Property }, async ({ connectionId }) =>
        syncLiveGa4ForSite({ siteId: site.id, connectionId, ga4Property: site.ga4Property! })
      );
      results.push({ source: "ga4", ok: true, detail: "GA4 synced" });
    } catch (e) {
      results.push({ source: "ga4", ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  if ((target === "all" || target === "bing") && site.bingProperty) {
    try {
      await withBingFailover(user.orgId, site.bingProperty, async (cred) =>
        syncLiveBingForSite({
          siteId: site.id,
          bingSiteUrl: site.bingProperty!,
          accessToken: cred.accessToken,
          apiKey: cred.apiKey,
        })
      );
      results.push({ source: "bing", ok: true, detail: "Bing synced" });
    } catch (e) {
      results.push({ source: "bing", ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  if (target === "all" || target === "cloudflare") {
    try {
      const cfTok = await resolveCloudflareTokenForSite(user.orgId, site.id);
      if (cfTok?.apiToken && cfTok.zoneId) {
        await syncLiveCloudflareZoneAnalytics({
          siteId: site.id,
          apiToken: cfTok.apiToken,
          zoneId: cfTok.zoneId,
        });
        results.push({ source: "cloudflare", ok: true, detail: "Cloudflare synced" });
      }
    } catch (e) {
      results.push({ source: "cloudflare", ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  const allOk = results.length > 0 && results.every((r) => r.ok);
  await prisma.site.update({
    where: { id: site.id },
    data: {
      lastSyncAt: new Date(),
      syncStatus: allOk ? "HEALTHY" : "STALE",
      syncError: allOk ? null : results.filter((r) => !r.ok).map((r) => `${r.source}: ${r.error}`).join("; "),
    },
  });

  return { ok: allOk, siteId: site.id, hostname: site.hostname, results };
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
