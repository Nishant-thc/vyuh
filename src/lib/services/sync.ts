import { prisma } from "@/lib/db";
import { recordAuditEvent } from "@/lib/audit";
import { getClientMcpRules } from "@/lib/mcp/client-rules";
import {
  assignKeywordBucket,
  classifyBrandedQuery,
  reconcileTotals,
  type BucketRuleDef,
  type ReconciliationResult,
} from "@/lib/semantic/metrics";

export interface IncomingDailyTotal {
  date: string;
  searchType?: string;
  clicks: number;
  impressions: number;
  positionSum: number;
  isProvisional: boolean;
}

export interface IncomingQueryRow {
  date: string;
  query: string;
  searchType?: string;
  clicks: number;
  impressions: number;
  positionSum: number;
  isProvisional: boolean;
}

/**
 * High-speed, idempotent GSC batch ingestion & Release Gate 1 reconciliation service.
 * Uses batch deleteMany + createMany so syncing 10,000+ rows to remote Supabase takes ~1 second.
 */
export async function ingestGscSiteBatch(params: {
  orgId: string;
  siteId: string;
  dailyTotals: IncomingDailyTotal[];
  queryRows?: IncomingQueryRow[];
  sourceTotalsForReconciliation?: { clicks: number; impressions: number };
}): Promise<{
  upsertedTotals: number;
  upsertedQueries: number;
  reconciliation: ReconciliationResult | null;
}> {
  const site = await prisma.site.findUniqueOrThrow({
    where: { id: params.siteId },
    include: {
      client: {
        include: { keywordBuckets: { orderBy: { priority: "asc" } } },
      },
    },
  });

  const brandedTerms = JSON.parse(site.client.brandedTermsJson) as string[];
  const savedRules = await getClientMcpRules(site.id).catch(() => ({} as { brandedRegex?: string }));
  let savedBrandedRe: RegExp | null = null;
  if (savedRules.brandedRegex) {
    try {
      savedBrandedRe = new RegExp(savedRules.brandedRegex, "i");
    } catch {
      savedBrandedRe = null;
    }
  }
  const buckets: BucketRuleDef[] = site.client.keywordBuckets.map((b) => ({
    id: b.id,
    name: b.name,
    priority: b.priority,
    patterns: JSON.parse(b.rulesJson) as string[],
    exclusions: JSON.parse(b.exclusionsJson) as string[],
  }));

  // Atomic batch replace of daily totals and query facts so partial writes never leave empty dates
  const queries = params.queryRows ?? [];
  await prisma.$transaction(
    async (tx) => {
      if (params.dailyTotals.length > 0) {
        const dates = Array.from(new Set(params.dailyTotals.map((d) => d.date)));
        const searchTypes = Array.from(
          new Set(params.dailyTotals.map((d) => d.searchType ?? "WEB"))
        );
        await tx.gscDailyTotal.deleteMany({
          where: { siteId: site.id, searchType: { in: searchTypes }, date: { in: dates } },
        });
        await tx.gscDailyTotal.createMany({
          data: params.dailyTotals.map((row) => ({
            siteId: site.id,
            date: row.date,
            searchType: row.searchType ?? "WEB",
            clicks: row.clicks,
            impressions: row.impressions,
            positionSum: row.positionSum,
            isProvisional: row.isProvisional,
          })),
          skipDuplicates: true,
        });
      }

      if (queries.length > 0) {
        const qDates = Array.from(new Set(queries.map((q) => q.date)));
        const qTypes = Array.from(new Set(queries.map((q) => q.searchType ?? "WEB")));
        await tx.gscQueryFact.deleteMany({
          where: { siteId: site.id, searchType: { in: qTypes }, date: { in: qDates } },
        });
        const prepared = queries.map((q) => ({
          siteId: site.id,
          date: q.date,
          query: q.query,
          searchType: q.searchType ?? "WEB",
          clicks: q.clicks,
          impressions: q.impressions,
          positionSum: q.positionSum,
          isBranded:
            classifyBrandedQuery(q.query, brandedTerms) ||
            Boolean(savedBrandedRe?.test(q.query)),
          bucketName: assignKeywordBucket(q.query, buckets),
          isProvisional: q.isProvisional,
        }));
        for (let i = 0; i < prepared.length; i += 1000) {
          await tx.gscQueryFact.createMany({
            data: prepared.slice(i, i + 1000),
            skipDuplicates: true,
          });
        }
      }
    },
    { timeout: 30_000 }
  );

  let reconciliation: ReconciliationResult | null = null;
  if (params.sourceTotalsForReconciliation && params.dailyTotals.length > 0) {
    const dates = params.dailyTotals.map((d) => d.date);
    const stored = await prisma.gscDailyTotal.aggregate({
      where: {
        siteId: site.id,
        searchType: "WEB",
        date: { in: dates },
      },
      _sum: { clicks: true, impressions: true },
    });

    reconciliation = reconcileTotals(
      {
        clicks: stored._sum.clicks ?? 0,
        impressions: stored._sum.impressions ?? 0,
      },
      params.sourceTotalsForReconciliation
    );
  }

  await prisma.site.update({
    where: { id: site.id },
    data: {
      lastSyncAt: new Date(),
      syncStatus: reconciliation && !reconciliation.passed ? "ERROR" : "HEALTHY",
      syncError:
        reconciliation && !reconciliation.passed
          ? `Reconciliation variance exceeded 1% (${reconciliation.clicksVariancePct.toFixed(2)}%)`
          : null,
    },
  });

  await recordAuditEvent({
    orgId: params.orgId,
    clientId: site.clientId,
    channel: "SYNC",
    action: "GSC_BATCH_INGESTED",
    target: site.id,
    metadata: {
      upsertedTotals: params.dailyTotals.length,
      upsertedQueries: queries.length,
      reconciliationPassed: reconciliation?.passed ?? null,
    },
  });

  return {
    upsertedTotals: params.dailyTotals.length,
    upsertedQueries: queries.length,
    reconciliation,
  };
}
