"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { getCurrentUser } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import { dispatchCloudflareAccessRequestEmail } from "@/lib/services/email";
import {
  syncLiveCloudflareZoneAnalytics,
  verifyCloudflareTokenAndListZones,
} from "@/lib/connectors/cloudflare";
import { normalizeHostname } from "@/lib/connectors/property-matcher";

/**
 * Sends a Cloudflare View-Only Access Request to a property owner's email.
 * Delegates directly to the internal email service (zero loopback HTTP calls)
 * and generates a public `/client-connect/[token]` link outside interactive login.
 */
export async function sendCloudflareAccessRequestAction(input: {
  siteId: string;
  ownerEmail: string;
  ownerName?: string;
}) {
  const user = await getCurrentUser();
  const result = await dispatchCloudflareAccessRequestEmail(user, input);
  revalidatePath("/connect");
  return result;
}

/**
 * Public client-facing submission handler for `/client-connect/[token]`:
 * Validates the property owner's view-only Cloudflare token, encrypts it into
 * the common database, matches their zone, and runs an initial sync!
 */
export async function submitClientCloudflareTokenAction(
  requestToken: string,
  cloudflareToken: string
) {
  const reqConn = await prisma.sourceConnection.findFirst({
    where: {
      provider: "CLOUDFLARE_REQUEST",
      tokenEncryptedRef: requestToken,
    },
  });

  if (!reqConn) {
    throw new Error("Invalid or expired Cloudflare access request link.");
  }

  const meta = JSON.parse(reqConn.metadataJson) as {
    siteId: string;
    clientId: string;
    hostname: string;
    ownerEmail: string;
    expiresAt?: string;
  };

  if (meta.expiresAt && new Date(meta.expiresAt) < new Date()) {
    throw new Error(
      "This Cloudflare access request link has expired. Ask your SEO team to send a fresh request."
    );
  }

  const verified = await verifyCloudflareTokenAndListZones(cloudflareToken);
  const targetHost = normalizeHostname(meta.hostname);
  const matchedZone =
    verified.zones.find((z) => normalizeHostname(z.name) === targetHost) ??
    verified.zones[0];

  const encrypted = encryptSecret(
    JSON.stringify({ apiToken: cloudflareToken.trim() })
  );

  await prisma.sourceConnection.update({
    where: { id: reqConn.id },
    data: {
      provider: "CLOUDFLARE",
      status: "CONNECTED",
      lastSuccessAt: new Date(),
      encryptedCredentials: encrypted,
      metadataJson: JSON.stringify({
        ...meta,
        zones: verified.zones,
        matchedZoneId: matchedZone?.zoneId ?? null,
        connectedAt: new Date().toISOString(),
      }),
    },
  });

  let syncedDays = 0;
  if (matchedZone) {
    try {
      const syncRes = await syncLiveCloudflareZoneAnalytics({
        siteId: meta.siteId,
        apiToken: cloudflareToken,
        zoneId: matchedZone.zoneId,
        days: 14,
      });
      syncedDays = syncRes.upsertedDays;
    } catch {
      // Token is valid and stored; analytics sync can retry on next cron
    }
  }

  await recordAuditEvent({
    orgId: reqConn.orgId,
    clientId: meta.clientId,
    channel: "UI",
    action: "CLIENT_CLOUDFLARE_TOKEN_SUBMITTED",
    target: meta.siteId,
    metadata: {
      ownerEmail: meta.ownerEmail,
      zonesFound: verified.zones.length,
      syncedDays,
    },
  });

  revalidatePath("/connect");
  revalidatePath(`/sites/${meta.siteId}/crawlers`);

  return {
    connected: true,
    hostname: meta.hostname,
    zonesFound: verified.zones.length,
    syncedDays,
  };
}
