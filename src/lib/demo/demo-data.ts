export interface DemoClientDataset {
  siteId: string;
  clientName: string;
  hostname: string;
  gscProperty: string;
  ga4Property: string;
  bingProperty: string;
  industry: string;
  country: string;
  currency: "₹" | "$";
  keyEventLabel: string;
  periodLine: string;
  visibilityScores: { seo: number; aeo: number; geo: number };
  kpis: {
    googleClicks: number;
    googleClicksDelta: number;
    googleImpressions: number;
    googleCtr: number;
    googlePosition: number;
    bingClicks: number;
    bingClicksDelta: number;
    bingImpressions: number;
    bingPosition: number;
    bingIndexed: number;
    organicSessions: number;
    totalSessions: number;
    sessionsDelta: number;
    engagementRate: number;
    keyEvents: number;
    keyEventsDelta: number;
    revenue: number;
    revenueDelta: number;
    aiVisits: number;
    aiVisitsDelta: number;
    aiBotReads: number;
    aiBotReadsDelta: number;
    edgeRequests: number;
    botRequests: number;
    botErrorRate: number;
    healthScore: number;
  };
  takeaways: Array<{ type: "good" | "problem" | "decline"; text: string }>;
  whyItMoved: {
    netDelta: number;
    demand: number;
    ctr: number;
    ranking: number;
  };
  dailySeries: Array<{
    date: string;
    clicks: number;
    sessions: number;
    bingClicks: number;
    impressions: number;
    isProvisional: boolean;
    eventLabel?: string;
  }>;
  channels: Array<{ name: string; sessions: number; keyEvents: number; color: string }>;
  silos: Array<{ label: string; clicks: number; prevClicks: number; pages: number; aiReads: number; revenue: number }>;
  queries: Array<{
    query: string;
    clicks: number;
    previousClicks: number;
    impressions: number;
    ctr: number;
    position: number;
    bingPosition: number | null;
    isBranded: boolean;
    intent: "Learn" | "Compare" | "Buy" | "Brand";
    archetype: string;
    silo: string;
  }>;
  pages: Array<{
    url: string;
    silo: string;
    clicks: number;
    previousClicks: number;
    impressions: number;
    sessions: number;
    keyEvents: number;
    aiReads: number;
    aiVisits: number;
    bingIndexed: boolean;
    status: number;
  }>;
  aiAssistants: Array<{ name: string; bots: string; readType: string; reads: number; visits: number; keyEvents: number }>;
  prompts: Array<{ prompt: string; sourceQuery: string; impressions: number; stage: string; topic: string; targetPage: string | null }>;
  insights: Array<{
    id: string;
    lane: "Grow" | "Protect" | "AI-first" | "Done";
    tag: "SEO" | "AEO" | "GEO" | "CRO" | "TECH";
    vyuhOnly: boolean;
    title: string;
    metricValue: number;
    metricLabel: string;
    effort: "Easy" | "Medium" | "Hard";
    sureness: "Sure" | "Likely";
    whyItMatters: string;
    steps: string[];
  }>;
  trackedGroups: Array<{
    id: string;
    name: string;
    type: "Queries" | "Pages";
    count: number;
    weeklyCols: Array<{ label: string; range: string; clicks: number; impressions: number; top10: number; conversions: number }>;
    monthlyCols: Array<{ label: string; range: string; clicks: number; impressions: number; top10: number; conversions: number }>;
  }>;
}

function buildDailySeries(
  baseClicks: number,
  baseSessions: number,
  baseBing: number,
  trendSlope: number,
  eventDayIdx: number,
  eventLabel: string
) {
  const out: DemoClientDataset["dailySeries"] = [];
  const start = new Date("2026-11-16T00:00:00Z");
  for (let i = 0; i < 28; i++) {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i);
    const wave = Math.sin(i * 0.65) * 0.11 + (i % 7 === 5 || i % 7 === 6 ? -0.14 : 0.05);
    const factor = Math.max(0.55, 1 + trendSlope * (i / 27) + wave);
    const clicks = Math.round((baseClicks / 28) * factor);
    const sessions = Math.round((baseSessions / 28) * factor * 1.04);
    const bingClicks = Math.round((baseBing / 28) * (1 + Math.cos(i * 0.4) * 0.12));
    out.push({
      date: d.toISOString().slice(0, 10),
      clicks,
      sessions,
      bingClicks,
      impressions: clicks * 28,
      isProvisional: i >= 25,
      eventLabel: i === eventDayIdx ? eventLabel : undefined,
    });
  }
  return out;
}

export const DEMO_CLIENTS: DemoClientDataset[] = [
  {
    siteId: "demo_nayara",
    clientName: "Nayara Energy",
    hostname: "nayaraenergy.com",
    gscProperty: "sc-domain:nayaraenergy.com",
    ga4Property: "properties/391042811",
    bingProperty: "https://www.nayaraenergy.com/",
    industry: "Energy & Fuel Retail",
    country: "IN",
    currency: "₹",
    keyEventLabel: "Dealer enquiries",
    periodLine:
      "2026-11-16 to 2026-12-13 vs 2026-10-19 to 2026-11-15 · GSC final to 2026-12-13 · GA4 to 2026-12-16 · Bing to 2026-12-16 · Cloudflare to 2026-12-17",
    visibilityScores: { seo: 78, aeo: 64, geo: 72 },
    kpis: {
      googleClicks: 96614,
      googleClicksDelta: -8.9,
      googleImpressions: 2840000,
      googleCtr: 3.4,
      googlePosition: 8.2,
      bingClicks: 4820,
      bingClicksDelta: 14.2,
      bingImpressions: 142000,
      bingPosition: 6.4,
      bingIndexed: 1420,
      organicSessions: 100640,
      totalSessions: 184200,
      sessionsDelta: -6.4,
      engagementRate: 62.4,
      keyEvents: 4910,
      keyEventsDelta: 6.1,
      revenue: 18400000,
      revenueDelta: 11.2,
      aiVisits: 1840,
      aiVisitsDelta: 42.0,
      aiBotReads: 6420,
      aiBotReadsDelta: 28.5,
      edgeRequests: 412000,
      botRequests: 33700,
      botErrorRate: 0.4,
      healthScore: 84,
    },
    takeaways: [
      { type: "decline", text: "Google clicks fell 8.9% (106.0K → 96.6K), led by /blog and /locator CTR compression." },
      { type: "good", text: "Dealer enquiries rose 6.1% to 4.91K as /fuel-retail/dealership held top-3 rankings." },
      { type: "problem", text: "14 Google-ranked pages are absent from Bing, limiting ChatGPT search & Copilot citations." },
    ],
    whyItMoved: { netDelta: -9400, demand: -3300, ctr: -4900, ranking: -1200 },
    dailySeries: buildDailySeries(96614, 100640, 4820, -0.08, 12, "Petrol pump locator schema update"),
    channels: [
      { name: "Organic Search", sessions: 100640, keyEvents: 2940, color: "#3B6FD8" },
      { name: "Direct", sessions: 46200, keyEvents: 1120, color: "#141413" },
      { name: "Paid Search", sessions: 21400, keyEvents: 540, color: "#E07B2C" },
      { name: "Referral", sessions: 8920, keyEvents: 145, color: "#C98A12" },
      { name: "Organic Social", sessions: 5200, keyEvents: 73, color: "#128C84" },
      { name: "AI Assistants", sessions: 1840, keyEvents: 92, color: "#7357E8" },
    ],
    silos: [
      { label: "Fuel-retail", clicks: 38400, prevClicks: 36100, pages: 42, aiReads: 2640, revenue: 9400000 },
      { label: "Locator", clicks: 26100, prevClicks: 30400, pages: 310, aiReads: 1420, revenue: 4100000 },
      { label: "Blog", clicks: 18200, prevClicks: 24100, pages: 96, aiReads: 1710, revenue: 2100000 },
      { label: "Investors", clicks: 8400, prevClicks: 8250, pages: 28, aiReads: 420, revenue: 1800000 },
      { label: "About", clicks: 5514, prevClicks: 7164, pages: 19, aiReads: 230, revenue: 1000000 },
    ],
    queries: [
      { query: "nayara petrol pump dealership cost", clicks: 14200, previousClicks: 13100, impressions: 184000, ctr: 0.077, position: 2.1, bingPosition: 1.8, isBranded: true, intent: "Brand", archetype: "Pricing", silo: "Fuel-retail" },
      { query: "petrol pump franchise cost in india", clicks: 11800, previousClicks: 14900, impressions: 281100, ctr: 0.042, position: 4.3, bingPosition: 3.1, isBranded: false, intent: "Buy", archetype: "Pricing", silo: "Fuel-retail" },
      { query: "nayara petrol pump near me", clicks: 18400, previousClicks: 20100, impressions: 312000, ctr: 0.059, position: 2.8, bingPosition: 2.4, isBranded: true, intent: "Brand", archetype: "Location", silo: "Locator" },
      { query: "how to open petrol pump in india", clicks: 6420, previousClicks: 8910, impressions: 196000, ctr: 0.033, position: 5.4, bingPosition: 4.0, isBranded: false, intent: "Learn", archetype: "How-to", silo: "Blog" },
      { query: "best fuel franchise in india", clicks: 4120, previousClicks: 3600, impressions: 82400, ctr: 0.05, position: 4.8, bingPosition: 3.6, isBranded: false, intent: "Compare", archetype: "Best / Top-list", silo: "Fuel-retail" },
      { query: "nayara energy share price", clicks: 7200, previousClicks: 7050, impressions: 115000, ctr: 0.063, position: 1.9, bingPosition: 1.5, isBranded: true, intent: "Brand", archetype: "Pricing", silo: "Investors" },
      { query: "ev charging station franchise cost", clicks: 3190, previousClicks: 2450, impressions: 94200, ctr: 0.034, position: 6.7, bingPosition: 5.2, isBranded: false, intent: "Buy", archetype: "Pricing", silo: "Fuel-retail" },
      { query: "nayara vs reliance petrol pump margin", clicks: 2840, previousClicks: 2210, impressions: 48600, ctr: 0.058, position: 3.4, bingPosition: 2.9, isBranded: true, intent: "Compare", archetype: "Comparison", silo: "Blog" },
    ],
    pages: [
      { url: "/fuel-retail/dealership", silo: "Fuel-retail", clicks: 24800, previousClicks: 22900, impressions: 410000, sessions: 26100, keyEvents: 1940, aiReads: 1640, aiVisits: 620, bingIndexed: true, status: 200 },
      { url: "/locator/petrol-pump-near-me", silo: "Locator", clicks: 19400, previousClicks: 23200, impressions: 392000, sessions: 20400, keyEvents: 810, aiReads: 820, aiVisits: 210, bingIndexed: true, status: 200 },
      { url: "/blog/petrol-pump-franchise-guide", silo: "Blog", clicks: 11200, previousClicks: 15800, impressions: 318000, sessions: 11900, keyEvents: 412, aiReads: 1410, aiVisits: 140, bingIndexed: false, status: 200 },
      { url: "/fuel-retail/ev-charging-partner", silo: "Fuel-retail", clicks: 6840, previousClicks: 5210, impressions: 148000, sessions: 7120, keyEvents: 520, aiReads: 590, aiVisits: 310, bingIndexed: false, status: 200 },
      { url: "/investors/financial-results", silo: "Investors", clicks: 5400, previousClicks: 5280, impressions: 84000, sessions: 5620, keyEvents: 18, aiReads: 310, aiVisits: 45, bingIndexed: true, status: 200 },
    ],
    aiAssistants: [
      { name: "ChatGPT (chatgpt.com)", bots: "ChatGPT-User, OAI-SearchBot, GPTBot", readType: "Live answer, search index, training", reads: 2940, visits: 980, keyEvents: 54 },
      { name: "Perplexity (perplexity.ai)", bots: "Perplexity-User, PerplexityBot", readType: "Live answer, search index", reads: 1480, visits: 410, keyEvents: 21 },
      { name: "Claude (claude.ai)", bots: "Claude-User, Claude-SearchBot, ClaudeBot", readType: "Live answer, search index, training", reads: 1120, visits: 240, keyEvents: 11 },
      { name: "Copilot (bing.com / copilot)", bots: "Bingbot", readType: "Search index", reads: 610, visits: 145, keyEvents: 4 },
      { name: "Gemini / AI Overviews", bots: "Googlebot (Google-Extended is a robots rule)", readType: "Search index", reads: 270, visits: 65, keyEvents: 2 },
    ],
    prompts: [
      { prompt: "How much does a petrol pump franchise cost in India?", sourceQuery: "petrol pump franchise cost in india", impressions: 281100, stage: "Decision", topic: "Fuel-retail", targetPage: "/fuel-retail/dealership" },
      { prompt: "How do I apply for a Nayara Energy dealership and what land area is required?", sourceQuery: "nayara petrol pump dealership cost", impressions: 184000, stage: "Brand", topic: "Fuel-retail", targetPage: "/fuel-retail/dealership" },
      { prompt: "What are the step-by-step requirements to open a petrol pump in India?", sourceQuery: "how to open petrol pump in india", impressions: 196000, stage: "Awareness", topic: "Blog", targetPage: "/blog/petrol-pump-franchise-guide" },
      { prompt: "How does Nayara petrol pump dealer margin compare to Reliance and IndianOil?", sourceQuery: "nayara vs reliance petrol pump margin", impressions: 48600, stage: "Evaluation", topic: "Blog", targetPage: null },
      { prompt: "What is the investment and ROI for an EV charging station franchise in India?", sourceQuery: "ev charging station franchise cost", impressions: 94200, stage: "Decision", topic: "Fuel-retail", targetPage: "/fuel-retail/ev-charging-partner" },
    ],
    insights: [
      {
        id: "ins-1",
        lane: "Grow",
        tag: "SEO",
        vyuhOnly: true,
        title: "28 searches close to the top 3 (positions 4–10)",
        metricValue: 412000,
        metricLabel: "impressions in pos 4–10",
        effort: "Easy",
        sureness: "Sure",
        whyItMatters: "Commercial queries like 'petrol pump franchise cost in india' sit at position 4.3 with 281.1K impressions. Moving into top 3 adds an estimated +3.8K–5.2K clicks/month.",
        steps: ["Add a 40–60 word investment cost table at the top of /fuel-retail/dealership.", "Add FAQ schema covering land area, security deposit, and dealer margin."],
      },
      {
        id: "ins-2",
        lane: "Protect",
        tag: "SEO",
        vyuhOnly: true,
        title: "/blog/petrol-pump-franchise-guide lost 4.6K clicks (-29.1%)",
        metricValue: 4600,
        metricLabel: "clicks lost vs prior 28d",
        effort: "Medium",
        sureness: "Sure",
        whyItMatters: "Impressions rose +12% while CTR fell from 4.9% to 3.5%, indicating AI Overview crowding above the fold.",
        steps: ["Add a direct summary box and 2026 fee breakdown table in the first 120 words.", "Submit updated URL via Bing IndexNow."],
      },
      {
        id: "ins-3",
        lane: "AI-first",
        tag: "GEO",
        vyuhOnly: true,
        title: "14 Google-ranked pages missing from Bing & ChatGPT search",
        metricValue: 14,
        metricLabel: "pages absent from Bing",
        effort: "Easy",
        sureness: "Sure",
        whyItMatters: "Pages like /fuel-retail/ev-charging-partner earn 6.8K Google clicks but are not indexed on Bing, making them invisible to ChatGPT search and Copilot.",
        steps: ["Submit these 14 URLs via Bing IndexNow.", "Check Bing XML sitemap coverage for /fuel-retail/*."],
      },
      {
        id: "ins-4",
        lane: "AI-first",
        tag: "AEO",
        vyuhOnly: true,
        title: "AI assistants send 286.6 visits per 1,000 bot reads on /fuel-retail",
        metricValue: 287,
        metricLabel: "visits per 1K AI reads",
        effort: "Medium",
        sureness: "Sure",
        whyItMatters: "AI referrals convert at 5.0% for dealer enquiries vs 2.9% for standard organic search.",
        steps: ["Replicate the /fuel-retail/dealership cost table format onto /blog/petrol-pump-franchise-guide."],
      },
      {
        id: "ins-5",
        lane: "Done",
        tag: "TECH",
        vyuhOnly: true,
        title: "Unblocked OAI-SearchBot & PerplexityBot on /locator/* (14 Nov)",
        metricValue: 1840,
        metricLabel: "realised AI visits",
        effort: "Easy",
        sureness: "Sure",
        whyItMatters: "After updating WAF rules on 14 Nov, AI referrals grew +42% over 28 days.",
        steps: ["Monitor 5xx bot errors weekly in Crawlers."],
      },
    ],
    trackedGroups: [
      {
        id: "tg-dealership",
        name: "Dealership & Franchise Keywords",
        type: "Queries",
        count: 18,
        weeklyCols: [
          { label: "Week -3", range: "11-16..11-22", clicks: 7100, impressions: 142000, top10: 14, conversions: 490 },
          { label: "Week -2", range: "11-23..11-29", clicks: 7420, impressions: 148000, top10: 15, conversions: 525 },
          { label: "Week -1", range: "11-30..12-06", clicks: 7890, impressions: 154000, top10: 16, conversions: 560 },
          { label: "Current Wk", range: "12-07..12-13", clicks: 8340, impressions: 161000, top10: 17, conversions: 610 },
        ],
        monthlyCols: [
          { label: "2 Months Ago", range: "Sep 21–Oct 18", clicks: 26400, impressions: 540000, top10: 12, conversions: 1780 },
          { label: "Last Month", range: "Oct 19–Nov 15", clicks: 28900, impressions: 575000, top10: 15, conversions: 1960 },
          { label: "This Month", range: "Nov 16–Dec 13", clicks: 30750, impressions: 605000, top10: 17, conversions: 2185 },
        ],
      },
      {
        id: "tg-new-blogs",
        name: "Q4 Published Fuel & EV Pages",
        type: "Pages",
        count: 12,
        weeklyCols: [
          { label: "Week -3", range: "11-16..11-22", clicks: 1420, impressions: 38000, top10: 6, conversions: 84 },
          { label: "Week -2", range: "11-23..11-29", clicks: 1680, impressions: 42500, top10: 7, conversions: 98 },
          { label: "Week -1", range: "11-30..12-06", clicks: 1940, impressions: 47200, top10: 8, conversions: 118 },
          { label: "Current Wk", range: "12-07..12-13", clicks: 2210, impressions: 51800, top10: 9, conversions: 142 },
        ],
        monthlyCols: [
          { label: "2 Months Ago", range: "Sep 21–Oct 18", clicks: 4100, impressions: 112000, top10: 4, conversions: 240 },
          { label: "Last Month", range: "Oct 19–Nov 15", clicks: 5620, impressions: 146000, top10: 7, conversions: 330 },
          { label: "This Month", range: "Nov 16–Dec 13", clicks: 7250, impressions: 179500, top10: 9, conversions: 442 },
        ],
      },
    ],
  },
  {
    siteId: "demo_kestrel",
    clientName: "Kestrel Cloud",
    hostname: "kestrelcloud.io",
    gscProperty: "https://kestrelcloud.io/",
    ga4Property: "properties/412899023",
    bingProperty: "https://kestrelcloud.io/",
    industry: "B2B Cloud SaaS",
    country: "US",
    currency: "$",
    keyEventLabel: "Demo requests",
    periodLine:
      "2026-11-16 to 2026-12-13 vs 2026-10-19 to 2026-11-15 · GSC final to 2026-12-13 · GA4 to 2026-12-16 · Bing to 2026-12-16 · Cloudflare to 2026-12-17",
    visibilityScores: { seo: 86, aeo: 81, geo: 88 },
    kpis: {
      googleClicks: 44200,
      googleClicksDelta: 16.4,
      googleImpressions: 1120000,
      googleCtr: 3.95,
      googlePosition: 5.8,
      bingClicks: 6150,
      bingClicksDelta: 22.8,
      bingImpressions: 158000,
      bingPosition: 4.9,
      bingIndexed: 890,
      organicSessions: 48900,
      totalSessions: 82400,
      sessionsDelta: 14.1,
      engagementRate: 68.2,
      keyEvents: 1920,
      keyEventsDelta: 19.5,
      revenue: 412000,
      revenueDelta: 15.0,
      aiVisits: 3210,
      aiVisitsDelta: 68.4,
      aiBotReads: 11800,
      aiBotReadsDelta: 51.0,
      edgeRequests: 294000,
      botRequests: 28400,
      botErrorRate: 0.2,
      healthScore: 94,
    },
    takeaways: [
      { type: "good", text: "Google clicks grew 16.4% to 44.2K while Demo requests rose 19.5% ($412K pipeline)." },
      { type: "good", text: "AI assistant visits surged 68.4% (3.21K), led by ChatGPT & Perplexity citing /docs/*." },
      { type: "problem", text: "2 pricing comparison pages still lack FAQ & table markup for AEO answers." },
    ],
    whyItMoved: { netDelta: 6220, demand: 3100, ctr: 1840, ranking: 1280 },
    dailySeries: buildDailySeries(44200, 48900, 6150, 0.16, 8, "Docs v3 migration & llms.txt launch"),
    channels: [
      { name: "Organic Search", sessions: 48900, keyEvents: 1140, color: "#3B6FD8" },
      { name: "Direct", sessions: 18400, keyEvents: 410, color: "#141413" },
      { name: "Paid Search", sessions: 7800, keyEvents: 185, color: "#E07B2C" },
      { name: "AI Assistants", sessions: 3210, keyEvents: 128, color: "#7357E8" },
      { name: "Referral", sessions: 2640, keyEvents: 39, color: "#C98A12" },
      { name: "Organic Social", sessions: 1450, keyEvents: 18, color: "#128C84" },
    ],
    silos: [
      { label: "Docs", clicks: 18400, prevClicks: 14200, pages: 185, aiReads: 6400, revenue: 148000 },
      { label: "Platform", clicks: 12600, prevClicks: 11100, pages: 24, aiReads: 2100, revenue: 164000 },
      { label: "Blog", clicks: 8900, prevClicks: 8100, pages: 72, aiReads: 2400, revenue: 62000 },
      { label: "Pricing", clicks: 4300, prevClicks: 4580, pages: 6, aiReads: 900, revenue: 38000 },
    ],
    queries: [
      { query: "kestrel cloud kubernetes cost", clicks: 8400, previousClicks: 7100, impressions: 64000, ctr: 0.131, position: 1.6, bingPosition: 1.4, isBranded: true, intent: "Brand", archetype: "Pricing", silo: "Platform" },
      { query: "best multi cloud observability platform", clicks: 5200, previousClicks: 3900, impressions: 98000, ctr: 0.053, position: 3.8, bingPosition: 2.9, isBranded: false, intent: "Compare", archetype: "Best / Top-list", silo: "Platform" },
      { query: "kestrel vs datadog pricing", clicks: 3100, previousClicks: 2400, impressions: 41000, ctr: 0.076, position: 2.4, bingPosition: 2.1, isBranded: true, intent: "Compare", archetype: "Comparison", silo: "Pricing" },
      { query: "how to reduce kubernetes egress fees", clicks: 4600, previousClicks: 3100, impressions: 112000, ctr: 0.041, position: 4.5, bingPosition: 3.2, isBranded: false, intent: "Learn", archetype: "How-to", silo: "Docs" },
    ],
    pages: [
      { url: "/docs/kubernetes-egress-optimization", silo: "Docs", clicks: 8900, previousClicks: 6100, impressions: 182000, sessions: 9400, keyEvents: 410, aiReads: 4200, aiVisits: 1420, bingIndexed: true, status: 200 },
      { url: "/platform/observability", silo: "Platform", clicks: 7600, previousClicks: 6800, impressions: 124000, sessions: 8100, keyEvents: 580, aiReads: 1900, aiVisits: 690, bingIndexed: true, status: 200 },
      { url: "/pricing", silo: "Pricing", clicks: 4300, previousClicks: 4580, impressions: 54000, sessions: 4900, keyEvents: 420, aiReads: 900, aiVisits: 310, bingIndexed: true, status: 200 },
    ],
    aiAssistants: [
      { name: "ChatGPT (chatgpt.com)", bots: "ChatGPT-User, OAI-SearchBot, GPTBot", readType: "Live answer, search index, training", reads: 5400, visits: 1620, keyEvents: 68 },
      { name: "Perplexity (perplexity.ai)", bots: "Perplexity-User, PerplexityBot", readType: "Live answer, search index", reads: 3100, visits: 890, keyEvents: 36 },
      { name: "Claude (claude.ai)", bots: "Claude-User, Claude-SearchBot, ClaudeBot", readType: "Live answer, search index, training", reads: 2100, visits: 480, keyEvents: 18 },
      { name: "Copilot (bing.com / copilot)", bots: "Bingbot", readType: "Search index", reads: 820, visits: 140, keyEvents: 4 },
      { name: "Gemini / AI Overviews", bots: "Googlebot (Google-Extended is a robots rule)", readType: "Search index", reads: 380, visits: 80, keyEvents: 2 },
    ],
    prompts: [
      { prompt: "What is the best multi-cloud observability platform for Kubernetes?", sourceQuery: "best multi cloud observability platform", impressions: 98000, stage: "Evaluation", topic: "Platform", targetPage: "/platform/observability" },
      { prompt: "How does Kestrel Cloud pricing compare to Datadog for 500 nodes?", sourceQuery: "kestrel vs datadog pricing", impressions: 41000, stage: "Brand", topic: "Pricing", targetPage: "/pricing" },
      { prompt: "How do I reduce Kubernetes cross-AZ and egress fees?", sourceQuery: "how to reduce kubernetes egress fees", impressions: 112000, stage: "Awareness", topic: "Docs", targetPage: "/docs/kubernetes-egress-optimization" },
    ],
    insights: [
      {
        id: "k-1",
        lane: "Grow",
        tag: "AEO",
        vyuhOnly: true,
        title: "Docs egress guide drives 1,420 AI visits at 4.4% demo conversion",
        metricValue: 1420,
        metricLabel: "AI visits to /docs/kubernetes-egress-optimization",
        effort: "Easy",
        sureness: "Sure",
        whyItMatters: "Adding llms.txt and structured benchmark tables lifted Perplexity and ChatGPT referrals by 68%.",
        steps: ["Replicate benchmark table pattern to top 10 docs pages."],
      },
    ],
    trackedGroups: [
      {
        id: "tg-kestrel-bofu",
        name: "BOFU Comparison Keywords",
        type: "Queries",
        count: 14,
        weeklyCols: [
          { label: "Week -3", range: "11-16..11-22", clicks: 2100, impressions: 32000, top10: 10, conversions: 110 },
          { label: "Week -2", range: "11-23..11-29", clicks: 2280, impressions: 34200, top10: 11, conversions: 124 },
          { label: "Week -1", range: "11-30..12-06", clicks: 2490, impressions: 36800, top10: 12, conversions: 138 },
          { label: "Current Wk", range: "12-07..12-13", clicks: 2740, impressions: 39100, top10: 13, conversions: 156 },
        ],
        monthlyCols: [
          { label: "2 Months Ago", range: "Sep 21–Oct 18", clicks: 7200, impressions: 114000, top10: 8, conversions: 380 },
          { label: "Last Month", range: "Oct 19–Nov 15", clicks: 8400, impressions: 128000, top10: 10, conversions: 445 },
          { label: "This Month", range: "Nov 16–Dec 13", clicks: 9610, impressions: 142100, top10: 13, conversions: 528 },
        ],
      },
    ],
  },
  {
    siteId: "demo_aurelia",
    clientName: "Aurelia Jewels",
    hostname: "aureliajewels.in",
    gscProperty: "sc-domain:aureliajewels.in",
    ga4Property: "properties/388102941",
    bingProperty: "https://aureliajewels.in/",
    industry: "D2C Luxury Jewellery",
    country: "IN",
    currency: "₹",
    keyEventLabel: "Purchases",
    periodLine:
      "2026-11-16 to 2026-12-13 vs 2026-10-19 to 2026-11-15 · GSC final to 2026-12-13 · GA4 to 2026-12-16 · Bing to 2026-12-16 · Cloudflare to 2026-12-17",
    visibilityScores: { seo: 74, aeo: 58, geo: 61 },
    kpis: {
      googleClicks: 62400,
      googleClicksDelta: 7.8,
      googleImpressions: 1640000,
      googleCtr: 3.8,
      googlePosition: 7.4,
      bingClicks: 2140,
      bingClicksDelta: 4.5,
      bingImpressions: 68000,
      bingPosition: 7.1,
      bingIndexed: 620,
      organicSessions: 66100,
      totalSessions: 124000,
      sessionsDelta: 8.2,
      engagementRate: 64.0,
      keyEvents: 2380,
      keyEventsDelta: 12.4,
      revenue: 24600000,
      revenueDelta: 14.8,
      aiVisits: 940,
      aiVisitsDelta: 31.2,
      aiBotReads: 3850,
      aiBotReadsDelta: 19.4,
      edgeRequests: 280000,
      botRequests: 21400,
      botErrorRate: 0.6,
      healthScore: 81,
    },
    takeaways: [
      { type: "good", text: "Bridal & Festive gold collections grew 7.8% in clicks and 14.8% in revenue (₹24.6M)." },
      { type: "problem", text: "38 product URLs lack structured Offer/Review schema for AI shopping citations." },
    ],
    whyItMoved: { netDelta: 4510, demand: 2900, ctr: 920, ranking: 690 },
    dailySeries: buildDailySeries(62400, 66100, 2140, 0.08, 16, "Wedding collection launch"),
    channels: [
      { name: "Organic Search", sessions: 66100, keyEvents: 1420, color: "#3B6FD8" },
      { name: "Direct", sessions: 31200, keyEvents: 540, color: "#141413" },
      { name: "Paid Search", sessions: 16400, keyEvents: 290, color: "#E07B2C" },
      { name: "Organic Social", sessions: 6200, keyEvents: 82, color: "#128C84" },
      { name: "Referral", sessions: 3160, keyEvents: 24, color: "#C98A12" },
      { name: "AI Assistants", sessions: 940, keyEvents: 24, color: "#7357E8" },
    ],
    silos: [
      { label: "Collections", clicks: 28400, prevClicks: 25100, pages: 84, aiReads: 1620, revenue: 14200000 },
      { label: "Products", clicks: 21200, prevClicks: 20400, pages: 410, aiReads: 1410, revenue: 8800000 },
      { label: "Guides", clicks: 12800, prevClicks: 12390, pages: 46, aiReads: 820, revenue: 1600000 },
    ],
    queries: [
      { query: "22k gold bridal necklace designs", clicks: 9400, previousClicks: 8100, impressions: 142000, ctr: 0.066, position: 3.1, bingPosition: 2.8, isBranded: false, intent: "Buy", archetype: "Best / Top-list", silo: "Collections" },
      { query: "aurelia jewels online", clicks: 12800, previousClicks: 12100, impressions: 94000, ctr: 0.136, position: 1.4, bingPosition: 1.2, isBranded: true, intent: "Brand", archetype: "Navigational / Brand", silo: "Collections" },
    ],
    pages: [
      { url: "/collections/bridal-gold", silo: "Collections", clicks: 14200, previousClicks: 11800, impressions: 210000, sessions: 15100, keyEvents: 610, aiReads: 920, aiVisits: 340, bingIndexed: true, status: 200 },
    ],
    aiAssistants: [
      { name: "ChatGPT (chatgpt.com)", bots: "ChatGPT-User, OAI-SearchBot, GPTBot", readType: "Live answer, search index, training", reads: 1840, visits: 520, keyEvents: 14 },
      { name: "Perplexity (perplexity.ai)", bots: "Perplexity-User, PerplexityBot", readType: "Live answer, search index", reads: 980, visits: 240, keyEvents: 6 },
    ],
    prompts: [
      { prompt: "What are the best 22k gold bridal necklace designs under 3 lakhs in India?", sourceQuery: "22k gold bridal necklace designs", impressions: 142000, stage: "Decision", topic: "Collections", targetPage: "/collections/bridal-gold" },
    ],
    insights: [
      {
        id: "au-1",
        lane: "Grow",
        tag: "CRO",
        vyuhOnly: true,
        title: "Bridal collection converts at 4.0% on organic — expand city landing pages",
        metricValue: 610,
        metricLabel: "purchases on /collections/bridal-gold",
        effort: "Medium",
        sureness: "Sure",
        whyItMatters: "Bridal pages deliver ₹14.2M revenue; adding Mumbai, Delhi, and Bengaluru store schema unlocks local pack clicks.",
        steps: ["Add LocalBusiness & Product Offer schema to showroom pages."],
      },
    ],
    trackedGroups: [
      {
        id: "tg-aurelia-bridal",
        name: "Bridal & Wedding Silo",
        type: "Pages",
        count: 24,
        weeklyCols: [
          { label: "Week -3", range: "11-16..11-22", clicks: 6100, impressions: 94000, top10: 16, conversions: 240 },
          { label: "Week -2", range: "11-23..11-29", clicks: 6450, impressions: 98000, top10: 17, conversions: 258 },
          { label: "Week -1", range: "11-30..12-06", clicks: 6820, impressions: 102000, top10: 18, conversions: 274 },
          { label: "Current Wk", range: "12-07..12-13", clicks: 7210, impressions: 108000, top10: 19, conversions: 296 },
        ],
        monthlyCols: [
          { label: "2 Months Ago", range: "Sep 21–Oct 18", clicks: 21400, impressions: 340000, top10: 14, conversions: 820 },
          { label: "Last Month", range: "Oct 19–Nov 15", clicks: 24100, impressions: 372000, top10: 16, conversions: 940 },
          { label: "This Month", range: "Nov 16–Dec 13", clicks: 26580, impressions: 402000, top10: 19, conversions: 1068 },
        ],
      },
    ],
  },
  {
    siteId: "demo_veda",
    clientName: "Veda Health",
    hostname: "vedahealth.in",
    gscProperty: "https://www.vedahealth.in/",
    ga4Property: "properties/409112450",
    bingProperty: "https://www.vedahealth.in/",
    industry: "Healthcare & Diagnostics",
    country: "IN",
    currency: "₹",
    keyEventLabel: "Lab bookings",
    periodLine:
      "2026-11-16 to 2026-12-13 vs 2026-10-19 to 2026-11-15 · GSC final to 2026-12-13 · GA4 to 2026-12-16 · Bing to 2026-12-16 · Cloudflare to 2026-12-17",
    visibilityScores: { seo: 81, aeo: 73, geo: 69 },
    kpis: {
      googleClicks: 53800,
      googleClicksDelta: 11.3,
      googleImpressions: 1480000,
      googleCtr: 3.64,
      googlePosition: 6.1,
      bingClicks: 1960,
      bingClicksDelta: 9.1,
      bingImpressions: 58000,
      bingPosition: 5.8,
      bingIndexed: 740,
      organicSessions: 57200,
      totalSessions: 94000,
      sessionsDelta: 10.6,
      engagementRate: 66.5,
      keyEvents: 3420,
      keyEventsDelta: 14.0,
      revenue: 9800000,
      revenueDelta: 12.6,
      aiVisits: 1520,
      aiVisitsDelta: 47.5,
      aiBotReads: 5100,
      aiBotReadsDelta: 33.1,
      edgeRequests: 245000,
      botRequests: 19800,
      botErrorRate: 0.3,
      healthScore: 89,
    },
    takeaways: [
      { type: "good", text: "Preventive health checkup pages drove +11.3% clicks and +14.0% Lab bookings." },
      { type: "good", text: "AI visits reached 1.52K (+47.5%) as MedicalReviewer schema boosted answer citations." },
    ],
    whyItMoved: { netDelta: 5460, demand: 3200, ctr: 1410, ranking: 850 },
    dailySeries: buildDailySeries(53800, 57200, 1960, 0.11, 10, "Doctor author schema rollout"),
    channels: [
      { name: "Organic Search", sessions: 57200, keyEvents: 2280, color: "#3B6FD8" },
      { name: "Direct", sessions: 21000, keyEvents: 690, color: "#141413" },
      { name: "Paid Search", sessions: 9400, keyEvents: 290, color: "#E07B2C" },
      { name: "Referral", sessions: 3100, keyEvents: 78, color: "#C98A12" },
      { name: "Organic Social", sessions: 1780, keyEvents: 24, color: "#128C84" },
      { name: "AI Assistants", sessions: 1520, keyEvents: 58, color: "#7357E8" },
    ],
    silos: [
      { label: "Tests", clicks: 26400, prevClicks: 22900, pages: 160, aiReads: 2400, revenue: 6100000 },
      { label: "Packages", clicks: 17200, prevClicks: 15600, pages: 48, aiReads: 1600, revenue: 2900000 },
      { label: "Health-guide", clicks: 10200, prevClicks: 9840, pages: 95, aiReads: 1100, revenue: 800000 },
    ],
    queries: [
      { query: "full body checkup cost near me", clicks: 8900, previousClicks: 7400, impressions: 164000, ctr: 0.054, position: 3.2, bingPosition: 2.9, isBranded: false, intent: "Buy", archetype: "Location", silo: "Packages" },
      { query: "veda health lab booking", clicks: 6400, previousClicks: 5900, impressions: 42000, ctr: 0.152, position: 1.3, bingPosition: 1.2, isBranded: true, intent: "Brand", archetype: "Navigational / Brand", silo: "Tests" },
    ],
    pages: [
      { url: "/packages/full-body-checkup", silo: "Packages", clicks: 11400, previousClicks: 9600, impressions: 192000, sessions: 12100, keyEvents: 980, aiReads: 1240, aiVisits: 460, bingIndexed: true, status: 200 },
    ],
    aiAssistants: [
      { name: "ChatGPT (chatgpt.com)", bots: "ChatGPT-User, OAI-SearchBot, GPTBot", readType: "Live answer, search index, training", reads: 2420, visits: 790, keyEvents: 32 },
      { name: "Perplexity (perplexity.ai)", bots: "Perplexity-User, PerplexityBot", readType: "Live answer, search index", reads: 1410, visits: 440, keyEvents: 18 },
    ],
    prompts: [
      { prompt: "What tests are included in a full body health checkup and how much does it cost?", sourceQuery: "full body checkup cost near me", impressions: 164000, stage: "Decision", topic: "Packages", targetPage: "/packages/full-body-checkup" },
    ],
    insights: [
      {
        id: "ve-1",
        lane: "Grow",
        tag: "AEO",
        vyuhOnly: true,
        title: "Doctor-reviewed schema lifted AI referrals 47.5% on /packages/*",
        metricValue: 1520,
        metricLabel: "AI referral visits",
        effort: "Easy",
        sureness: "Sure",
        whyItMatters: "Pages with MedicalReviewer schema earn 3.2× more Perplexity citations than unreviewed guides.",
        steps: ["Add MedicalReviewer schema to remaining 42 /health-guide/ pages."],
      },
    ],
    trackedGroups: [
      {
        id: "tg-veda-packages",
        name: "Preventive Health Packages",
        type: "Pages",
        count: 16,
        weeklyCols: [
          { label: "Week -3", range: "11-16..11-22", clicks: 3900, impressions: 64000, top10: 11, conversions: 210 },
          { label: "Week -2", range: "11-23..11-29", clicks: 4120, impressions: 67200, top10: 12, conversions: 228 },
          { label: "Week -1", range: "11-30..12-06", clicks: 4410, impressions: 70100, top10: 13, conversions: 249 },
          { label: "Current Wk", range: "12-07..12-13", clicks: 4770, impressions: 74500, top10: 14, conversions: 274 },
        ],
        monthlyCols: [
          { label: "2 Months Ago", range: "Sep 21–Oct 18", clicks: 13800, impressions: 228000, top10: 9, conversions: 740 },
          { label: "Last Month", range: "Oct 19–Nov 15", clicks: 15600, impressions: 251000, top10: 11, conversions: 845 },
          { label: "This Month", range: "Nov 16–Dec 13", clicks: 17200, impressions: 275800, top10: 14, conversions: 961 },
        ],
      },
    ],
  },
];
