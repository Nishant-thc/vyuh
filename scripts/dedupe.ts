#!/usr/bin/env tsx
/**
 * O+ Database Duplicate Cleanup CLI
 *
 * Usage:
 *   npm run db:dedupe
 *   npm run db:dedupe -- --dry-run
 *   npm run db:dedupe -- --json
 */

import fs from "fs";
import path from "path";
import { dedupeDatabaseRecords } from "../src/lib/services/dedupe";

function loadDotEnvIfPresent() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

async function main() {
  loadDotEnvIfPresent();
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const asJson = args.includes("--json");

  const summary = await dedupeDatabaseRecords({ dryRun });

  if (asJson) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  console.log("");
  console.log("====================================================================");
  console.log(
    `  O+ SEO Hub — Duplicate Cleanup ${dryRun ? "(DRY RUN — no writes)" : "(APPLIED)"}`
  );
  console.log("====================================================================");
  console.log(`Executed at: ${summary.executedAt}`);
  console.log(
    `Duplicate groups merged: ${summary.totalGroupsDeduped}  |  Duplicate rows removed: ${summary.totalDuplicatesRemoved}`
  );
  console.log("--------------------------------------------------------------------");
  console.log(
    `Alerts:              scanned=${summary.tables.alerts.scanned}, canonical=${summary.tables.alerts.canonicalKept}, removed=${summary.tables.alerts.duplicatesRemoved}, keysBackfilled=${summary.tables.alerts.backfilledKeys}`
  );
  console.log(
    `CrawlerLogSummary:   scanned=${summary.tables.crawlerLogSummaries.scanned}, removed=${summary.tables.crawlerLogSummaries.duplicatesRemoved}`
  );
  console.log(
    `Ga4ChannelFact:      scanned=${summary.tables.ga4ChannelFacts.scanned}, removed=${summary.tables.ga4ChannelFacts.duplicatesRemoved}`
  );
  console.log(
    `Ga4LandingPageFact:  scanned=${summary.tables.ga4LandingPageFacts.scanned}, removed=${summary.tables.ga4LandingPageFacts.duplicatesRemoved}`
  );
  console.log(
    `CrawlerUrlStat:      scanned=${summary.tables.crawlerUrlStats.scanned}, removed=${summary.tables.crawlerUrlStats.duplicatesRemoved}`
  );
  console.log(
    `Annotation:          scanned=${summary.tables.annotations.scanned}, removed=${summary.tables.annotations.duplicatesRemoved}`
  );
  console.log("--------------------------------------------------------------------");
  console.log("");
}

main().catch((err) => {
  console.error("Dedupe failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
