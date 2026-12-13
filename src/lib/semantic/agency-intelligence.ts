import { prisma } from "@/lib/db";
import { assertPermission, type AuthContext } from "@/lib/auth/rbac";
import { getPortfolioSummary } from "@/lib/semantic/queries";

export interface AgencyPatternFinding {
  patternType: string;
  title: string;
  affectedSiteCount: number;
  affectedClients: string[];
  summary: string;
  recommendedAgencyPlaybook: string;
}

export interface PeerCohortBenchmark {
  cohortName: string;
  siteCount: number;
  eligible: boolean;
  note: string;
  medianCtrPct?: number;
  medianPosition?: number;
  medianClicksDeltaPct?: number;
}

/**
 * Portfolio-Level Agency Intelligence (Section 13):
 * - Strictly RBAC-scoped to user.authorizedClientIds (never leaks unauthorized client data!)
 * - Portfolio Opportunity Radar (priority quick wins, declines, technical risks, source health)
 * - Cross-Client Recurring Patterns
 * - Normalized Peer Cohort Benchmarking (requires >= 5 comparable sites before publishing medians!)
 */
export async function getAgencyIntelligence(user: AuthContext, days = 28) {
  assertPermission(user, "view_analytics");

  const portfolio = await getPortfolioSummary(user, { days });
  const authorizedSiteIds = portfolio.sites.map((s) => s.siteId);

  const [opportunities, promptGaps, crawlerErrors] = await Promise.all([
    prisma.opportunity.findMany({
      where: {
        siteId: { in: authorizedSiteIds },
        status: { not: "DISMISSED" },
      },
      include: {
        site: { include: { client: { select: { name: true, industry: true } } } },
      },
      orderBy: { priorityScore: "desc" },
      take: 100,
    }),
    prisma.aiPromptLibraryItem.groupBy({
      by: ["siteId"],
      where: { siteId: { in: authorizedSiteIds }, status: "CONTENT_GAP" },
      _count: { id: true },
    }),
    prisma.crawlerLogSummary.groupBy({
      by: ["siteId"],
      where: { siteId: { in: authorizedSiteIds } },
      _sum: { status4xx: true, status5xx: true, requests: true },
    }),
  ]);

  // 1. Recurring Cross-Client Patterns
  const byOppType = new Map<string, { title: string; clients: Set<string>; count: number }>();
  for (const opp of opportunities) {
    const cur = byOppType.get(opp.opportunityType) ?? {
      title: opp.opportunityType.replace(/_/g, " "),
      clients: new Set<string>(),
      count: 0,
    };
    cur.clients.add(opp.site.client.name);
    cur.count += 1;
    byOppType.set(opp.opportunityType, cur);
  }

  const crossClientPatterns: AgencyPatternFinding[] = Array.from(byOppType.entries())
    .filter(([, v]) => v.clients.size >= 1)
    .map(([type, v]) => ({
      patternType: type,
      title: `${v.title} detected across ${v.clients.size} authorised account${v.clients.size === 1 ? "" : "s"}`,
      affectedSiteCount: v.clients.size,
      affectedClients: Array.from(v.clients),
      summary: `${v.count} active opportunity record(s) share the ${v.title.toLowerCase()} pattern.`,
      recommendedAgencyPlaybook:
        type === "STRIKING_DISTANCE"
          ? "Run a batch on-page & internal-link sprint across striking-distance keywords (pos 4–12)."
          : type === "TECHNICAL_RISK"
            ? "Standardize 404 redirect & canonical audit checklist across affected properties."
            : type === "LOW_CTR"
              ? "Deploy agency-wide Title/Meta & Schema CTR uplift playbook."
              : "Review affected accounts in weekly SEO standup and assign owners.",
    }))
    .sort((a, b) => b.affectedSiteCount - a.affectedSiteCount);

  // 2. Portfolio Opportunity Radar
  const decliningAccounts = portfolio.sites
    .filter((s) => s.clicksDeltaPct <= -10)
    .sort((a, b) => a.clicksDeltaPct - b.clicksDeltaPct);
  const growingAccounts = portfolio.sites
    .filter((s) => s.clicksDeltaPct >= 10)
    .sort((a, b) => b.clicksDeltaPct - a.clicksDeltaPct);

  const promptGapMap = new Map(promptGaps.map((g) => [g.siteId, g._count.id]));
  const crawlerErrMap = new Map(
    crawlerErrors.map((c) => [c.siteId, (c._sum.status4xx ?? 0) + (c._sum.status5xx ?? 0)])
  );

  // 3. Normalized Peer Benchmarking (MANDATORY >= 5 comparable sites per cohort!)
  const allSiteMetrics = portfolio.sites;
  const median = (nums: number[]) => {
    if (nums.length === 0) return 0;
    const sorted = [...nums].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  };

  const peerBenchmarks: PeerCohortBenchmark[] = [
    allSiteMetrics.length >= 5
      ? {
          cohortName: "All Authorised Agency Sites",
          siteCount: allSiteMetrics.length,
          eligible: true,
          note: `Normalized medians across ${allSiteMetrics.length} authorised sites (${days}d finalised window). Raw client queries/revenue are never exposed.`,
          medianCtrPct: Number((median(allSiteMetrics.map((s) => s.current.ctr)) * 100).toFixed(2)),
          medianPosition: Number(median(allSiteMetrics.map((s) => s.current.weightedPosition)).toFixed(1)),
          medianClicksDeltaPct: Number(median(allSiteMetrics.map((s) => s.clicksDeltaPct)).toFixed(1)),
        }
      : {
          cohortName: "All Authorised Agency Sites",
          siteCount: allSiteMetrics.length,
          eligible: false,
          note: `Peer benchmarking requires a minimum of 5 comparable sites (currently ${allSiteMetrics.length} authorised site${allSiteMetrics.length === 1 ? "" : "s"}). Connect additional client properties to unlock normalized cohort medians.`,
        },
  ];

  return {
    authorizedSiteCount: portfolio.sites.length,
    totalActiveOpportunities: opportunities.length,
    topOpportunities: opportunities.slice(0, 15).map((o) => ({
      id: o.id,
      siteId: o.siteId,
      clientName: o.site.client.name,
      hostname: o.site.hostname,
      title: o.title,
      bucket: o.bucket,
      opportunityType: o.opportunityType,
      priorityScore: o.priorityScore,
      severity: o.severity,
      status: o.status,
      potentialImpact: o.potentialImpact,
    })),
    decliningAccounts,
    growingAccounts,
    crossClientPatterns,
    peerBenchmarks,
    accountHealthSummary: portfolio.sites.map((s) => ({
      siteId: s.siteId,
      clientName: s.clientName,
      hostname: s.hostname,
      clicks: s.current.clicks,
      clicksDeltaPct: Number(s.clicksDeltaPct.toFixed(1)),
      openAlertsCount: s.openAlertsCount,
      contentGapPrompts: promptGapMap.get(s.siteId) ?? 0,
      crawlerErrors: crawlerErrMap.get(s.siteId) ?? 0,
      syncStatus: s.syncStatus,
    })),
  };
}
