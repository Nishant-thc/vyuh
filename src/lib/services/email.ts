/**
 * Internal Transactional Email Dispatch Service (MCP-First, API-Private)
 *
 * Eliminates loopback HTTP fetches by assembling all client email payloads directly
 * from Prisma + `src/lib/semantic/` on the server and dispatching directly to the
 * email provider (Resend).
 *
 * Cloudflare Access protections:
 * - Detects Cloudflare Access login redirects/HTML interstitials on outbound requests
 * - Supports optional CF-Access-Client-Id / CF-Access-Client-Secret headers when a
 *   custom relay (`EMAIL_API_URL`) sits behind Cloudflare Access
 * - Uses `resolveClientFacingBaseUrl()` so client links (`/client-connect/[token]`,
 *   `/share/[token]`) work cleanly outside interactive agency login walls
 * - Enforces strict O+ RBAC (`assertActiveUser`, `assertSiteAccess`, `assertClientAccess`)
 */

import crypto from "crypto";
import nodemailer from "nodemailer";
import { prisma } from "@/lib/db";
import {
  assertActiveUser,
  assertClientAccess,
  assertSiteAccess,
  type AuthContext,
} from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import {
  detectCloudflareAccessInterception,
  getCloudflareAccessHeaders,
  resolveClientFacingBaseUrl,
} from "@/lib/cloudflare-access";
import {
  buildClientCloudflareInviteMessage,
  buildCloudflareReadOnlyTemplateUrl,
} from "@/lib/connectors/cloudflare-template";
import { getSiteOverview } from "@/lib/semantic/queries";
import { redactSensitiveStrings } from "@/lib/connectivity";
import { formatDeltaPercent, formatNumber, formatPercent, formatPosition } from "@/lib/utils";

export interface EmailSendResult {
  sent: boolean;
  provider: "gmail_smtp" | "resend" | "mailto_fallback";
  messageId?: string;
  blockedByCloudflareAccess: boolean;
  error?: string;
  remediation?: string[];
}

export interface EmailDispatchOptions {
  fetchFn?: typeof fetch;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
}

const DEFAULT_RESEND_ENDPOINT = "https://api.resend.com/emails";

export async function sendTransactionalEmail(
  payload: {
    to: string | string[];
    subject: string;
    text: string;
    html?: string;
  },
  opts: EmailDispatchOptions = {}
): Promise<EmailSendResult> {
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 8000;

  const gmailUser = env.GMAIL_USER?.trim();
  const gmailPass = env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "").trim();
  if (gmailUser && gmailPass) {
    const from = env.EMAIL_FROM?.trim() || `VYUH SEO Hub <${gmailUser}>`;
    const recipients = Array.isArray(payload.to) ? payload.to : [payload.to];
    try {
      const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: { user: gmailUser, pass: gmailPass },
      });
      const info = await transporter.sendMail({
        from,
        to: recipients.join(", "),
        subject: payload.subject,
        text: payload.text,
        ...(payload.html ? { html: payload.html } : {}),
      });
      return {
        sent: true,
        provider: "gmail_smtp",
        messageId: info.messageId,
        blockedByCloudflareAccess: false,
      };
    } catch (err) {
      return {
        sent: false,
        provider: "gmail_smtp",
        blockedByCloudflareAccess: false,
        error: err instanceof Error ? err.message : "Gmail SMTP delivery failed",
        remediation: [
          "Verify GMAIL_USER and GMAIL_APP_PASSWORD (16-char Google App Password with 2-Step Verification enabled) in .env / Vercel.",
        ],
      };
    }
  }

  const resendKey = env.RESEND_API_KEY?.trim();
  if (!resendKey) {
    return {
      sent: false,
      provider: "mailto_fallback",
      blockedByCloudflareAccess: false,
      error: "Neither GMAIL_USER/GMAIL_APP_PASSWORD nor RESEND_API_KEY is configured; falling back to mailto/direct link.",
      remediation: [
        "Set GMAIL_USER and GMAIL_APP_PASSWORD (16-char Google App Password) OR RESEND_API_KEY in .env / Vercel for direct server-side email delivery.",
      ],
    };
  }

  const endpoint = env.EMAIL_API_URL?.trim() || DEFAULT_RESEND_ENDPOINT;
  const from = env.EMAIL_FROM?.trim() || "O+ SEO Hub <onboarding@resend.dev>";
  const recipients = Array.isArray(payload.to) ? payload.to : [payload.to];

  const headers: Record<string, string> = {
    Authorization: `Bearer ${resendKey}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };

  // Attach Cloudflare Access Service Token headers if sending through a custom
  // Cloudflare-Access-protected email relay (never attach CF secrets to api.resend.com).
  if (endpoint !== DEFAULT_RESEND_ENDPOINT) {
    Object.assign(headers, getCloudflareAccessHeaders(env));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(endpoint, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        from,
        to: recipients,
        subject: payload.subject,
        text: payload.text,
        ...(payload.html ? { html: payload.html } : {}),
      }),
    });

    const rawText = await res.text().catch(() => "");
    const interception = detectCloudflareAccessInterception(
      res,
      rawText.slice(0, 2048)
    );

    if (interception.intercepted) {
      return {
        sent: false,
        provider: "resend",
        blockedByCloudflareAccess: true,
        error: interception.reason ?? "Email dispatch intercepted by Cloudflare Access.",
        remediation: interception.remediation,
      };
    }

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errJson = JSON.parse(rawText) as { message?: string; error?: string };
        if (errJson.message || errJson.error) {
          detail = `${detail}: ${errJson.message ?? errJson.error}`;
        }
      } catch {
        if (rawText) detail = `${detail}: ${rawText.slice(0, 140)}`;
      }
      const remediation: string[] = [];
      if (res.status === 401 || res.status === 403) {
        remediation.push("Verify RESEND_API_KEY is valid and has sending permissions.");
      } else if (res.status === 422) {
        remediation.push(
          "Verify EMAIL_FROM uses a verified domain in Resend (onboarding@resend.dev can only send to your own Resend account email)."
        );
      }
      return {
        sent: false,
        provider: "resend",
        blockedByCloudflareAccess: false,
        error: redactSensitiveStrings(`Email provider rejected request (${detail}).`),
        remediation,
      };
    }

    let messageId: string | undefined;
    try {
      const okJson = JSON.parse(rawText) as { id?: string };
      messageId = okJson.id;
    } catch {
      // ok without id
    }

    return {
      sent: true,
      provider: "resend",
      messageId,
      blockedByCloudflareAccess: false,
    };
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === "AbortError" || /aborted|timeout/i.test(err.message));
    return {
      sent: false,
      provider: "resend",
      blockedByCloudflareAccess: false,
      error: isAbort
        ? `Email provider request timed out after ${timeoutMs}ms.`
        : redactSensitiveStrings(
            err instanceof Error ? err.message : "Email dispatch network failure."
          ),
      remediation: ["Verify outbound HTTPS connectivity to api.resend.com."],
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * RBAC-enforced Cloudflare View-Only Access Request email dispatcher.
 * Runs completely in-process (zero loopback HTTP fetches) and builds public
 * client-facing submission links via `resolveClientFacingBaseUrl()`.
 */
export async function dispatchCloudflareAccessRequestEmail(
  user: AuthContext,
  input: {
    siteId: string;
    ownerEmail: string;
    ownerName?: string;
  },
  opts: EmailDispatchOptions = {}
) {
  assertActiveUser(user);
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
  const { baseUrl, usesDedicatedClientPortalUrl } = resolveClientFacingBaseUrl(
    opts.env
  );
  const clientSubmitUrl = `${baseUrl}/client-connect/${requestToken}`;
  const cfTemplateUrl = buildCloudflareReadOnlyTemplateUrl(site.client.name);
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  await prisma.sourceConnection.create({
    data: {
      orgId: user.orgId,
      provider: "CLOUDFLARE_REQUEST",
      accountEmail: cleanEmail,
      scopes: "zone:read analytics:read logs:read",
      status: "NEEDS_RECONNECT",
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
        usesDedicatedClientPortalUrl,
        sentAt: new Date().toISOString(),
        expiresAt,
      }),
    },
  });

  const emailBody = `${buildClientCloudflareInviteMessage(site.hostname)}\n\nOnce you create the token, paste it securely here (takes 10 seconds):\n${clientSubmitUrl}`;
  const delivery = await sendTransactionalEmail(
    {
      to: cleanEmail,
      subject: `View-Only Cloudflare Log Access Request for ${site.hostname} (AI Bot & Crawler Insights)`,
      text: emailBody,
    },
    opts
  );

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: "CLOUDFLARE_ACCESS_REQUEST_SENT",
    target: site.id,
    metadata: {
      ownerEmail: cleanEmail,
      emailSentViaProvider: delivery.sent,
      blockedByCloudflareAccess: delivery.blockedByCloudflareAccess,
      deliveryError: delivery.error ?? null,
    },
  });

  const mailtoSubject = encodeURIComponent(
    `View-Only Cloudflare Log Access Request for ${site.hostname}`
  );
  const mailtoBody = encodeURIComponent(
    `Hi${input.ownerName ? ` ${input.ownerName}` : ""},\n\nTo track how ${site.hostname} performs across AI bots (GPTBot, ChatGPT-User, ClaudeBot, PerplexityBot) and search crawlers, please grant us strictly View-Only Cloudflare log access (zero write permissions).\n\nOpen this 2-step link to create and submit the token securely:\n${clientSubmitUrl}\n\nThank you!`
  );

  return {
    requestToken,
    clientSubmitUrl,
    emailSentViaProvider: delivery.sent,
    blockedByCloudflareAccess: delivery.blockedByCloudflareAccess,
    deliveryError: delivery.error ?? null,
    remediation: delivery.remediation ?? [],
    mailtoHref: `mailto:${cleanEmail}?subject=${mailtoSubject}&body=${mailtoBody}`,
  };
}

/**
 * RBAC-enforced Client Report email dispatcher.
 * Reads report metrics directly from `src/lib/semantic/queries` (NO loopback HTTP fetch)
 * and sends a revocable `/share/[token]` Client Portal link.
 */
export async function dispatchClientReportEmail(
  user: AuthContext,
  input: {
    reportId: string;
    recipientEmail: string;
    recipientName?: string;
    customNote?: string;
  },
  opts: EmailDispatchOptions = {}
) {
  assertActiveUser(user);
  const report = await prisma.clientReport.findUniqueOrThrow({
    where: { id: input.reportId },
    include: {
      client: true,
      site: true,
      shareLinks: {
        where: { revokedAt: null },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  assertClientAccess(user, report.clientId, "share_export");

  const cleanEmail = input.recipientEmail.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    throw new Error("Please enter a valid client recipient email address.");
  }

  // Reuse an active non-expired ShareLink or mint a new scoped 30-day link
  let activeLink = report.shareLinks.find(
    (l) => !l.revokedAt && (!l.expiresAt || l.expiresAt > new Date())
  );
  if (!activeLink) {
    const token = crypto.randomBytes(16).toString("hex");
    const expiresAt = new Date();
    expiresAt.setUTCDate(expiresAt.getUTCDate() + 30);
    activeLink = await prisma.shareLink.create({
      data: {
        reportId: report.id,
        clientId: report.clientId,
        token,
        label: `Emailed to ${cleanEmail}`,
        expiresAt,
        createdByUserId: user.id,
      },
    });
  }

  // Invoke internal semantic layer directly (ZERO loopback HTTP calls!)
  const overview = await getSiteOverview(user, report.siteId, {
    days: report.dateRangeDays,
    includeProvisional: false,
  });

  const { baseUrl } = resolveClientFacingBaseUrl(opts.env);
  const portalUrl = `${baseUrl}/share/${activeLink.token}`;

  const textBody = [
    `Hi${input.recipientName ? ` ${input.recipientName}` : ""},`,
    ``,
    `Your latest SEO Intelligence Report for ${report.client.name} (${report.site.hostname}) is ready.`,
    ``,
    `Window: ${overview.provenance.dateRange} vs ${overview.provenance.comparisonRange}`,
    `- Finalised Clicks: ${formatNumber(overview.current.clicks)} (${formatDeltaPercent(overview.deltas.clicksPct)})`,
    `- Impressions: ${formatNumber(overview.current.impressions)} (${formatDeltaPercent(overview.deltas.impressionsPct)})`,
    `- Average CTR: ${formatPercent(overview.current.ctr, 2)}`,
    `- Weighted Avg Position: ${formatPosition(overview.current.weightedPosition)}`,
    ...(input.customNote?.trim() ? [``, `Note: ${input.customNote.trim()}`] : []),
    ...(report.narrative ? [``, `Executive Summary:`, report.narrative] : []),
    ``,
    `Open your interactive read-only Client Portal report (no login required):`,
    portalUrl,
    ``,
    `Prepared by ${user.name} · O Positive`,
  ].join("\n");

  const delivery = await sendTransactionalEmail(
    {
      to: cleanEmail,
      subject: `${report.title} — ${report.client.name}`,
      text: textBody,
    },
    opts
  );

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId: report.clientId,
    channel: "UI",
    action: "CLIENT_REPORT_EMAILED",
    target: report.id,
    metadata: {
      recipientEmail: cleanEmail,
      shareLinkId: activeLink.id,
      emailSentViaProvider: delivery.sent,
      blockedByCloudflareAccess: delivery.blockedByCloudflareAccess,
      deliveryError: delivery.error ?? null,
    },
  });

  return {
    portalUrl,
    shareLinkToken: activeLink.token,
    emailSentViaProvider: delivery.sent,
    blockedByCloudflareAccess: delivery.blockedByCloudflareAccess,
    deliveryError: delivery.error ?? null,
    remediation: delivery.remediation ?? [],
  };
}
