/**
 * Safe, Idempotent Database Deduplication Service (`src/lib/services/dedupe.ts`)
 *
 * Detects and removes existing duplicate records while preserving canonical rows across:
 * 1. Alerts (merges occurrenceCount, preserves latest lastDetectedAt & richest v2 evidence, backfills dedupeKey)
 * 2. CrawlerLogSummary (siteId, date, botFamily, verified)
 * 3. Ga4ChannelFact (siteId, date, channel, sourceMedium)
 * 4. Ga4LandingPageFact (siteId, date, pagePath)
 * 5. CrawlerUrlStat (siteId, url)
 * 6. Annotation (siteId, date, category, normalizedTitle)
 */

import { prisma } from "@/lib/db";
import { deriveLegacyAlertDedupeKey } from "@/lib/semantic/alert-evidence";

export interface DedupeSummary {
  dryRun: boolean;
  executedAt: string;
  totalGroupsDeduped: number;
  totalDuplicatesRemoved: number;
  tables: {
    alerts: {
      scanned: number;
      canonicalKept: number;
      duplicatesRemoved: number;
      backfilledKeys: number;
    };
    crawlerLogSummaries: { scanned: number; duplicatesRemoved: number };
    ga4ChannelFacts: { scanned: number; duplicatesRemoved: number };
    ga4LandingPageFacts: { scanned: number; duplicatesRemoved: number };
    crawlerUrlStats: { scanned: number; duplicatesRemoved: number };
    annotations: { scanned: number; duplicatesRemoved: number };
  };
}

const ALERT_STATUS_PRIORITY: Record<string, number> = {
  OPEN: 3,
  RESOLVED: 2,
  DISMISSED: 1,
};

function scoreAlertCanonicality(a: {
  status: string;
  evidenceJson: string;
  dedupeKey: string | null;
  detectedAt: Date;
}): number {
  let score = (ALERT_STATUS_PRIORITY[a.status] ?? 0) * 1000;
  if (a.evidenceJson.includes('"version":"v2"')) score += 500;
  else if (a.evidenceJson.length > 10) score += 100;
  if (a.dedupeKey) score += 50;
  // Slightly prefer earlier detectedAt so the original canonical record ID is preserved
  score -= a.detectedAt.getTime() / 1e14;
  return score;
}

export async function dedupeDatabaseRecords(
  options: { dryRun?: boolean; siteId?: string } = {}
): Promise<DedupeSummary> {
  const dryRun = Boolean(options.dryRun);
  const siteFilter = options.siteId ? { siteId: options.siteId } : {};

  let totalGroupsDeduped = 0;

  // 1. Deduplicate Alerts
  const alerts = await prisma.alert.findMany({
    where: siteFilter,
    orderBy: { detectedAt: "asc" },
  });

  const alertGroups = new Map<string, typeof alerts>();
  for (const a of alerts) {
    const key = `${a.siteId}::${deriveLegacyAlertDedupeKey(a)}`;
    const list = alertGroups.get(key) ?? [];
    list.push(a);
    alertGroups.set(key, list);
  }

  let alertDuplicatesRemoved = 0;
  let alertBackfilledKeys = 0;

  for (const [, group] of alertGroups.entries()) {
    const sorted = [...group].sort(
      (a, b) => scoreAlertCanonicality(b) - scoreAlertCanonicality(a)
    );
    const canonical = sorted[0];
    const duplicates = sorted.slice(1);
    const canonicalKey = deriveLegacyAlertDedupeKey(canonical);

    const needsBackfill = !canonical.dedupeKey;
    if (duplicates.length > 0) {
      totalGroupsDeduped += 1;
      alertDuplicatesRemoved += duplicates.length;

      const totalOccurrences = group.reduce(
        (sum, r) => sum + Math.max(1, r.occurrenceCount ?? 1),
        0
      );
      const latestDetected = group.reduce(
        (max, r) =>
          (r.lastDetectedAt ?? r.detectedAt) > max
            ? (r.lastDetectedAt ?? r.detectedAt)
            : max,
        canonical.lastDetectedAt ?? canonical.detectedAt
      );
      const richestEvidence =
        group
          .map((r) => r.evidenceJson)
          .sort((a, b) => {
            const aV2 = a.includes('"version":"v2"') ? 1 : 0;
            const bV2 = b.includes('"version":"v2"') ? 1 : 0;
            if (bV2 !== aV2) return bV2 - aV2;
            return b.length - a.length;
          })[0] ?? canonical.evidenceJson;

      if (!dryRun) {
        // Delete duplicates first so setting canonicalKey never collides with @@unique([siteId, dedupeKey])
        await prisma.alert.deleteMany({
          where: { id: { in: duplicates.map((d) => d.id) } },
        });
        await prisma.alert.update({
          where: { id: canonical.id },
          data: {
            dedupeKey: canonicalKey,
            occurrenceCount: totalOccurrences,
            lastDetectedAt: latestDetected,
            evidenceJson: richestEvidence,
          },
        });
      }
      if (needsBackfill) alertBackfilledKeys += 1;
    } else if (needsBackfill) {
      alertBackfilledKeys += 1;
      if (!dryRun) {
        await prisma.alert.update({
          where: { id: canonical.id },
          data: { dedupeKey: canonicalKey },
        });
      }
    }
  }

  // 2. Deduplicate CrawlerLogSummary by (siteId, date, botFamily, verified)
  const crawlerLogs = await prisma.crawlerLogSummary.findMany({
    where: siteFilter,
    orderBy: { requests: "desc" },
  });
  const crawlerGroups = new Map<string, string[]>();
  for (const row of crawlerLogs) {
    const key = `${row.siteId}::${row.date}::${row.botFamily}::${row.verified}`;
    const list = crawlerGroups.get(key) ?? [];
    list.push(row.id);
    crawlerGroups.set(key, list);
  }
  const crawlerIdsToDelete: string[] = [];
  for (const ids of crawlerGroups.values()) {
    if (ids.length > 1) {
      totalGroupsDeduped += 1;
      crawlerIdsToDelete.push(...ids.slice(1));
    }
  }
  if (!dryRun && crawlerIdsToDelete.length > 0) {
    await prisma.crawlerLogSummary.deleteMany({
      where: { id: { in: crawlerIdsToDelete } },
    });
  }

  // 3. Deduplicate Ga4ChannelFact by (siteId, date, channel, sourceMedium)
  const ga4Channels = await prisma.ga4ChannelFact.findMany({
    where: siteFilter,
    orderBy: { sessions: "desc" },
  });
  const ga4ChannelGroups = new Map<string, string[]>();
  for (const row of ga4Channels) {
    const key = `${row.siteId}::${row.date}::${row.channel}::${row.sourceMedium}`;
    const list = ga4ChannelGroups.get(key) ?? [];
    list.push(row.id);
    ga4ChannelGroups.set(key, list);
  }
  const ga4ChannelIdsToDelete: string[] = [];
  for (const ids of ga4ChannelGroups.values()) {
    if (ids.length > 1) {
      totalGroupsDeduped += 1;
      ga4ChannelIdsToDelete.push(...ids.slice(1));
    }
  }
  if (!dryRun && ga4ChannelIdsToDelete.length > 0) {
    await prisma.ga4ChannelFact.deleteMany({
      where: { id: { in: ga4ChannelIdsToDelete } },
    });
  }

  // 4. Deduplicate Ga4LandingPageFact by (siteId, date, pagePath)
  const ga4Pages = await prisma.ga4LandingPageFact.findMany({
    where: siteFilter,
    orderBy: { sessions: "desc" },
  });
  const ga4PageGroups = new Map<string, string[]>();
  for (const row of ga4Pages) {
    const key = `${row.siteId}::${row.date}::${row.pagePath}`;
    const list = ga4PageGroups.get(key) ?? [];
    list.push(row.id);
    ga4PageGroups.set(key, list);
  }
  const ga4PageIdsToDelete: string[] = [];
  for (const ids of ga4PageGroups.values()) {
    if (ids.length > 1) {
      totalGroupsDeduped += 1;
      ga4PageIdsToDelete.push(...ids.slice(1));
    }
  }
  if (!dryRun && ga4PageIdsToDelete.length > 0) {
    await prisma.ga4LandingPageFact.deleteMany({
      where: { id: { in: ga4PageIdsToDelete } },
    });
  }

  // 5. Deduplicate CrawlerUrlStat by (siteId, url)
  const urlStats = await prisma.crawlerUrlStat.findMany({
    where: siteFilter,
    orderBy: [{ lastCrawledAt: "desc" }, { requests: "desc" }],
  });
  const urlStatGroups = new Map<string, string[]>();
  for (const row of urlStats) {
    const key = `${row.siteId}::${row.url}`;
    const list = urlStatGroups.get(key) ?? [];
    list.push(row.id);
    urlStatGroups.set(key, list);
  }
  const urlStatIdsToDelete: string[] = [];
  for (const ids of urlStatGroups.values()) {
    if (ids.length > 1) {
      totalGroupsDeduped += 1;
      urlStatIdsToDelete.push(...ids.slice(1));
    }
  }
  if (!dryRun && urlStatIdsToDelete.length > 0) {
    await prisma.crawlerUrlStat.deleteMany({
      where: { id: { in: urlStatIdsToDelete } },
    });
  }

  // 6. Deduplicate Annotations by (siteId, date, category, normalizedTitle)
  const annotations = await prisma.annotation.findMany({
    where: siteFilter,
    orderBy: { createdAt: "asc" },
  });
  const annGroups = new Map<string, string[]>();
  for (const row of annotations) {
    const key = `${row.siteId}::${row.date}::${row.category}::${row.title.trim().toLowerCase()}`;
    const list = annGroups.get(key) ?? [];
    list.push(row.id);
    annGroups.set(key, list);
  }
  const annIdsToDelete: string[] = [];
  for (const ids of annGroups.values()) {
    if (ids.length > 1) {
      totalGroupsDeduped += 1;
      annIdsToDelete.push(...ids.slice(1));
    }
  }
  if (!dryRun && annIdsToDelete.length > 0) {
    await prisma.annotation.deleteMany({
      where: { id: { in: annIdsToDelete } },
    });
  }

  const totalDuplicatesRemoved =
    alertDuplicatesRemoved +
    crawlerIdsToDelete.length +
    ga4ChannelIdsToDelete.length +
    ga4PageIdsToDelete.length +
    urlStatIdsToDelete.length +
    annIdsToDelete.length;

  return {
    dryRun,
    executedAt: new Date().toISOString(),
    totalGroupsDeduped,
    totalDuplicatesRemoved,
    tables: {
      alerts: {
        scanned: alerts.length,
        canonicalKept: alertGroups.size,
        duplicatesRemoved: alertDuplicatesRemoved,
        backfilledKeys: alertBackfilledKeys,
      },
      crawlerLogSummaries: {
        scanned: crawlerLogs.length,
        duplicatesRemoved: crawlerIdsToDelete.length,
      },
      ga4ChannelFacts: {
        scanned: ga4Channels.length,
        duplicatesRemoved: ga4ChannelIdsToDelete.length,
      },
      ga4LandingPageFacts: {
        scanned: ga4Pages.length,
        duplicatesRemoved: ga4PageIdsToDelete.length,
      },
      crawlerUrlStats: {
        scanned: urlStats.length,
        duplicatesRemoved: urlStatIdsToDelete.length,
      },
      annotations: {
        scanned: annotations.length,
        duplicatesRemoved: annIdsToDelete.length,
      },
    },
  };
}
