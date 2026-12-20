import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";

export interface ClientMcpRules {
  brandedRegex?: string;
  blogPathRegex?: string;
  llmSourceRegex?: string;
  llmChannelName?: string;
  keyEventName?: string;
  mainPages?: string[];
  updatedAt?: string;
}

const RULES_GROUP_TYPE = "CLIENT_MCP_RULES";
const RULES_GROUP_NAME = "__vyuh_mcp_saved_rules__";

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
  preset: "last_complete_week" | "same_week_last_month" | "last_28d" | "last_7d"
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

  // Monday-to-Sunday complete week ending on or before latest final GSC date
  const dayOfWeek = latest.getUTCDay(); // 0=Sun..6=Sat
  const daysSinceSunday = dayOfWeek === 0 ? 0 : dayOfWeek;
  const lastSunday = addDays(latest, -daysSinceSunday);
  const lastMonday = addDays(lastSunday, -6);

  if (preset === "same_week_last_month") {
    return {
      startDate: fmt(lastMonday),
      endDate: fmt(lastSunday),
      compareStartDate: fmt(addDays(lastMonday, -28)),
      compareEndDate: fmt(addDays(lastSunday, -28)),
    };
  }

  // default: last_complete_week (vs prior week)
  return {
    startDate: fmt(lastMonday),
    endDate: fmt(lastSunday),
    compareStartDate: fmt(addDays(lastMonday, -7)),
    compareEndDate: fmt(addDays(lastSunday, -7)),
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
  const row = await prisma.trackedGroup.findFirst({
    where: { siteId, groupType: RULES_GROUP_TYPE, name: RULES_GROUP_NAME },
  });
  if (!row) return {};
  try {
    return JSON.parse(row.itemsJson) as ClientMcpRules;
  } catch {
    return {};
  }
}

export async function saveClientMcpRules(
  user: AuthContext,
  siteId: string,
  rules: ClientMcpRules
): Promise<ClientMcpRules> {
  await assertSiteAccess(user, siteId, "edit_rules");
  const existing = await prisma.trackedGroup.findFirst({
    where: { siteId, groupType: RULES_GROUP_TYPE, name: RULES_GROUP_NAME },
  });
  const merged: ClientMcpRules = {
    ...(existing ? await getClientMcpRules(siteId) : {}),
    ...rules,
    updatedAt: new Date().toISOString(),
  };

  if (existing) {
    await prisma.trackedGroup.update({
      where: { id: existing.id },
      data: { itemsJson: JSON.stringify(merged) },
    });
  } else {
    await prisma.trackedGroup.create({
      data: {
        siteId,
        name: RULES_GROUP_NAME,
        groupType: RULES_GROUP_TYPE,
        description: "Saved MCP segment filters (branded regex, blog path, LLM rule, main pages)",
        itemsJson: JSON.stringify(merged),
        createdByUserId: user.id,
      },
    });
  }
  return merged;
}
