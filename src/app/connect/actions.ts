"use server";

import crypto from "crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from "@/lib/crypto";
import {
  createUserSession,
  destroyCurrentSession,
} from "@/lib/auth/session";
import {
  assertPermission,
  assertSiteAccess,
  getCurrentUser,
} from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import {
  getFreshGoogleAccessToken,
  listGoogleProperties,
  syncLiveGa4ForSite,
  syncLiveGscForSite,
} from "@/lib/connectors/google";
import {
  syncLiveBingForSite,
  verifyBingApiKeyAndListSites,
} from "@/lib/connectors/bing";
import {
  deriveBrandTermFromHostname,
  deriveClientNameFromHostname,
  normalizeHostname,
} from "@/lib/connectors/property-matcher";
import { fetchAndStoreLiveCrux } from "@/lib/connectors/crux";
import {
  syncLiveCloudflareZoneAnalytics,
  verifyCloudflareTokenAndListZones,
} from "@/lib/connectors/cloudflare";

export async function signUpAction(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const agencyName = String(formData.get("agencyName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!name || !email || password.length < 8) {
    redirect(
      `/signup?error=${encodeURIComponent(
        "Name, valid email, and password (min 8 chars) are required."
      )}`
    );
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    redirect(
      `/signup?error=${encodeURIComponent("An account with this email already exists.")}`
    );
  }

  const slugBase = (agencyName || name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const slug = `${slugBase || "agency"}-${crypto.randomBytes(3).toString("hex")}`;

  const org = await prisma.organisation.create({
    data: {
      name: agencyName || `${name}'s Workspace`,
      slug,
    },
  });

  const user = await prisma.user.create({
    data: {
      orgId: org.id,
      email,
      name,
      title: "Account Owner",
      passwordHash: hashPassword(password),
      role: "OWNER",
      status: "ACTIVE",
    },
  });

  await createUserSession(user.id);
  redirect("/connect?welcome=1");
}

export async function signInAction(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
    redirect(
      `/login?error=${encodeURIComponent("Invalid email or password.")}`
    );
  }
  if (user.status !== "ACTIVE") {
    redirect(
      `/login?error=${encodeURIComponent("This account has been revoked.")}`
    );
  }

  await createUserSession(user.id);
  redirect("/");
}

export async function signOutAction() {
  await destroyCurrentSession();
  redirect("/login");
}

export async function createClientAndSiteAction(input: {
  clientName: string;
  hostname: string;
  gscProperty?: string;
  ga4Property?: string;
  bingProperty?: string;
  brandedTerms?: string;
}) {
  const user = await getCurrentUser();
  assertPermission(user, "manage_sources");

  const cleanHost = input.hostname
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
  if (!cleanHost) throw new Error("Valid website hostname is required.");

  const slug = `${cleanHost.replace(/[^a-z0-9]+/g, "-")}-${crypto
    .randomBytes(2)
    .toString("hex")}`;
  const rawLogToken = `oplus_log_${crypto.randomBytes(20).toString("hex")}`;

  const brandedTerms = (input.brandedTerms ?? "")
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  const client = await prisma.client.create({
    data: {
      orgId: user.orgId,
      name: input.clientName.trim() || cleanHost,
      slug,
      groupName: "Connected Accounts",
      brandedTermsJson: JSON.stringify(
        brandedTerms.length > 0 ? brandedTerms : [cleanHost.split(".")[0]]
      ),
      isDemo: false,
    },
  });

  const site = await prisma.site.create({
    data: {
      clientId: client.id,
      hostname: cleanHost,
      gscProperty: input.gscProperty?.trim() || `sc-domain:${cleanHost}`,
      ga4Property: input.ga4Property?.trim() || null,
      bingProperty: input.bingProperty?.trim() || `https://${cleanHost}/`,
      syncStatus: "HEALTHY",
      logIngestTokenHash: sha256Hex(rawLogToken),
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId: client.id,
    channel: "UI",
    action: "REAL_SITE_CREATED",
    target: site.id,
    metadata: { hostname: cleanHost },
  });

  revalidatePath("/");
  revalidatePath("/connect");
  return { siteId: site.id, clientId: client.id, rawLogToken };
}

export async function generateSiteLogTokenAction(siteId: string) {
  const user = await getCurrentUser();
  const { clientId } = await assertSiteAccess(user, siteId, "manage_sources");

  const rawLogToken = `oplus_log_${crypto.randomBytes(20).toString("hex")}`;
  await prisma.site.update({
    where: { id: siteId },
    data: { logIngestTokenHash: sha256Hex(rawLogToken) },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: "LOG_INGEST_TOKEN_ROTATED",
    target: siteId,
  });

  revalidatePath("/connect");
  return { rawLogToken };
}

export async function connectBingApiKeyAction(apiKey: string) {
  const user = await getCurrentUser();
  assertPermission(user, "manage_sources");

  const verified = await verifyBingApiKeyAndListSites(apiKey);
  const encrypted = encryptSecret(JSON.stringify({ apiKey: apiKey.trim() }));

  await prisma.sourceConnection.create({
    data: {
      orgId: user.orgId,
      provider: "BING",
      accountEmail: `bing-webmaster (${verified.sites.length} sites)`,
      scopes: "webmaster:read",
      status: "CONNECTED",
      lastSuccessAt: new Date(),
      tokenEncryptedRef: `aes256gcm://db/bing/${user.id}`,
      encryptedCredentials: encrypted,
      metadataJson: JSON.stringify(verified),
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    channel: "UI",
    action: "BING_API_KEY_CONNECTED",
    metadata: { verifiedSitesCount: verified.sites.length },
  });

  revalidatePath("/connect");
  return verified;
}

export async function syncSiteLiveSourceAction(
  siteId: string,
  source: "GSC" | "GA4" | "BING" | "CRUX"
) {
  const user = await getCurrentUser();
  await assertSiteAccess(user, siteId, "manage_sources");

  const site = await prisma.site.findUniqueOrThrow({ where: { id: siteId } });

  if (source === "CRUX") {
    const res = await fetchAndStoreLiveCrux({
      siteId: site.id,
      hostname: site.hostname,
    });
    revalidatePath(`/sites/${siteId}`);
    return res;
  }

  if (source === "GSC" || source === "GA4") {
    const conn = await prisma.sourceConnection.findFirst({
      where: { orgId: user.orgId, provider: "GOOGLE", status: "CONNECTED" },
      orderBy: { updatedAt: "desc" },
    });
    if (!conn) {
      throw new Error("Connect a Google account first before syncing GSC or GA4.");
    }
    if (source === "GSC") {
      const res = await syncLiveGscForSite({
        orgId: user.orgId,
        siteId: site.id,
        connectionId: conn.id,
        gscProperty: site.gscProperty,
      });
      revalidatePath(`/sites/${siteId}`);
      return res;
    } else {
      if (!site.ga4Property) {
        throw new Error("No GA4 property ID mapped for this site.");
      }
      const res = await syncLiveGa4ForSite({
        siteId: site.id,
        connectionId: conn.id,
        ga4Property: site.ga4Property,
      });
      revalidatePath(`/sites/${siteId}/ga4`);
      return res;
    }
  }

  if (source === "BING") {
    const conn = await prisma.sourceConnection.findFirst({
      where: { orgId: user.orgId, provider: "BING", status: "CONNECTED" },
      orderBy: { updatedAt: "desc" },
    });
    if (!conn || !conn.encryptedCredentials) {
      throw new Error("Connect a Bing Webmaster API key first.");
    }
    const { apiKey } = JSON.parse(decryptSecret(conn.encryptedCredentials)) as {
      apiKey: string;
    };
    const res = await syncLiveBingForSite({
      siteId: site.id,
      apiKey,
      bingSiteUrl: site.bingProperty || `https://${site.hostname}/`,
    });
    revalidatePath(`/sites/${siteId}/bing`);
    return res;
  }
}

/**
 * Bulk-imports multiple discovered properties (GSC+GA4 or Bing) in one click,
 * auto-matching existing sites by hostname to prevent duplicates.
 */
export async function bulkImportPropertiesAction(
  items: Array<{
    hostname: string;
    clientName?: string;
    gscProperty?: string;
    ga4Property?: string | null;
    bingProperty?: string | null;
  }>
) {
  const user = await getCurrentUser();
  assertPermission(user, "manage_sources");

  const existingSites = await prisma.site.findMany({
    where: { client: { orgId: user.orgId } },
    select: { id: true, hostname: true, gscProperty: true, ga4Property: true, bingProperty: true },
  });
  const byExactGsc = new Map(existingSites.map((s) => [s.gscProperty.toLowerCase(), s]));
  const byHost = new Map(existingSites.map((s) => [normalizeHostname(s.hostname), s]));

  let createdCount = 0;
  let updatedCount = 0;
  const importedSites: Array<{
    id: string;
    hostname: string;
    gscProperty: string;
    ga4Property: string | null;
  }> = [];

  for (const item of items) {
    const host = normalizeHostname(item.hostname);
    if (!host) continue;

    // Match by EXACT gscProperty when provided so https://www.mgmotor.co.in/ and https://mgmotor.co.in/
    // NEVER overwrite each other! Only fall back to hostname match for Bing-only items.
    const existing = item.gscProperty
      ? byExactGsc.get(item.gscProperty.toLowerCase())
      : byHost.get(host);
    if (existing) {
      const updated = await prisma.site.update({
        where: { id: existing.id },
        data: {
          ...(item.gscProperty ? { gscProperty: item.gscProperty } : {}),
          ...(item.ga4Property ? { ga4Property: item.ga4Property } : {}),
          ...(item.bingProperty ? { bingProperty: item.bingProperty } : {}),
        },
      });
      importedSites.push({
        id: updated.id,
        hostname: updated.hostname,
        gscProperty: updated.gscProperty,
        ga4Property: updated.ga4Property,
      });
      updatedCount += 1;
      continue;
    }

    const slug = `${host.replace(/[^a-z0-9]+/g, "-")}-${crypto.randomBytes(2).toString("hex")}`;
    const rawLogToken = `oplus_log_${crypto.randomBytes(20).toString("hex")}`;

    const client = await prisma.client.create({
      data: {
        orgId: user.orgId,
        name: item.clientName?.trim() || deriveClientNameFromHostname(host),
        slug,
        groupName: "Connected Accounts",
        brandedTermsJson: JSON.stringify([deriveBrandTermFromHostname(host)]),
        isDemo: false,
      },
    });

    const created = await prisma.site.create({
      data: {
        clientId: client.id,
        hostname: host,
        gscProperty: item.gscProperty || `sc-domain:${host}`,
        ga4Property: item.ga4Property ?? null,
        bingProperty: item.bingProperty ?? `https://${host}/`,
        syncStatus: "HEALTHY",
        logIngestTokenHash: sha256Hex(rawLogToken),
      },
    });
    byExactGsc.set(created.gscProperty.toLowerCase(), created);
    byHost.set(host, created);
    importedSites.push({
      id: created.id,
      hostname: created.hostname,
      gscProperty: created.gscProperty,
      ga4Property: created.ga4Property,
    });
    createdCount += 1;
  }

  // Immediately run Fast-Start 28-day live sync (GSC + GA4 + CrUX) so dashboards populate in ~5-15s!
  const googleConn = await prisma.sourceConnection.findFirst({
    where: { orgId: user.orgId, provider: "GOOGLE", status: "CONNECTED" },
    orderBy: { updatedAt: "desc" },
  });

  let syncedGscCount = 0;
  let syncedGa4Count = 0;
  let syncedCruxCount = 0;

  await Promise.all(
    importedSites.slice(0, 10).map(async (site) => {
      if (googleConn) {
        try {
          await syncLiveGscForSite({
            orgId: user.orgId,
            siteId: site.id,
            connectionId: googleConn.id,
            gscProperty: site.gscProperty,
            days: 28,
          });
          syncedGscCount += 1;
        } catch {
          // Non-blocking: individual site error logged via site sync status
        }
        if (site.ga4Property) {
          try {
            await syncLiveGa4ForSite({
              siteId: site.id,
              connectionId: googleConn.id,
              ga4Property: site.ga4Property,
              days: 28,
            });
            syncedGa4Count += 1;
          } catch {
            // Non-blocking
          }
        }
      }
      if (process.env.CRUX_API_KEY) {
        try {
          await fetchAndStoreLiveCrux({
            siteId: site.id,
            hostname: site.hostname,
          });
          syncedCruxCount += 1;
        } catch {
          // Non-blocking (low-traffic origins may return 404)
        }
      }
    })
  );

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    channel: "UI",
    action: "BULK_PROPERTIES_IMPORTED_AND_SYNCED",
    metadata: {
      createdCount,
      updatedCount,
      syncedGscCount,
      syncedGa4Count,
      syncedCruxCount,
    },
  });

  revalidatePath("/");
  revalidatePath("/connect");
  revalidatePath("/industry-pulse");
  return {
    createdCount,
    updatedCount,
    syncedGscCount,
    syncedGa4Count,
    syncedCruxCount,
  };
}

export async function syncAllMySitesNowAction(days = 28) {
  const user = await getCurrentUser();
  assertPermission(user, "manage_sources");
  const safeDays = Math.min(Math.max(days, 7), 480); // Supports 28d fast sync OR 480d (16-month) backfill!

  const sites = await prisma.site.findMany({
    where: {
      clientId: { in: user.authorizedClientIds },
      client: { isDemo: false },
    },
  });

  const googleConn = await prisma.sourceConnection.findFirst({
    where: { orgId: user.orgId, provider: "GOOGLE", status: "CONNECTED" },
    orderBy: { updatedAt: "desc" },
  });

  let gscSynced = 0;
  let ga4Synced = 0;
  let cruxSynced = 0;

  for (const site of sites) {
    if (googleConn) {
      try {
        await syncLiveGscForSite({
          orgId: user.orgId,
          siteId: site.id,
          connectionId: googleConn.id,
          gscProperty: site.gscProperty,
          days: safeDays,
        });
        gscSynced += 1;
      } catch {
        // continue
      }
      if (site.ga4Property) {
        try {
          await syncLiveGa4ForSite({
            siteId: site.id,
            connectionId: googleConn.id,
            ga4Property: site.ga4Property,
            days: safeDays,
          });
          ga4Synced += 1;
        } catch {
          // continue
        }
      }
    }
    if (process.env.CRUX_API_KEY) {
      try {
        await fetchAndStoreLiveCrux({ siteId: site.id, hostname: site.hostname });
        cruxSynced += 1;
      } catch {
        // continue
      }
    }
  }

  revalidatePath("/");
  revalidatePath("/industry-pulse");
  return { totalSites: sites.length, days: safeDays, gscSynced, ga4Synced, cruxSynced };
}

/**
 * Generates an org-level multi-domain server log token so ONE Cloudflare Worker
 * or ONE Nginx/Apache VPS can stream crawler logs for ALL sites on that server.
 */
export async function generateOrgMultiDomainLogTokenAction() {
  const user = await getCurrentUser();
  assertPermission(user, "manage_sources");

  const rawOrgToken = `oplus_orglog_${crypto.randomBytes(22).toString("hex")}`;
  const hash = sha256Hex(rawOrgToken);

  const existing = await prisma.sourceConnection.findFirst({
    where: { orgId: user.orgId, provider: "SERVER_LOGS" },
  });

  if (existing) {
    await prisma.sourceConnection.update({
      where: { id: existing.id },
      data: { tokenEncryptedRef: hash, status: "CONNECTED", lastSuccessAt: new Date() },
    });
  } else {
    await prisma.sourceConnection.create({
      data: {
        orgId: user.orgId,
        provider: "SERVER_LOGS",
        accountEmail: "multi-domain-server-stream",
        scopes: "logs:ingest",
        status: "CONNECTED",
        lastSuccessAt: new Date(),
        tokenEncryptedRef: hash,
      },
    });
  }

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    channel: "UI",
    action: "ORG_MULTI_DOMAIN_LOG_TOKEN_ISSUED",
  });

  revalidatePath("/connect");
  return { rawOrgToken };
}

export async function connectCloudflareApiTokenAction(apiToken: string) {
  const user = await getCurrentUser();
  assertPermission(user, "manage_sources");

  const verified = await verifyCloudflareTokenAndListZones(apiToken);
  const encrypted = encryptSecret(JSON.stringify({ apiToken: apiToken.trim() }));

  await prisma.sourceConnection.create({
    data: {
      orgId: user.orgId,
      provider: "CLOUDFLARE",
      accountEmail: `cloudflare-api (${verified.zones.length} zones)`,
      scopes: "zone:read analytics:read",
      status: "CONNECTED",
      lastSuccessAt: new Date(),
      tokenEncryptedRef: `aes256gcm://db/cloudflare/${user.id}`,
      encryptedCredentials: encrypted,
      metadataJson: JSON.stringify(verified),
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    channel: "UI",
    action: "CLOUDFLARE_API_TOKEN_CONNECTED",
    metadata: { zonesFound: verified.zones.length },
  });

  revalidatePath("/connect");
  return verified;
}

export async function syncCloudflareZoneForSiteAction(siteId: string, zoneId: string) {
  const user = await getCurrentUser();
  await assertSiteAccess(user, siteId, "manage_sources");

  const conn = await prisma.sourceConnection.findFirst({
    where: { orgId: user.orgId, provider: "CLOUDFLARE", status: "CONNECTED" },
    orderBy: { updatedAt: "desc" },
  });
  if (!conn || !conn.encryptedCredentials) {
    throw new Error("Connect a Cloudflare API Token first.");
  }

  const { apiToken } = JSON.parse(decryptSecret(conn.encryptedCredentials)) as {
    apiToken: string;
  };
  const res = await syncLiveCloudflareZoneAnalytics({
    siteId,
    apiToken,
    zoneId,
    days: 14,
  });

  revalidatePath(`/sites/${siteId}/crawlers`);
  return res;
}

/**
 * Re-fetches ALL live GSC & GA4 properties across every connected Google account in this agency
 * so newly added or previously truncated properties appear immediately without re-signing in.
 */
export async function refreshAllConnectedPropertiesAction() {
  const user = await getCurrentUser();
  assertPermission(user, "manage_sources");

  const googleConns = await prisma.sourceConnection.findMany({
    where: { orgId: user.orgId, provider: "GOOGLE" },
    orderBy: { updatedAt: "desc" },
  });

  let refreshedAccounts = 0;
  let totalGsc = 0;
  let totalGa4 = 0;
  const errors: string[] = [];

  for (const conn of googleConns) {
    try {
      const accessToken = await getFreshGoogleAccessToken(conn.id);
      const props = await listGoogleProperties(accessToken);
      await prisma.sourceConnection.update({
        where: { id: conn.id },
        data: {
          status: "CONNECTED",
          errorMessage: null,
          lastSuccessAt: new Date(),
          metadataJson: JSON.stringify(props),
        },
      });
      refreshedAccounts += 1;
      totalGsc += props.gscSites.length;
      totalGa4 += props.ga4Properties.length;
    } catch (err) {
      errors.push(`${conn.accountEmail}: ${err instanceof Error ? err.message : "refresh failed"}`);
    }
  }

  revalidatePath("/connect");
  return { refreshedAccounts, totalGsc, totalGa4, errors };
}

/**
 * Saves per-client property mappings across all platforms (GSC, GA4, Bing, Cloudflare)
 * from the unified mapping table, creating new clients/sites for newly added rows,
 * and triggers live sync using the exact Google account that owns each selected property.
 */
export async function saveClientPlatformMappingsAction(
  rows: Array<{
    siteId?: string;
    clientName: string;
    gscProperty: string;
    ga4Property: string | null;
    bingProperty: string | null;
    cloudflareZoneId?: string | null;
  }>,
  syncAfterSave = true
) {
  const user = await getCurrentUser();
  assertPermission(user, "manage_sources");

  const googleConns = await prisma.sourceConnection.findMany({
    where: { orgId: user.orgId, provider: "GOOGLE", status: "CONNECTED" },
    orderBy: { updatedAt: "desc" },
  });

  // Helper: pick the exact Google connection that owns a given GSC or GA4 property
  function findGoogleConnFor(gscProp?: string, ga4Prop?: string | null) {
    for (const c of googleConns) {
      try {
        const meta = JSON.parse(c.metadataJson) as {
          gscSites?: Array<{ siteUrl: string }>;
          ga4Properties?: Array<{ propertyId: string }>;
        };
        if (gscProp && meta.gscSites?.some((s) => s.siteUrl === gscProp)) return c;
        if (ga4Prop && meta.ga4Properties?.some((p) => p.propertyId === ga4Prop)) return c;
      } catch {
        // ignore
      }
    }
    return googleConns[0] ?? null;
  }

  let createdCount = 0;
  let updatedCount = 0;
  let syncedCount = 0;

  const savedSites: Array<{
    id: string;
    hostname: string;
    gscProperty: string;
    ga4Property: string | null;
    cloudflareZoneId?: string | null;
  }> = [];

  for (const row of rows) {
    const cleanGsc = row.gscProperty.trim();
    const cleanName = row.clientName.trim();
    if (!cleanGsc && !row.siteId) continue;

    const derivedHost = normalizeHostname(cleanGsc || row.bingProperty || cleanName);

    if (row.siteId) {
      await assertSiteAccess(user, row.siteId, "manage_sources");
      const existing = await prisma.site.findUnique({
        where: { id: row.siteId },
        include: { client: true },
      });
      if (!existing) continue;

      if (cleanName && cleanName !== existing.client.name) {
        await prisma.client.update({
          where: { id: existing.clientId },
          data: { name: cleanName },
        });
      }

      const gscChanged = Boolean(cleanGsc) && cleanGsc !== existing.gscProperty;
      const updated = await prisma.site.update({
        where: { id: existing.id },
        data: {
          ...(cleanGsc ? { gscProperty: cleanGsc } : {}),
          ...(derivedHost ? { hostname: derivedHost } : {}),
          ga4Property: row.ga4Property || null,
          bingProperty: row.bingProperty || null,
        },
      });
      if (gscChanged) {
        // Clear stale GSC facts from the previous property so the newly selected property syncs cleanly
        await Promise.all([
          prisma.gscDailyTotal.deleteMany({ where: { siteId: existing.id } }),
          prisma.gscQueryFact.deleteMany({ where: { siteId: existing.id } }),
          prisma.gscPageFact.deleteMany({ where: { siteId: existing.id } }),
          prisma.gscQueryPageFact.deleteMany({ where: { siteId: existing.id } }),
        ]);
      }
      savedSites.push({
        id: updated.id,
        hostname: updated.hostname,
        gscProperty: updated.gscProperty,
        ga4Property: updated.ga4Property,
        cloudflareZoneId: row.cloudflareZoneId,
      });
      updatedCount += 1;
    } else {
      const host = derivedHost || "site.local";
      const slug = `${host.replace(/[^a-z0-9]+/g, "-")}-${crypto.randomBytes(2).toString("hex")}`;
      const rawLogToken = `oplus_log_${crypto.randomBytes(20).toString("hex")}`;

      const client = await prisma.client.create({
        data: {
          orgId: user.orgId,
          name: cleanName || deriveClientNameFromHostname(host),
          slug,
          groupName: "Connected Accounts",
          brandedTermsJson: JSON.stringify([deriveBrandTermFromHostname(host)]),
          isDemo: false,
        },
      });

      const created = await prisma.site.create({
        data: {
          clientId: client.id,
          hostname: host,
          gscProperty: cleanGsc,
          ga4Property: row.ga4Property || null,
          bingProperty: row.bingProperty || null,
          syncStatus: "HEALTHY",
          logIngestTokenHash: sha256Hex(rawLogToken),
        },
      });
      savedSites.push({
        id: created.id,
        hostname: created.hostname,
        gscProperty: created.gscProperty,
        ga4Property: created.ga4Property,
        cloudflareZoneId: row.cloudflareZoneId,
      });
      createdCount += 1;
    }
  }

  if (syncAfterSave) {
    const cfConn = await prisma.sourceConnection.findFirst({
      where: { orgId: user.orgId, provider: "CLOUDFLARE", status: "CONNECTED" },
      orderBy: { updatedAt: "desc" },
    });
    const cfToken =
      cfConn?.encryptedCredentials
        ? (JSON.parse(decryptSecret(cfConn.encryptedCredentials)) as { apiToken?: string }).apiToken
        : undefined;

    await Promise.all(
      savedSites.slice(0, 12).map(async (site) => {
        const gscConn = findGoogleConnFor(site.gscProperty, null);
        if (gscConn && site.gscProperty) {
          try {
            await syncLiveGscForSite({
              orgId: user.orgId,
              siteId: site.id,
              connectionId: gscConn.id,
              gscProperty: site.gscProperty,
              days: 28,
            });
            syncedCount += 1;
          } catch {
            // non-blocking
          }
        }
        const ga4Conn = findGoogleConnFor(undefined, site.ga4Property);
        if (ga4Conn && site.ga4Property) {
          try {
            await syncLiveGa4ForSite({
              siteId: site.id,
              connectionId: ga4Conn.id,
              ga4Property: site.ga4Property,
              days: 28,
            });
          } catch {
            // non-blocking
          }
        }
        if (cfToken && site.cloudflareZoneId) {
          try {
            await syncLiveCloudflareZoneAnalytics({
              siteId: site.id,
              apiToken: cfToken,
              zoneId: site.cloudflareZoneId,
              days: 14,
            });
          } catch {
            // non-blocking
          }
        }
      })
    );
  }

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    channel: "UI",
    action: "CLIENT_PLATFORM_MAPPINGS_SAVED",
    metadata: { createdCount, updatedCount, syncedCount },
  });

  revalidatePath("/");
  revalidatePath("/connect");
  revalidatePath("/industry-pulse");

  return { createdCount, updatedCount, syncedCount };
}
