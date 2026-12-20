import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { createUndoToken } from "@/lib/mcp/undo";

export interface ClientMcpRules {
  brandedRegex?: string;
  blogPathRegex?: string;
  landingPageRegex?: string;
  landingPageUrls?: string[];
  llmSourceRegex?: string;
  llmChannelName?: string;
  keyEventName?: string;
  ga4UserMetric?: "firstUserDefaultChannelGroup" | "sessionDefaultChannelGroup";
  customMetricFormulas?: Record<string, string>;
  mainPages?: string[];
  weekStartsOn?: number; // 0=Sun .. 6=Sat (e.g., 5=Fri-Thu for MG/JK, 6=Sat-Fri for Nayara)
  timezone?: string;
  sepSheetUrl?: string;
  monthlyReportSheetUrl?: string;
  competitors?: string[];
  updatedAt?: string;
}

const RULES_PROVIDER = "VYUH_CLIENT_RULES";

export const GOOGLE_SEARCH_UPDATES: Array<{
  date: string;
  name: string;
  category: "Core" | "Spam" | "Helpful Content" | "AI Overviews";
}> = [
  { date: "2024-03-05", name: "March 2024 Core & Spam Update", category: "Core" },
  { date: "2024-05-14", name: "AI Overviews US Rollout", category: "AI Overviews" },
  { date: "2024-08-15", name: "August 2024 Core Update", category: "Core" },
  { date: "2024-11-11", name: "November 2024 Core Update", category: "Core" },
  { date: "2024-12-12", name: "December 2024 Core Update", category: "Core" },
  { date: "2024-12-19", name: "December 2024 Spam Update", category: "Spam" },
  { date: "2025-03-13", name: "March 2025 Core Update", category: "Core" },
  { date: "2025-06-30", name: "June 2025 Core Update", category: "Core" },
  { date: "2025-08-26", name: "August 2025 Spam Update", category: "Spam" },
  { date: "2025-12-11", name: "December 2025 Core Update", category: "Core" },
  { date: "2026-03-19", name: "March 2026 Core Update", category: "Core" },
  { date: "2026-08-18", name: "August 2026 Core & AI Overviews Expansion", category: "AI Overviews" },
];

export function getLatestFinalGscDate(): { date: string; timezone: string } {
  // GSC finalizes data ~2-3 days behind in Pacific Time (America/Los_Angeles)
  const now = new Date();
  const ptStr = now.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const ptDate = new Date(`${ptStr}T00:00:00Z`);
  ptDate.setUTCDate(ptDate.getUTCDate() - 3);
  return {
    date: ptDate.toISOString().slice(0, 10),
    timezone: "America/Los_Angeles",
  };
}

export function resolveDatePreset(
  preset: "last_complete_week" | "same_week_last_month" | "last_28d" | "last_7d",
  weekStartsOn = 1
): {
  startDate: string;
  endDate: string;
  compareStartDate: string;
  compareEndDate: string;
} {
  const { date: latestStr } = getLatestFinalGscDate();
  const latest = new Date(`${latestStr}T00:00:00Z`);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const addDays = (d: Date, delta: number) => {
    const c = new Date(d);
    c.setUTCDate(c.getUTCDate() + delta);
    return c;
  };

  if (preset === "last_7d") {
    return {
      startDate: fmt(addDays(latest, -6)),
      endDate: fmt(latest),
      compareStartDate: fmt(addDays(latest, -13)),
      compareEndDate: fmt(addDays(latest, -7)),
    };
  }

  if (preset === "last_28d") {
    return {
      startDate: fmt(addDays(latest, -27)),
      endDate: fmt(latest),
      compareStartDate: fmt(addDays(latest, -55)),
      compareEndDate: fmt(addDays(latest, -28)),
    };
  }

  const weekEndDay = (weekStartsOn + 6) % 7;
  const dayOfWeek = latest.getUTCDay();
  const daysSinceWeekEnd = (dayOfWeek - weekEndDay + 7) % 7;
  const lastWeekEnd = addDays(latest, -daysSinceWeekEnd);
  const lastWeekStart = addDays(lastWeekEnd, -6);

  if (preset === "same_week_last_month") {
    return {
      startDate: fmt(lastWeekStart),
      endDate: fmt(lastWeekEnd),
      compareStartDate: fmt(addDays(lastWeekStart, -28)),
      compareEndDate: fmt(addDays(lastWeekEnd, -28)),
    };
  }

  return {
    startDate: fmt(lastWeekStart),
    endDate: fmt(lastWeekEnd),
    compareStartDate: fmt(addDays(lastWeekStart, -7)),
    compareEndDate: fmt(addDays(lastWeekEnd, -7)),
  };
}

/**
 * Resolves an authorized site by internal siteId, hostname, gscProperty, or ga4Property.
 * Suggests up to 3 close matches when not found.
 */
export async function resolveAuthorizedSite(user: AuthContext, identifier: string) {
  const raw = identifier.trim();
  if (!raw) throw new Error("Site identifier is required.");

  const sites = await prisma.site.findMany({
    where: { clientId: { in: user.authorizedClientIds } },
    include: { client: true },
    orderBy: [{ pinned: "desc" }, { hostname: "asc" }],
  });

  const norm = raw.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
  const ga4Norm = raw.replace(/^properties\//i, "");

  const exact = sites.find(
    (s) =>
      s.id === raw ||
      s.gscProperty.toLowerCase() === raw.toLowerCase() ||
      s.hostname.toLowerCase() === norm ||
      (s.ga4Property && s.ga4Property.replace(/^properties\//i, "") === ga4Norm)
  );

  if (exact) {
    await assertSiteAccess(user, exact.id, "view_analytics");
    return exact;
  }

  // If the caller passed an explicit site ID that exists in the org but isn't authorized for this user,
  // delegate to assertSiteAccess so RBAC throws AuthorizationError (403) instead of a generic not-found Error.
  const orgSiteById = await prisma.site.findFirst({
    where: { id: raw, client: { orgId: user.orgId } },
    select: { id: true },
  });
  if (orgSiteById) {
    await assertSiteAccess(user, orgSiteById.id, "view_analytics");
  }

  // Fuzzy suggestions
  const scored = sites
    .map((s) => {
      const hay = `${s.client.name} ${s.hostname} ${s.gscProperty} ${s.ga4Property ?? ""}`.toLowerCase();
      let score = 0;
      if (hay.includes(norm)) score += 3;
      const tokens = norm.split(/[\s._-]+/).filter((t) => t.length >= 2);
      for (const t of tokens) {
        if (hay.includes(t)) score += 1;
      }
      return { site: s, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const suggestions =
    scored.length > 0
      ? scored.map(
          (x) =>
            `${x.site.client.name} (siteId: ${x.site.id}, hostname: ${x.site.hostname}, gsc: ${x.site.gscProperty}, ga4: ${x.site.ga4Property ?? "none"})`
        )
      : sites
          .slice(0, 3)
          .map((s) => `${s.client.name} (siteId: ${s.id}, hostname: ${s.hostname})`);

  throw new Error(
    `Site "${raw}" not found in your authorized workspace. Closest matches: ${suggestions.join(" | ")}`
  );
}

export async function getClientMcpRules(siteId: string): Promise<ClientMcpRules> {
  const row = await prisma.sourceConnection.findFirst({
    where: { provider: RULES_PROVIDER, accountEmail: siteId },
  });
  if (!row) return {};
  try {
    return JSON.parse(row.metadataJson) as ClientMcpRules;
  } catch {
    return {};
  }
}

export function validateClientMcpRules(rules: ClientMcpRules): void {
  const regexFields: Array<[string, string | undefined]> = [
    ["brandedRegex", rules.brandedRegex],
    ["blogPathRegex", rules.blogPathRegex],
    ["landingPageRegex", rules.landingPageRegex],
    ["llmSourceRegex", rules.llmSourceRegex],
  ];
  for (const [name, pattern] of regexFields) {
    if (!pattern) continue;
    try {
      new RegExp(pattern, "iu");
    } catch (e) {
      throw new Error(`Invalid regex for ${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (
    rules.weekStartsOn !== undefined &&
    (!Number.isInteger(rules.weekStartsOn) || rules.weekStartsOn < 0 || rules.weekStartsOn > 6)
  ) {
    throw new Error("weekStartsOn must be an integer between 0 (Sun) and 6 (Sat).");
  }
}

export async function testBrandedRegex(siteId: string, regexPattern: string, sampleLimit = 15) {
  let re: RegExp;
  try {
    re = new RegExp(regexPattern, "iu");
  } catch (e) {
    throw new Error(`Invalid brandedRegex: ${e instanceof Error ? e.message : String(e)}`);
  }
  const rows = await prisma.gscQueryFact.groupBy({
    by: ["query"],
    where: { siteId },
    _sum: { clicks: true, impressions: true },
    orderBy: { _sum: { impressions: "desc" } },
    take: 300,
  });
  const matched: Array<{ query: string; clicks: number; impressions: number }> = [];
  const unmatched: Array<{ query: string; clicks: number; impressions: number }> = [];
  for (const r of rows) {
    const item = {
      query: r.query,
      clicks: r._sum.clicks ?? 0,
      impressions: r._sum.impressions ?? 0,
    };
    if (re.test(r.query)) {
      if (matched.length < sampleLimit) matched.push(item);
    } else if (unmatched.length < sampleLimit) {
      unmatched.push(item);
    }
  }
  return {
    pattern: regexPattern,
    testedCount: rows.length,
    matchedSample: matched,
    unmatchedSample: unmatched,
  };
}

export async function saveClientMcpRules(
  user: AuthContext,
  siteId: string,
  rules: ClientMcpRules,
  options?: { dryRun?: boolean }
): Promise<ClientMcpRules & { undoToken?: string; dryRun?: boolean; before?: ClientMcpRules }> {
  await assertSiteAccess(user, siteId, "edit_rules");
  validateClientMcpRules(rules);

  const existing = await prisma.sourceConnection.findFirst({
    where: { orgId: user.orgId, provider: RULES_PROVIDER, accountEmail: siteId },
  });
  const before = existing ? await getClientMcpRules(siteId) : {};
  const merged: ClientMcpRules = {
    ...before,
    ...rules,
    updatedAt: new Date().toISOString(),
  };

  if (options?.dryRun) {
    return { ...merged, dryRun: true, before };
  }

  let connId = existing?.id;
  if (existing) {
    await prisma.sourceConnection.update({
      where: { id: existing.id },
      data: { metadataJson: JSON.stringify(merged) },
    });
  } else {
    const created = await prisma.sourceConnection.create({
      data: {
        orgId: user.orgId,
        provider: RULES_PROVIDER,
        accountEmail: siteId,
        scopes: "mcp:rules",
        status: "CONNECTED",
        tokenEncryptedRef: `rules://${siteId}`,
        metadataJson: JSON.stringify(merged),
      },
    });
    connId = created.id;
  }

  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "set_client_settings",
    entityType: "ClientRules",
    entityId: connId!,
    before: existing ? { metadataJson: existing.metadataJson } : null,
    after: { metadataJson: JSON.stringify(merged) },
  });

  return { ...merged, undoToken };
}
