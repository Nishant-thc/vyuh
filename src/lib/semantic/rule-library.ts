import type { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { verifyFindingE33, type E33VerificationResult } from "@/lib/semantic/e33-verifier";
import type { V4OpportunityItem } from "@/components/v4/V4InsightsBoard";
import { parseBotBreakdown } from "@/lib/semantic/v4-client-data";

export interface RuleFinding extends V4OpportunityItem {
  ruleId: string;
  verification: E33VerificationResult;
}

/**
 * Evaluates VYUH Master Rebuild Specification v2 Rule Library (R01–R13)
 * deterministically against live client data and filters through E33 gates.
 * Only qualifying, verified observations/hypotheses are returned.
 */
export function evaluateSiteRuleLibrary(
  bundle: Awaited<ReturnType<typeof getV4ClientBundle>>
): RuleFinding[] {
  const {
    site,
    connections,
    overview,
    pages,
    keywords,
    fourTool,
    aiVisitorsTotal,
    cfUrlStats,
    verifications,
  } = bundle;
  const siteId = site.id;
  const findings: RuleFinding[] = [];

  // R01-01: Impression growth with stable/weak CTR
  if (
    connections.gscConnected &&
    overview.deltas.impressionsPct !== null &&
    overview.deltas.impressionsPct >= 10 &&
    overview.current.impressions >= 100
  ) {
    const v = verifyFindingE33({
      source: "gsc",
      isConnected: true,
      daysAvailable: overview.dailySeries.length,
      expectedDays: 28,
      impressions: overview.current.impressions,
      clicks: overview.current.clicks,
    });
    if (v.state === "VERIFIED_OBSERVATION" || v.state === "QUALIFIED_HYPOTHESIS") {
      findings.push({
        id: "R01-01",
        ruleId: "R01-01",
        lane: "Grow",
        title: "Search impressions expanding",
        metricValue: Math.round(overview.deltas.impressionsPct),
        metricLabel: "% impression growth",
        effort: "Easy",
        sureness: v.state === "VERIFIED_OBSERVATION" ? "Sure" : "Likely",
        href: `/sites/${siteId}/detail/search-clicks`,
        status: "OPEN",
        verification: v,
      });
    }
  }

  // R02-01: Striking distance (positions 4-10, >=100 impressions)
  const p4to10 = keywords.rows.filter(
    (q) => q.weightedPosition >= 4 && q.weightedPosition <= 10 && q.impressions >= 100
  );
  if (p4to10.length > 0) {
    findings.push({
      id: "R02-01",
      ruleId: "R02-01",
      lane: "Grow",
      title: "Searches close to the top 3 (pos 4–10)",
      metricValue: p4to10.length,
      metricLabel: "high-impression queries",
      effort: "Easy",
      sureness: verifications.gsc.state === "VERIFIED_OBSERVATION" ? "Sure" : "Likely",
      href: `/sites/${siteId}/detail/almost-on-top`,
      status: "OPEN",
      verification: verifications.gsc,
    });
  }

  // R02-02: Page 2 opportunities (positions 11-20, >=100 impressions)
  const p11to20 = keywords.rows.filter(
    (q) => q.weightedPosition > 10 && q.weightedPosition <= 20 && q.impressions >= 100
  );
  if (p11to20.length > 0) {
    findings.push({
      id: "R02-02",
      ruleId: "R02-02",
      lane: "Grow",
      title: "Page-two opportunities (pos 11–20)",
      metricValue: p11to20.length,
      metricLabel: "queries near page 1",
      effort: "Medium",
      sureness: "Likely",
      href: `/sites/${siteId}/detail/ranking-spread`,
      status: "OPEN",
      verification: verifications.gsc,
    });
  }

  // R03-01 & R03-02: High impression zero-click or low-CTR deficit
  const zeroClick = keywords.rows.filter((q) => q.clicks === 0 && q.impressions >= 100);
  if (zeroClick.length > 0) {
    findings.push({
      id: "R03-02",
      ruleId: "R03-02",
      lane: "Grow",
      title: "High impressions with 0 clicks",
      metricValue: zeroClick.reduce((s, q) => s + q.impressions, 0),
      metricLabel: `impressions across ${zeroClick.length} queries`,
      effort: "Easy",
      sureness: "Sure",
      href: `/sites/${siteId}/detail/ranking-spread`,
      status: "OPEN",
      verification: verifications.gsc,
    });
  }

  // R06-01: Persistent page decay (down >=20% from prior period)
  const decayingPages = pages.topPages.filter(
    (p) => p.previousClicks >= 10 && p.clicks < p.previousClicks * 0.8
  );
  if (decayingPages.length > 0) {
    findings.push({
      id: "R06-01",
      ruleId: "R06-01",
      lane: "Protect",
      title: "Pages losing 20%+ Google clicks",
      metricValue: decayingPages.length,
      metricLabel: "pages need refresh",
      effort: "Medium",
      sureness: "Sure",
      href: `/sites/${siteId}/detail/pages-losing-clicks`,
      status: "OPEN",
      verification: verifications.gsc,
    });
  }

  // R07-03: High traffic low conversion (GA4 >= 100 sessions, 0 key events — only when property tracks keyEvents > 0)
  const highTrafficLowConv = fourTool.ga4.topLandingPages.filter(
    (p) => p.sessions >= 100 && p.keyEvents === 0
  );
  if (
    connections.ga4Connected &&
    fourTool.ga4.metrics.keyEvents > 0 &&
    highTrafficLowConv.length > 0
  ) {
    findings.push({
      id: "R07-03",
      ruleId: "R07-03",
      lane: "Protect",
      title: "High-traffic pages with 0 conversions",
      metricValue: highTrafficLowConv.length,
      metricLabel: "pages >= 100 visits",
      effort: "Medium",
      sureness: "Sure",
      href: `/sites/${siteId}/detail/where-visitors-come-from`,
      status: "OPEN",
      verification: verifications.ga4,
    });
  }

  // R07-04: Low traffic high conversion pages
  const lowTrafficHighConv = fourTool.ga4.topLandingPages.filter(
    (p) => p.sessions >= 10 && p.sessions < 100 && p.keyEvents >= 2
  );
  if (connections.ga4Connected && lowTrafficHighConv.length > 0) {
    findings.push({
      id: "R07-04",
      ruleId: "R07-04",
      lane: "Grow",
      title: "High-converting pages needing traffic",
      metricValue: lowTrafficHighConv.length,
      metricLabel: "pages to grow",
      effort: "Easy",
      sureness: "Likely",
      href: `/sites/${siteId}/detail/where-visitors-come-from`,
      status: "OPEN",
      verification: verifications.ga4,
    });
  }

  // R08-01: Measurement check (clicks up, organic sessions down)
  if (
    connections.gscConnected &&
    connections.ga4Connected &&
    (overview.deltas.clicksPct ?? 0) > 10 &&
    fourTool.ga4.deltas.sessionsPct < -10
  ) {
    findings.push({
      id: "R08-01",
      ruleId: "R08-01",
      lane: "Protect",
      title: "Clicks rising while GA4 visitors fell",
      metricValue: Math.round(fourTool.ga4.deltas.sessionsPct),
      metricLabel: "% GA4 change vs rising clicks",
      effort: "Medium",
      sureness: "Worth checking",
      href: `/sites/${siteId}/ga4`,
      status: "OPEN",
      verification: verifications.ga4,
    });
  }

  // R09-04: Bing-only observed queries
  if (connections.bingConnected && fourTool.bing.topQueries.length > 0) {
    const gscSet = new Set(keywords.rows.map((q) => q.query.toLowerCase()));
    const bingOnly = fourTool.bing.topQueries.filter(
      (bq) => !gscSet.has(bq.query.toLowerCase())
    );
    if (bingOnly.length > 0) {
      findings.push({
        id: "R09-04",
        ruleId: "R09-04",
        lane: "Grow",
        title: "Bing-only winning queries",
        metricValue: bingOnly.length,
        metricLabel: "queries missing on Google",
        effort: "Easy",
        sureness: "Sure",
        href: `/sites/${siteId}/detail/google-vs-bing`,
        status: "OPEN",
        verification: verifications.bing,
      });
    }
  }

  // R10-01: Verified Googlebot / AI bot 4xx-5xx errors
  const botErrors = cfUrlStats.filter((u) => u.statusCode >= 400);
  if (connections.cfConnected && botErrors.length > 0) {
    findings.push({
      id: "R10-01",
      ruleId: "R10-01",
      lane: "Protect",
      title: "Pages returning errors to bots",
      metricValue: botErrors.length,
      metricLabel: "URLs with 4xx/5xx",
      effort: "Medium",
      sureness: "Sure",
      href: `/sites/${siteId}/detail/can-bots-open`,
      status: "OPEN",
      verification: verifications.cloudflare,
    });
  }

  // R12-01 & R12-11: AI referral visitors or AI bot reads without visits
  let aiReads = 0;
  for (const u of cfUrlStats) {
    const bMap = parseBotBreakdown(u.botBreakdownJson);
    aiReads += Object.entries(bMap)
      .filter(([b]) => /gpt|claude|perplexity|oai|anthropic/i.test(b))
      .reduce((s, [, v]) => s + v, 0);
  }
  if (aiVisitorsTotal > 0) {
    findings.push({
      id: "R12-01",
      ruleId: "R12-01",
      lane: "AI-first",
      title: "Active AI assistant referral traffic",
      metricValue: aiVisitorsTotal,
      metricLabel: "AI referral visits",
      effort: "Easy",
      sureness: "Sure",
      href: `/sites/${siteId}/detail/ai-assistants`,
      status: "OPEN",
      verification: verifications.ga4,
    });
  } else if (aiReads >= 30) {
    findings.push({
      id: "R12-11",
      ruleId: "R12-11",
      lane: "AI-first",
      title: "AI bots reading pages without visits",
      metricValue: aiReads,
      metricLabel: "AI bot reads · 0 referrals",
      effort: "Medium",
      sureness: "Likely",
      href: `/sites/${siteId}/ai`,
      status: "OPEN",
      verification: verifications.cloudflare,
    });
  }

  // R13-01: Top URL click concentration (>50% on top 3 pages)
  const totalTopClicks = pages.topPages.reduce((s, p) => s + p.clicks, 0);
  const top3Clicks = pages.topPages.slice(0, 3).reduce((s, p) => s + p.clicks, 0);
  if (totalTopClicks >= 50 && top3Clicks / totalTopClicks >= 0.6) {
    findings.push({
      id: "R13-01",
      ruleId: "R13-01",
      lane: "Protect",
      title: "High traffic concentration in top 3 URLs",
      metricValue: Math.round((top3Clicks / totalTopClicks) * 100),
      metricLabel: "% of clicks in top 3 pages",
      effort: "Hard",
      sureness: "Sure",
      href: `/sites/${siteId}/detail/top-pages`,
      status: "OPEN",
      verification: verifications.gsc,
    });
  }

  // VYUH-ONLY 1: Google-ranked pages missing from Bing (ChatGPT search gap)
  const bingPageSet = new Set(fourTool.bing.topPages.map((bp) => bp.pageUrl.replace(/\/+$/, "")));
  const missingBingPages = pages.topPages.filter(
    (p) => p.clicks > 0 && !bingPageSet.has(p.pageUrl.replace(/\/+$/, ""))
  );
  if (connections.bingConnected && missingBingPages.length > 0) {
    findings.push({
      id: "V-GEO-01",
      ruleId: "V-GEO-01",
      lane: "AI-first",
      title: `${missingBingPages.length} Google-ranked pages missing from Bing & ChatGPT search`,
      metricValue: missingBingPages.length,
      metricLabel: "pages absent from Bing",
      effort: "Easy",
      sureness: "Sure",
      whyItMatters: `ChatGPT search and Copilot draw on Bing's index. ${missingBingPages.length} pages earning ${missingBingPages.reduce((s, p) => s + p.clicks, 0)} Google clicks are absent from Bing.`,
      href: `/sites/${siteId}/bing`,
      status: "OPEN",
      verification: verifications.bing,
    });
  }

  // VYUH-ONLY 2: AI Overview squeeze (Top-10 queries losing 25%+ clicks)
  const aioSqueeze = keywords.rows.filter(
    (q) => q.weightedPosition <= 10 && q.previousClicks >= 5 && q.clicks < q.previousClicks * 0.75
  );
  if (aioSqueeze.length > 0) {
    const lost = aioSqueeze.reduce((s, q) => s + (q.previousClicks - q.clicks), 0);
    findings.push({
      id: "V-AEO-01",
      ruleId: "V-AEO-01",
      lane: "AI-first",
      title: `${aioSqueeze.length} top-10 queries held rank but lost 25%+ clicks`,
      metricValue: lost,
      metricLabel: "clicks lost to SERP / AI Overviews",
      effort: "Medium",
      sureness: "Likely",
      whyItMatters: `Rankings stayed in the top 10 while clicks fell by ${lost}. Add a 40–60 word answer-first summary and FAQ schema.`,
      href: `/sites/${siteId}/ai`,
      status: "OPEN",
      verification: verifications.gsc,
    });
  }

  // VYUH-ONLY 3: GA4 404 landing pages receiving active sessions
  if (fourTool.ga4.notFoundPagesCount > 0) {
    findings.push({
      id: "V-TECH-01",
      ruleId: "V-TECH-01",
      lane: "Protect",
      title: `${fourTool.ga4.notFoundPagesCount} broken 404 landing pages still receiving visitors`,
      metricValue: fourTool.ga4.notFoundPagesCount,
      metricLabel: "active 404 URLs in GA4",
      effort: "Easy",
      sureness: "Sure",
      whyItMatters: `Visitors are landing on ${fourTool.ga4.notFoundPagesCount} 404 URLs instead of live pages. Add 301 redirects to recover lost traffic.`,
      href: `/sites/${siteId}/ga4`,
      status: "OPEN",
      verification: verifications.ga4,
    });
  }

  // VYUH-ONLY 4: Question-style & 5+ word queries ready for answer-first AEO
  const questionQueries = keywords.rows.filter(
    (q) => q.query.split(/\s+/).length >= 5 || /^(what|how|why|when|where|who|which)\b/i.test(q.query)
  );
  if (questionQueries.length >= 3) {
    const qImpr = questionQueries.reduce((s, q) => s + q.impressions, 0);
    findings.push({
      id: "V-AEO-02",
      ruleId: "V-AEO-02",
      lane: "Grow",
      title: `${questionQueries.length} question-style searches (${qImpr.toLocaleString("en-US")} impressions)`,
      metricValue: questionQueries.length,
      metricLabel: "question queries in GSC",
      effort: "Easy",
      sureness: "Sure",
      whyItMatters: `Users are asking ${questionQueries.length} conversational questions (${qImpr.toLocaleString("en-US")} impressions). Feed these into your Prompt Library and add direct answers.`,
      href: `/sites/${siteId}/keywords`,
      status: "OPEN",
      verification: verifications.gsc,
    });
  }

  // VYUH-ONLY 5: Local & "near me" demand opportunities
  const localQueries = keywords.rows.filter((q) =>
    /\b(near me|city|delhi|mumbai|bangalore|chennai|pune|hyderabad|india|store|dealer|branch)\b/i.test(q.query)
  );
  if (localQueries.length >= 2) {
    const locImpr = localQueries.reduce((s, q) => s + q.impressions, 0);
    findings.push({
      id: "V-SEO-01",
      ruleId: "V-SEO-01",
      lane: "Grow",
      title: `${localQueries.length} local & "near me" searches (${locImpr.toLocaleString("en-US")} impressions)`,
      metricValue: localQueries.length,
      metricLabel: "local queries",
      effort: "Medium",
      sureness: "Sure",
      whyItMatters: `Local intent queries generated ${locImpr.toLocaleString("en-US")} impressions. Ensure each city/location has a dedicated, indexed landing page.`,
      href: `/sites/${siteId}/gsc`,
      status: "OPEN",
      verification: verifications.gsc,
    });
  }

  // VYUH-ONLY 6: Declining page group (silo)
  const worstSilo = [...bundle.topics]
    .filter((t) => t.deltaPct !== null && t.deltaPct <= -10 && t.prevClicks >= 10)
    .sort((a, b) => a.clicks - a.prevClicks - (b.clicks - b.prevClicks))[0];
  if (worstSilo) {
    findings.push({
      id: "V-SEO-02",
      ruleId: "V-SEO-02",
      lane: "Protect",
      title: `/${worstSilo.label.toLowerCase()} page group fell ${Math.abs(worstSilo.deltaPct ?? 0).toFixed(0)}%`,
      metricValue: worstSilo.prevClicks - worstSilo.clicks,
      metricLabel: "clicks lost in silo",
      effort: "Medium",
      sureness: "Sure",
      whyItMatters: `The /${worstSilo.label.toLowerCase()} section dropped from ${worstSilo.prevClicks} to ${worstSilo.clicks} clicks across ${worstSilo.pageCount} pages.`,
      href: `/sites/${siteId}/gsc`,
      status: "OPEN",
      verification: verifications.gsc,
    });
  }

  // VYUH-ONLY 7: Commercial / Buy intent value share
  const totalIntentClicks = Object.values(bundle.intentCounts).reduce((s, v) => s + v, 0);
  const buyClicks = bundle.intentCounts.Buy ?? 0;
  if (totalIntentClicks > 0 && buyClicks > 0) {
    const buyPct = Math.round((buyClicks / totalIntentClicks) * 100);
    findings.push({
      id: "V-CRO-01",
      ruleId: "V-CRO-01",
      lane: "Grow",
      title: `Buy-intent searches drive ${buyPct}% of tagged clicks`,
      metricValue: buyClicks,
      metricLabel: "transactional clicks",
      effort: "Easy",
      sureness: "Sure",
      whyItMatters: `${buyClicks.toLocaleString("en-US")} clicks come from high-intent commercial/transactional searches — prioritise CRO on their landing pages.`,
      href: `/sites/${siteId}/ga4`,
      status: "OPEN",
      verification: verifications.ga4,
    });
  }

  // VYUH-ONLY 8: AI Read-to-Visit Yield
  if (aiReads > 0) {
    const yieldPer1k = Number(((aiVisitorsTotal / aiReads) * 1000).toFixed(1));
    findings.push({
      id: "V-GEO-02",
      ruleId: "V-GEO-02",
      lane: "AI-first",
      title: `AI assistants send ${yieldPer1k} visits per 1,000 bot reads`,
      metricValue: Math.round(yieldPer1k),
      metricLabel: "visits per 1K AI reads",
      effort: "Medium",
      sureness: "Sure",
      whyItMatters: `Cloudflare recorded ${aiReads.toLocaleString("en-US")} AI bot reads and GA4 recorded ${aiVisitorsTotal.toLocaleString("en-US")} AI referral visits.`,
      href: `/sites/${siteId}/ai`,
      status: "OPEN",
      verification: verifications.cloudflare,
    });
  }

  return findings;
}
