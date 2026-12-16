#!/usr/bin/env tsx
/**
 * O+ Bing & Cloud Connectivity Verification CLI
 *
 * Usage:
 *   npm run check:connectivity
 *   npm run check:connectivity -- --json
 *   npm run check:connectivity -- --strict
 *   npm run check:connectivity -- --no-network
 */

import fs from "fs";
import path from "path";
import {
  runSystemConnectivityChecks,
  type ConnectivityStatus,
} from "../src/lib/connectivity";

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

function statusBadge(status: ConnectivityStatus): string {
  switch (status) {
    case "connected":
      return "[CONNECTED]    ";
    case "demo_mode":
      return "[DEMO MODE]    ";
    case "degraded":
      return "[DEGRADED]     ";
    case "misconfigured":
      return "[MISCONFIGURED]";
    case "unreachable":
      return "[UNREACHABLE]  ";
  }
}

async function main() {
  loadDotEnvIfPresent();

  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const strict = args.includes("--strict");
  const noNetwork = args.includes("--no-network");
  const timeoutArg = args.find((a) => a.startsWith("--timeout="));
  const timeoutMs = timeoutArg ? Number(timeoutArg.split("=")[1]) || 4500 : 4500;

  const report = await runSystemConnectivityChecks({
    probeNetwork: !noNetwork,
    timeoutMs,
  });

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log("");
    console.log("====================================================================");
    console.log("  O+ SEO Hub — Bing & Cloud Connectivity Verification");
    console.log("====================================================================");
    console.log(
      `Checked at: ${report.checkedAt}  |  Total latency: ${report.totalLatencyMs}ms`
    );
    console.log(
      `Summary: ${report.counts.connected} connected · ${report.counts.demo_mode} demo · ${report.counts.degraded} degraded · ${report.counts.misconfigured} misconfigured · ${report.counts.unreachable} unreachable`
    );
    console.log("--------------------------------------------------------------------");

    for (const check of report.checks) {
      console.log(
        `${statusBadge(check.status)}  ${check.name} (${check.mode}, ${check.latencyMs}ms)`
      );
      console.log(`                 ${check.summary}`);
      if (check.remediation.length > 0) {
        for (const hint of check.remediation) {
          console.log(`                 -> Hint: ${hint}`);
        }
      }
    }

    console.log("--------------------------------------------------------------------");
    const hasFailure =
      report.counts.unreachable > 0 ||
      report.counts.misconfigured > 0 ||
      report.counts.degraded > 0 ||
      (strict && report.counts.demo_mode > 0);
    console.log(
      `Overall verdict: ${report.overallStatus.toUpperCase()} (${hasFailure ? "FAIL" : "PASS"})`
    );
    console.log("");
  }

  const shouldFail =
    report.counts.unreachable > 0 ||
    report.counts.misconfigured > 0 ||
    report.counts.degraded > 0 ||
    (strict && report.counts.demo_mode > 0);

  process.exit(shouldFail ? 1 : 0);
}

main().catch((err) => {
  console.error("Connectivity check crashed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
