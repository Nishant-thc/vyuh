import { prisma } from "@/lib/db";
import { assertClientAccess, type AuthContext } from "@/lib/auth/rbac";

export async function getBrandPresenceFull(user: AuthContext, clientId: string) {
  assertClientAccess(user, clientId, "view_analytics");

  const [locations, profiles, observations] = await Promise.all([
    prisma.gbpLocation.findMany({
      where: { clientId },
      include: {
        trendPoints: { orderBy: { month: "asc" } },
        reviews: {
          include: { analysis: true, replyDraft: true },
          orderBy: { reviewCreateTime: "desc" },
          take: 15,
        },
      },
      orderBy: { totalReviews: "desc" },
    }),
    prisma.socialProfile.findMany({
      where: { clientId },
      orderBy: [{ verificationState: "asc" }, { confidence: "desc" }],
    }),
    prisma.serpObservation.findMany({
      where: { clientId },
      include: { profile: true },
      orderBy: [{ query: "asc" }, { observedPosition: "asc" }],
    }),
  ]);

  // Multi-location roll-up & monthly trend aggregation (strictly >= coverageStartDate)
  const monthMap = new Map<
    string,
    {
      month: string;
      profileViews: number;
      websiteClicks: number;
      calls: number;
      directions: number;
      newReviews: number;
      ratingWeightedSum: number;
      positiveCount: number;
      neutralCount: number;
      negativeCount: number;
      mixedCount: number;
      responseCoverageSum: number;
      medianResponseSum: number;
      locCount: number;
    }
  >();

  let earliestCoverage: string | null = null;
  let totalReviews = 0;
  let totalUnanswered = 0;
  let weightedRatingSum = 0;

  for (const loc of locations) {
    if (!earliestCoverage || loc.coverageStartDate < earliestCoverage) {
      earliestCoverage = loc.coverageStartDate;
    }
    totalReviews += loc.totalReviews;
    totalUnanswered += loc.unansweredCount;
    weightedRatingSum += loc.currentRating * loc.totalReviews;

    for (const tp of loc.trendPoints) {
      const m = monthMap.get(tp.month) ?? {
        month: tp.month,
        profileViews: 0,
        websiteClicks: 0,
        calls: 0,
        directions: 0,
        newReviews: 0,
        ratingWeightedSum: 0,
        positiveCount: 0,
        neutralCount: 0,
        negativeCount: 0,
        mixedCount: 0,
        responseCoverageSum: 0,
        medianResponseSum: 0,
        locCount: 0,
      };
      m.profileViews += tp.profileViews;
      m.websiteClicks += tp.websiteClicks;
      m.calls += tp.calls;
      m.directions += tp.directions;
      m.newReviews += tp.newReviews;
      m.ratingWeightedSum += tp.avgRating * Math.max(1, tp.newReviews);
      m.positiveCount += tp.positiveCount;
      m.neutralCount += tp.neutralCount;
      m.negativeCount += tp.negativeCount;
      m.mixedCount += tp.mixedCount;
      m.responseCoverageSum += tp.responseCoveragePct;
      m.medianResponseSum += tp.medianResponseHours;
      m.locCount += 1;
      monthMap.set(tp.month, m);
    }
  }

  const monthlyTrends = Array.from(monthMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({
      month: m.month,
      profileViews: m.profileViews,
      websiteClicks: m.websiteClicks,
      calls: m.calls,
      directions: m.directions,
      newReviews: m.newReviews,
      avgRating: Number((m.ratingWeightedSum / Math.max(1, m.newReviews)).toFixed(2)),
      positiveCount: m.positiveCount,
      neutralCount: m.neutralCount,
      negativeCount: m.negativeCount,
      mixedCount: m.mixedCount,
      responseCoveragePct: Number((m.responseCoverageSum / Math.max(1, m.locCount)).toFixed(1)),
      medianResponseHours: Number((m.medianResponseSum / Math.max(1, m.locCount)).toFixed(1)),
    }));

  const locationComparison = locations.map((loc) => {
    const latest = loc.trendPoints[loc.trendPoints.length - 1];
    return {
      id: loc.id,
      locationName: loc.locationName,
      storeCode: loc.storeCode,
      region: loc.region,
      coverageStartDate: loc.coverageStartDate,
      currentRating: loc.currentRating,
      totalReviews: loc.totalReviews,
      unansweredCount: loc.unansweredCount,
      profileViews28d: loc.profileViews28d,
      websiteClicks28d: loc.websiteClicks28d,
      calls28d: loc.calls28d,
      directions28d: loc.directions28d,
      responseCoveragePct: latest?.responseCoveragePct ?? 0,
      medianResponseHours: latest?.medianResponseHours ?? 0,
      reviews: loc.reviews,
    };
  });

  // Brand SERP Map (per tracked brand query)
  const serpByQuery = new Map<
    string,
    {
      query: string;
      hasWebsite: boolean;
      websitePos: number | null;
      hasKnowledgePanel: boolean;
      hasLocalPack: boolean;
      socialProfiles: Array<{ platform: string; handle: string; position: number }>;
    }
  >();

  for (const obs of observations) {
    const entry = serpByQuery.get(obs.query) ?? {
      query: obs.query,
      hasWebsite: false,
      websitePos: null,
      hasKnowledgePanel: false,
      hasLocalPack: false,
      socialProfiles: [],
    };
    if (obs.serpFeature === "WEBSITE") {
      entry.hasWebsite = true;
      entry.websitePos = obs.observedPosition;
    }
    if (obs.serpFeature === "KNOWLEDGE_PANEL") {
      entry.hasKnowledgePanel = true;
    }
    if (obs.serpFeature === "LOCAL_PACK") {
      entry.hasLocalPack = true;
    }
    if (obs.profile && obs.profile.verificationState === "CONFIRMED_OFFICIAL") {
      entry.socialProfiles.push({
        platform: obs.profile.platform,
        handle: obs.profile.handle,
        position: obs.observedPosition,
      });
    }
    serpByQuery.set(obs.query, entry);
  }

  const brandSerpMap = Array.from(serpByQuery.values());

  // Social SERP Opportunities (PRD §6.4)
  const opportunities: Array<{ type: string; severity: string; title: string; detail: string }> = [];
  for (const row of brandSerpMap) {
    if (row.socialProfiles.length === 0) {
      opportunities.push({
        type: "MISSING_OWNED_SOCIAL",
        severity: "MEDIUM",
        title: `No confirmed social profile appearing for "${row.query}"`,
        detail:
          "Branded query lacks an owned social profile in top SERP observations; strengthen sameAs schema and profile titles.",
      });
    }
  }
  for (const p of profiles) {
    if (p.verificationState === "NEEDS_REVIEW" || p.verificationState === "CANDIDATE") {
      opportunities.push({
        type: "UNVERIFIED_CANDIDATE",
        severity: "HIGH",
        title: `Verify candidate ${p.platform} profile (${p.handle})`,
        detail: `Discovered via ${p.discoverySource} (${Math.round(p.confidence * 100)}% confidence). Confirm official ownership or reject to prevent brand confusion.`,
      });
    }
  }

  return {
    gbp: {
      earliestCoverageStartDate: earliestCoverage,
      rollup: {
        locationCount: locations.length,
        totalReviews,
        totalUnanswered,
        weightedAvgRating:
          totalReviews > 0 ? Number((weightedRatingSum / totalReviews).toFixed(2)) : 0,
        latestResponseCoveragePct:
          monthlyTrends[monthlyTrends.length - 1]?.responseCoveragePct ?? 0,
        latestMedianResponseHours:
          monthlyTrends[monthlyTrends.length - 1]?.medianResponseHours ?? 0,
      },
      monthlyTrends,
      locations: locationComparison,
    },
    socialSerp: {
      profiles,
      observations,
      brandSerpMap,
      opportunities,
    },
  };
}
