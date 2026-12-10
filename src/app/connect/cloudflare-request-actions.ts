"use server";

import crypto from "crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import {
  buildClientCloudflareInviteMessage,
  buildCloudflareReadOnlyTemplateUrl,
} from "@/lib/connectors/cloudflare-template";
import {
  syncLiveCloudflareZoneAnalytics,
  verifyCloudflareTokenAndListZones,
} from "@/lib/connectors/cloudflare";
import { normalizeHostname } from "@/lib/connectors/property-matcher";

/**
 * Sends a Cloudflare View-Only Access Request to a property owner's email.
 * Stores a tracked request (using SourceConnection metadata) with a unique
 * `/client-connect/[token]` link so the property owner can submit their
 * read-only Cloudflare token directly—no agency copy-paste required!
 */
export async function sendCloudflareAccessRequestAction(input: {
  siteId: string;
  ownerEmail: string;
  ownerName?: string;
}) {
  const user = await getCurrentUser();
  const { clientId } = await assertSiteAccess(user, input.siteId, "manage_sources");

  const site = await prisma.site.findUniqueOrThrow({
    where: { id: input.siteId },
    include: { client: true },
  });

  const cleanEmail = input.ownerEmail.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    throw new Error("Please enter a valid property owner email address.");
  }

  const requestToken = crypto.randomBytes(18).toString("hex");
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3005";
  const clientSubmitUrl = `${baseUrl}/client-connect/${requestToken}`;
  const cfTemplateUrl = buildCloudflareReadOnlyTemplateUrl(site.client.name);

  // Store tracked pending request in SourceConnection (no schema migration needed!)
  await prisma.sourceConnection.create({
    data: {
      orgId: user.orgId,
      provider: "CLOUDFLARE_REQUEST",
      accountEmail: cleanEmail,
      scopes: "zone:read analytics:read logs:read",
      status: "NEEDS_RECONNECT", // Represents PENDING owner submission
      tokenEncryptedRef: requestToken,
      metadataJson: JSON.stringify({
        siteId: site.id,
        clientId,
        hostname: site.hostname,
        clientName: site.client.name,
        ownerName: input.ownerName?.trim() || "",
        ownerEmail: cleanEmail,
        requestedBy: user.email,
        clientSubmitUrl,
        cfTemplateUrl,
        sentAt: new Date().toISOString(),
      }),
    },
  });

  // Send real email via Resend if RESEND_API_KEY is configured
  let emailSentViaProvider = false;
  const resendKey = process.env.RESEND_API_KEY;
  if (resendKey) {
    const emailBody = `${buildClientCloudflareInviteMessage(site.hostname)}\n\nOnce you create the token, paste it securely here (takes 10 seconds):\n${clientSubmitUrl}`;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || "O+ SEO Hub <onboarding@resend.dev>",
        to: [cleanEmail],
        subject: `View-Only Cloudflare Log Access Request for ${site.hostname} (AI Bot & Crawler Insights)`,
        text: emailBody,
      }),
    });
    emailSentViaProvider = res.ok;
  }

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: "CLOUDFLARE_ACCESS_REQUEST_SENT",
    target: site.id,
    metadata: { ownerEmail: cleanEmail, emailSentViaProvider },
  });

  revalidatePath("/connect");

  const mailtoSubject = encodeURIComponent(
    `View-Only Cloudflare Log Access Request for ${site.hostname}`
  );
  const mailtoBody = encodeURIComponent(
    `Hi${input.ownerName ? ` ${input.ownerName}` : ""},\n\nTo track how ${site.hostname} performs across AI bots (GPTBot, ChatGPT-User, ClaudeBot, PerplexityBot) and search crawlers, please grant us strictly View-Only Cloudflare log access (zero write permissions).\n\nOpen this 2-step link to create and submit the token securely:\n${clientSubmitUrl}\n\nThank you!`
  );

  return {
    requestToken,
    clientSubmitUrl,
    emailSentViaProvider,
    mailtoHref: `mailto:${cleanEmail}?subject=${mailtoSubject}&body=${mailtoBody}`,
  };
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
  };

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
