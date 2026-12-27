import crypto from "crypto";
import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { getClientMcpRules } from "@/lib/mcp/client-rules";
import { resolveAuthorizedSite } from "@/lib/mcp/client-rules";
import { createUndoToken, mcpStructuredError } from "@/lib/mcp/undo";
import { buildReportTimeline, evaluateReportEvents, type CustomReportCardSpec } from "@/lib/semantic/report-timeline";
import { resolveReportScope, toGscScope } from "@/lib/semantic/report-timeline";
import { buildDemandBlock, buildProjectReport, demandKeywordCandidates } from "@/lib/semantic/project-report";
import { refreshDemandFromAds, saveDemandRows } from "@/lib/semantic/keyword-demand-store";
import { normalizeKeyword, type KeywordDemandRow } from "@/lib/semantic/keyword-demand";
import { getGscHistory, getGscRows, type GscScope } from "@/lib/connectors/gsc-history";
import { addDays } from "@/lib/semantic/impact-model";
import { takeSnapshots } from "@/lib/mcp/snapshots";
import { approveMcpRequest } from "@/lib/mcp/workspace";

export async function createMcpReport(
  user: AuthContext,
  args: {
    siteId: string;
    title: string;
    reportType?: "CUSTOM_SHEET" | "SILO_TRACKER" | "QUERY_COHORT" | "PAGE_COHORT";
    siloId?: string;
    queries?: string[];
    urls?: string[];
    urlRegex?: string;
    queryRegex?: string;
    cards?: string[];
    customCards?: CustomReportCardSpec[];
    metricKeys?: string[];
    cadence?: "Weekly" | "Monthly";
    narrative?: string;
    dryRun?: boolean;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  await assertSiteAccess(user, site.id, "edit_rules");

  let groupName: string | null = null;
  if (args.siloId) {
    const g = await prisma.trackedGroup.findFirst({
      where: { id: args.siloId, siteId: site.id, deletedAt: null },
      select: { name: true },
    });
    groupName = g?.name ?? null;
  }

  const metricKeys = args.metricKeys?.length
    ? args.metricKeys
    : ["gsc_clicks", "gsc_impressions", "gsc_ctr", "gsc_position", "ga4_visitors", "ga4_signups"];

  const cadence = args.cadence === "Weekly" ? "Weekly" : "Monthly";
  const now = new Date();
  const endStr = now.toISOString().slice(0, 10);
  const startStr = new Date(now.getTime() - (cadence === "Weekly" ? 6 : 27) * 86400_000)
    .toISOString()
    .slice(0, 10);

  const modulesJson = JSON.stringify({
    type: "CUSTOM_SHEET",
    cadence,
    columns: [{ id: "c1", label: cadence === "Weekly" ? "Current Week" : "Current Month", start: startStr, end: endStr }],
    metricKeys,
    groupId: args.siloId ?? null,
    groupName,
  });

  const scopeJson = JSON.stringify({
    queries: args.queries ?? [],
    urls: args.urls ?? [],
    ...(args.urlRegex ? { urlRegex: args.urlRegex } : {}),
    ...(args.queryRegex ? { queryRegex: args.queryRegex } : {}),
    ...(args.cards?.length ? { cards: args.cards } : {}),
    ...(args.customCards?.length ? { customCards: args.customCards } : {}),
    siloId: args.siloId ?? null,
  });

  if (args.dryRun) {
    return {
      ok: true,
      dryRun: true,
      wouldCreate: { siteId: site.id, title: args.title, reportType: args.reportType ?? "CUSTOM_SHEET", metricKeys },
    };
  }

  const created = await prisma.clientReport.create({
    data: {
      clientId: site.clientId,
      siteId: site.id,
      title: args.title.trim(),
      reportType: args.reportType ?? (args.siloId ? "SILO_TRACKER" : args.queries?.length ? "QUERY_COHORT" : args.urls?.length ? "PAGE_COHORT" : "CUSTOM_SHEET"),
      siloId: args.siloId ?? null,
      scopeJson,
      createdVia: "MCP",
      dateRangeDays: cadence === "Weekly" ? 7 : 28,
      modulesJson,
      narrative: args.narrative ?? "",
      createdByUserId: user.id,
    },
  });

  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "report_manage:create",
    entityType: "ClientReport",
    entityId: created.id,
    before: null,
    after: created,
  });

  return {
    ok: true,
    undoToken,
    report: {
      id: created.id,
      siteId: created.siteId,
      hostname: site.hostname,
      title: created.title,
      reportType: created.reportType,
      url: `/sites/${site.id}/reports/${created.id}`,
    },
  };
}

export async function listMcpReports(
  user: AuthContext,
  args: { siteId?: string; reportType?: string }
) {
  let siteId: string | undefined;
  if (args.siteId) {
    const site = await resolveAuthorizedSite(user, args.siteId);
    siteId = site.id;
  }

  const rows = await prisma.clientReport.findMany({
    where: {
      clientId: { in: user.authorizedClientIds },
      deletedAt: null,
      ...(siteId ? { siteId } : {}),
      ...(args.reportType ? { reportType: args.reportType } : {}),
    },
    include: {
      site: { select: { hostname: true } },
      client: { select: { name: true } },
      _count: { select: { events: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return {
    count: rows.length,
    reports: rows.map((r) => ({
      id: r.id,
      siteId: r.siteId,
      clientName: r.client.name,
      hostname: r.site.hostname,
      title: r.title,
      reportType: r.reportType,
      createdVia: r.createdVia,
      eventCount: r._count.events,
      url: `/sites/${r.siteId}/reports/${r.id}`,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export async function getMcpReport(
  user: AuthContext,
  args: {
    reportId: string;
    days?: number;
    startDate?: string;
    endDate?: string;
    includeTimeline?: boolean;
    includeInsights?: boolean;
    compact?: boolean;
  }
) {
  const report = await prisma.clientReport.findFirst({
    where: { id: args.reportId, deletedAt: null },
    select: { id: true, siteId: true },
  });
  if (!report) {
    return mcpStructuredError("REPORT_NOT_FOUND", `Report "${args.reportId}" not found.`);
  }
  await assertSiteAccess(user, report.siteId, "view_analytics");

  const timeline = await buildReportTimeline(report.id, {
    days: args.days ?? 60,
    startDate: args.startDate,
    endDate: args.endDate,
  });

  const insights =
    args.includeInsights !== false ? await evaluateReportEvents(report.id) : undefined;

  const isCompact = args.compact !== false;
  return {
    report: timeline.report,
    dateRange: timeline.dateRange,
    totals: {
      gscClicks: timeline.series.reduce((s, p) => s + p.gscClicks, 0),
      gscImpressions: timeline.series.reduce((s, p) => s + p.gscImpressions, 0),
      ga4Sessions: timeline.series.reduce((s, p) => s + p.ga4Sessions, 0),
      ga4KeyEvents: timeline.series.reduce((s, p) => s + p.ga4KeyEvents, 0),
      bingClicks: timeline.series.reduce((s, p) => s + p.bingClicks, 0),
    },
    events: timeline.events,
    ...(timeline.evaluatedCustomCards?.length ? { customCards: timeline.evaluatedCustomCards } : {}),
    ...(args.includeTimeline !== false
      ? isCompact
        ? {
            timelineHeaders: ["date", "gscClicks", "gscImpressions", "gscCtr", "gscPosition", "ga4Sessions", "ga4KeyEvents"],
            timelineRows: timeline.series.map((p) => [
              p.date,
              p.gscClicks,
              p.gscImpressions,
              p.gscCtr,
              p.gscPosition,
              p.ga4Sessions,
              p.ga4KeyEvents,
            ]),
          }
        : { timelineSeries: timeline.series }
      : {}),
    ...(insights ? { insights } : {}),
  };
}

export async function updateMcpReport(
  user: AuthContext,
  args: {
    reportId: string;
    title?: string;
    narrative?: string;
    queries?: string[];
    urls?: string[];
    addQueries?: string[];
    addUrls?: string[];
    removeQueries?: string[];
    removeUrls?: string[];
    urlRegex?: string;
    queryRegex?: string;
    cards?: string[];
    customCards?: CustomReportCardSpec[];
    addCustomCard?: CustomReportCardSpec;
    removeCustomCardId?: string;
    siloId?: string | null;
    projectStart?: string | null;
    showImpactToClient?: boolean;
    dryRun?: boolean;
  }
) {
  const existing = await prisma.clientReport.findFirst({
    where: { id: args.reportId, deletedAt: null },
  });
  if (!existing) {
    return mcpStructuredError("REPORT_NOT_FOUND", `Report "${args.reportId}" not found.`);
  }
  await assertSiteAccess(user, existing.siteId, "edit_rules");

  let nextScope: {
    queries?: string[];
    urls?: string[];
    urlRegex?: string;
    queryRegex?: string;
    cards?: string[];
    customCards?: CustomReportCardSpec[];
    siloId?: string | null;
    projectStart?: string | null;
    showImpactToClient?: boolean;
  } = {};
  try {
    nextScope = JSON.parse(existing.scopeJson);
  } catch {
    nextScope = {};
  }
  if (args.queries !== undefined) nextScope.queries = args.queries;
  if (args.urls !== undefined) nextScope.urls = args.urls;
  if (args.addQueries?.length) {
    nextScope.queries = Array.from(new Set([...(nextScope.queries ?? []), ...args.addQueries]));
  }
  if (args.addUrls?.length) {
    nextScope.urls = Array.from(new Set([...(nextScope.urls ?? []), ...args.addUrls]));
  }
  if (args.removeQueries?.length) {
    const rem = new Set(args.removeQueries.map((q) => q.toLowerCase()));
    nextScope.queries = (nextScope.queries ?? []).filter((q) => !rem.has(q.toLowerCase()));
  }
  if (args.removeUrls?.length) {
    const rem = new Set(args.removeUrls);
    nextScope.urls = (nextScope.urls ?? []).filter((u) => !rem.has(u));
  }
  if (args.urlRegex !== undefined) nextScope.urlRegex = args.urlRegex;
  if (args.queryRegex !== undefined) nextScope.queryRegex = args.queryRegex;
  if (args.cards !== undefined) nextScope.cards = args.cards;
  if (args.customCards !== undefined) nextScope.customCards = args.customCards;
  if (args.addCustomCard) {
    const cur = nextScope.customCards ?? [];
    const cardWithId: CustomReportCardSpec = {
      ...args.addCustomCard,
      id: args.addCustomCard.id || `card_${Date.now().toString(36)}`,
    };
    nextScope.customCards = [...cur.filter((c) => c.id !== cardWithId.id), cardWithId];
  }
  if (args.removeCustomCardId) {
    nextScope.customCards = (nextScope.customCards ?? []).filter((c) => c.id !== args.removeCustomCardId);
  }
  if (args.siloId !== undefined) nextScope.siloId = args.siloId;
  if (args.projectStart !== undefined) nextScope.projectStart = args.projectStart;
  if (args.showImpactToClient !== undefined) nextScope.showImpactToClient = args.showImpactToClient;

  if (args.dryRun) {
    return { ok: true, dryRun: true, before: existing, nextScope };
  }

  const updated = await prisma.clientReport.update({
    where: { id: existing.id },
    data: {
      ...(args.title !== undefined ? { title: args.title.trim() } : {}),
      ...(args.narrative !== undefined ? { narrative: args.narrative } : {}),
      ...(args.siloId !== undefined ? { siloId: args.siloId } : {}),
      scopeJson: JSON.stringify(nextScope),
    },
  });

  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "report_manage:update",
    entityType: "ClientReport",
    entityId: existing.id,
    before: existing,
    after: updated,
  });

  return { ok: true, undoToken, report: updated };
}

export async function deleteMcpReport(
  user: AuthContext,
  args: { reportId: string; autoApprove?: boolean; dryRun?: boolean }
) {
  const existing = await prisma.clientReport.findFirst({
    where: { id: args.reportId, deletedAt: null },
  });
  if (!existing) {
    return mcpStructuredError("REPORT_NOT_FOUND", `Report "${args.reportId}" not found.`);
  }
  await assertSiteAccess(user, existing.siteId, "edit_rules");
  if (args.dryRun) return { ok: true, dryRun: true, reportId: existing.id };

  const req = await prisma.mcpApprovalRequest.create({
    data: {
      userId: user.id,
      clientId: existing.clientId,
      siteId: existing.siteId,
      actionType: "DELETE_REPORT",
      title: `Delete report: ${existing.title}`,
      summary: `Report ${existing.title} (${existing.id})`,
      payloadJson: JSON.stringify({ reportId: existing.id }),
      status: "PENDING",
    },
  });

  if (args.autoApprove && (user.role === "OWNER" || user.role === "ADMIN")) {
    await prisma.clientReport.update({ where: { id: existing.id }, data: { deletedAt: new Date() } });
    return approveMcpRequest(user, { requestId: req.id, action: "approve" });
  }
  return { ok: true, approvalState: "PENDING_APPROVAL", approvalRequestId: req.id };
}

export async function plotReportTimelineEvent(
  user: AuthContext,
  args: {
    siteId: string;
    reportId?: string;
    date: string;
    title: string;
    category?: string;
    note?: string;
    urls?: string[];
    queries?: string[];
    trackedMetrics?: string[];
    captureSnapshot?: boolean;
    dryRun?: boolean;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  await assertSiteAccess(user, site.id, "edit_rules");

  if (args.reportId) {
    const r = await prisma.clientReport.findFirst({
      where: { id: args.reportId, siteId: site.id, deletedAt: null },
      select: { id: true },
    });
    if (!r) {
      return mcpStructuredError("REPORT_NOT_FOUND", `Report "${args.reportId}" not found on ${site.hostname}.`);
    }
  }

  if (args.dryRun) {
    return { ok: true, dryRun: true, wouldPlotEvent: args };
  }

  let afterSnapshotId: string | null = null;
  if (args.captureSnapshot && args.urls && args.urls.length > 0) {
    const snap = await takeSnapshots(user, { siteId: site.id, urls: args.urls.slice(0, 10) }).catch(() => null);
    afterSnapshotId = snap?.results?.[0]?.snapshotId ?? null;
  }

  const created = await prisma.reportEvent.create({
    data: {
      siteId: site.id,
      reportId: args.reportId ?? null,
      date: args.date,
      title: args.title.trim(),
      category: args.category ?? "META_UPDATE",
      note: args.note ?? "",
      affectedUrlsJson: JSON.stringify(args.urls ?? []),
      affectedQueriesJson: JSON.stringify(args.queries ?? []),
      trackedMetricsJson: JSON.stringify(
        args.trackedMetrics?.length
          ? args.trackedMetrics
          : ["gsc_clicks", "gsc_impressions", "gsc_ctr", "gsc_position"]
      ),
      afterSnapshotId,
      source: "MCP",
      createdByUserId: user.id,
    },
  });

  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "report_manage:plot_event",
    entityType: "ReportEvent",
    entityId: created.id,
    before: null,
    after: created,
  });

  return {
    ok: true,
    undoToken,
    event: created,
    viewUrl: args.reportId ? `/sites/${site.id}/reports/${args.reportId}?tab=timeline` : `/sites/${site.id}/reports`,
  };
}

export async function getReportTimelineInsights(
  user: AuthContext,
  args: { reportId: string; eventId?: string; windowDays?: number }
) {
  const report = await prisma.clientReport.findFirst({
    where: { id: args.reportId, deletedAt: null },
    select: { id: true, siteId: true },
  });
  if (!report) {
    return mcpStructuredError("REPORT_NOT_FOUND", `Report "${args.reportId}" not found.`);
  }
  await assertSiteAccess(user, report.siteId, "view_analytics");
  return evaluateReportEvents(report.id, {
    eventId: args.eventId,
    windowDays: args.windowDays,
  });
}

export async function createMcpReportShareLink(
  user: AuthContext,
  args: { reportId: string; label?: string; revoke?: boolean }
) {
  const report = await prisma.clientReport.findFirst({
    where: { id: args.reportId, deletedAt: null },
    select: { id: true, clientId: true, siteId: true, title: true },
  });
  if (!report) {
    return mcpStructuredError("REPORT_NOT_FOUND", `Report "${args.reportId}" not found.`);
  }
  await assertSiteAccess(user, report.siteId, "edit_rules");

  if (args.revoke) {
    await prisma.shareLink.updateMany({
      where: { reportId: report.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true, revoked: true, reportId: report.id };
  }

  const existing = await prisma.shareLink.findFirst({
    where: { reportId: report.id, revokedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (existing) {
    return { ok: true, sharePath: `/share/${existing.token}`, token: existing.token };
  }

  const token = crypto.randomBytes(20).toString("hex");
  const created = await prisma.shareLink.create({
    data: {
      reportId: report.id,
      clientId: report.clientId,
      token,
      label: args.label ?? `${report.title} — Client View`,
      createdByUserId: user.id,
    },
  });
  return { ok: true, sharePath: `/share/${created.token}`, token: created.token };
}

/** Whole-project view for Claude: the same numbers the report page shows, without the daily rows. */
export async function getMcpProjectTimeline(user: AuthContext, args: { reportId?: string; siteId?: string }) {
  const target = await resolveDemandTarget(user, args);
  if ("error" in target) return target.error;
  const r = await buildProjectReport({
    siteId: target.siteId,
    reportId: args.reportId ?? null,
    scope: target.scope,
    projectStart: target.projectStart,
    activeCards: target.cards,
    audience: "team",
  });
  return {
    coverage: r.coverage,
    period: r.period,
    projectStart: r.projectStart,
    headline: r.headline,
    subline: r.subline,
    kpis: r.kpis,
    sinceStart: r.sinceStart,
    tally: r.tally,
    work: r.work.map(({ weekly: _weekly, ...w }) => ({ ...w, urls: w.urls.slice(0, 10), queries: w.queries.slice(0, 10) })),
    googleUpdates: r.updates,
    findings: r.cards.map((c) => ({ card: c.title, headline: c.headline, detail: c.detail, next: c.action, top: c.table?.rows.slice(0, 5) })),
    demand: r.demand.summary,
    weekHeaders: ["weekStart", "clicks", "impressions", "position"],
    weekRows: r.weeks.map((w) => [w.start, w.clicks, w.impressions, Number(w.position.toFixed(1))]),
  };
}

async function resolveDemandTarget(user: AuthContext, args: { reportId?: string; siteId?: string }) {
  if (args.reportId) {
    const report = await prisma.clientReport.findFirst({ where: { id: args.reportId, deletedAt: null } });
    if (!report) return { error: mcpStructuredError("REPORT_NOT_FOUND", `Report "${args.reportId}" not found.`) };
    await assertSiteAccess(user, report.siteId, "view_analytics");
    const scope = await resolveReportScope(report);
    return { siteId: report.siteId, scope: toGscScope(scope), projectStart: scope.projectStart ?? null, cards: scope.cards };
  }
  if (!args.siteId) return { error: mcpStructuredError("MISSING_TARGET", "Pass reportId or siteId.") };
  const site = await resolveAuthorizedSite(user, args.siteId);
  return { siteId: site.id, scope: { kind: "site" } as GscScope, projectStart: null, cards: undefined };
}

export async function manageMcpDemand(
  user: AuthContext,
  args: {
    action: "demand_get" | "demand_import" | "demand_refresh";
    siteId?: string;
    reportId?: string;
    keywords?: Array<{ keyword?: string; avgMonthly?: number; monthly?: Record<string, number> } | string>;
    geo?: string;
  }
) {
  const target = await resolveDemandTarget(user, args);
  if ("error" in target) return target.error;

  if (args.action === "demand_import") {
    const rows: KeywordDemandRow[] = (args.keywords ?? []).flatMap((k) => {
      if (typeof k === "string" || !k.keyword?.trim()) return [];
      const monthly = Object.fromEntries(
        Object.entries(k.monthly ?? {}).filter(([m, v]) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m) && Number.isFinite(Number(v)) && Number(v) >= 0).map(([m, v]) => [m, Number(v)])
      );
      return [{ keyword: normalizeKeyword(k.keyword), avgMonthly: Number.isFinite(k.avgMonthly) ? Number(k.avgMonthly) : null, monthly }];
    });
    if (rows.length === 0) {
      return mcpStructuredError("NO_KEYWORDS", "Pass keywords: [{ keyword, avgMonthly, monthly: { 'YYYY-MM': searches } }].");
    }
    const set = await saveDemandRows(user, target.siteId, rows, { source: "MCP", geo: args.geo });
    return { ok: true, imported: rows.length, total: set.rows.length, geo: set.geo };
  }

  if (args.action === "demand_refresh") {
    const named = (args.keywords ?? []).map((k) => (typeof k === "string" ? k : k.keyword ?? "")).filter(Boolean);
    const list = named.length ? named : await demandKeywordCandidates(target.siteId, target.scope);
    return { ok: true, ...(await refreshDemandFromAds(user, target.siteId, list, { geo: args.geo })) };
  }

  const [{ coverageEnd }, siteRow, rules] = await Promise.all([
    getGscHistory(target.siteId, { kind: "site" }),
    prisma.site.findUnique({ where: { id: target.siteId }, include: { client: { select: { name: true, brandedTermsJson: true } } } }),
    getClientMcpRules(target.siteId),
  ]);
  const queries = await getGscRows(target.siteId, target.scope, "query", addDays(coverageEnd, -27), coverageEnd);
  let brandTerms: string[] = [];
  try {
    brandTerms = siteRow?.client ? (JSON.parse(siteRow.client.brandedTermsJson) as string[]) : [];
  } catch {
    brandTerms = [];
  }
  const d = await buildDemandBlock(target.siteId, target.scope, queries, siteRow?.client ? {
    clientName: siteRow.client.name,
    brandTerms,
    competitors: (rules.competitors ?? []).map((name) => ({ name, terms: rules.competitorBrandTerms?.[name] ?? [name] })),
    adsCustomerId: rules.adsCustomerId ?? null,
  } : undefined);
  return { ...d, keywords: d.keywords.slice(0, 50).map(({ trend: _trend, ...k }) => k) };
}
