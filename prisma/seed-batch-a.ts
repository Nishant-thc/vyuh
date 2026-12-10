import type { PrismaClient } from "@prisma/client";

function isoDateDaysAgo(daysAgo: number): string {
  const d = new Date("2026-11-30T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function noise(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

export async function seedBatchAAnalytics(prisma: PrismaClient) {
  await prisma.crawlerUrlStat.deleteMany();
  await prisma.crawlerLogSummary.deleteMany();
  await prisma.bingIssueFact.deleteMany();
  await prisma.bingDailyFact.deleteMany();
  await prisma.ga4LandingPageFact.deleteMany();
  await prisma.ga4ChannelFact.deleteMany();
  await prisma.ga4DailyFact.deleteMany();
  await prisma.gscDimensionFact.deleteMany();

  const sites = await prisma.site.findMany({ include: { client: true } });

  for (let si = 0; si < sites.length; si++) {
    const site = sites[si];
    const scale = si === 0 ? 1.0 : si === 1 ? 0.68 : si === 2 ? 0.45 : 0.35;

    const dimRows = [];
    const ga4DailyRows = [];
    const ga4ChannelRows = [];
    const ga4PageRows = [];
    const bingDailyRows = [];
    const crawlerLogRows = [];

    const countries =
      site.id === "site_kestrel"
        ? [
            { code: "US", share: 0.52 },
            { code: "GB", share: 0.16 },
            { code: "IN", share: 0.14 },
            { code: "DE", share: 0.10 },
            { code: "CA", share: 0.08 },
          ]
        : [
            { code: "IN", share: 0.78 },
            { code: "US", share: 0.08 },
            { code: "AE", share: 0.06 },
            { code: "GB", share: 0.04 },
            { code: "SG", share: 0.04 },
          ];

    const devices = [
      { name: "MOBILE", share: site.id === "site_kestrel" ? 0.36 : 0.69 },
      { name: "DESKTOP", share: site.id === "site_kestrel" ? 0.61 : 0.28 },
      { name: "TABLET", share: 0.03 },
    ];

    const searchTypes = [
      { name: "WEB", share: 0.89 },
      { name: "IMAGE", share: 0.06 },
      { name: "DISCOVER", share: 0.035 },
      { name: "VIDEO", share: 0.015 },
    ];

    const bots = [
      { family: "Googlebot", cat: "SEARCH", base: 520, verified: true },
      { family: "GPTBot", cat: "AI_TRAINING", base: 210, verified: true },
      { family: "ChatGPT-User", cat: "AI_ASSISTANT", base: 145, verified: true },
      { family: "Bingbot", cat: "SEARCH", base: 190, verified: true },
      { family: "ClaudeBot", cat: "AI_ASSISTANT", base: 115, verified: true },
      { family: "PerplexityBot", cat: "AI_ASSISTANT", base: 68, verified: true },
      { family: "Applebot", cat: "SEARCH", base: 54, verified: true },
      { family: "AhrefsBot", cat: "SEO_TOOL", base: 42, verified: false },
    ];

    for (let d = 59; d >= 0; d--) {
      const date = isoDateDaysAgo(d);
      const isProvisional = d < 3;
      const n = 0.92 + noise(d * 13 + si * 7) * 0.16;
      const baseClicks = Math.round(4500 * scale * n);

      // GSC Dimensions (DEVICE, COUNTRY, SEARCH_TYPE)
      for (const dev of devices) {
        const clicks = Math.max(5, Math.round(baseClicks * dev.share));
        const impressions = Math.round(clicks * 15);
        dimRows.push({
          siteId: site.id,
          date,
          dimensionType: "DEVICE",
          dimensionValue: dev.name,
          clicks,
          impressions,
          positionSum: impressions * (dev.name === "MOBILE" ? 6.4 : 5.8),
          isProvisional,
        });
      }

      for (const c of countries) {
        const clicks = Math.max(2, Math.round(baseClicks * c.share));
        const impressions = Math.round(clicks * 14.8);
        dimRows.push({
          siteId: site.id,
          date,
          dimensionType: "COUNTRY",
          dimensionValue: c.code,
          clicks,
          impressions,
          positionSum: impressions * 6.1,
          isProvisional,
        });
      }

      for (const st of searchTypes) {
        const clicks = Math.max(1, Math.round(baseClicks * st.share));
        const impressions = Math.round(clicks * (st.name === "IMAGE" ? 28 : 14));
        dimRows.push({
          siteId: site.id,
          date,
          dimensionType: "SEARCH_TYPE",
          dimensionValue: st.name,
          clicks,
          impressions,
          positionSum: impressions * 6.5,
          isProvisional,
        });
      }

      // GA4 Daily
      const sessions = Math.round(7800 * scale * n);
      const users = Math.round(sessions * 0.72);
      const views = Math.round(sessions * 2.35);
      const keyEvents = Math.round(sessions * 0.085);
      const revenue = Math.round(keyEvents * (site.id === "site_kestrel" ? 18 : 9));
      ga4DailyRows.push({
        siteId: site.id,
        date,
        sessions,
        users,
        views,
        engagementRate: Number((0.56 + noise(d + si) * 0.08).toFixed(3)),
        avgSessionSec: Math.round(58 + noise(d * 3 + si) * 24),
        keyEvents,
        revenue,
      });

      // GA4 Channels + AI Referrals (latest 28 days for compact DB size)
      if (d < 56) {
        const channels = [
          { ch: "Organic Search", sm: "google / organic", ai: false, share: 0.46 },
          { ch: "Direct", sm: "(direct) / (none)", ai: false, share: 0.24 },
          { ch: "Paid Search", sm: "google / cpc", ai: false, share: 0.12 },
          { ch: "Organic Social", sm: "linkedin.com / referral", ai: false, share: 0.07 },
          { ch: "AI Referral", sm: "chatgpt.com / referral", ai: true, share: 0.045 },
          { ch: "AI Referral", sm: "perplexity.ai / referral", ai: true, share: 0.025 },
          { ch: "AI Referral", sm: "claude.ai / referral", ai: true, share: 0.015 },
          { ch: "Email", sm: "newsletter / email", ai: false, share: 0.025 },
        ];
        for (const c of channels) {
          const chSessions = Math.max(1, Math.round(sessions * c.share));
          ga4ChannelRows.push({
            siteId: site.id,
            date,
            channel: c.ch,
            sourceMedium: c.sm,
            isAiReferral: c.ai,
            sessions: chSessions,
            keyEvents: Math.round(chSessions * (c.ai ? 0.11 : 0.08)),
            revenue: Math.round(chSessions * 0.7),
          });
        }
      }

      // Bing Daily
      const bingClicks = Math.max(15, Math.round(baseClicks * 0.095));
      const bingImps = Math.round(bingClicks * 32);
      bingDailyRows.push({
        siteId: site.id,
        date,
        clicks: bingClicks,
        impressions: bingImps,
        positionSum: bingImps * 11.4,
        inIndex: Math.round(180 * scale + (59 - d) * 0.3),
        pagesCrawled: Math.round(85 * scale * n),
        crawlErrors: Math.max(1, Math.round(4 * scale + (d % 5 === 0 ? 2 : 0))),
        inboundLinks: Math.round(1450 * scale + (59 - d) * 2),
      });

      // Crawler Logs (latest 28 days)
      if (d < 28) {
        for (const bot of bots) {
          const reqs = Math.max(5, Math.round(bot.base * scale * n));
          const s3xx = Math.round(reqs * 0.035);
          const s4xx = Math.round(reqs * 0.022);
          const s5xx = d % 9 === 0 ? 2 : 0;
          const s2xx = Math.max(0, reqs - s3xx - s4xx - s5xx);
          crawlerLogRows.push({
            siteId: site.id,
            date,
            botFamily: bot.family,
            botCategory: bot.cat,
            verified: bot.verified,
            requests: reqs,
            urlsCrawled: Math.max(4, Math.round(reqs * 0.45)),
            status2xx: s2xx,
            status3xx: s3xx,
            status4xx: s4xx,
            status5xx: s5xx,
          });
        }
      }
    }

    // GA4 Landing pages (including 404 landing pages!)
    const landingPages = [
      { path: "/", title: `${site.client.name} — Home`, is404: false, sess: Math.round(42000 * scale) },
      { path: "/fuel-retail/dealership", title: "Dealership & Franchise", is404: false, sess: Math.round(28500 * scale) },
      { path: "/station-locator", title: "Station Locator", is404: false, sess: Math.round(21400 * scale) },
      { path: "/blog/petrol-pump-franchise-guide", title: "Petrol Pump Franchise Guide", is404: false, sess: Math.round(14800 * scale) },
      { path: "/legacy/2024-brochure", title: "404 — Page Not Found", is404: true, sess: Math.round(410 * scale) },
      { path: "/promo/expired-fleet-offer", title: "Page Not Found (404)", is404: true, sess: Math.round(195 * scale) },
    ];
    for (const lp of landingPages) {
      ga4PageRows.push({
        siteId: site.id,
        date: isoDateDaysAgo(1),
        pagePath: lp.path,
        pageTitle: lp.title,
        is404: lp.is404,
        sessions: lp.sess,
        keyEvents: lp.is404 ? 0 : Math.round(lp.sess * 0.09),
      });
    }

    await prisma.gscDimensionFact.createMany({ data: dimRows });
    await prisma.ga4DailyFact.createMany({ data: ga4DailyRows });
    await prisma.ga4ChannelFact.createMany({ data: ga4ChannelRows });
    await prisma.ga4LandingPageFact.createMany({ data: ga4PageRows });
    await prisma.bingDailyFact.createMany({ data: bingDailyRows });
    await prisma.crawlerLogSummary.createMany({ data: crawlerLogRows });

    await prisma.bingIssueFact.createMany({
      data: [
        {
          siteId: site.id,
          url: "/legacy/2024-brochure",
          issueType: "Client Error (404)",
          statusCode: 404,
          inboundLinks: Math.round(34 * scale),
        },
        {
          siteId: site.id,
          url: "/old-locator",
          issueType: "Moved (301)",
          statusCode: 301,
          inboundLinks: Math.round(52 * scale),
        },
        {
          siteId: site.id,
          url: "/internal-search",
          issueType: "Blocked by robots.txt",
          statusCode: 403,
          inboundLinks: 0,
        },
      ],
    });

    await prisma.crawlerUrlStat.createMany({
      data: [
        {
          siteId: site.id,
          url: "/",
          requests: Math.round(3840 * scale),
          changePct: 12.4,
          statusCode: 200,
          googleIndexStatus: "Submitted and indexed",
          aiViews: Math.round(84 * scale),
          botBreakdownJson: JSON.stringify({ Googlebot: 54, GPTBot: 22, Bingbot: 14, ClaudeBot: 10 }),
        },
        {
          siteId: site.id,
          url: "/fuel-retail/dealership",
          requests: Math.round(2910 * scale),
          changePct: -8.6,
          statusCode: 200,
          googleIndexStatus: "Submitted and indexed",
          aiViews: Math.round(62 * scale),
          botBreakdownJson: JSON.stringify({ Googlebot: 49, GPTBot: 26, ClaudeBot: 15, PerplexityBot: 10 }),
        },
        {
          siteId: site.id,
          url: "/blog/petrol-pump-franchise-guide",
          requests: Math.round(2150 * scale),
          changePct: -21.3,
          statusCode: 200,
          googleIndexStatus: "Duplicate, Google chose different canonical",
          aiViews: Math.round(41 * scale),
          botBreakdownJson: JSON.stringify({ Googlebot: 42, GPTBot: 31, ClaudeBot: 17, Bingbot: 10 }),
        },
        {
          siteId: site.id,
          url: "/robots.txt",
          requests: Math.round(1890 * scale),
          changePct: 4.1,
          statusCode: 200,
          googleIndexStatus: "Crawler instructions",
          aiViews: 0,
          botBreakdownJson: JSON.stringify({ Googlebot: 38, GPTBot: 28, Bingbot: 20, ClaudeBot: 14 }),
        },
        {
          siteId: site.id,
          url: "/legacy/2024-brochure",
          requests: Math.round(410 * scale),
          changePct: 35.0,
          statusCode: 404,
          googleIndexStatus: "Not found (404)",
          aiViews: 3,
          botBreakdownJson: JSON.stringify({ Googlebot: 65, Bingbot: 25, AhrefsBot: 10 }),
        },
      ],
    });
  }

  console.log("Seeded Batch A analytics (GSC dimensions, GA4 + AI referrals, Bing, Crawler logs).");
}
