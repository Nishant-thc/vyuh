import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function isoDateDaysAgo(daysAgo: number): string {
  const d = new Date("2026-11-30T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

async function main() {
  const demoSiteIds = ["site_nayara", "site_aurelia", "site_veda", "site_kestrel"];
  const sites = await prisma.site.findMany({
    where: { id: { in: demoSiteIds }, client: { orgId: "org_opositive_demo" } },
    select: { id: true, hostname: true },
  });

  if (sites.length === 0) {
    console.log("No org_opositive_demo sites found; skipping.");
    return;
  }

  for (let sIdx = 0; sIdx < sites.length; sIdx++) {
    const site = sites[sIdx];

    // 1. CloudflareEdgeDailyFact (60 days)
    const existingCf = await prisma.cloudflareEdgeDailyFact.count({ where: { siteId: site.id } });
    if (existingCf === 0) {
      const baseReq = [42000, 18500, 26000, 31000][sIdx] ?? 24000;
      const cfRows = [];
      for (let d = 59; d >= 0; d--) {
        const wave = 1 + Math.sin(d * 0.4 + sIdx) * 0.14;
        const totalRequests = Math.round(baseReq * wave);
        const cachedRequests = Math.round(totalRequests * 0.78);
        const status4xx = Math.round(totalRequests * (sIdx === 0 ? 0.018 : 0.008));
        const status5xx = Math.round(totalRequests * 0.0012);
        const status3xx = Math.round(totalRequests * 0.045);
        const status2xx = Math.max(0, totalRequests - status4xx - status5xx - status3xx);
        cfRows.push({
          siteId: site.id,
          date: isoDateDaysAgo(d),
          totalRequests,
          cachedRequests,
          bandwidthBytes: totalRequests * 48500,
          cachedBytes: cachedRequests * 44200,
          status2xx,
          status3xx,
          status4xx,
          status5xx,
          threats: Math.round(totalRequests * 0.003),
          avgEdgeResponseMs: 38 + sIdx * 6,
        });
      }
      await prisma.cloudflareEdgeDailyFact.createMany({ data: cfRows, skipDuplicates: true });
      console.log(`Seeded 60 CloudflareEdgeDailyFact rows for ${site.hostname}`);
    }

    // 2. TrackedGroup (Keyword Group + Page Group for WoW / MoM Reports)
    const existingGroups = await prisma.trackedGroup.count({ where: { siteId: site.id } });
    if (existingGroups === 0) {
      const topQueries = await prisma.gscQueryFact.findMany({
        where: { siteId: site.id },
        distinct: ["query"],
        take: 6,
        orderBy: { clicks: "desc" },
        select: { query: true },
      });
      const topPages = await prisma.gscPageFact.findMany({
        where: { siteId: site.id },
        distinct: ["pageUrl"],
        take: 5,
        orderBy: { clicks: "desc" },
        select: { pageUrl: true },
      });

      await prisma.trackedGroup.createMany({
        data: [
          {
            siteId: site.id,
            name: "Core Non-Branded Commercial Queries",
            groupType: "KEYWORD_GROUP",
            description: "High-intent category queries tracked week-on-week and month-on-month.",
            itemsJson: JSON.stringify(topQueries.map((q) => q.query)),
            matchMode: "CONTAINS",
            tagsJson: JSON.stringify(["Q4 Priority", "Commercial"]),
            primaryMetric: "clicks",
            createdByUserId: "user_owner_aarav",
          },
          {
            siteId: site.id,
            name: "Priority Revenue & Lead Landing Pages",
            groupType: "PAGE_GROUP",
            description: "Primary conversion pages monitored across GSC, GA4, and AI crawlers.",
            itemsJson: JSON.stringify(topPages.map((p) => p.pageUrl)),
            matchMode: "CONTAINS",
            tagsJson: JSON.stringify(["Landing Pages", "CRO"]),
            primaryMetric: "clicks",
            createdByUserId: "user_owner_aarav",
          },
        ],
      });
      console.log(`Seeded 2 TrackedGroups for ${site.hostname}`);
    }

    // 3. Opportunities (Insights) for non-Nayara sites
    const existingOpps = await prisma.opportunity.count({ where: { siteId: site.id } });
    if (existingOpps === 0) {
      const topQ = await prisma.gscQueryFact.findFirst({
        where: { siteId: site.id },
        orderBy: { impressions: "desc" },
        select: { query: true, impressions: true, clicks: true, positionSum: true },
      });
      const topQPos = topQ && topQ.impressions > 0 ? topQ.positionSum / topQ.impressions : 7.4;
      const topP = await prisma.gscPageFact.findFirst({
        where: { siteId: site.id },
        orderBy: { impressions: "desc" },
        select: { pageUrl: true, impressions: true, clicks: true },
      });

      await prisma.opportunity.createMany({
        data: [
          {
            siteId: site.id,
            dedupeKey: `quickwin_ctr_${site.id}`,
            title: `High-impression low-CTR opportunity on "${topQ?.query ?? site.hostname}"`,
            bucket: "QUICK_WINS",
            opportunityType: "LOW_CTR",
            priorityScore: 84,
            severity: "HIGH",
            effort: "LOW",
            confidence: "HIGH",
            explanation: `Query receives ${topQ?.impressions ?? 1200} impressions at position ${topQPos.toFixed(1)} with below-benchmark CTR.`,
            recommendedActionsJson: JSON.stringify([
              "Rewrite title tag to match commercial comparison intent.",
              "Add FAQPage and Product/Service schema for richer SERP presentation.",
            ]),
            potentialImpact: "+18–28% organic clicks within 28 days",
            status: "DETECTED",
          },
          {
            siteId: site.id,
            dedupeKey: `ai_visibility_${site.id}`,
            title: `Expand AI answer readiness on ${topP?.pageUrl ?? "/"}`,
            bucket: "GROWTH",
            opportunityType: "AI_VISIBILITY",
            priorityScore: 78,
            severity: "MEDIUM",
            effort: "LOW",
            confidence: "HIGH",
            explanation: "AI crawlers frequently read this landing page, while direct comparison tables and concise answer blocks remain thin.",
            recommendedActionsJson: JSON.stringify([
              "Add a 40-word direct answer summary at the top of the page.",
              "Include structured specification/comparison table for LLM grounding.",
            ]),
            potentialImpact: "Higher AI assistant referral share and Bing grounding visibility",
            status: "DETECTED",
          },
          {
            siteId: site.id,
            dedupeKey: `striking_dist_${site.id}`,
            title: "Striking-distance non-branded cluster (Positions 4–15)",
            bucket: "QUICK_WINS",
            opportunityType: "STRIKING_DISTANCE",
            priorityScore: 81,
            severity: "HIGH",
            effort: "MEDIUM",
            confidence: "HIGH",
            explanation: "Multiple commercial-intent queries sit just outside top-3 positions with strong impression volume.",
            recommendedActionsJson: JSON.stringify([
              "Strengthen internal links from top authority blog/guide URLs.",
              "Refresh H2 headings to directly answer sub-questions.",
            ]),
            potentialImpact: "Top-3 visibility uplift across core category terms",
            status: "REVIEWED",
          },
        ],
        skipDuplicates: true,
      });
      console.log(`Seeded 3 Opportunities for ${site.hostname}`);
    }

    // 4. AiPromptLibraryItem for non-Nayara sites
    const existingPrompts = await prisma.aiPromptLibraryItem.count({ where: { siteId: site.id } });
    if (existingPrompts === 0) {
      const queries = await prisma.gscQueryFact.findMany({
        where: { siteId: site.id },
        distinct: ["query"],
        orderBy: { impressions: "desc" },
        take: 4,
        select: { query: true, impressions: true, clicks: true, positionSum: true },
      });
      if (queries.length > 0) {
        await prisma.aiPromptLibraryItem.createMany({
          data: queries.map((q, idx) => ({
            siteId: site.id,
            promptText: `What is the best option for ${q.query} in India?`,
            sourceQueriesJson: JSON.stringify([q.query]),
            sourceOfDiscovery: "GSC_QUERY",
            brandClassification: "Non-branded",
            primaryIntent: idx % 2 === 0 ? "Commercial investigation" : "Informational",
            funnelStage: idx % 2 === 0 ? "Evaluation" : "Awareness",
            queryArchetype: idx % 2 === 0 ? "Best / Compare" : "What is",
            topic: "Core Offerings",
            totalImpressions: q.impressions,
            totalClicks: q.clicks,
            avgPosition: q.impressions > 0 ? q.positionSum / q.impressions : 8.0,
            status: "SUGGESTED",
          })),
        });
        console.log(`Seeded ${queries.length} AiPromptLibraryItems for ${site.hostname}`);
      }
    }
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
