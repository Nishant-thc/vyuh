import type { PrismaClient } from "@prisma/client";

export async function seedBatchBOperations(prisma: PrismaClient) {
  await prisma.shareLink.deleteMany();
  await prisma.clientReport.deleteMany();
  await prisma.alertRule.deleteMany();

  // Seed Custom Alert Rules
  await prisma.alertRule.createMany({
    data: [
      {
        siteId: "site_nayara",
        name: "Non-branded click drop > 15% (28d finalised)",
        metricKey: "clicks",
        direction: "DROP",
        thresholdPct: 15,
        windowDays: 28,
        deliveryChannel: "EMAIL_AND_SLACK",
        enabled: true,
        createdByUserId: "user_am_priya",
      },
      {
        siteId: "site_nayara",
        name: "Indexed URL coverage drop > 5%",
        metricKey: "indexed_urls",
        direction: "DROP",
        thresholdPct: 5,
        windowDays: 7,
        deliveryChannel: "SLACK",
        enabled: true,
        createdByUserId: "user_owner_aarav",
      },
      {
        siteId: "site_aurelia",
        name: "Preventive checkup impressions spike > 20%",
        metricKey: "impressions",
        direction: "SPIKE",
        thresholdPct: 20,
        windowDays: 28,
        deliveryChannel: "IN_APP",
        enabled: true,
        createdByUserId: "user_local_rohan",
      },
    ],
  });

  // Seed Client-Branded Monthly Reports & Revocable Share Links
  const nayaraReport = await prisma.clientReport.create({
    data: {
      id: "report_nayara_nov26",
      clientId: "client_nayara",
      siteId: "site_nayara",
      title: "Nayara Energy — November 2026 Executive SEO Review",
      dateRangeDays: 28,
      modulesJson: JSON.stringify([
        "gsc_kpis",
        "branded_split",
        "striking_distance",
        "content_decay",
        "indexing",
        "alerts",
      ]),
      narrative:
        "Organic clicks softened 18% on finalised 28-day data, driven primarily by a Google-selected canonical conflict on /blog/petrol-pump-franchise-guide and post-update ranking volatility. Priority actions for December: resolve canonical alignment, refresh dealership pages, and target top 5 striking-distance franchise keywords.",
      createdByUserId: "user_am_priya",
    },
  });

  await prisma.shareLink.create({
    data: {
      reportId: nayaraReport.id,
      clientId: "client_nayara",
      token: "nayara-nov-2026-exec-portal",
      label: "Nayara Marketing Leadership (Read-Only Portal)",
      expiresAt: new Date("2027-01-31T23:59:59Z"),
      accessCount: 4,
      lastAccessedAt: new Date("2026-11-30T09:15:00Z"),
      createdByUserId: "user_am_priya",
    },
  });

  const aureliaReport = await prisma.clientReport.create({
    data: {
      id: "report_aurelia_nov26",
      clientId: "client_aurelia",
      siteId: "site_aurelia",
      title: "Aurelia Diagnostics — November 2026 Organic Growth Report",
      dateRangeDays: 28,
      modulesJson: JSON.stringify([
        "gsc_kpis",
        "branded_split",
        "striking_distance",
        "alerts",
      ]),
      narrative:
        "Preventive health checkup pages grew +14.2% MoM following structured MedicalTest FAQ schema deployment. Home sample collection queries now average position 5.8.",
      createdByUserId: "user_local_rohan",
    },
  });

  await prisma.shareLink.create({
    data: {
      reportId: aureliaReport.id,
      clientId: "client_aurelia",
      token: "aurelia-nov-2026-growth-portal",
      label: "Aurelia Executive Team Share Link",
      expiresAt: new Date("2027-01-31T23:59:59Z"),
      accessCount: 2,
      lastAccessedAt: new Date("2026-11-29T16:40:00Z"),
      createdByUserId: "user_local_rohan",
    },
  });

  console.log("Seeded Batch B operations (Custom Alert Rules, Client Reports & Share Links).");
}
