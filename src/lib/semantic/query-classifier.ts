import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";

export const CLASSIFIER_RULE_VERSION = "v2.0";

export interface QueryClassificationInput {
  query: string;
  brandedTerms: string[];
  competitors?: string[];
  buckets?: Array<{ name: string; patterns: string[] }>;
  industry?: string | null;
  clicks?: number;
  previousClicks?: number;
  impressions?: number;
  previousImpressions?: number;
  position?: number;
}

export interface ClassifiedQueryResult {
  query: string;
  normalizedQuery: string;
  brandClassification: string;
  competitorName: string | null;
  primaryIntent: string;
  secondaryIntents: string[];
  funnelStage: string;
  queryArchetypes: string[];
  topicCategory: string;
  audiencePersona: string;
  businessRelevance: string;
  commercialPriority: "Very High" | "High" | "Medium" | "Low" | "Unqualified";
  geoIntent: string;
  geoEntity: string | null;
  problemJourney: string;
  querySpecificity: string;
  modifiers: string[];
  recommendedFormat: string;
  lifecycleStage: string;
  confidence: number;
  classificationMethod: "RULE" | "CONTEXTUAL" | "MANUAL";
  evidence: string;
  ruleVersion: string;
}

const KNOWN_COUNTRIES = [
  "india", "usa", "us", "united states", "uk", "united kingdom", "canada",
  "australia", "uae", "dubai", "singapore", "germany", "france", "europe",
];

const KNOWN_CITIES = [
  "mumbai", "delhi", "bangalore", "bengaluru", "hyderabad", "chennai", "pune",
  "kolkata", "ahmedabad", "jaipur", "noida", "gurgaon", "gurugram", "london",
  "new york", "nyc", "los angeles", "chicago", "san francisco", "austin",
  "toronto", "sydney", "melbourne", "dubai", "singapore", "berlin", "paris",
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWordMatch(haystack: string, needle: string): boolean {
  const clean = needle.trim().toLowerCase();
  if (!clean || clean.length < 2) return false;
  // Use word boundaries to avoid accidental substring false positives (e.g. "car" inside "care")
  return new RegExp(`(^|\\b|[^a-z0-9])${escapeRegex(clean)}($|\\b|[^a-z0-9])`, "i").test(haystack);
}

/**
 * Deterministic 22-Dimension VYUH Master Query Tagging Engine.
 * Works with zero external LLM dependency, supports unknown values,
 * multi-label archetypes & modifiers, word-boundary brand/competitor matching,
 * and full evidence/confidence provenance.
 */
export function classifyQueryDeterministic(
  input: QueryClassificationInput
): ClassifiedQueryResult {
  const raw = input.query.trim();
  const q = raw.toLowerCase().replace(/\s+/g, " ");
  const words = q.split(" ").filter(Boolean);
  const evidenceParts: string[] = [];

  // 1. Query Modifiers (multi-label)
  const modifiers: string[] = [];
  if (/\b(best|top|leading|premier|highest rated)\b/.test(q)) modifiers.push("Quality");
  if (/\b(price|pricing|cost|cheap|affordable|budget|packages?|plans?|fees?|rates?)\b/.test(q)) modifiers.push("Price");
  if (/\b(vs|versus|compared to|compare|comparison|difference between)\b/.test(q)) modifiers.push("Comparison");
  if (/\b(alternative|alternatives|substitute|replacement|instead of|like)\b/.test(q)) modifiers.push("Alternatives");
  if (/\b(review|reviews|rating|ratings|testimonials?|legit|scam|complaints?)\b/.test(q)) modifiers.push("Reviews");
  if (/\b(2024|2025|2026|2027|latest|new|updated|trends?)\b/.test(q)) modifiers.push("Recency");
  if (/\b(near me|nearby|local)\b/.test(q)) modifiers.push("Near Me");
  if (/\b(buy|order|shop|hire|book|quote|agency|company|services?|consultant)\b/.test(q)) modifiers.push("Purchase");
  if (/\b(fix|error|issue|problem|not working|drop|solve|troubleshoot)\b/.test(q)) modifiers.push("Problem");
  if (/\b(api|integration|setup|plugin|schema|code|sdk)\b/.test(q)) modifiers.push("Technical");
  if (/\b(template|checklist|example|examples|calculator|tool|free)\b/.test(q)) modifiers.push("Asset");

  // 2. Geographic Intent & Entity Extraction
  let geoIntent = "Global";
  let geoEntity: string | null = null;
  if (/\b(near me|nearby|closest)\b/.test(q)) {
    geoIntent = "Near Me";
    geoEntity = "Local Proximity";
    evidenceParts.push("Matched proximity modifier (near me)");
  } else {
    const city = KNOWN_CITIES.find((c) => hasWordMatch(q, c));
    const country = KNOWN_COUNTRIES.find((c) => hasWordMatch(q, c));
    if (city) {
      geoIntent = "City";
      geoEntity = city.replace(/\b\w/g, (l) => l.toUpperCase());
      evidenceParts.push(`Extracted city entity: ${geoEntity}`);
    } else if (country) {
      geoIntent = "Country";
      geoEntity = country.length <= 3 ? country.toUpperCase() : country.replace(/\b\w/g, (l) => l.toUpperCase());
      evidenceParts.push(`Extracted country entity: ${geoEntity}`);
    }
  }

  // 3. Query Archetypes (multi-label)
  const queryArchetypes: string[] = [];
  if (/^what is\b|\bmeaning\b|\bdefinition\b/.test(q)) queryArchetypes.push("Definition");
  if (/^how to\b|\bhow do i\b|\bhow can\b/.test(q)) queryArchetypes.push("How-to");
  if (/\bguide\b|\bcomplete guide\b|\bstep by step\b/.test(q)) queryArchetypes.push("Guide");
  if (/\btutorial\b|\bwalkthrough\b/.test(q)) queryArchetypes.push("Tutorial");
  if (/\btips\b|\bstrategies\b|\bideas\b/.test(q)) queryArchetypes.push("Tips");
  if (/\bbest\b/.test(q)) queryArchetypes.push("Best-of");
  if (/\btop\s+\d+|\btop\b/.test(q)) queryArchetypes.push("Top-list");
  if (/\bvs\b|\bversus\b|\bcompare\b|\bcomparison\b/.test(q)) queryArchetypes.push("Comparison");
  if (/\balternatives?\b|\bcompetitors?\b/.test(q)) queryArchetypes.push("Alternatives");
  if (/\breviews?\b|\bratings?\b/.test(q)) queryArchetypes.push("Review");
  if (/\bprice\b|\bpricing\b|\bpackages?\b|\bplans?\b/.test(q)) queryArchetypes.push("Pricing");
  if (/\bcost\b|\bfees?\b|\bbudget\b/.test(q)) queryArchetypes.push("Cost");
  if (/\bfeatures?\b|\bspecifications?\b|\bspecs\b/.test(q)) queryArchetypes.push("Features");
  if (/\bpros and cons\b|\bbenefits\b/.test(q)) queryArchetypes.push("Pros and Cons");
  if (/\bstatistics\b|\bstats\b|\bdata\b|\bfacts\b/.test(q)) queryArchetypes.push("Statistics");
  if (/\btrends?\b|\bgrowing\b|\bfastest\b/.test(q)) queryArchetypes.push("Trends");
  if (/\btemplate\b|\bchecklist\b|\bexamples?\b/.test(q)) queryArchetypes.push("Templates");
  if (/\bnews\b|\bupdate\b/.test(q)) queryArchetypes.push("News");
  if (/\blogin\b|\bsign in\b|\bdashboard\b/.test(q)) queryArchetypes.push("Login");
  if (/\bcontact\b|\bsupport\b|\bhelp\b|\bphone\b/.test(q)) queryArchetypes.push("Contact");
  if (/\bfix\b|\berror\b|\bissue\b|\btroubleshoot\b/.test(q)) queryArchetypes.push("Troubleshooting");
  if (geoIntent !== "Global") queryArchetypes.push("Location");
  if (/^(what|why|how|when|where|who|which|can|does|is|are)\b/.test(q)) {
    if (!queryArchetypes.includes("Questions")) queryArchetypes.push("Questions");
  }
  if (queryArchetypes.length === 0) queryArchetypes.push("Other");

  // 4. Brand Association (word-boundary safe, with spaced/spaceless brand variant support)
  const qNoSpace = q.replace(/\s+/g, "");
  const matchedBrand = (input.brandedTerms ?? []).find((t) => {
    if (hasWordMatch(q, t)) return true;
    const tNoSpace = t.trim().toLowerCase().replace(/\s+/g, "");
    return tNoSpace.length >= 4 && qNoSpace.includes(tNoSpace);
  });
  const matchedCompetitor = (input.competitors ?? []).find((c) => hasWordMatch(q, c));

  let brandClassification = "Non-branded";
  if (matchedBrand && matchedCompetitor) {
    brandClassification = "Brand + Comparison";
    evidenceParts.push(`Matched brand "${matchedBrand}" + competitor "${matchedCompetitor}"`);
  } else if (matchedBrand) {
    if (queryArchetypes.includes("Pricing") || queryArchetypes.includes("Cost")) {
      brandClassification = "Brand + Pricing";
    } else if (queryArchetypes.includes("Review")) {
      brandClassification = "Brand + Review";
    } else if (queryArchetypes.includes("Comparison")) {
      brandClassification = "Brand + Comparison";
    } else if (queryArchetypes.includes("Alternatives")) {
      brandClassification = "Brand + Alternative";
    } else if (queryArchetypes.includes("Contact") || queryArchetypes.includes("Troubleshooting") || queryArchetypes.includes("Login")) {
      brandClassification = "Brand + Support";
    } else if (geoIntent !== "Global") {
      brandClassification = "Brand + Location";
    } else if (words.length >= 3) {
      brandClassification = "Brand + Category";
    } else {
      brandClassification = "Branded";
    }
    evidenceParts.push(`Matched brand term "${matchedBrand}"`);
  } else if (matchedCompetitor) {
    if (queryArchetypes.includes("Alternatives")) {
      brandClassification = "Competitor + Alternative";
    } else if (queryArchetypes.includes("Comparison")) {
      brandClassification = "Competitor + Comparison";
    } else if (queryArchetypes.includes("Review")) {
      brandClassification = "Competitor + Review";
    } else {
      brandClassification = "Competitor Branded";
    }
    evidenceParts.push(`Matched competitor "${matchedCompetitor}"`);
  }

  // 5. Primary & Secondary Search Intent + Funnel Stage + Problem Journey
  let primaryIntent = "Informational";
  const secondaryIntents: string[] = [];
  let funnelStage = "Awareness";
  let problemJourney = "Solution Discovery";
  let recommendedFormat = "Blog Article";

  if (queryArchetypes.includes("Login") || brandClassification === "Branded") {
    primaryIntent = "Navigational";
    funnelStage = "Conversion";
    problemJourney = "Vendor Selection";
    recommendedFormat = "Landing Page";
  } else if (queryArchetypes.includes("Troubleshooting") || brandClassification === "Brand + Support") {
    primaryIntent = "Support";
    funnelStage = "Post-purchase";
    problemJourney = "Troubleshooting";
    recommendedFormat = "Support Article";
  } else if (
    modifiers.includes("Purchase") ||
    queryArchetypes.includes("Pricing") ||
    queryArchetypes.includes("Cost")
  ) {
    primaryIntent = "Transactional";
    funnelStage = "Conversion";
    problemJourney = "Vendor Selection";
    recommendedFormat = queryArchetypes.includes("Pricing") ? "Service Page" : "Landing Page";
    if (geoIntent !== "Global") secondaryIntents.push("Local");
  } else if (
    queryArchetypes.includes("Comparison") ||
    queryArchetypes.includes("Alternatives")
  ) {
    primaryIntent = "Comparison";
    secondaryIntents.push("Commercial Investigation");
    funnelStage = "Evaluation";
    problemJourney = "Solution Comparison";
    recommendedFormat = queryArchetypes.includes("Alternatives")
      ? "Alternatives Page"
      : "Comparison Article";
  } else if (
    queryArchetypes.includes("Best-of") ||
    queryArchetypes.includes("Top-list") ||
    queryArchetypes.includes("Review") ||
    queryArchetypes.includes("Features")
  ) {
    primaryIntent = "Commercial Investigation";
    funnelStage = queryArchetypes.includes("Review") ? "Validation" : "Consideration";
    problemJourney = "Product Selection";
    recommendedFormat = queryArchetypes.includes("Review") ? "Review Page" : "Comparison Article";
  } else if (geoIntent === "Near Me" || geoIntent === "City") {
    primaryIntent = "Local";
    secondaryIntents.push("Transactional");
    funnelStage = "Conversion";
    problemJourney = "Vendor Selection";
    recommendedFormat = "Local Business Page";
  } else if (queryArchetypes.includes("Statistics") || queryArchetypes.includes("Trends")) {
    primaryIntent = "Research";
    secondaryIntents.push("Informational");
    funnelStage = "Awareness";
    problemJourney = "Problem Understanding";
    recommendedFormat = "Statistics Page";
  } else if (queryArchetypes.includes("How-to") || queryArchetypes.includes("Guide") || queryArchetypes.includes("Tutorial")) {
    primaryIntent = "Informational";
    funnelStage = "Awareness";
    problemJourney = "Solution Education";
    recommendedFormat = "How-to Guide";
  } else if (queryArchetypes.includes("Templates")) {
    primaryIntent = "Informational";
    secondaryIntents.push("Commercial Investigation");
    funnelStage = "Consideration";
    problemJourney = "Implementation";
    recommendedFormat = "Template";
  } else if (words.length === 1 && !matchedBrand) {
    primaryIntent = "Unclassified";
    funnelStage = "Unknown";
    problemJourney = "Problem Discovery";
  }

  // 6. Business Relevance & Commercial Priority
  let businessRelevance = "Category Authority";
  let commercialPriority: ClassifiedQueryResult["commercialPriority"] = "Medium";

  if (primaryIntent === "Transactional" || primaryIntent === "Local") {
    businessRelevance = "Lead Generation";
    commercialPriority = "Very High";
  } else if (primaryIntent === "Comparison" || brandClassification.startsWith("Competitor")) {
    businessRelevance = "Competitive Acquisition";
    commercialPriority = "Very High";
  } else if (primaryIntent === "Commercial Investigation") {
    businessRelevance = "Service Discovery";
    commercialPriority = "High";
  } else if (primaryIntent === "Navigational") {
    businessRelevance = "Brand Awareness";
    commercialPriority = "High";
  } else if (primaryIntent === "Support") {
    businessRelevance = "Customer Support";
    commercialPriority = "Medium";
  } else if (primaryIntent === "Research" || primaryIntent === "Informational") {
    businessRelevance = "Educational Value";
    commercialPriority = "Medium";
  } else {
    businessRelevance = "Unknown";
    commercialPriority = "Low";
  }

  // 7. Audience Persona
  let audiencePersona = "Unknown";
  if (/\b(enterprise|b2b|corporate)\b/.test(q)) audiencePersona = "Enterprise";
  else if (/\b(agency|agencies)\b/.test(q)) audiencePersona = "Agency";
  else if (/\b(ecommerce|e-commerce|shopify|dtc|d2c|store)\b/.test(q)) audiencePersona = "Industry Professional";
  else if (/\b(small business|smb|startup)\b/.test(q)) audiencePersona = "SMB";
  else if (/\b(developer|api|code|script)\b/.test(q)) audiencePersona = "Developer";
  else if (/\b(beginner|basics|101)\b/.test(q)) audiencePersona = "Beginner";

  // 8. Query Specificity
  let querySpecificity = "Category Specific";
  if (matchedBrand) querySpecificity = "Brand Specific";
  else if (queryArchetypes.includes("Questions")) querySpecificity = "Question-based";
  else if (words.length >= 5) querySpecificity = "Long-tail";
  else if (words.length <= 2) querySpecificity = "Broad";

  // 9. Topic Hierarchy
  let topicCategory = input.industry ? `${input.industry} > General` : "General";
  const matchedBucket = (input.buckets ?? []).find((b) =>
    b.patterns.some((pat) => hasWordMatch(q, pat))
  );
  if (matchedBucket) {
    topicCategory = input.industry
      ? `${input.industry} > ${matchedBucket.name}`
      : matchedBucket.name;
    evidenceParts.push(`Matched bucket: ${matchedBucket.name}`);
  } else if (/\bseo\b/.test(q)) {
    topicCategory = /\becommerce|shopify|dtc\b/.test(q)
      ? "SEO > Ecommerce SEO"
      : /\baudit|technical\b/.test(q)
        ? "SEO > Technical SEO"
        : "SEO > Organic Search";
  } else if (/\bdtc|d2c|shopify|ecommerce|brand\b/.test(q)) {
    topicCategory = "Ecommerce > DTC & Brands";
  } else if (/\bai\b|\bchatgpt|llm|perplexity\b/.test(q)) {
    topicCategory = "AI Search > LLM Visibility";
  }

  // 10. Lifecycle Stage (if historical performance supplied)
  let lifecycleStage = "Stable";
  const curImpr = input.impressions ?? 0;
  const prevImpr = input.previousImpressions ?? 0;
  const curClicks = input.clicks ?? 0;
  const prevClicks = input.previousClicks ?? 0;
  if (curImpr === 0 && prevImpr === 0) {
    lifecycleStage = "Insufficient Data";
  } else if (prevImpr === 0 && curImpr > 0) {
    lifecycleStage = "New";
  } else if (prevImpr > 0) {
    const imprGrowth = ((curImpr - prevImpr) / prevImpr) * 100;
    const clickGrowth = prevClicks > 0 ? ((curClicks - prevClicks) / prevClicks) * 100 : 0;
    if (imprGrowth >= 40) lifecycleStage = "Growing";
    else if (imprGrowth <= -35 || clickGrowth <= -40) lifecycleStage = "Declining";
    else if (prevClicks > 0 && curClicks === 0) lifecycleStage = "Declining";
  }

  // Confidence scoring based on how many concrete signals matched
  const signalCount =
    (matchedBrand || matchedCompetitor ? 1 : 0) +
    (queryArchetypes[0] !== "Other" ? 1 : 0) +
    (modifiers.length > 0 ? 1 : 0) +
    (geoIntent !== "Global" ? 1 : 0) +
    (matchedBucket ? 1 : 0);
  const confidence = Number(Math.min(0.96, 0.55 + signalCount * 0.1).toFixed(2));

  if (evidenceParts.length === 0) {
    evidenceParts.push(`Deterministic rules (${queryArchetypes.join(", ")})`);
  }

  return {
    query: raw,
    normalizedQuery: q,
    brandClassification,
    competitorName: matchedCompetitor ?? null,
    primaryIntent,
    secondaryIntents,
    funnelStage,
    queryArchetypes,
    topicCategory,
    audiencePersona,
    businessRelevance,
    commercialPriority,
    geoIntent,
    geoEntity,
    problemJourney,
    querySpecificity,
    modifiers,
    recommendedFormat,
    lifecycleStage,
    confidence,
    classificationMethod: "RULE",
    evidence: evidenceParts.join("; "),
    ruleVersion: CLASSIFIER_RULE_VERSION,
  };
}

/**
 * Classifies all observed GSC queries for a site (respecting manual overrides!)
 * and persists results in `QueryClassification` so every view & MCP tool shares one source of truth.
 */
export async function classifyAndPersistSiteQueries(
  user: AuthContext,
  siteId: string,
  days = 90
) {
  await assertSiteAccess(user, siteId, "view_analytics");

  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - days);
  const cutoffIso = cutoff.toISOString().slice(0, 10);

  const [site, rawQueries, existing] = await Promise.all([
    prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      include: {
        client: {
          include: { keywordBuckets: { orderBy: { priority: "asc" } } },
        },
      },
    }),
    prisma.gscQueryFact.groupBy({
      by: ["query"],
      where: { siteId, date: { gte: cutoffIso } },
      _sum: { clicks: true, impressions: true, positionSum: true },
      orderBy: { _sum: { impressions: "desc" } },
      take: 1000,
    }),
    prisma.queryClassification.findMany({
      where: { siteId },
      select: { normalizedQuery: true, manuallyVerified: true, ruleVersion: true },
    }),
  ]);

  let brandedTerms: string[] = [];
  let competitors: string[] = [];
  try {
    brandedTerms = JSON.parse(site.client.brandedTermsJson) as string[];
  } catch {
    brandedTerms = [];
  }
  try {
    const bb = JSON.parse(site.client.brandBookJson) as { competitors?: string[] };
    competitors = bb.competitors ?? [];
  } catch {
    competitors = [];
  }

  const buckets = site.client.keywordBuckets.map((b) => {
    let patterns: string[] = [];
    try {
      patterns = JSON.parse(b.rulesJson) as string[];
    } catch {
      patterns = [];
    }
    return { name: b.name, patterns };
  });

  const existingMap = new Map(existing.map((e) => [e.normalizedQuery, e]));
  const toCreate: Array<{
    siteId: string;
    query: string;
    normalizedQuery: string;
    brandClassification: string;
    competitorName: string | null;
    primaryIntent: string;
    secondaryIntentsJson: string;
    funnelStage: string;
    queryArchetypesJson: string;
    topicCategory: string;
    audiencePersona: string;
    businessRelevance: string;
    commercialPriority: string;
    geoIntent: string;
    geoEntity: string | null;
    problemJourney: string;
    querySpecificity: string;
    modifiersJson: string;
    recommendedFormat: string;
    lifecycleStage: string;
    confidence: number;
    classificationMethod: string;
    evidence: string;
    ruleVersion: string;
  }> = [];

  for (const row of rawQueries) {
    const norm = row.query.trim().toLowerCase().replace(/\s+/g, " ");
    const prev = existingMap.get(norm);
    // Preserve manual human overrides & already-current rule versions
    if (prev?.manuallyVerified || prev?.ruleVersion === CLASSIFIER_RULE_VERSION) continue;

    const impr = row._sum.impressions ?? 0;
    const clicks = row._sum.clicks ?? 0;
    const pos = impr > 0 ? (row._sum.positionSum ?? 0) / impr : 0;

    const c = classifyQueryDeterministic({
      query: row.query,
      brandedTerms,
      competitors,
      buckets,
      industry: site.client.industry,
      clicks,
      impressions: impr,
      position: pos,
    });

    toCreate.push({
      siteId,
      query: c.query,
      normalizedQuery: c.normalizedQuery,
      brandClassification: c.brandClassification,
      competitorName: c.competitorName,
      primaryIntent: c.primaryIntent,
      secondaryIntentsJson: JSON.stringify(c.secondaryIntents),
      funnelStage: c.funnelStage,
      queryArchetypesJson: JSON.stringify(c.queryArchetypes),
      topicCategory: c.topicCategory,
      audiencePersona: c.audiencePersona,
      businessRelevance: c.businessRelevance,
      commercialPriority: c.commercialPriority,
      geoIntent: c.geoIntent,
      geoEntity: c.geoEntity,
      problemJourney: c.problemJourney,
      querySpecificity: c.querySpecificity,
      modifiersJson: JSON.stringify(c.modifiers),
      recommendedFormat: c.recommendedFormat,
      lifecycleStage: c.lifecycleStage,
      confidence: c.confidence,
      classificationMethod: c.classificationMethod,
      evidence: c.evidence,
      ruleVersion: c.ruleVersion,
    });
  }

  if (toCreate.length > 0) {
    const norms = toCreate.map((r) => r.normalizedQuery);
    await prisma.$transaction([
      prisma.queryClassification.deleteMany({
        where: { siteId, normalizedQuery: { in: norms }, manuallyVerified: false },
      }),
      prisma.queryClassification.createMany({
        data: toCreate,
        skipDuplicates: true,
      }),
    ]);
  }

  return { classifiedCount: toCreate.length, totalScanned: rawQueries.length };
}

export async function getSiteQueryClassifications(
  user: AuthContext,
  siteId: string,
  days = 28
) {
  await assertSiteAccess(user, siteId, "view_analytics");

  // Auto-populate if none exist yet
  const existingCount = await prisma.queryClassification.count({ where: { siteId } });
  if (existingCount === 0) {
    await classifyAndPersistSiteQueries(user, siteId, 90);
  }

  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - days);
  const cutoffIso = cutoff.toISOString().slice(0, 10);

  const [rows, perfRows] = await Promise.all([
    prisma.queryClassification.findMany({
      where: { siteId },
      orderBy: { updatedAt: "desc" },
      take: 500,
    }),
    prisma.gscQueryFact.groupBy({
      by: ["query"],
      where: { siteId, date: { gte: cutoffIso } },
      _sum: { clicks: true, impressions: true, positionSum: true },
    }),
  ]);

  const perfMap = new Map(
    perfRows.map((p) => {
      const impr = p._sum.impressions ?? 0;
      const clicks = p._sum.clicks ?? 0;
      return [
        p.query.trim().toLowerCase().replace(/\s+/g, " "),
        {
          clicks,
          impressions: impr,
          ctr: impr > 0 ? clicks / impr : 0,
          position: impr > 0 ? (p._sum.positionSum ?? 0) / impr : 0,
        },
      ];
    })
  );

  const items = rows
    .map((r) => {
      const perf = perfMap.get(r.normalizedQuery) ?? {
        clicks: 0,
        impressions: 0,
        ctr: 0,
        position: 0,
      };
      return {
        id: r.id,
        query: r.query,
        brandClassification: r.brandClassification,
        competitorName: r.competitorName,
        primaryIntent: r.primaryIntent,
        secondaryIntents: safeParseArray(r.secondaryIntentsJson),
        funnelStage: r.funnelStage,
        queryArchetypes: safeParseArray(r.queryArchetypesJson),
        topicCategory: r.topicCategory,
        audiencePersona: r.audiencePersona,
        businessRelevance: r.businessRelevance,
        commercialPriority: r.commercialPriority,
        geoIntent: r.geoIntent,
        geoEntity: r.geoEntity,
        problemJourney: r.problemJourney,
        querySpecificity: r.querySpecificity,
        modifiers: safeParseArray(r.modifiersJson),
        recommendedFormat: r.recommendedFormat,
        lifecycleStage: r.lifecycleStage,
        confidence: r.confidence,
        classificationMethod: r.classificationMethod,
        evidence: r.evidence,
        manuallyVerified: r.manuallyVerified,
        ...perf,
      };
    })
    .sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks);

  // Dimension summaries
  const countBy = (fn: (item: (typeof items)[number]) => string) => {
    const m = new Map<string, { count: number; clicks: number; impressions: number }>();
    for (const it of items) {
      const k = fn(it);
      const cur = m.get(k) ?? { count: 0, clicks: 0, impressions: 0 };
      cur.count += 1;
      cur.clicks += it.clicks;
      cur.impressions += it.impressions;
      m.set(k, cur);
    }
    return Array.from(m.entries())
      .map(([label, v]) => ({ label, ...v }))
      .sort((a, b) => b.impressions - a.impressions);
  };

  return {
    totalQueries: items.length,
    ruleVersion: CLASSIFIER_RULE_VERSION,
    byBrand: countBy((i) => i.brandClassification),
    byIntent: countBy((i) => i.primaryIntent),
    byFunnel: countBy((i) => i.funnelStage),
    byGeo: countBy((i) => (i.geoEntity ? `${i.geoIntent}: ${i.geoEntity}` : i.geoIntent)),
    byPriority: countBy((i) => i.commercialPriority),
    items,
  };
}

function safeParseArray(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
