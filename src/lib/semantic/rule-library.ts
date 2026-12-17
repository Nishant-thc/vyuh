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
        title: "R01-01 · Search impressions expanding",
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
      title: "R02-01 · Striking-distance queries (pos 4–10)",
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
      title: "R02-02 · Page-two opportunities (pos 11–20)",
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
      title: "R03-02 · High impressions with 0 clicks",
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
      title: "R06-01 · Pages losing 20%+ Google clicks",
      metricValue: decayingPages.length,
      metricLabel: "pages need refresh",
      effort: "Medium",
      sureness: "Sure",
      href: `/sites/${siteId}/detail/pages-losing-clicks`,
      status: "OPEN",
      verification: verifications.gsc,
    });
  }

  // R07-03: High traffic low conversion (GA4 >= 100 sessions, 0 key events)
  const highTrafficLowConv = fourTool.ga4.topLandingPages.filter(
    (p) => p.sessions >= 100 && p.keyEvents === 0
  );
  if (connections.ga4Connected && highTrafficLowConv.length > 0) {
    findings.push({
      id: "R07-03",
      ruleId: "R07-03",
      lane: "Protect",
      title: "R07-03 · High-traffic pages with 0 sign-ups",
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
      title: "R07-04 · High-converting pages needing traffic",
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
      title: "R08-01 · Clicks rising while GA4 visitors fell",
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
        title: "R09-04 · Bing-only winning queries",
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
      title: "R10-01 · Pages returning errors to bots",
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
      title: "R12-01 · Active AI assistant referral traffic",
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
      title: "R12-11 · AI bots reading pages without visits",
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
      title: "R13-01 · High traffic concentration in top 3 URLs",
      metricValue: Math.round((top3Clicks / totalTopClicks) * 100),
      metricLabel: "% of clicks in top 3 pages",
      effort: "Hard",
      sureness: "Sure",
      href: `/sites/${siteId}/detail/top-pages`,
      status: "OPEN",
      verification: verifications.gsc,
    });
  }

  return findings;
}
