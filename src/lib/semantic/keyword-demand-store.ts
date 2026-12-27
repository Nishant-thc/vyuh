import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import { fetchKeywordHistory } from "@/lib/connectors/google-ads";
import { getClientMcpRules } from "@/lib/mcp/client-rules";
import {
  looksBucketed,
  mergeDemandRows,
  normalizeKeyword,
  parseKeywordPlannerExport,
  type DemandSource,
  type KeywordDemandRow,
  type KeywordDemandSet,
} from "@/lib/semantic/keyword-demand";

/**
 * One JSON document per site in SourceConnection, the same pattern as VYUH_CLIENT_RULES
 * (docs/DECISIONS.md #1), so shipping this needs no database migration.
 */
const PROVIDER = "VYUH_KEYWORD_DEMAND";
const MAX_ROWS = 2000;

export async function getDemandSet(siteId: string): Promise<KeywordDemandSet | null> {
  const row = await prisma.sourceConnection.findFirst({ where: { provider: PROVIDER, accountEmail: siteId } });
  if (!row) return null;
  try {
    const set = JSON.parse(row.metadataJson) as KeywordDemandSet;
    return Array.isArray(set.rows) ? set : null;
  } catch {
    return null;
  }
}

async function writeSet(user: AuthContext, siteId: string, clientId: string, set: KeywordDemandSet, added: number) {
  const site = await prisma.site.findUniqueOrThrow({ where: { id: siteId }, select: { client: { select: { orgId: true } } } });
  const orgId = site.client.orgId;
  const metadataJson = JSON.stringify(set);
  const existing = await prisma.sourceConnection.findFirst({ where: { provider: PROVIDER, accountEmail: siteId }, select: { id: true } });
  if (existing) {
    await prisma.sourceConnection.update({ where: { id: existing.id }, data: { metadataJson, lastSuccessAt: new Date() } });
  } else {
    await prisma.sourceConnection.create({
      data: {
        orgId,
        provider: PROVIDER,
        accountEmail: siteId,
        scopes: "keyword:demand",
        status: "CONNECTED",
        tokenEncryptedRef: `demand://${siteId}`,
        lastSuccessAt: new Date(),
        metadataJson,
      },
    });
  }
  await recordAuditEvent({
    orgId,
    userId: user.id,
    clientId,
    channel: set.source === "MCP" ? "MCP" : "UI",
    action: "KEYWORD_DEMAND_UPDATED",
    target: siteId,
    metadata: { source: set.source, keywords: added },
  }).catch(() => null);
}

export async function saveDemandRows(
  user: AuthContext,
  siteId: string,
  incoming: KeywordDemandRow[],
  meta: { source: DemandSource; geo?: string; language?: string; currency?: string | null; bucketed?: boolean }
): Promise<KeywordDemandSet> {
  const { clientId } = await assertSiteAccess(user, siteId, "edit_rules");
  const prev = await getDemandSet(siteId);
  const geo = meta.geo ?? prev?.geo ?? "IN";
  const language = meta.language ?? prev?.language ?? "en";
  // Volumes for another country aren't comparable, so a new market replaces the set instead of blending in.
  const sameMarket = prev && prev.geo === geo && prev.language === language;
  const rows = mergeDemandRows(sameMarket ? prev.rows : [], incoming)
    .sort((a, b) => (b.avgMonthly ?? 0) - (a.avgMonthly ?? 0))
    .slice(0, MAX_ROWS);
  const set: KeywordDemandSet = {
    source: meta.source,
    updatedAt: new Date().toISOString(),
    geo,
    language,
    currency: meta.currency ?? prev?.currency ?? null,
    bucketed: meta.bucketed ?? looksBucketed(rows),
    rows,
  };
  await writeSet(user, siteId, clientId, set, incoming.length);
  return set;
}

export async function importDemandCsv(user: AuthContext, siteId: string, text: string, opts: { geo?: string; language?: string }) {
  const parsed = parseKeywordPlannerExport(text);
  const set = await saveDemandRows(user, siteId, parsed.rows, { source: "CSV", currency: parsed.currency, ...opts });
  return { imported: parsed.rows.length, total: set.rows.length, warnings: parsed.warnings };
}

export async function refreshDemandFromAds(user: AuthContext, siteId: string, keywords: string[], opts: { geo?: string; language?: string }) {
  await assertSiteAccess(user, siteId, "edit_rules");
  const [prev, rules] = await Promise.all([getDemandSet(siteId), getClientMcpRules(siteId)]);
  const geo = opts.geo ?? prev?.geo ?? "IN";
  const language = opts.language ?? prev?.language ?? "en";
  const { rows, bucketed } = await fetchKeywordHistory(user.orgId, keywords, {
    geo,
    language,
    customerId: rules.adsCustomerId,
    loginCustomerId: rules.adsLoginCustomerId,
  });
  const set = await saveDemandRows(user, siteId, rows, { source: "GOOGLE_ADS_API", geo, language, bucketed });
  return { imported: rows.length, total: set.rows.length, warnings: bucketed ? ["Volumes are rounded because this Ads account has little spend."] : [] };
}

export async function removeDemandKeywords(user: AuthContext, siteId: string, keywords: string[]) {
  const { clientId } = await assertSiteAccess(user, siteId, "edit_rules");
  const prev = await getDemandSet(siteId);
  if (!prev) return { total: 0 };
  const drop = new Set(keywords.map(normalizeKeyword));
  const rows = prev.rows.filter((r) => !drop.has(normalizeKeyword(r.keyword)));
  await writeSet(user, siteId, clientId, { ...prev, rows, updatedAt: new Date().toISOString() }, rows.length - prev.rows.length);
  return { total: rows.length };
}
