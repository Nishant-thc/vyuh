"use server";

import crypto from "crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import {
  AuthorizationError,
  assertClientAccess,
  assertPermission,
  assertSiteAccess,
  getCurrentUser,
} from "@/lib/auth/rbac";
import {
  explainMetricChange,
  type MetricChangeExplanation,
} from "@/lib/semantic/metric-reasoning";
import { getConnectivityStatus } from "@/lib/semantic/connectivity";
import type { ConnectivityReport } from "@/lib/connectivity";
import { dispatchClientReportEmail } from "@/lib/services/email";
import { dedupeDatabaseRecords, type DedupeSummary } from "@/lib/services/dedupe";
import { recordAuditEvent } from "@/lib/audit";
import {
  issueUserMcpSession,
  revokeMcpSession,
  revokeUserAndAllMcpSessions,
} from "@/lib/mcp/auth";

export async function switchPersonaAction(userId: string) {
  const allowSwitch =
    process.env.STAGING_OPEN_ACCESS === "true" ||
    process.env.VERCEL_GIT_COMMIT_REF === "staging" ||
    process.env.NODE_ENV !== "production";
  if (!allowSwitch) {
    throw new AuthorizationError("Persona switching is disabled in production.", 403);
  }
  if (process.env.STAGING_OPEN_ACCESS !== "true") {
    const current = await getCurrentUser();
    if (current.role !== "OWNER") {
      throw new AuthorizationError("Only workspace owners can switch personas.", 403);
    }
  }
  const cookieStore = await cookies();
  cookieStore.set("o_plus_user_id", userId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  revalidatePath("/", "layout");
}

export async function updateAlertStatusAction(
  alertId: string,
  newStatus: "OPEN" | "RESOLVED" | "DISMISSED"
) {
  const user = await getCurrentUser();
  const alert = await prisma.alert.findUniqueOrThrow({ where: { id: alertId } });
  const { clientId } = await assertSiteAccess(user, alert.siteId, "manage_alerts");

  await prisma.alert.update({
    where: { id: alertId },
    data: {
      status: newStatus,
      resolvedAt: newStatus === "RESOLVED" ? new Date() : null,
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: `ALERT_${newStatus}`,
    target: alertId,
  });

  revalidatePath("/alerts");
  revalidatePath("/");
  revalidatePath(`/sites/${alert.siteId}`);
}

export async function reviewMcpApprovalAction(
  requestId: string,
  decision: "APPROVED" | "REJECTED"
) {
  const user = await getCurrentUser();
  const req = await prisma.mcpApprovalRequest.findUniqueOrThrow({
    where: { id: requestId },
  });
  assertClientAccess(user, req.clientId, "use_ai_mcp");

  let executionResult: Record<string, unknown> = { decision };

  if (decision === "APPROVED") {
    const payload = JSON.parse(req.payloadJson) as Record<string, unknown>;
    if (req.actionType === "CREATE_NOTE" && req.siteId) {
      const note = await prisma.annotation.create({
        data: {
          siteId: req.siteId,
          date: String(payload.date ?? new Date().toISOString().slice(0, 10)),
          title: String(payload.title ?? req.title),
          description: String(payload.description ?? req.summary),
          category: String(payload.category ?? "NOTE"),
          authorUserId: user.id,
        },
      });
      executionResult = { executed: true, annotationId: note.id };
    } else if (req.actionType === "RESOLVE_ALERT" && typeof payload.alertId === "string") {
      await prisma.alert.update({
        where: { id: payload.alertId },
        data: { status: "RESOLVED", resolvedAt: new Date() },
      });
      executionResult = { executed: true, resolvedAlertId: payload.alertId };
    } else {
      executionResult = { executed: true, note: "Approved and recorded." };
    }
  }

  await prisma.mcpApprovalRequest.update({
    where: { id: requestId },
    data: {
      status: decision === "APPROVED" ? "EXECUTED" : "REJECTED",
      reviewedBy: user.email,
      reviewedAt: new Date(),
      executionResultJson: JSON.stringify(executionResult),
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId: req.clientId,
    channel: "UI",
    toolName: "propose_action",
    action: `MCP_APPROVAL_${decision}`,
    target: requestId,
    approvalState: decision,
    metadata: executionResult,
  });

  revalidatePath("/mcp-hub");
  if (req.siteId) revalidatePath(`/sites/${req.siteId}`);
}

export async function issuePersonalMcpTokenAction(label: string) {
  const user = await getCurrentUser();
  assertPermission(user, "use_ai_mcp");
  const issued = await issueUserMcpSession({
    orgId: user.orgId,
    userId: user.id,
    label: label.trim() || `${user.name} — Claude Remote MCP`,
    clientApp: "Claude",
  });
  revalidatePath("/mcp-hub");
  return issued;
}

export async function revokeMcpSessionAction(sessionId: string) {
  const user = await getCurrentUser();
  const session = await prisma.mcpSession.findUniqueOrThrow({ where: { id: sessionId } });
  if (session.userId !== user.id) {
    assertPermission(user, "manage_users");
  }
  await revokeMcpSession(sessionId, user.id);
  revalidatePath("/mcp-hub");
  revalidatePath("/admin");
}

export async function revokeUserAccessAction(targetUserId: string) {
  const user = await getCurrentUser();
  assertPermission(user, "manage_users");
  await revokeUserAndAllMcpSessions(targetUserId, user.id);
  revalidatePath("/admin");
  revalidatePath("/mcp-hub");
}

export async function verifySocialProfileAction(
  profileId: string,
  verificationState: "CONFIRMED_OFFICIAL" | "REJECTED" | "NEEDS_REVIEW"
) {
  const user = await getCurrentUser();
  const profile = await prisma.socialProfile.findUniqueOrThrow({
    where: { id: profileId },
  });
  assertClientAccess(user, profile.clientId, "edit_rules");

  await prisma.socialProfile.update({
    where: { id: profileId },
    data: { verificationState },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId: profile.clientId,
    channel: "UI",
    action: `SOCIAL_PROFILE_${verificationState}`,
    target: profileId,
  });

  revalidatePath("/brand-presence");
}

export async function updateBrandedTermsAction(
  clientId: string,
  siteId: string,
  terms: string[]
) {
  const user = await getCurrentUser();
  assertClientAccess(user, clientId, "edit_rules");
  const clean = Array.from(
    new Set(terms.map((t) => t.trim().toLowerCase()).filter(Boolean))
  );

  await prisma.client.update({
    where: { id: clientId },
    data: { brandedTermsJson: JSON.stringify(clean) },
  });

  // Re-evaluate branded flag on stored query facts for this site
  const facts = await prisma.gscQueryFact.findMany({
    where: { siteId },
    select: { id: true, query: true, isBranded: true },
  });
  for (const f of facts) {
    const qLower = f.query.toLowerCase();
    const shouldBeBranded = clean.some((t) => qLower.includes(t));
    if (shouldBeBranded !== f.isBranded) {
      await prisma.gscQueryFact.update({
        where: { id: f.id },
        data: { isBranded: shouldBeBranded },
      });
    }
  }

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: "BRANDED_TERMS_UPDATED",
    target: siteId,
    metadata: { terms: clean },
  });

  revalidatePath(`/sites/${siteId}`);
  revalidatePath(`/sites/${siteId}/settings`);
  revalidatePath(`/sites/${siteId}/keywords`);
}

export async function createAlertRuleAction(input: {
  siteId: string;
  name: string;
  metricKey: string;
  direction: string;
  thresholdPct: number;
  windowDays: number;
  deliveryChannel: string;
}) {
  const user = await getCurrentUser();
  const { clientId } = await assertSiteAccess(user, input.siteId, "manage_alerts");

  const rule = await prisma.alertRule.create({
    data: {
      siteId: input.siteId,
      name: input.name.trim() || `${input.metricKey} ${input.direction} > ${input.thresholdPct}%`,
      metricKey: input.metricKey,
      direction: input.direction,
      thresholdPct: Math.max(1, Number(input.thresholdPct) || 15),
      windowDays: [7, 28].includes(input.windowDays) ? input.windowDays : 28,
      deliveryChannel: input.deliveryChannel,
      enabled: true,
      createdByUserId: user.id,
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: "ALERT_RULE_CREATED",
    target: rule.id,
    metadata: { metricKey: rule.metricKey, thresholdPct: rule.thresholdPct },
  });

  revalidatePath("/alerts");
  revalidatePath(`/sites/${input.siteId}/alerts`);
  return rule;
}

export async function toggleAlertRuleAction(ruleId: string, enabled: boolean) {
  const user = await getCurrentUser();
  const rule = await prisma.alertRule.findUniqueOrThrow({ where: { id: ruleId } });
  const { clientId } = await assertSiteAccess(user, rule.siteId, "manage_alerts");

  await prisma.alertRule.update({
    where: { id: ruleId },
    data: { enabled },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: enabled ? "ALERT_RULE_ENABLED" : "ALERT_RULE_PAUSED",
    target: ruleId,
  });

  revalidatePath("/alerts");
  revalidatePath(`/sites/${rule.siteId}/alerts`);
}

export async function deleteAlertRuleAction(ruleId: string) {
  const user = await getCurrentUser();
  const rule = await prisma.alertRule.findUniqueOrThrow({ where: { id: ruleId } });
  const { clientId } = await assertSiteAccess(user, rule.siteId, "manage_alerts");

  await prisma.alertRule.delete({ where: { id: ruleId } });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: "ALERT_RULE_DELETED",
    target: ruleId,
  });

  revalidatePath("/alerts");
  revalidatePath(`/sites/${rule.siteId}/alerts`);
}

export async function createClientReportAction(input: {
  siteId: string;
  title: string;
  dateRangeDays: number;
  modules: string[];
  narrative: string;
}) {
  const user = await getCurrentUser();
  const { clientId } = await assertSiteAccess(user, input.siteId, "share_export");

  const report = await prisma.clientReport.create({
    data: {
      clientId,
      siteId: input.siteId,
      title: input.title.trim() || "Client SEO Intelligence Report",
      dateRangeDays: [7, 28, 60].includes(input.dateRangeDays)
        ? input.dateRangeDays
        : 28,
      modulesJson: JSON.stringify(input.modules),
      narrative: input.narrative.trim(),
      createdByUserId: user.id,
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: "CLIENT_REPORT_CREATED",
    target: report.id,
    metadata: { modules: input.modules, days: report.dateRangeDays },
  });

  revalidatePath("/reports");
  return report;
}

export async function createShareLinkAction(
  reportId: string,
  label: string,
  expiresInDays = 30
) {
  const user = await getCurrentUser();
  const report = await prisma.clientReport.findUniqueOrThrow({
    where: { id: reportId },
  });
  assertClientAccess(user, report.clientId, "share_export");

  const token = crypto.randomBytes(16).toString("hex");
  const expiresAt = new Date();
  expiresAt.setUTCDate(expiresAt.getUTCDate() + Math.max(1, expiresInDays));

  const link = await prisma.shareLink.create({
    data: {
      reportId: report.id,
      clientId: report.clientId,
      token,
      label: label.trim() || "Client Stakeholder Read-Only Link",
      expiresAt,
      createdByUserId: user.id,
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId: report.clientId,
    channel: "UI",
    action: "SHARE_LINK_CREATED",
    target: link.id,
    metadata: { reportId: report.id, expiresAt: expiresAt.toISOString() },
  });

  revalidatePath("/reports");
  return link;
}

export async function revokeShareLinkAction(shareLinkId: string) {
  const user = await getCurrentUser();
  const link = await prisma.shareLink.findUniqueOrThrow({
    where: { id: shareLinkId },
  });
  assertClientAccess(user, link.clientId, "share_export");

  await prisma.shareLink.update({
    where: { id: shareLinkId },
    data: { revokedAt: new Date() },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId: link.clientId,
    channel: "UI",
    action: "SHARE_LINK_REVOKED",
    target: shareLinkId,
  });

  revalidatePath("/reports");
}

export async function saveGbpReplyDraftAction(
  reviewSnapshotId: string,
  draftText: string
) {
  const user = await getCurrentUser();
  const review = await prisma.gbpReviewSnapshot.findUniqueOrThrow({
    where: { id: reviewSnapshotId },
    include: { location: true },
  });
  assertClientAccess(user, review.location.clientId, "manage_gbp");

  const clean = draftText.trim();
  if (!clean) throw new Error("Draft text cannot be empty.");

  const draft = await prisma.gbpReplyDraft.upsert({
    where: { reviewSnapshotId },
    update: {
      draftText: clean,
      status: "DRAFT",
      authoredByUserId: user.id,
    },
    create: {
      reviewSnapshotId,
      clientId: review.location.clientId,
      draftText: clean,
      status: "DRAFT",
      authoredByUserId: user.id,
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId: review.location.clientId,
    channel: "UI",
    action: "GBP_REPLY_DRAFT_SAVED",
    target: reviewSnapshotId,
    approvalState: "DRAFT",
  });

  revalidatePath("/brand-presence");
  return draft;
}

export async function publishGbpReplyAction(
  reviewSnapshotId: string,
  finalReplyText: string
) {
  const user = await getCurrentUser();
  const review = await prisma.gbpReviewSnapshot.findUniqueOrThrow({
    where: { id: reviewSnapshotId },
    include: { location: true },
  });
  // Strict PRD §5.5 & §13 gate: requires explicit publish_replies permission
  assertClientAccess(user, review.location.clientId, "publish_replies");

  const clean = finalReplyText.trim();
  if (!clean) throw new Error("Reply text cannot be empty.");

  const now = new Date();
  await prisma.gbpReviewSnapshot.update({
    where: { id: reviewSnapshotId },
    data: {
      replyText: clean,
      replyUpdateTime: now,
    },
  });

  await prisma.gbpReplyDraft.upsert({
    where: { reviewSnapshotId },
    update: {
      draftText: clean,
      status: "PUBLISHED",
      approvedByUserId: user.id,
      approvedAt: now,
      publishedAt: now,
    },
    create: {
      reviewSnapshotId,
      clientId: review.location.clientId,
      draftText: clean,
      status: "PUBLISHED",
      authoredByUserId: user.id,
      approvedByUserId: user.id,
      approvedAt: now,
      publishedAt: now,
    },
  });

  if (!review.replyText && review.location.unansweredCount > 0) {
    await prisma.gbpLocation.update({
      where: { id: review.locationId },
      data: { unansweredCount: { decrement: 1 } },
    });
  }

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId: review.location.clientId,
    channel: "UI",
    action: "GBP_REPLY_PUBLISHED",
    target: reviewSnapshotId,
    approvalState: "APPROVED",
    metadata: { externalReviewId: review.externalReviewId },
  });

  revalidatePath("/brand-presence");
}

export async function addSocialProfileCandidateAction(input: {
  clientId: string;
  platform: string;
  handle: string;
  url: string;
}) {
  const user = await getCurrentUser();
  assertClientAccess(user, input.clientId, "edit_rules");

  const profile = await prisma.socialProfile.create({
    data: {
      clientId: input.clientId,
      platform: input.platform,
      handle: input.handle.trim(),
      url: input.url.trim(),
      verificationState: "CANDIDATE",
      discoverySource: `Manual entry by ${user.email}`,
      confidence: 0.8,
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId: input.clientId,
    channel: "UI",
    action: "SOCIAL_PROFILE_ADDED",
    target: profile.id,
  });

  revalidatePath("/brand-presence");
  return profile;
}

export async function createSeoTestAction(input: {
  siteId: string;
  title: string;
  date: string;
  description: string;
  testedUrls: string;
}) {
  const user = await getCurrentUser();
  const { clientId } = await assertSiteAccess(user, input.siteId, "edit_rules");

  const cleanUrls = input.testedUrls
    .split(/[\n,]+/)
    .map((u) => u.trim())
    .filter(Boolean);
  const fullDesc = [
    input.description.trim(),
    cleanUrls.length > 0 ? `URLs: ${cleanUrls.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const annotation = await prisma.annotation.create({
    data: {
      siteId: input.siteId,
      date: input.date || new Date().toISOString().slice(0, 10),
      title: input.title.trim() || "Untitled SEO Experiment",
      description: fullDesc || null,
      category: "SEO_TEST",
      authorUserId: user.id,
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: "SEO_TEST_CREATED",
    target: annotation.id,
    metadata: { title: annotation.title, date: annotation.date, urlCount: cleanUrls.length },
  });

  revalidatePath(`/sites/${input.siteId}/insights`);
  revalidatePath(`/sites/${input.siteId}/insights/seo-tests`);
  return annotation;
}

export async function deleteSeoTestAction(annotationId: string, siteId: string) {
  const user = await getCurrentUser();
  const { clientId } = await assertSiteAccess(user, siteId, "edit_rules");

  await prisma.annotation.deleteMany({
    where: { id: annotationId, siteId, category: "SEO_TEST" },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: "SEO_TEST_DELETED",
    target: annotationId,
  });

  revalidatePath(`/sites/${siteId}/insights`);
  revalidatePath(`/sites/${siteId}/insights/seo-tests`);
}

export async function createTrackedGroupAction(input: {
  siteId: string;
  name: string;
  groupType: "KEYWORD_GROUP" | "PAGE_GROUP";
  description?: string;
  itemsRaw: string;
  matchMode: "EXACT" | "CONTAINS";
  tagsRaw?: string;
  launchDate?: string;
  alertDropPct?: number;
  primaryMetric?: "clicks" | "impressions" | "position" | "ctr";
  targetCountry?: string;
  targetDevice?: string;
}) {
  const user = await getCurrentUser();
  const { clientId } = await assertSiteAccess(user, input.siteId, "edit_rules");

  const items = Array.from(
    new Set(
      input.itemsRaw
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
  if (items.length === 0) {
    throw new Error("Please enter at least one keyword or page URL.");
  }

  const tags = Array.from(
    new Set(
      (input.tagsRaw ?? "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );

  const group = await prisma.trackedGroup.create({
    data: {
      siteId: input.siteId,
      name: input.name.trim() || "Untitled Tracked Group",
      groupType: input.groupType === "PAGE_GROUP" ? "PAGE_GROUP" : "KEYWORD_GROUP",
      description: input.description?.trim() || null,
      itemsJson: JSON.stringify(items),
      matchMode: input.matchMode === "EXACT" ? "EXACT" : "CONTAINS",
      tagsJson: JSON.stringify(tags),
      launchDate: input.launchDate?.trim() || null,
      alertDropPct: Math.max(5, Math.min(80, Number(input.alertDropPct) || 15)),
      primaryMetric: input.primaryMetric ?? "clicks",
      targetCountry: input.targetCountry?.trim().toUpperCase() || "ALL",
      targetDevice: input.targetDevice?.trim().toUpperCase() || "ALL",
      createdByUserId: user.id,
    },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: "TRACKED_GROUP_CREATED",
    target: group.id,
    metadata: {
      name: group.name,
      groupType: group.groupType,
      itemCount: items.length,
    },
  });

  revalidatePath(`/sites/${input.siteId}/groups`);
  revalidatePath(`/sites/${input.siteId}`);
  return group;
}

export async function deleteTrackedGroupAction(groupId: string, siteId: string) {
  const user = await getCurrentUser();
  const { clientId } = await assertSiteAccess(user, siteId, "edit_rules");

  await prisma.trackedGroup.deleteMany({
    where: { id: groupId, siteId },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId,
    channel: "UI",
    action: "TRACKED_GROUP_DELETED",
    target: groupId,
  });

  revalidatePath(`/sites/${siteId}/groups`);
}

export async function explainMetricChangeAction(input: {
  siteId?: string;
  metric?: string;
  days?: number;
  includeProvisional?: boolean;
  topN?: number;
}): Promise<
  | { ok: true; data: MetricChangeExplanation }
  | { ok: false; error: string; statusCode: number }
> {
  try {
    const user = await getCurrentUser();
    const data = await explainMetricChange(user, {
      siteId: input.siteId,
      metric: input.metric ?? "clicks",
      days: input.days ?? 28,
      includeProvisional: input.includeProvisional ?? false,
      topN: input.topN ?? 5,
    });
    return { ok: true, data };
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return { ok: false, error: err.message, statusCode: err.statusCode };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Unable to explain metric change.",
      statusCode: 500,
    };
  }
}

export async function checkConnectivityAction(input: {
  scope?: "auto" | "system" | "client";
  siteId?: string;
  clientId?: string;
} = {}): Promise<
  | { ok: true; data: ConnectivityReport }
  | { ok: false; error: string; statusCode: number }
> {
  try {
    const user = await getCurrentUser();
    const data = await getConnectivityStatus(user, {
      scope: input.scope ?? "auto",
      siteId: input.siteId,
      clientId: input.clientId,
    });
    return { ok: true, data };
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return { ok: false, error: err.message, statusCode: err.statusCode };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Connectivity check failed.",
      statusCode: 500,
    };
  }
}

export async function sendClientReportEmailAction(input: {
  reportId: string;
  recipientEmail: string;
  recipientName?: string;
  customNote?: string;
}) {
  try {
    const user = await getCurrentUser();
    const res = await dispatchClientReportEmail(user, input);
    revalidatePath("/reports");
    return { ok: true as const, data: res };
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return { ok: false as const, error: err.message, statusCode: err.statusCode };
    }
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : "Failed to email client report.",
      statusCode: 500,
    };
  }
}

export async function runDatabaseDedupeAction(
  input: { dryRun?: boolean } = {}
): Promise<
  | { ok: true; data: DedupeSummary }
  | { ok: false; error: string; statusCode: number }
> {
  try {
    const user = await getCurrentUser();
    assertPermission(user, "manage_users");
    if (user.role !== "OWNER") {
      throw new AuthorizationError(
        "Organization-wide duplicate cleanup requires OWNER role.",
        403
      );
    }
    const summary = await dedupeDatabaseRecords({ dryRun: Boolean(input.dryRun) });
    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      channel: "UI",
      action: input.dryRun ? "DB_DEDUPE_DRY_RUN" : "DB_DEDUPE_EXECUTED",
      target: "organisation",
      metadata: {
        totalGroupsDeduped: summary.totalGroupsDeduped,
        totalDuplicatesRemoved: summary.totalDuplicatesRemoved,
      },
    });
    if (!input.dryRun) {
      revalidatePath("/alerts");
      revalidatePath("/admin");
    }
    return { ok: true, data: summary };
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return { ok: false, error: err.message, statusCode: err.statusCode };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Duplicate cleanup failed.",
      statusCode: 500,
    };
  }
}

export async function rotateAgencyConnectorAction() {
  const user = await getCurrentUser();
  if (user.role !== "OWNER" && user.role !== "ADMIN") {
    throw new AuthorizationError("Only OWNER or ADMIN can rotate the agency MCP key.", 403);
  }
  const { rotateAgencyMcpConnector } = await import("@/lib/mcp/agency-connector");
  const next = await rotateAgencyMcpConnector(user.orgId, user.id);
  revalidatePath("/mcp-hub");
  return { ok: true, connectorKey: next.connectorKey };
}
