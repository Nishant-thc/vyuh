import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import {
  classifyAndPersistSiteQueries,
  getSiteQueryClassifications,
} from "@/lib/semantic/query-classifier";

/**
 * Deterministic Query-to-Prompt Transformer.
 * Converts real client GSC queries into natural customer questions WITHOUT running
 * prompts against external AI platforms or fabricating citation data.
 */
export function transformQueryToCustomerPrompt(
  query: string,
  archetypes: string[],
  primaryIntent: string
): string {
  const clean = query.trim().replace(/\s+/g, " ");
  if (!clean) return "";

  // Already a well-formed question
  if (/^(what|how|why|when|where|who|which|can|does|is|are)\b/i.test(clean)) {
    const cap = clean.charAt(0).toUpperCase() + clean.slice(1);
    return cap.endsWith("?") ? cap : `${cap}?`;
  }

  if (archetypes.includes("Best-of") || archetypes.includes("Top-list")) {
    return `What are the ${clean.toLowerCase()} options right now?`;
  }
  if (archetypes.includes("Comparison")) {
    return `How does ${clean} compare in terms of features, pricing, and results?`;
  }
  if (archetypes.includes("Alternatives")) {
    return `What are the best ${clean.toLowerCase()} to consider?`;
  }
  if (archetypes.includes("Pricing") || archetypes.includes("Cost")) {
    return `How much does ${clean.replace(/\b(pricing|price|cost|packages?)\b/gi, "").trim() || clean} typically cost?`;
  }
  if (archetypes.includes("Review")) {
    return `What are the real reviews, pros, and cons of ${clean.replace(/\breviews?\b/gi, "").trim() || clean}?`;
  }
  if (archetypes.includes("Statistics") || archetypes.includes("Trends")) {
    return `What are the latest ${clean.toLowerCase()} and key benchmarks?`;
  }
  if (archetypes.includes("Location")) {
    if (/\bnear me\b/i.test(clean)) {
      const subject = clean.replace(/\bnear me\b/gi, "").trim();
      return `How do I find the closest ${subject.toLowerCase()} and check availability?`;
    }
    return `Where can customers find ${clean.toLowerCase()} and what details matter most?`;
  }
  if (primaryIntent === "Transactional") {
    return `Which company or solution should I choose for ${clean.toLowerCase()}?`;
  }
  return `What should I know about ${clean.toLowerCase()}?`;
}

/**
 * Generates or refreshes the site's Prompt Opportunity Library from real GSC queries,
 * maps each prompt to candidate existing URLs to identify Content Gaps vs Covered assets,
 * and suggests loose associations with imported Bing grounding queries (clearly labeled).
 */
export async function generateSitePromptLibrary(
  user: AuthContext,
  siteId: string
) {
  await assertSiteAccess(user, siteId, "view_analytics");

  await classifyAndPersistSiteQueries(user, siteId, 90);
  const classified = await getSiteQueryClassifications(user, siteId, 90);

  const [topPages, bingGroundings, existingPrompts] = await Promise.all([
    prisma.gscPageFact.groupBy({
      by: ["pageUrl"],
      where: { siteId },
      _sum: { clicks: true, impressions: true },
      orderBy: { _sum: { impressions: "desc" } },
      take: 200,
    }),
    prisma.bingAiGroundingQueryFact.findMany({
      where: { siteId },
      orderBy: { citationCount: "desc" },
      take: 100,
    }),
    prisma.aiPromptLibraryItem.findMany({
      where: { siteId },
      select: { promptText: true },
    }),
  ]);

  const existingSet = new Set(existingPrompts.map((p) => p.promptText.toLowerCase()));
  const pageUrls = topPages.map((p) => p.pageUrl);

  const toCreate: Array<{
    siteId: string;
    promptText: string;
    sourceQueriesJson: string;
    sourceOfDiscovery: string;
    brandClassification: string;
    competitorAssociated: boolean;
    primaryIntent: string;
    funnelStage: string;
    queryArchetype: string;
    topic: string;
    country: string | null;
    totalImpressions: number;
    totalClicks: number;
    avgPosition: number;
    mappedUrl: string | null;
    suggestedGroundingQuery: string | null;
    confidence: number;
    status: string;
  }> = [];

  for (const q of classified.items.slice(0, 120)) {
    if (q.impressions < 5 && q.clicks < 1) continue;
    const promptText = transformQueryToCustomerPrompt(
      q.query,
      q.queryArchetypes,
      q.primaryIntent
    );
    if (!promptText || existingSet.has(promptText.toLowerCase())) continue;
    existingSet.add(promptText.toLowerCase());

    // Find best-matching existing site URL by keyword token overlap
    const tokens = q.query
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3);
    let bestUrl: string | null = null;
    let bestScore = 0;
    for (const url of pageUrls) {
      const slug = url.toLowerCase();
      const hits = tokens.filter((t) => slug.includes(t)).length;
      if (hits > bestScore && hits >= Math.min(2, tokens.length)) {
        bestScore = hits;
        bestUrl = url;
      }
    }

    // Loose suggested association with imported Bing grounding queries (NEVER citation proof)
    const suggestedGrounding =
      bingGroundings.find((bg) => {
        const bLow = bg.groundingQuery.toLowerCase();
        return tokens.some((t) => bLow.includes(t));
      })?.groundingQuery ?? null;

    toCreate.push({
      siteId,
      promptText,
      sourceQueriesJson: JSON.stringify([q.query]),
      sourceOfDiscovery: "GSC_QUERY",
      brandClassification: q.brandClassification,
      competitorAssociated: Boolean(q.competitorName) || q.brandClassification.startsWith("Competitor"),
      primaryIntent: q.primaryIntent,
      funnelStage: q.funnelStage,
      queryArchetype: q.queryArchetypes[0] ?? "Questions",
      topic: q.topicCategory,
      country: q.geoEntity,
      totalImpressions: q.impressions,
      totalClicks: q.clicks,
      avgPosition: Number(q.position.toFixed(1)),
      mappedUrl: bestUrl,
      suggestedGroundingQuery: suggestedGrounding,
      confidence: q.confidence,
      status: bestUrl ? "MAPPED" : "CONTENT_GAP",
    });
  }

  if (toCreate.length > 0) {
    await prisma.aiPromptLibraryItem.createMany({
      data: toCreate,
      skipDuplicates: true,
    });
  }

  return { created: toCreate.length };
}

export async function getSitePromptLibrary(user: AuthContext, siteId: string) {
  await assertSiteAccess(user, siteId, "view_analytics");

  const existingCount = await prisma.aiPromptLibraryItem.count({ where: { siteId } });
  if (existingCount === 0) {
    await generateSitePromptLibrary(user, siteId);
  }

  const rows = await prisma.aiPromptLibraryItem.findMany({
    where: { siteId },
    orderBy: [{ totalImpressions: "desc" }, { totalClicks: "desc" }],
    take: 300,
  });

  const items = rows.map((r) => {
    let sourceQueries: string[] = [];
    try {
      sourceQueries = JSON.parse(r.sourceQueriesJson) as string[];
    } catch {
      sourceQueries = [];
    }
    return {
      ...r,
      sourceQueries,
    };
  });

  return {
    total: items.length,
    counts: {
      informational: items.filter((i) => i.primaryIntent === "Informational" || i.primaryIntent === "Research").length,
      commercial: items.filter((i) => i.primaryIntent === "Commercial Investigation" || i.primaryIntent === "Comparison").length,
      transactional: items.filter((i) => i.primaryIntent === "Transactional" || i.primaryIntent === "Local").length,
      branded: items.filter((i) => i.brandClassification.startsWith("Brand") || i.primaryIntent === "Navigational").length,
      competitor: items.filter((i) => i.competitorAssociated).length,
      contentGaps: items.filter((i) => i.status === "CONTENT_GAP" || !i.mappedUrl).length,
      covered: items.filter((i) => Boolean(i.mappedUrl) && i.status !== "DISMISSED").length,
    },
    items,
  };
}
