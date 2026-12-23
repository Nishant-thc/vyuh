import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { resolveAuthorizedSite, getClientMcpRules, resolveDatePreset } from "@/lib/mcp/client-rules";
import { createUndoToken, mcpStructuredError } from "@/lib/mcp/undo";
import { approveMcpRequest } from "@/lib/mcp/workspace";
import { executeGscLiveQuery, executeGa4LiveReport } from "@/lib/mcp/live-tools";
import { takeSnapshots } from "@/lib/mcp/snapshots";
import { normalizeHostname } from "@/lib/connectors/property-matcher";

async function resolveSiteForSilo(user: AuthContext, siloId: string, siteId?: string) {
  if (siteId) return resolveAuthorizedSite(user, siteId);
  const row = await prisma.trackedGroup.findFirst({
    where: { id: siloId, deletedAt: null },
    select: { siteId: true },
  });
  if (!row) {
    throw new Error(`Silo "${siloId}" not found.`);
  }
  return resolveAuthorizedSite(user, row.siteId);
}

export type SiloType = "page" | "query";
export type SiloContentType = "blog" | "landing" | "product" | "category" | "other";

export interface SiloItemMeta {
  targetKeywords?: Array<{ keyword: string; volume?: number; source?: string }>;
  goLiveDate?: string;
  deliverableType?: string;
  sourceDocLink?: string;
  status?: "planned" | "live" | "removed";
  notes?: string;
  canonical?: string | null;
  httpStatus?: number | null;
  // Query item fields
  matchType?: "exact" | "regex";
  volume?: number;
  volumeSource?: string;
  targetUrl?: string;
  intent?: string;
  branded?: boolean;
  addedDate?: string;
  removedAt?: string;
}

export function normalizeSiloUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  try {
    const u = new URL(trimmed.startsWith("http") ? trimmed : `https://placeholder.local${trimmed.startsWith("/") ? "" : "/"}${trimmed}`);
    for (const k of Array.from(u.searchParams.keys())) {
      if (k.startsWith("utm_") || k === "fbclid" || k === "gclid" || k === "msclkid") {
        u.searchParams.delete(k);
      }
    }
    const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, "") : "/";
    const search = u.searchParams.toString();
    if (trimmed.startsWith("http")) {
      return `${u.protocol}//${u.hostname.toLowerCase()}${path}${search ? `?${search}` : ""}`;
    }
    return `${path}${search ? `?${search}` : ""}`;
  } catch {
    return trimmed;
  }
}

function toDbGroupType(type: SiloType): "PAGE_GROUP" | "KEYWORD_GROUP" {
  return type === "query" ? "KEYWORD_GROUP" : "PAGE_GROUP";
}

function fromDbGroupType(gt: string): SiloType {
  return gt === "KEYWORD_GROUP" ? "query" : "page";
}

function parseMeta(jsonStr: string): Record<string, SiloItemMeta> {
  try {
    return JSON.parse(jsonStr) as Record<string, SiloItemMeta>;
  } catch {
    return {};
  }
}

export async function listSilos(
  user: AuthContext,
  args: {
    siteId: string;
    type?: SiloType;
    contentType?: SiloContentType;
    tag?: string;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const groups = await prisma.trackedGroup.findMany({
    where: {
      siteId: site.id,
      deletedAt: null,
      ...(args.type ? { groupType: toDbGroupType(args.type) } : {}),
      ...(args.contentType ? { contentType: args.contentType } : {}),
    },
    orderBy: { updatedAt: "desc" },
  });

  const filtered = args.tag
    ? groups.filter((g) => {
        const tags = JSON.parse(g.tagsJson) as string[];
        return tags.some((t) => t.toLowerCase() === args.tag!.toLowerCase());
      })
    : groups;

  const sinceDate = new Date(Date.now() - 28 * 86400_000).toISOString().slice(0, 10);
  const [gscTotals] = await Promise.all([
    prisma.gscDailyTotal.aggregate({
      where: { siteId: site.id, date: { gte: sinceDate }, searchType: "WEB" },
      _sum: { clicks: true, impressions: true },
    }),
  ]);

  return {
    siteId: site.id,
    hostname: site.hostname,
    count: filtered.length,
    site28dBaseline: {
      clicks: gscTotals._sum.clicks ?? 0,
      impressions: gscTotals._sum.impressions ?? 0,
    },
    silos: filtered.map((g) => {
      const items = JSON.parse(g.itemsJson) as string[];
      const tags = JSON.parse(g.tagsJson) as string[];
      return {
        id: g.id,
        name: g.name,
        type: fromDbGroupType(g.groupType),
        contentType: g.contentType as SiloContentType,
        parentId: g.parentId,
        tags,
        matchRule: g.matchRule,
        itemCount: items.length,
        launchDate: g.launchDate,
        updatedAt: g.updatedAt.toISOString(),
      };
    }),
  };
}

export async function getSiloLive(
  user: AuthContext,
  args: {
    siteId?: string;
    siloId: string;
    startDate?: string;
    endDate?: string;
    compareStartDate?: string;
    compareEndDate?: string;
  }
) {
  const site = await resolveSiteForSilo(user, args.siloId, args.siteId);
  const silo = await prisma.trackedGroup.findFirst({
    where: { id: args.siloId, siteId: site.id, deletedAt: null },
  });
  if (!silo) {
    return mcpStructuredError("SILO_NOT_FOUND", `Silo "${args.siloId}" not found on ${site.hostname}.`);
  }

  const rules = await getClientMcpRules(site.id);
  const preset = resolveDatePreset("last_28d", rules.weekStartsOn ?? 1);
  const startDate = args.startDate ?? preset.startDate;
  const endDate = args.endDate ?? preset.endDate;
  const compareStartDate = args.compareStartDate ?? preset.compareStartDate;
  const compareEndDate = args.compareEndDate ?? preset.compareEndDate;

  const items = JSON.parse(silo.itemsJson) as string[];
  const metaMap = parseMeta(silo.itemsMetaJson);
  const siloType = fromDbGroupType(silo.groupType);

  if (items.length === 0) {
    return {
      meta: { source: "live", dateRange: `${startDate} to ${endDate}`, rowCount: 0, truncated: false },
      silo: {
        id: silo.id,
        name: silo.name,
        type: siloType,
        contentType: silo.contentType,
        tags: JSON.parse(silo.tagsJson),
        itemCount: 0,
      },
      totals: { gscClicks: 0, gscImpressions: 0, ga4Sessions: 0, ga4KeyEvents: 0 },
      items: [],
    };
  }

  const dim = siloType === "query" ? "query" : "page";
  const escaped = items.slice(0, 120).map((it) => it.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const gscByKey = new Map<string, { clicks: number; impressions: number; ctr: number; position: number }>();
  let dataSource: "live" | "cache_fallback" = "live";
  let liveWarning: string | null = null;

  try {
    const gscLive = (await executeGscLiveQuery(user, {
      siteId: site.id,
      startDate,
      endDate,
      compareStartDate,
      compareEndDate,
      dimensions: [dim],
      dimensionFilterGroups: [
        { filters: [{ dimension: dim, operator: "includingRegex", expression: escaped.join("|") }] },
      ],
      rowLimit: 500,
      includeTotals: true,
      compact: false,
    })) as {
      rows?: Array<{ keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }>;
      current?: {
        rows?: Array<{ keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number }>;
      };
    };

    const gscRows = gscLive.current?.rows ?? gscLive.rows ?? [];
    for (const r of gscRows) {
      const k = r.keys?.[0];
      if (!k) continue;
      const normKey = siloType === "page" ? normalizeSiloUrl(k) : k.toLowerCase();
      const cur = gscByKey.get(normKey) ?? { clicks: 0, impressions: 0, ctr: 0, position: 0 };
      cur.clicks += Number(r.clicks ?? 0);
      cur.impressions += Number(r.impressions ?? 0);
      cur.position = Number(r.position ?? 0);
      cur.ctr = cur.impressions > 0 ? Number(((cur.clicks / cur.impressions) * 100).toFixed(2)) : 0;
      gscByKey.set(normKey, cur);
    }
  } catch (err) {
    dataSource = "cache_fallback";
    liveWarning = `Live Google API unavailable (${err instanceof Error ? err.message : String(err)}); showing stored Vyuh DB data.`;
    if (siloType === "page") {
      const dbPages = await prisma.gscPageFact.findMany({
        where: { siteId: site.id, date: { gte: startDate, lte: endDate } },
        select: { pageUrl: true, clicks: true, impressions: true, positionSum: true },
      });
      const posAgg = new Map<string, number>();
      for (const r of dbPages) {
        const normKey = normalizeSiloUrl(r.pageUrl);
        const cur = gscByKey.get(normKey) ?? { clicks: 0, impressions: 0, ctr: 0, position: 0 };
        cur.clicks += r.clicks;
        cur.impressions += r.impressions;
        const pSum = (posAgg.get(normKey) ?? 0) + r.positionSum;
        posAgg.set(normKey, pSum);
        cur.position = cur.impressions > 0 ? Number((pSum / cur.impressions).toFixed(1)) : 0;
        cur.ctr = cur.impressions > 0 ? Number(((cur.clicks / cur.impressions) * 100).toFixed(2)) : 0;
        gscByKey.set(normKey, cur);
      }
    } else {
      const dbQueries = await prisma.gscQueryFact.findMany({
        where: { siteId: site.id, date: { gte: startDate, lte: endDate } },
        select: { query: true, clicks: true, impressions: true, positionSum: true },
      });
      const posAgg = new Map<string, number>();
      for (const r of dbQueries) {
        const normKey = r.query.toLowerCase();
        const cur = gscByKey.get(normKey) ?? { clicks: 0, impressions: 0, ctr: 0, position: 0 };
        cur.clicks += r.clicks;
        cur.impressions += r.impressions;
        const pSum = (posAgg.get(normKey) ?? 0) + r.positionSum;
        posAgg.set(normKey, pSum);
        cur.position = cur.impressions > 0 ? Number((pSum / cur.impressions).toFixed(1)) : 0;
        cur.ctr = cur.impressions > 0 ? Number(((cur.clicks / cur.impressions) * 100).toFixed(2)) : 0;
        gscByKey.set(normKey, cur);
      }
    }
  }

  let ga4ByPath = new Map<string, { sessions: number; keyEvents: number }>();
  if (site.ga4Property && siloType === "page") {
    try {
      const ga4Live = await executeGa4LiveReport(user, {
        siteId: site.id,
        startDate,
        endDate,
        dimensions: ["landingPagePlusQueryString"],
        metrics: ["sessions", "keyEvents"],
        limit: 500,
        compact: false,
      });
      const gaRows = ((ga4Live as { rows?: Array<Record<string, unknown>> }).rows ?? []) as Array<
        Record<string, unknown>
      >;
      for (const r of gaRows) {
        const lp = normalizeSiloUrl(String(r.landingPagePlusQueryString ?? ""));
        const cur = ga4ByPath.get(lp) ?? { sessions: 0, keyEvents: 0 };
        cur.sessions += Number(r.sessions ?? 0);
        cur.keyEvents += Number(r.keyEvents ?? 0);
        ga4ByPath.set(lp, cur);
      }
    } catch {
      const dbGa4 = await prisma.ga4LandingPageFact.findMany({
        where: { siteId: site.id, date: { gte: startDate, lte: endDate } },
        select: { pagePath: true, sessions: true, keyEvents: true },
      });
      for (const r of dbGa4) {
        const lp = normalizeSiloUrl(r.pagePath);
        const cur = ga4ByPath.get(lp) ?? { sessions: 0, keyEvents: 0 };
        cur.sessions += r.sessions;
        cur.keyEvents += r.keyEvents;
        ga4ByPath.set(lp, cur);
      }
    }
  }

  let totClicks = 0;
  let totImpr = 0;
  let totSessions = 0;
  let totKeyEvents = 0;

  const itemRows = items.map((item) => {
    const key = siloType === "page" ? normalizeSiloUrl(item) : item.toLowerCase();
    const pathOnly = siloType === "page" ? key.replace(/^https?:\/\/[^/]+/, "") || "/" : "";
    const g = gscByKey.get(key) ?? { clicks: 0, impressions: 0, ctr: 0, position: 0 };
    const a = ga4ByPath.get(pathOnly) ?? ga4ByPath.get(key) ?? { sessions: 0, keyEvents: 0 };
    totClicks += g.clicks;
    totImpr += g.impressions;
    totSessions += a.sessions;
    totKeyEvents += a.keyEvents;
    return {
      item,
      meta: metaMap[item] ?? {},
      gsc: g,
      ...(siloType === "page" && site.ga4Property ? { ga4: a } : {}),
    };
  });

  return {
    meta: {
      source: dataSource,
      ...(liveWarning ? { warning: liveWarning } : {}),
      dateRange: `${startDate} to ${endDate}`,
      compareRange: `${compareStartDate} to ${compareEndDate}`,
      rowCount: itemRows.length,
      truncated: false,
    },
    silo: {
      id: silo.id,
      name: silo.name,
      type: siloType,
      contentType: silo.contentType,
      parentId: silo.parentId,
      tags: JSON.parse(silo.tagsJson),
      matchRule: silo.matchRule,
      itemCount: items.length,
    },
    totals: {
      gscClicks: totClicks,
      gscImpressions: totImpr,
      gscCtrPct: totImpr > 0 ? Number(((totClicks / totImpr) * 100).toFixed(2)) : 0,
      ...(siloType === "page" && site.ga4Property
        ? { ga4Sessions: totSessions, ga4KeyEvents: totKeyEvents }
        : {}),
    },
    items: itemRows,
  };
}

export async function createSilo(
  user: AuthContext,
  args: {
    siteId: string;
    name: string;
    type: SiloType;
    contentType?: SiloContentType;
    parentId?: string;
    tags?: string[];
    matchRule?: string;
    launchDate?: string;
    description?: string;
    dryRun?: boolean;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  await assertSiteAccess(user, site.id, "edit_rules");

  if (args.matchRule) {
    try {
      new RegExp(args.matchRule, "iu");
    } catch (e) {
      return mcpStructuredError("INVALID_REGEX", `Invalid matchRule regex: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const data = {
    siteId: site.id,
    name: args.name.trim(),
    groupType: toDbGroupType(args.type),
    contentType: args.contentType ?? "other",
    parentId: args.parentId ?? null,
    tagsJson: JSON.stringify(args.tags ?? []),
    matchRule: args.matchRule ?? null,
    launchDate: args.launchDate ?? null,
    description: args.description ?? null,
    itemsJson: "[]",
    itemsMetaJson: "{}",
    createdByUserId: user.id,
  };

  if (args.dryRun) {
    return { ok: true, dryRun: true, wouldCreate: data };
  }

  const created = await prisma.trackedGroup.create({ data });
  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "create_silo",
    entityType: "TrackedGroup",
    entityId: created.id,
    before: null,
    after: created,
  });

  return {
    ok: true,
    undoToken,
    silo: {
      id: created.id,
      siteId: created.siteId,
      name: created.name,
      type: fromDbGroupType(created.groupType),
      contentType: created.contentType,
      parentId: created.parentId,
      tags: args.tags ?? [],
      matchRule: created.matchRule,
    },
  };
}

export async function updateSilo(
  user: AuthContext,
  args: {
    siteId?: string;
    siloId: string;
    name?: string;
    contentType?: SiloContentType;
    parentId?: string | null;
    tags?: string[];
    matchRule?: string | null;
    description?: string | null;
    dryRun?: boolean;
  }
) {
  const site = await resolveSiteForSilo(user, args.siloId, args.siteId);
  await assertSiteAccess(user, site.id, "edit_rules");
  const existing = await prisma.trackedGroup.findFirst({
    where: { id: args.siloId, siteId: site.id, deletedAt: null },
  });
  if (!existing) {
    return mcpStructuredError("SILO_NOT_FOUND", `Silo "${args.siloId}" not found on ${site.hostname}.`);
  }

  const patch = {
    ...(args.name !== undefined ? { name: args.name.trim() } : {}),
    ...(args.contentType !== undefined ? { contentType: args.contentType } : {}),
    ...(args.parentId !== undefined ? { parentId: args.parentId } : {}),
    ...(args.tags !== undefined ? { tagsJson: JSON.stringify(args.tags) } : {}),
    ...(args.matchRule !== undefined ? { matchRule: args.matchRule } : {}),
    ...(args.description !== undefined ? { description: args.description } : {}),
  };

  if (args.dryRun) {
    return { ok: true, dryRun: true, before: existing, patch };
  }

  const updated = await prisma.trackedGroup.update({
    where: { id: existing.id },
    data: patch,
  });

  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "update_silo",
    entityType: "TrackedGroup",
    entityId: existing.id,
    before: existing,
    after: updated,
  });

  return { ok: true, undoToken, silo: updated };
}

export async function addSiloItems(
  user: AuthContext,
  args: {
    siteId?: string;
    siloId: string;
    items: Array<string | ({ url?: string; query?: string } & SiloItemMeta)>;
    skipHttpCheck?: boolean;
    dryRun?: boolean;
  }
) {
  const site = await resolveSiteForSilo(user, args.siloId, args.siteId);
  await assertSiteAccess(user, site.id, "edit_rules");
  const silo = await prisma.trackedGroup.findFirst({
    where: { id: args.siloId, siteId: site.id, deletedAt: null },
  });
  if (!silo) {
    return mcpStructuredError("SILO_NOT_FOUND", `Silo "${args.siloId}" not found on ${site.hostname}.`);
  }
  if (args.items.length > 1000) {
    return mcpStructuredError("TOO_MANY_ITEMS", "Maximum 1,000 items per add_silo_items call.");
  }

  const siloType = fromDbGroupType(silo.groupType);
  const existingItems = JSON.parse(silo.itemsJson) as string[];
  const existingSet = new Set(existingItems);
  const metaMap = parseMeta(silo.itemsMetaJson);
  const siteHost = normalizeHostname(site.hostname);

  // Check blog vs landing mutual exclusion on the same site
  const conflictMap = new Map<string, { id: string; name: string; contentType: string }>();
  if (siloType === "page" && (silo.contentType === "blog" || silo.contentType === "landing")) {
    const oppositeType = silo.contentType === "blog" ? "landing" : "blog";
    const oppositeSilos = await prisma.trackedGroup.findMany({
      where: { siteId: site.id, groupType: "PAGE_GROUP", contentType: oppositeType, deletedAt: null },
      select: { id: true, name: true, contentType: true, itemsJson: true },
    });
    for (const os of oppositeSilos) {
      const osItems = JSON.parse(os.itemsJson) as string[];
      for (const u of osItems) {
        conflictMap.set(normalizeSiloUrl(u), { id: os.id, name: os.name, contentType: os.contentType });
      }
    }
  }

  const added: string[] = [];
  const updated: string[] = [];
  const rejected: Array<{ item: string; reason: string }> = [];

  for (const rawEntry of args.items) {
    const rawStr = typeof rawEntry === "string" ? rawEntry : rawEntry.url ?? rawEntry.query ?? "";
    const meta: SiloItemMeta = typeof rawEntry === "string" ? {} : { ...rawEntry };
    delete (meta as Record<string, unknown>).url;
    delete (meta as Record<string, unknown>).query;

    if (!rawStr.trim()) {
      rejected.push({ item: rawStr, reason: "Empty item" });
      continue;
    }

    const normalized = siloType === "page" ? normalizeSiloUrl(rawStr) : rawStr.trim();

    if (siloType === "page") {
      if (normalized.startsWith("http")) {
        try {
          const uHost = normalizeHostname(new URL(normalized).hostname);
          if (uHost !== siteHost && !uHost.endsWith(`.${siteHost}`)) {
            rejected.push({ item: normalized, reason: `Wrong domain (${uHost} != ${siteHost})` });
            continue;
          }
        } catch {
          rejected.push({ item: normalized, reason: "Invalid URL format" });
          continue;
        }
      }

      const conflict = conflictMap.get(normalized);
      if (conflict) {
        rejected.push({
          item: normalized,
          reason: `URL already belongs to ${conflict.contentType} silo "${conflict.name}" (${conflict.id}); blogs and landing pages are kept separate.`,
        });
        continue;
      }

      if (!args.skipHttpCheck && normalized.startsWith("http")) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          const res = await fetch(normalized, { method: "HEAD", signal: controller.signal, redirect: "follow" });
          clearTimeout(timer);
          meta.httpStatus = res.status;
          if (res.status >= 400) {
            rejected.push({ item: normalized, reason: `HTTP ${res.status}` });
            continue;
          }
        } catch {
          meta.httpStatus = null;
        }
      }
    }

    if (existingSet.has(normalized)) {
      updated.push(normalized);
      metaMap[normalized] = { ...(metaMap[normalized] ?? {}), ...meta };
    } else {
      existingSet.add(normalized);
      existingItems.push(normalized);
      added.push(normalized);
      metaMap[normalized] = {
        addedDate: new Date().toISOString().slice(0, 10),
        status: "live",
        ...meta,
      };
    }
  }

  if (args.dryRun) {
    return {
      ok: true,
      dryRun: true,
      siloId: silo.id,
      addedCount: added.length,
      updatedCount: updated.length,
      rejectedCount: rejected.length,
      rejected,
    };
  }

  const nextRecord = await prisma.trackedGroup.update({
    where: { id: silo.id },
    data: {
      itemsJson: JSON.stringify(existingItems),
      itemsMetaJson: JSON.stringify(metaMap),
    },
  });

  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "add_silo_items",
    entityType: "TrackedGroup",
    entityId: silo.id,
    before: silo,
    after: nextRecord,
  });

  // Automatically capture initial snapshot for newly added page URLs (best-effort)
  if (siloType === "page" && added.length > 0 && !args.skipHttpCheck) {
    const httpUrls = added.filter((u) => u.startsWith("http")).slice(0, 20);
    if (httpUrls.length > 0) {
      await takeSnapshots(user, { siteId: site.id, urls: httpUrls }).catch(() => null);
    }
  }

  return {
    ok: true,
    undoToken,
    siloId: silo.id,
    totalItems: existingItems.length,
    addedCount: added.length,
    updatedCount: updated.length,
    rejectedCount: rejected.length,
    added: added.slice(0, 50),
    updated: updated.slice(0, 50),
    rejected,
  };
}

export async function updateSiloItems(
  user: AuthContext,
  args: {
    siteId?: string;
    siloId: string;
    items: Array<{ url?: string; query?: string } & SiloItemMeta>;
    dryRun?: boolean;
  }
) {
  return addSiloItems(user, { ...args, skipHttpCheck: true });
}

export async function removeSiloItems(
  user: AuthContext,
  args: { siteId?: string; siloId: string; items: string[]; dryRun?: boolean }
) {
  const site = await resolveSiteForSilo(user, args.siloId, args.siteId);
  await assertSiteAccess(user, site.id, "edit_rules");
  const silo = await prisma.trackedGroup.findFirst({
    where: { id: args.siloId, siteId: site.id, deletedAt: null },
  });
  if (!silo) {
    return mcpStructuredError("SILO_NOT_FOUND", `Silo "${args.siloId}" not found.`);
  }
  const siloType = fromDbGroupType(silo.groupType);
  const toRemove = new Set(
    args.items.map((it) => (siloType === "page" ? normalizeSiloUrl(it) : it.trim()))
  );
  const curItems = JSON.parse(silo.itemsJson) as string[];
  const nextItems = curItems.filter((it) => !toRemove.has(it));
  const metaMap = parseMeta(silo.itemsMetaJson);
  const removedAt = new Date().toISOString();
  for (const r of toRemove) {
    if (metaMap[r]) {
      metaMap[r] = { ...metaMap[r], status: "removed", removedAt };
    }
  }

  if (args.dryRun) {
    return { ok: true, dryRun: true, removedCount: curItems.length - nextItems.length };
  }

  const nextRecord = await prisma.trackedGroup.update({
    where: { id: silo.id },
    data: { itemsJson: JSON.stringify(nextItems), itemsMetaJson: JSON.stringify(metaMap) },
  });
  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "remove_silo_items",
    entityType: "TrackedGroup",
    entityId: silo.id,
    before: silo,
    after: nextRecord,
  });
  return {
    ok: true,
    undoToken,
    removedCount: curItems.length - nextItems.length,
    remainingCount: nextItems.length,
  };
}

export async function findSiloItem(
  user: AuthContext,
  args: { siteId: string; urlOrQuery: string }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const silos = await prisma.trackedGroup.findMany({
    where: { siteId: site.id, deletedAt: null },
  });
  const normUrl = normalizeSiloUrl(args.urlOrQuery);
  const normQuery = args.urlOrQuery.trim().toLowerCase();

  const matches = silos
    .filter((s) => {
      const items = JSON.parse(s.itemsJson) as string[];
      if (s.groupType === "KEYWORD_GROUP") {
        return items.some((it) => it.toLowerCase() === normQuery);
      }
      return items.some((it) => normalizeSiloUrl(it) === normUrl);
    })
    .map((s) => ({
      siloId: s.id,
      name: s.name,
      type: fromDbGroupType(s.groupType),
      contentType: s.contentType,
    }));

  return { siteId: site.id, query: args.urlOrQuery, matches };
}

export async function deleteSilo(
  user: AuthContext,
  args: { siteId?: string; siloId: string; autoApprove?: boolean; dryRun?: boolean }
) {
  const site = await resolveSiteForSilo(user, args.siloId, args.siteId);
  await assertSiteAccess(user, site.id, "edit_rules");
  const silo = await prisma.trackedGroup.findFirst({
    where: { id: args.siloId, siteId: site.id, deletedAt: null },
  });
  if (!silo) {
    return mcpStructuredError("SILO_NOT_FOUND", `Silo "${args.siloId}" not found.`);
  }
  if (args.dryRun) {
    return { ok: true, dryRun: true, wouldQueueApprovalFor: { siloId: silo.id, name: silo.name } };
  }

  const approval = await prisma.mcpApprovalRequest.create({
    data: {
      userId: user.id,
      clientId: site.clientId,
      siteId: site.id,
      actionType: "DELETE_SILO",
      title: `Delete silo: ${silo.name}`,
      summary: `${site.hostname} · ${silo.name} (${silo.id})`,
      payloadJson: JSON.stringify({ siteId: site.id, siloId: silo.id }),
      status: "PENDING",
    },
  });

  if (args.autoApprove && (user.role === "OWNER" || user.role === "ADMIN")) {
    return approveMcpRequest(user, { requestId: approval.id, action: "approve" });
  }

  return {
    ok: true,
    approvalState: "PENDING_APPROVAL",
    approvalRequestId: approval.id,
    message: `Delete silo "${silo.name}" queued in O+ Approval Queue.`,
  };
}
