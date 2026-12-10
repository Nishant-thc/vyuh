import crypto from "crypto";
import type { PrismaClient } from "@prisma/client";

function sha256(s: string) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

export async function seedBatchCBrandPresence(prisma: PrismaClient) {
  await prisma.gbpReplyDraft.deleteMany();
  await prisma.gbpTrendPoint.deleteMany();

  // Add a 2nd Nayara GBP Location for authentic multi-location comparison & roll-up
  const existingSecond = await prisma.gbpLocation.findFirst({
    where: { storeCode: "MH-MUM-118" },
  });
  if (!existingSecond) {
    const loc2 = await prisma.gbpLocation.create({
      data: {
        clientId: "client_nayara",
        locationName: "Nayara Energy Highway Plaza — Mumbai-Pune Expressway",
        storeCode: "MH-MUM-118",
        region: "Maharashtra West",
        verified: true,
        permissionStatus: "VERIFIED_MANAGER",
        coverageStartDate: "2026-06-01",
        currentRating: 4.5,
        totalReviews: 612,
        unansweredCount: 3,
        profileViews28d: 24900,
        websiteClicks28d: 1680,
        calls28d: 420,
        directions28d: 6910,
        lastSyncAt: new Date("2026-11-30T11:15:00Z"),
      },
    });

    const rev = await prisma.gbpReviewSnapshot.create({
      data: {
        locationId: loc2.id,
        externalReviewId: "gbp_rev_1003",
        reviewerLabel: "Highway Commuter",
        rating: 4,
        comment: "Fast refueling lanes and clean washrooms. EV fast charger bay had a short queue on Sunday evening.",
        reviewCreateTime: new Date("2026-11-28T16:40:00Z"),
        reviewUpdateTime: new Date("2026-11-28T16:40:00Z"),
        contentHash: sha256("gbp_rev_1003_v1"),
      },
    });
    await prisma.reviewAnalysis.create({
      data: {
        reviewSnapshotId: rev.id,
        modelVersion: "o-plus-sentiment-v1.2",
        sentiment: "POSITIVE",
        confidence: 0.89,
        topicsJson: JSON.stringify(["Cleanliness", "EV Charging", "Wait Time"]),
        evidenceSnippet: "Fast refueling lanes and clean washrooms",
        isRetrospective: false,
        ratingSentimentDisagreement: false,
      },
    });
  }

  // Seed 6 months of historical GBP trend points strictly >= coverageStartDate (2026-06 to 2026-11)
  const locations = await prisma.gbpLocation.findMany();
  const months = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];

  for (let li = 0; li < locations.length; li++) {
    const loc = locations[li];
    for (let mi = 0; mi < months.length; mi++) {
      const m = months[mi];
      const factor = 0.86 + mi * 0.035;
      const newReviews = Math.round((24 + li * 8) * (0.9 + (mi % 3) * 0.12));
      const pos = Math.round(newReviews * (loc.currentRating >= 4.5 ? 0.72 : 0.58));
      const neg = Math.round(newReviews * (loc.currentRating >= 4.5 ? 0.08 : 0.16));
      const mix = Math.round(newReviews * 0.14);
      const neu = Math.max(0, newReviews - pos - neg - mix);

      await prisma.gbpTrendPoint.create({
        data: {
          locationId: loc.id,
          month: m,
          profileViews: Math.round(loc.profileViews28d * factor),
          websiteClicks: Math.round(loc.websiteClicks28d * factor),
          calls: Math.round(loc.calls28d * factor),
          directions: Math.round(loc.directions28d * factor),
          newReviews,
          avgRating: Number((loc.currentRating - 0.12 + mi * 0.025).toFixed(2)),
          positiveCount: pos,
          neutralCount: neu,
          negativeCount: neg,
          mixedCount: mix,
          responseCoveragePct: Number(Math.min(98, 72 + mi * 4.2 - li * 3).toFixed(1)),
          medianResponseHours: Number(Math.max(4, 22 - mi * 2.1 + li * 1.5).toFixed(1)),
        },
      });
    }
  }

  // Seed one pending AI-assisted GBP Reply Draft (requires explicit confirmation to publish!)
  const unansweredNayaraReview = await prisma.gbpReviewSnapshot.findFirst({
    where: { externalReviewId: "gbp_rev_1001" },
  });
  if (unansweredNayaraReview) {
    await prisma.gbpReplyDraft.create({
      data: {
        reviewSnapshotId: unansweredNayaraReview.id,
        clientId: "client_nayara",
        draftText:
          "Thank you for appreciating our clean forecourt and accurate metering. We sincerely apologize for the card terminal downtime during peak evening hours—our station team has escalated the POS terminal replacement so payments stay seamless on your next visit.",
        status: "DRAFT",
        authoredByUserId: "user_am_priya",
      },
    });
  }

  // Add Brand SERP co-appearance observations (Website + Local Pack) so Brand SERP Map is complete
  const existingWebObs = await prisma.serpObservation.findFirst({
    where: { clientId: "client_nayara", serpFeature: "WEBSITE" },
  });
  if (!existingWebObs) {
    await prisma.serpObservation.createMany({
      data: [
        {
          clientId: "client_nayara",
          query: "nayara energy",
          market: "IN",
          device: "desktop",
          serpFeature: "WEBSITE",
          observedPosition: 1,
          provider: "DataForSEO (Demo)",
          resultTitle: "Nayara Energy — Official Website",
          resultUrl: "https://nayaraenergy.com/",
        },
        {
          clientId: "client_nayara",
          query: "nayara petrol pump near me",
          market: "IN",
          device: "mobile",
          serpFeature: "LOCAL_PACK",
          observedPosition: 1,
          provider: "DataForSEO (Demo)",
          resultTitle: "Nayara Energy Fuel Station — Local Pack",
          resultUrl: "https://nayaraenergy.com/station-locator",
        },
        {
          clientId: "client_nayara",
          query: "nayara petrol pump dealership",
          market: "IN",
          device: "desktop",
          serpFeature: "WEBSITE",
          observedPosition: 2,
          provider: "DataForSEO (Demo)",
          resultTitle: "Apply for Nayara Energy Retail Outlet Dealership",
          resultUrl: "https://nayaraenergy.com/fuel-retail/dealership",
        },
      ],
    });
  }

  console.log("Seeded Batch C Brand Presence (GBP multi-location trends, reply draft & Brand SERP Map).");
}
