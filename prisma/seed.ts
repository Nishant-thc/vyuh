import crypto from "crypto";
import { PrismaClient } from "@prisma/client";
import { assignKeywordBucket, classifyBrandedQuery, type BucketRuleDef } from "../src/lib/semantic/metrics";
import {
  buildAlertDedupeKey,
  buildAlertSupportingEvidence,
} from "../src/lib/semantic/alert-evidence";
import { resolvePermissions, type AuthContext } from "../src/lib/auth/rbac";
import { seedBatchAAnalytics } from "./seed-batch-a";
import { seedBatchBOperations } from "./seed-batch-b";
import { seedBatchCBrandPresence } from "./seed-batch-c";

const prisma = new PrismaClient();

function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function isoDateDaysAgo(daysAgo: number): string {
  const d = new Date("2026-11-30T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

// Deterministic pseudo-random helper so demo data is stable across re-seeds
function seededNoise(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

async function main() {
  const dbUrl = process.env.DATABASE_URL ?? "";
  const isRemoteOrProd =
    process.env.NODE_ENV === "production" ||
    dbUrl.includes("supabase.com") ||
    dbUrl.includes("neon.tech");
  if (isRemoteOrProd && process.env.ALLOW_DESTRUCTIVE_DB !== "1") {
    throw new Error(
      "Refusing to run destructive seed against remote/production DB. Set ALLOW_DESTRUCTIVE_DB=1 explicitly if intended."
    );
  }

  console.log("Seeding O+ Demo Workspace (clearly labelled synthetic data)...");

  // Clear existing demo data cleanly
  await prisma.auditLog.deleteMany();
  await prisma.mcpApprovalRequest.deleteMany();
  await prisma.mcpSession.deleteMany();
  await prisma.serpObservation.deleteMany();
  await prisma.socialProfile.deleteMany();
  await prisma.reviewAnalysis.deleteMany();
  await prisma.gbpReviewSnapshot.deleteMany();
  await prisma.gbpLocation.deleteMany();
  await prisma.annotation.deleteMany();
  await prisma.alert.deleteMany();
  await prisma.urlInspection.deleteMany();
  await prisma.gscPageFact.deleteMany();
  await prisma.gscQueryFact.deleteMany();
  await prisma.gscDailyTotal.deleteMany();
  await prisma.keywordBucket.deleteMany();
  await prisma.site.deleteMany();
  await prisma.sourceConnection.deleteMany();
  await prisma.userClientAccess.deleteMany();
  await prisma.client.deleteMany();
  await prisma.user.deleteMany();
  await prisma.organisation.deleteMany();

  const org = await prisma.organisation.create({
    data: {
      id: "org_opositive_demo",
      name: "O Positive Agency",
      slug: "o-positive",
    },
  });

  // 4 Agency Users to test RBAC & per-user Remote MCP isolation
  const [owner, priya, rohan, revokedUser] = await Promise.all([
    prisma.user.create({
      data: {
        id: "user_owner_aarav",
        orgId: org.id,
        email: "aarav@opositive.io",
        name: "Aarav Mehta",
        title: "Head of SEO",
        role: "OWNER",
        status: "ACTIVE",
      },
    }),
    prisma.user.create({
      data: {
        id: "user_am_priya",
        orgId: org.id,
        email: "priya@opositive.io",
        name: "Priya Nair",
        title: "Account Manager (Nayara Energy)",
        role: "CONTRIBUTOR",
        status: "ACTIVE",
      },
    }),
    prisma.user.create({
      data: {
        id: "user_local_rohan",
        orgId: org.id,
        email: "rohan@opositive.io",
        name: "Rohan Kulkarni",
        title: "Local SEO Specialist",
        role: "CONTRIBUTOR",
        status: "ACTIVE",
      },
    }),
    prisma.user.create({
      data: {
        id: "user_revoked_ex",
        orgId: org.id,
        email: "former.member@opositive.io",
        name: "Vikram Rao (Revoked)",
        title: "Former Analyst",
        role: "CONTRIBUTOR",
        status: "REVOKED",
      },
    }),
  ]);

  // Agency-owned Google & SERP source connections
  await prisma.sourceConnection.createMany({
    data: [
      {
        orgId: org.id,
        provider: "GSC",
        accountEmail: "seo-ops@opositive.io",
        scopes: "https://www.googleapis.com/auth/webmasters.readonly",
        status: "CONNECTED",
        lastSuccessAt: new Date("2026-11-30T11:30:00Z"),
        tokenEncryptedRef: "kms://o-plus/gsc-agency-primary",
      },
      {
        orgId: org.id,
        provider: "GBP",
        accountEmail: "local-ops@opositive.io",
        scopes: "https://www.googleapis.com/auth/business.manage",
        status: "CONNECTED",
        lastSuccessAt: new Date("2026-11-30T11:15:00Z"),
        tokenEncryptedRef: "kms://o-plus/gbp-agency-primary",
      },
      {
        orgId: org.id,
        provider: "SERP",
        accountEmail: "serp-provider@opositive.io",
        scopes: "serp:read",
        status: "CONNECTED",
        lastSuccessAt: new Date("2026-11-30T06:00:00Z"),
        tokenEncryptedRef: "kms://o-plus/dataforseo-key",
      },
    ],
  });

  // 4 Clearly-Labelled Demo Clients
  const clientSpecs = [
    {
      id: "client_nayara",
      name: "Nayara Energy (Demo)",
      slug: "nayara-energy",
      industry: "Energy & Fuel Retail",
      groupName: "Enterprise Accounts",
      brandedTerms: ["nayara", "nayara energy", "essar petrol", "nayara petrol pump"],
      brandBook: {
        summary: "Downstream energy and fuel retail network across India.",
        audience: "Motorists, fleet operators, retail franchise applicants",
        markets: ["India"],
        competitors: ["IndianOil", "HPCL", "BPCL", "Jio-bp"],
      },
      branding: { primaryColor: "#0F766E", reportHeader: "Nayara Energy — Monthly SEO Intelligence" },
      portalEnabled: true,
      site: {
        id: "site_nayara",
        hostname: "nayaraenergy.com",
        gscProperty: "sc-domain:nayaraenergy.com",
        ga4Property: "properties/398421001",
        pinned: true,
        syncStatus: "HEALTHY",
        baseClicks: 4800,
        trendSlope: -0.18, // Notable 28-day decline for realistic investigation
      },
      buckets: [
        { name: "Franchise & Dealership", priority: 1, patterns: ["franchise", "dealership", "petrol pump cost", "open petrol pump"] },
        { name: "Fuel Prices & Locator", priority: 2, patterns: ["near me", "petrol price", "diesel price", "station", "pump"] },
        { name: "Refinery & Corporate", priority: 3, patterns: ["refinery", "vadinar", "careers", "sustainability"] },
      ] as BucketRuleDef[],
      queries: [
        { q: "nayara energy", baseClicks: 980, impMul: 2.1, pos: 1.2 },
        { q: "nayara petrol pump near me", baseClicks: 620, impMul: 3.4, pos: 2.1 },
        { q: "nayara petrol pump dealership", baseClicks: 410, impMul: 6.5, pos: 4.8 },
        { q: "how to open petrol pump in india", baseClicks: 210, impMul: 18.0, pos: 7.4 },
        { q: "petrol pump franchise cost", baseClicks: 185, impMul: 21.0, pos: 8.6 },
        { q: "nayara energy careers", baseClicks: 165, impMul: 4.2, pos: 2.4 },
        { q: "diesel price today gujarat", baseClicks: 130, impMul: 24.0, pos: 11.2 },
        { q: "vadinar refinery capacity", baseClicks: 95, impMul: 8.5, pos: 5.3 },
        { q: "ev charging stations highway india", baseClicks: 75, impMul: 28.0, pos: 13.5 },
        { q: "fleet fuel card india", baseClicks: 60, impMul: 19.0, pos: 9.2 },
      ],
      pages: [
        { url: "https://nayaraenergy.com/", type: "Homepage", baseClicks: 1250, decay: 0.08 },
        { url: "https://nayaraenergy.com/fuel-retail/dealership", type: "Commercial", baseClicks: 820, decay: 0.34 },
        { url: "https://nayaraenergy.com/station-locator", type: "Locator", baseClicks: 740, decay: 0.26 },
        { url: "https://nayaraenergy.com/refining/vadinar-refinery", type: "Corporate", baseClicks: 360, decay: 0.05 },
        { url: "https://nayaraenergy.com/blog/petrol-pump-franchise-guide", type: "Editorial", baseClicks: 490, decay: 0.42 },
        { url: "https://nayaraenergy.com/fleet-solutions", type: "Commercial", baseClicks: 240, decay: 0.19 },
      ],
    },
    {
      id: "client_aurelia",
      name: "Aurelia Diagnostics (Demo)",
      slug: "aurelia-diagnostics",
      industry: "Healthcare & Pathology",
      groupName: "Healthcare",
      brandedTerms: ["aurelia", "aurelia diagnostics", "aurelia labs"],
      brandBook: {
        summary: "NABL-accredited pathology and preventive health checkup chain.",
        audience: "Patients, families, corporate wellness managers",
        markets: ["India"],
        competitors: ["Dr Lal PathLabs", "Metropolis", "Tata 1mg"],
      },
      branding: { primaryColor: "#2563EB", reportHeader: "Aurelia Diagnostics — Organic Growth Report" },
      portalEnabled: true,
      site: {
        id: "site_aurelia",
        hostname: "aureliadiagnostics.in",
        gscProperty: "sc-domain:aureliadiagnostics.in",
        ga4Property: "properties/402918220",
        pinned: true,
        syncStatus: "HEALTHY",
        baseClicks: 3100,
        trendSlope: 0.14, // Healthy growth
      },
      buckets: [
        { name: "Full Body Checkup", priority: 1, patterns: ["full body", "health checkup", "preventive"] },
        { name: "Blood Tests", priority: 2, patterns: ["blood test", "thyroid", "hba1c", "vitamin d", "cbc"] },
        { name: "Lab Locator", priority: 3, patterns: ["near me", "lab", "home collection"] },
      ] as BucketRuleDef[],
      queries: [
        { q: "aurelia diagnostics", baseClicks: 590, impMul: 2.0, pos: 1.1 },
        { q: "full body checkup price", baseClicks: 380, impMul: 14.0, pos: 5.6 },
        { q: "thyroid test at home", baseClicks: 290, impMul: 16.0, pos: 6.8 },
        { q: "hba1c test normal range", baseClicks: 240, impMul: 22.0, pos: 9.4 },
        { q: "vitamin d blood test cost", baseClicks: 190, impMul: 19.0, pos: 7.9 },
        { q: "aurelia lab near me", baseClicks: 210, impMul: 3.1, pos: 1.9 },
      ],
      pages: [
        { url: "https://aureliadiagnostics.in/packages/full-body-checkup", type: "Commercial", baseClicks: 890, decay: -0.15 },
        { url: "https://aureliadiagnostics.in/tests/thyroid-profile", type: "Test Page", baseClicks: 620, decay: -0.10 },
        { url: "https://aureliadiagnostics.in/blog/hba1c-normal-range-chart", type: "Editorial", baseClicks: 410, decay: 0.22 },
      ],
    },
    {
      id: "client_veda",
      name: "Veda Retail Stores (Demo)",
      slug: "veda-retail",
      industry: "Omnichannel Home & Living",
      groupName: "Retail & Local",
      brandedTerms: ["veda", "veda home", "veda stores"],
      brandBook: {
        summary: "Modern Indian home decor and furnishing retail brand.",
        audience: "Homeowners and interior designers",
        markets: ["India"],
        competitors: ["Pepperfry", "IKEA India", "Fabindia"],
      },
      branding: { primaryColor: "#B45309", reportHeader: "Veda Retail — SEO & Local Presence" },
      portalEnabled: false,
      site: {
        id: "site_veda",
        hostname: "vedahome.in",
        gscProperty: "https://vedahome.in/",
        ga4Property: "properties/519901188",
        pinned: false,
        syncStatus: "HEALTHY",
        baseClicks: 1950,
        trendSlope: -0.04,
      },
      buckets: [
        { name: "Living Room", priority: 1, patterns: ["sofa", "cushion", "rug", "curtain"] },
        { name: "Lighting", priority: 2, patterns: ["lamp", "lighting", "chandelier"] },
      ] as BucketRuleDef[],
      queries: [
        { q: "veda home decor", baseClicks: 420, impMul: 2.3, pos: 1.3 },
        { q: "handwoven cotton rugs india", baseClicks: 190, impMul: 17.0, pos: 6.4 },
        { q: "brass table lamp online", baseClicks: 140, impMul: 20.0, pos: 8.9 },
        { q: "linen curtains living room", baseClicks: 120, impMul: 23.0, pos: 11.4 },
      ],
      pages: [
        { url: "https://vedahome.in/collections/rugs", type: "Category", baseClicks: 510, decay: 0.18 },
        { url: "https://vedahome.in/collections/lighting", type: "Category", baseClicks: 380, decay: 0.04 },
      ],
    },
    {
      id: "client_kestrel",
      name: "Kestrel Cloud SaaS (Demo)",
      slug: "kestrel-cloud",
      industry: "B2B DevOps SaaS",
      groupName: "SaaS Accounts",
      brandedTerms: ["kestrel", "kestrel cloud", "kestrel ci"],
      brandBook: {
        summary: "Cloud-native CI/CD observability platform for engineering teams.",
        audience: "CTOs, DevOps & SRE leads",
        markets: ["US", "EU", "India"],
        competitors: ["Datadog", "Honeycomb", "Buildkite"],
      },
      branding: { primaryColor: "#4F46E5", reportHeader: "Kestrel Cloud — Organic Pipeline Report" },
      portalEnabled: false,
      site: {
        id: "site_kestrel",
        hostname: "kestrelcloud.io",
        gscProperty: "sc-domain:kestrelcloud.io",
        ga4Property: "properties/519901122",
        pinned: false,
        syncStatus: "STALE",
        baseClicks: 1400,
        trendSlope: 0.08,
      },
      buckets: [
        { name: "CI/CD Observability", priority: 1, patterns: ["ci cd", "pipeline", "build", "observability"] },
        { name: "Comparisons", priority: 2, patterns: ["vs", "alternative", "pricing"] },
      ] as BucketRuleDef[],
      queries: [
        { q: "kestrel cloud", baseClicks: 310, impMul: 2.1, pos: 1.1 },
        { q: "ci cd pipeline observability", baseClicks: 170, impMul: 15.0, pos: 5.9 },
        { q: "datadog ci visibility alternative", baseClicks: 115, impMul: 18.5, pos: 7.2 },
      ],
      pages: [
        { url: "https://kestrelcloud.io/product/ci-observability", type: "Product", baseClicks: 440, decay: -0.12 },
        { url: "https://kestrelcloud.io/compare/datadog-alternative", type: "Comparison", baseClicks: 280, decay: 0.28 },
      ],
    },
  ];

  for (const spec of clientSpecs) {
    const client = await prisma.client.create({
      data: {
        id: spec.id,
        orgId: org.id,
        name: spec.name,
        slug: spec.slug,
        industry: spec.industry,
        groupName: spec.groupName,
        brandedTermsJson: JSON.stringify(spec.brandedTerms),
        brandBookJson: JSON.stringify(spec.brandBook),
        brandingJson: JSON.stringify(spec.branding),
        portalEnabled: spec.portalEnabled,
        isDemo: true,
      },
    });

    for (const b of spec.buckets) {
      await prisma.keywordBucket.create({
        data: {
          clientId: client.id,
          name: b.name,
          priority: b.priority,
          rulesJson: JSON.stringify(b.patterns),
          exclusionsJson: JSON.stringify(b.exclusions ?? []),
        },
      });
    }

    const site = await prisma.site.create({
      data: {
        id: spec.site.id,
        clientId: client.id,
        hostname: spec.site.hostname,
        gscProperty: spec.site.gscProperty,
        ga4Property: spec.site.ga4Property,
        bingProperty: `https://${spec.site.hostname}/`,
        logServerType: "CLOUDFLARE",
        pinned: spec.site.pinned,
        syncStatus: spec.site.syncStatus,
        lastSyncAt:
          spec.site.syncStatus === "STALE"
            ? new Date("2026-11-28T09:00:00Z")
            : new Date("2026-11-30T11:30:00Z"),
      },
    });

    // Generate 60 days of GSC daily totals, query facts, and page facts
    const dailyRows = [];
    const queryRows = [];
    const pageRows = [];

    for (let d = 59; d >= 0; d--) {
      const date = isoDateDaysAgo(d);
      const isProvisional = d < 3; // Latest 3 days provisional per PRD §7
      const progress = (59 - d) / 59; // 0 -> 1
      const weekdayBoost = [0.85, 1.05, 1.08, 1.06, 1.04, 0.98, 0.88][
        new Date(date + "T00:00:00Z").getUTCDay()
      ];
      const trendFactor = 1 + spec.site.trendSlope * progress;
      const noise = 0.94 + seededNoise(d + spec.site.baseClicks) * 0.12;

      // Authoritative daily total (~18% higher than visible queries to authentically model hidden/anonymised terms!)
      const dailyClicks = Math.max(
        50,
        Math.round(spec.site.baseClicks * trendFactor * weekdayBoost * noise)
      );
      const dailyImpressions = Math.round(dailyClicks * (14.5 + seededNoise(d * 3) * 2.5));
      const avgPos = 6.2 + (spec.site.trendSlope < 0 ? progress * 1.4 : -progress * 0.6);

      dailyRows.push({
        siteId: site.id,
        date,
        searchType: "WEB",
        clicks: dailyClicks,
        impressions: dailyImpressions,
        positionSum: avgPos * dailyImpressions,
        isProvisional,
      });

      // Query grain (sums to ~82% of authoritative total -> realistic ~18% hidden-term gap)
      const querySumBase = spec.queries.reduce((s, q) => s + q.baseClicks, 0);
      const targetVisibleClicks = dailyClicks * 0.82;
      for (let qi = 0; qi < spec.queries.length; qi++) {
        const qDef = spec.queries[qi];
        const share = qDef.baseClicks / querySumBase;
        const qNoise = 0.9 + seededNoise(d * 17 + qi * 31) * 0.2;
        const qClicks = Math.max(1, Math.round(targetVisibleClicks * share * qNoise));
        const qImps = Math.max(qClicks, Math.round(qClicks * qDef.impMul));
        const qPos = Math.max(
          1.0,
          qDef.pos + (spec.site.trendSlope < 0 && !classifyBrandedQuery(qDef.q, spec.brandedTerms) ? progress * 1.9 : 0)
        );

        queryRows.push({
          siteId: site.id,
          date,
          query: qDef.q,
          searchType: "WEB",
          clicks: qClicks,
          impressions: qImps,
          positionSum: qPos * qImps,
          isBranded: classifyBrandedQuery(qDef.q, spec.brandedTerms),
          bucketName: assignKeywordBucket(qDef.q, spec.buckets),
          isProvisional,
        });
      }

      // Page grain (for Content Decay & Page Intelligence)
      const isRecentHalf = d < 28;
      for (let pi = 0; pi < spec.pages.length; pi++) {
        const pDef = spec.pages[pi];
        const decayMul = isRecentHalf ? 1 - pDef.decay : 1;
        const pClicks = Math.max(
          2,
          Math.round((pDef.baseClicks / 28) * decayMul * weekdayBoost * (0.92 + seededNoise(d + pi * 11) * 0.16))
        );
        const pImps = Math.round(pClicks * (15 + pi * 2));
        const pPos = 4.5 + pi * 1.4 + (isRecentHalf && pDef.decay > 0 ? pDef.decay * 5 : 0);

        pageRows.push({
          siteId: site.id,
          date,
          pageUrl: pDef.url,
          pageType: pDef.type,
          clicks: pClicks,
          impressions: pImps,
          positionSum: pPos * pImps,
          isProvisional,
        });
      }
    }

    await prisma.gscDailyTotal.createMany({ data: dailyRows });
    await prisma.gscQueryFact.createMany({ data: queryRows });
    await prisma.gscPageFact.createMany({ data: pageRows });
  }

  // Client-level access grants (Priya ONLY has Nayara Energy; Rohan ONLY has Aurelia + Veda)
  await prisma.userClientAccess.createMany({
    data: [
      { userId: priya.id, clientId: "client_nayara", accessLevel: "EDIT" },
      { userId: rohan.id, clientId: "client_aurelia", accessLevel: "EDIT" },
      { userId: rohan.id, clientId: "client_veda", accessLevel: "EDIT" },
      { userId: revokedUser.id, clientId: "client_nayara", accessLevel: "READ" },
    ],
  });

  // URL Inspections (Technical SEO)
  await prisma.urlInspection.createMany({
    data: [
      {
        siteId: "site_nayara",
        url: "https://nayaraenergy.com/fuel-retail/dealership",
        verdict: "PASS",
        coverageState: "Submitted and indexed",
        declaredCanonical: "https://nayaraenergy.com/fuel-retail/dealership",
        googleCanonical: "https://nayaraenergy.com/fuel-retail/dealership",
      },
      {
        siteId: "site_nayara",
        url: "https://nayaraenergy.com/blog/petrol-pump-franchise-guide",
        verdict: "NEUTRAL",
        coverageState: "Duplicate, Google chose different canonical than user",
        declaredCanonical: "https://nayaraenergy.com/blog/petrol-pump-franchise-guide",
        googleCanonical: "https://nayaraenergy.com/fuel-retail/dealership",
      },
      {
        siteId: "site_nayara",
        url: "https://nayaraenergy.com/station-locator?state=gujarat",
        verdict: "FAIL",
        coverageState: "Crawled - currently not indexed",
        declaredCanonical: "https://nayaraenergy.com/station-locator",
        googleCanonical: "https://nayaraenergy.com/station-locator",
      },
      {
        siteId: "site_aurelia",
        url: "https://aureliadiagnostics.in/packages/full-body-checkup",
        verdict: "PASS",
        coverageState: "Submitted and indexed",
        declaredCanonical: "https://aureliadiagnostics.in/packages/full-body-checkup",
        googleCanonical: "https://aureliadiagnostics.in/packages/full-body-checkup",
      },
    ],
  });

  // Alerts (finalised-data-only, deterministic dedupeKey; enriched with reconciled v2 supporting evidence after Batch A)
  await prisma.alert.createMany({
    data: [
      {
        id: "alert_nayara_clicks",
        siteId: "site_nayara",
        dedupeKey: buildAlertDedupeKey({
          type: "CLICKS_DROP",
          metricKey: "clicks",
          entity: "site",
          windowTag: "28d",
        }),
        type: "CLICKS_DROP",
        category: "NEEDS_ATTENTION",
        severity: "CRITICAL",
        status: "OPEN",
        title: "Non-branded clicks declined over finalised 28-day window",
        summary:
          "Decline concentrated in Franchise & Dealership pages following canonical mismatch on franchise guide and November core ranking shift.",
        metricKey: "clicks",
        baselineValue: 118400,
        currentValue: 96614,
        occurrenceCount: 1,
        assignedToUserId: priya.id,
      },
      {
        id: "alert_nayara_canonical",
        siteId: "site_nayara",
        dedupeKey: buildAlertDedupeKey({
          type: "INDEXING_DROP",
          metricKey: "indexed_urls",
          entity: "/blog/petrol-pump-franchise-guide",
          windowTag: "current",
        }),
        type: "INDEXING_DROP",
        category: "NEEDS_ATTENTION",
        severity: "HIGH",
        status: "OPEN",
        title: "Google-selected canonical mismatch on high-traffic franchise guide",
        summary:
          "URL Inspection detected Google selected /fuel-retail/dealership over declared canonical /blog/petrol-pump-franchise-guide.",
        metricKey: "indexed_urls",
        baselineValue: 1,
        currentValue: 0,
        occurrenceCount: 1,
        assignedToUserId: priya.id,
      },
      {
        id: "alert_kestrel_sync",
        siteId: "site_kestrel",
        dedupeKey: buildAlertDedupeKey({
          type: "SYNC_FAILURE",
          metricKey: "sync_age_hours",
          entity: "site",
          windowTag: "current",
        }),
        type: "SYNC_FAILURE",
        category: "WATCH",
        severity: "MEDIUM",
        status: "OPEN",
        title: "GSC sync stale (>48h since last successful refresh)",
        summary: "Scheduled 4-hour sync paused due to quota backoff; manual retry recommended.",
        metricKey: "sync_age_hours",
        baselineValue: 4,
        currentValue: 50,
        occurrenceCount: 1,
      },
      {
        id: "alert_aurelia_growth",
        siteId: "site_aurelia",
        dedupeKey: buildAlertDedupeKey({
          type: "GROWTH",
          metricKey: "clicks",
          entity: "site",
          windowTag: "28d",
        }),
        type: "GROWTH",
        category: "GOOD_NEWS",
        severity: "LOW",
        status: "OPEN",
        title: "Preventive checkup cluster grew over finalised 28-day window",
        summary: "Full body checkup & thyroid test pages improved average weighted position and organic clicks.",
        metricKey: "clicks",
        baselineValue: 74200,
        currentValue: 84736,
        occurrenceCount: 1,
      },
    ],
  });

  // Annotations
  await prisma.annotation.createMany({
    data: [
      {
        siteId: "site_nayara",
        date: isoDateDaysAgo(19),
        title: "Google November Core Update Rollout",
        description: "Broad ranking volatility observed across commercial franchise and local fuel queries.",
        category: "GOOGLE_UPDATE",
        authorUserId: owner.id,
      },
      {
        siteId: "site_nayara",
        date: isoDateDaysAgo(14),
        title: "Station Locator Faceted Filter Release",
        description: "Engineering deployed query-param state filters without self-referencing canonicals.",
        category: "SITE_CHANGE",
        authorUserId: priya.id,
      },
      {
        siteId: "site_aurelia",
        date: isoDateDaysAgo(22),
        title: "Launched Structured Medical FAQ Schema",
        description: "Added verified FAQ & MedicalTest schema across top 40 blood test pages.",
        category: "SEO_TEST",
        authorUserId: rohan.id,
      },
    ],
  });

  // GBP Locations, Reviews & Versioned O+ Sentiment Analyses (PRD §5)
  const gbpNayara = await prisma.gbpLocation.create({
    data: {
      clientId: "client_nayara",
      locationName: "Nayara Energy Fuel Station — SG Highway, Ahmedabad",
      storeCode: "GJ-AMD-042",
      region: "Gujarat West",
      verified: true,
      permissionStatus: "VERIFIED_MANAGER",
      coverageStartDate: "2026-06-01",
      currentRating: 4.3,
      totalReviews: 418,
      unansweredCount: 7,
      profileViews28d: 18420,
      websiteClicks28d: 1290,
      calls28d: 312,
      directions28d: 4860,
      lastSyncAt: new Date("2026-11-30T11:15:00Z"),
    },
  });

  const gbpAurelia = await prisma.gbpLocation.create({
    data: {
      clientId: "client_aurelia",
      locationName: "Aurelia Diagnostics — Indiranagar Flagship Lab",
      storeCode: "KA-BLR-009",
      region: "Bengaluru",
      verified: true,
      permissionStatus: "VERIFIED_MANAGER",
      coverageStartDate: "2026-05-15",
      currentRating: 4.6,
      totalReviews: 692,
      unansweredCount: 2,
      profileViews28d: 26300,
      websiteClicks28d: 3410,
      calls28d: 1180,
      directions28d: 3920,
      lastSyncAt: new Date("2026-11-30T11:15:00Z"),
    },
  });

  const rev1 = await prisma.gbpReviewSnapshot.create({
    data: {
      locationId: gbpNayara.id,
      externalReviewId: "gbp_rev_1001",
      reviewerLabel: "Local Guide",
      rating: 2,
      comment: "Clean forecourt and accurate fuel meter, but card payment machine was down for 15 minutes during evening rush.",
      reviewCreateTime: new Date("2026-11-26T14:20:00Z"),
      reviewUpdateTime: new Date("2026-11-26T14:20:00Z"),
      contentHash: sha256("gbp_rev_1001_v1"),
    },
  });
  await prisma.reviewAnalysis.create({
    data: {
      reviewSnapshotId: rev1.id,
      modelVersion: "o-plus-sentiment-v1.2",
      sentiment: "MIXED",
      confidence: 0.91,
      topicsJson: JSON.stringify(["Cleanliness", "Payment/POS", "Wait Time"]),
      evidenceSnippet: "card payment machine was down for 15 minutes",
      isRetrospective: false,
      ratingSentimentDisagreement: false,
    },
  });

  const rev2 = await prisma.gbpReviewSnapshot.create({
    data: {
      locationId: gbpNayara.id,
      externalReviewId: "gbp_rev_1002",
      reviewerLabel: "Verified Reviewer",
      rating: 5,
      comment: "Good staff overall, though the air-filling bay is frequently closed after 8pm.",
      reviewCreateTime: new Date("2026-11-22T18:10:00Z"),
      reviewUpdateTime: new Date("2026-11-22T18:10:00Z"),
      replyText: "Thank you for visiting! We are extending our air-filling bay operating hours.",
      replyUpdateTime: new Date("2026-11-23T09:00:00Z"),
      contentHash: sha256("gbp_rev_1002_v1"),
    },
  });
  await prisma.reviewAnalysis.create({
    data: {
      reviewSnapshotId: rev2.id,
      modelVersion: "o-plus-sentiment-v1.2",
      sentiment: "MIXED",
      confidence: 0.86,
      topicsJson: JSON.stringify(["Staff/Service", "Facilities"]),
      evidenceSnippet: "air-filling bay is frequently closed after 8pm",
      isRetrospective: false,
      ratingSentimentDisagreement: true, // 5-star with operational complaint
    },
  });

  const rev3 = await prisma.gbpReviewSnapshot.create({
    data: {
      locationId: gbpAurelia.id,
      externalReviewId: "gbp_rev_2001",
      reviewerLabel: "Verified Reviewer",
      rating: 5,
      comment: "Home sample collection phlebotomist arrived on time and digital reports were delivered within 6 hours.",
      reviewCreateTime: new Date("2026-11-27T08:45:00Z"),
      reviewUpdateTime: new Date("2026-11-27T08:45:00Z"),
      replyText: "Thank you for trusting Aurelia Diagnostics with your preventive checkup!",
      replyUpdateTime: new Date("2026-11-27T11:30:00Z"),
      contentHash: sha256("gbp_rev_2001_v1"),
    },
  });
  await prisma.reviewAnalysis.create({
    data: {
      reviewSnapshotId: rev3.id,
      modelVersion: "o-plus-sentiment-v1.2",
      sentiment: "POSITIVE",
      confidence: 0.96,
      topicsJson: JSON.stringify(["Home Collection", "Turnaround Time", "Staff/Service"]),
      evidenceSnippet: "arrived on time and digital reports were delivered within 6 hours",
      isRetrospective: false,
      ratingSentimentDisagreement: false,
    },
  });

  // Social SERP Intelligence (SERP-only, NO social OAuth — PRD §6)
  const spLinkedin = await prisma.socialProfile.create({
    data: {
      clientId: "client_nayara",
      platform: "LinkedIn",
      handle: "nayara-energy",
      url: "https://www.linkedin.com/company/nayara-energy/",
      verificationState: "CONFIRMED_OFFICIAL",
      discoverySource: "Website sameAs + Brand SERP",
      confidence: 0.98,
    },
  });
  const spYoutube = await prisma.socialProfile.create({
    data: {
      clientId: "client_nayara",
      platform: "YouTube",
      handle: "@NayaraEnergyOfficial",
      url: "https://www.youtube.com/@NayaraEnergyOfficial",
      verificationState: "CONFIRMED_OFFICIAL",
      discoverySource: "Knowledge Panel social link",
      confidence: 0.95,
    },
  });
  await prisma.socialProfile.create({
    data: {
      clientId: "client_nayara",
      platform: "Instagram",
      handle: "@nayara_petrol_updates",
      url: "https://www.instagram.com/nayara_petrol_updates/",
      verificationState: "NEEDS_REVIEW",
      discoverySource: "Observed brand SERP result",
      confidence: 0.42,
    },
  });

  await prisma.serpObservation.createMany({
    data: [
      {
        clientId: "client_nayara",
        profileId: spLinkedin.id,
        query: "nayara energy",
        market: "IN",
        device: "desktop",
        serpFeature: "ORGANIC",
        observedPosition: 3,
        provider: "DataForSEO (Demo)",
        resultTitle: "Nayara Energy | LinkedIn",
        resultUrl: spLinkedin.url,
      },
      {
        clientId: "client_nayara",
        profileId: spYoutube.id,
        query: "nayara energy",
        market: "IN",
        device: "desktop",
        serpFeature: "KNOWLEDGE_PANEL",
        observedPosition: 1,
        provider: "DataForSEO (Demo)",
        resultTitle: "Nayara Energy Official - YouTube",
        resultUrl: spYoutube.url,
      },
      {
        clientId: "client_nayara",
        profileId: spLinkedin.id,
        query: "nayara energy careers",
        market: "IN",
        device: "desktop",
        serpFeature: "ORGANIC",
        observedPosition: 2,
        provider: "DataForSEO (Demo)",
        resultTitle: "Nayara Energy Jobs & Careers | LinkedIn",
        resultUrl: spLinkedin.url,
      },
    ],
  });

  // Per-User Remote MCP OAuth Sessions (NO shared agency credential!)
  const oneYear = new Date("2027-11-30T00:00:00Z");
  await prisma.mcpSession.createMany({
    data: [
      {
        orgId: org.id,
        userId: owner.id,
        clientApp: "Claude Desktop / Team",
        label: "Aarav Personal OAuth Token (Demo)",
        tokenHash: sha256("oplus_mcp_demo_owner_aarav"),
        tokenPrefix: "oplus_mcp_demo_owner...",
        scopes: "mcp:read mcp:propose",
        expiresAt: oneYear,
        lastUsedAt: new Date("2026-11-30T10:45:00Z"),
      },
      {
        orgId: org.id,
        userId: priya.id,
        clientApp: "Claude Team",
        label: "Priya Personal OAuth Token (Nayara-only Demo)",
        tokenHash: sha256("oplus_mcp_demo_priya_nayara"),
        tokenPrefix: "oplus_mcp_demo_priya...",
        scopes: "mcp:read mcp:propose",
        expiresAt: oneYear,
        lastUsedAt: new Date("2026-11-30T11:20:00Z"),
      },
      {
        orgId: org.id,
        userId: rohan.id,
        clientApp: "Claude Team",
        label: "Rohan Personal OAuth Token (Aurelia & Veda Demo)",
        tokenHash: sha256("oplus_mcp_demo_rohan_local"),
        tokenPrefix: "oplus_mcp_demo_rohan...",
        scopes: "mcp:read mcp:propose",
        expiresAt: oneYear,
        lastUsedAt: new Date("2026-11-30T11:25:00Z"),
      },
      {
        orgId: org.id,
        userId: revokedUser.id,
        clientApp: "Claude Team",
        label: "Vikram Former Token (Revoked)",
        tokenHash: sha256("oplus_mcp_demo_revoked"),
        tokenPrefix: "oplus_mcp_demo_revok...",
        scopes: "mcp:read",
        expiresAt: oneYear,
        revokedAt: new Date("2026-11-20T08:00:00Z"),
      },
    ],
  });

  // Sample Pending MCP Approval Request (Approval-gated write from Claude)
  await prisma.mcpApprovalRequest.create({
    data: {
      userId: priya.id,
      clientId: "client_nayara",
      siteId: "site_nayara",
      actionType: "CREATE_NOTE",
      title: "Annotate canonical fix ticket for /blog/petrol-pump-franchise-guide",
      summary:
        "Proposed by Claude via O+ MCP after 28-day Nayara Energy investigation: log canonical mismatch diagnosis and engineering ticket reference.",
      payloadJson: JSON.stringify({
        siteId: "site_nayara",
        date: "2026-11-30",
        category: "SITE_CHANGE",
        title: "Canonical mismatch diagnosed on franchise guide",
        description:
          "Google selected /fuel-retail/dealership over /blog/petrol-pump-franchise-guide. Differentiate intent and align canonical tags.",
      }),
      status: "PENDING",
    },
  });

  // Initial Audit Log entries
  await prisma.auditLog.createMany({
    data: [
      {
        orgId: org.id,
        userId: priya.id,
        clientId: "client_nayara",
        channel: "MCP",
        toolName: "get_search_performance",
        action: "READ_GSC_PERFORMANCE",
        dateRange: "2026-11-02 to 2026-11-29",
        target: "site_nayara",
        metadataJson: JSON.stringify({ clientApp: "Claude Team", includeProvisional: false }),
      },
      {
        orgId: org.id,
        userId: priya.id,
        clientId: "client_nayara",
        channel: "MCP",
        toolName: "propose_action",
        action: "PROPOSE_CREATE_NOTE",
        target: "site_nayara",
        approvalState: "PENDING",
        metadataJson: JSON.stringify({ clientApp: "Claude Team" }),
      },
      {
        orgId: org.id,
        userId: owner.id,
        clientId: null,
        channel: "SYNC",
        action: "GSC_INCREMENTAL_SYNC_COMPLETED",
        target: "all_active_sites",
        metadataJson: JSON.stringify({ reconciledWithinTolerance: true, variancePct: 0.12 }),
      },
    ],
  });

  await seedBatchAAnalytics(prisma);
  await seedBatchBOperations(prisma);
  await seedBatchCBrandPresence(prisma);

  // Enrich all seeded demo alerts with 100% reconciled structured supporting evidence via shared semantic layer
  const seedOwnerCtx: AuthContext = {
    id: owner.id,
    orgId: org.id,
    email: owner.email,
    name: owner.name,
    title: owner.title,
    role: "OWNER",
    status: "ACTIVE",
    permissions: resolvePermissions("OWNER"),
    authorizedClientIds: clientSpecs.map((c) => c.id),
  };

  const seededAlerts = await prisma.alert.findMany();
  for (const al of seededAlerts) {
    const evidence = await buildAlertSupportingEvidence(seedOwnerCtx, {
      siteId: al.siteId,
      alertType: al.type,
      metricKey: al.metricKey,
      baselineValue: al.baselineValue,
      currentValue: al.currentValue,
      ruleName: al.title,
      days: 28,
      extraExplanation: al.summary,
    });
    await prisma.alert.update({
      where: { id: al.id },
      data: {
        baselineValue: evidence.quantified_comparison.baseline_value,
        currentValue: evidence.quantified_comparison.current_value,
        evidenceJson: JSON.stringify(evidence),
      },
    });
  }

  console.log("Seed complete! 4 demo clients, 4 users, 60 days of GSC facts, GA4, Bing, Crawlers, GBP, Social SERP, deduplicated alerts with supporting evidence & MCP sessions ready.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
