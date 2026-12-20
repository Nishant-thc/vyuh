import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { detectAndPersistSiteOpportunities } from "@/lib/semantic/opportunity-engine";
import { evaluateSiteRuleLibrary } from "@/lib/semantic/rule-library";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { V4InsightsBoard, type V4OpportunityItem } from "@/components/v4/V4InsightsBoard";

export const dynamic = "force-dynamic";

export default async function SiteInsightsPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const [{ siteId }, sp, user] = await Promise.all([
    params,
    searchParams,
    getCurrentUser(),
  ]);
  const days = Math.min(365, Math.max(7, Number(sp.days ?? "28") || 28));

  let bundle;
  let opps;
  try {
    [bundle, opps] = await Promise.all([
      getV4ClientBundle(user, siteId, days),
      detectAndPersistSiteOpportunities(user, siteId, days),
    ]);
  } catch {
    notFound();
  }

  // Combine deterministic VYUH v2 Rule Library (R01-R13) + persisted Opportunity Engine findings
  const ruleFindings = evaluateSiteRuleLibrary(bundle);

  const allOpps = [
    ...opps.buckets.IMMEDIATE_ATTENTION,
    ...opps.buckets.QUICK_WINS,
    ...opps.buckets.GROWTH,
    ...opps.buckets.BUSINESS,
    ...opps.buckets.RECENTLY_IMPROVED,
  ];

  const oppItems: V4OpportunityItem[] = allOpps.map((o) => {
    const titleLower = o.title.toLowerCase();
    const lane: V4OpportunityItem["lane"] =
      o.status === "RESOLVED" || o.status === "DONE"
        ? "Done"
        : titleLower.includes("ai") || titleLower.includes("geo")
          ? "AI-first"
          : o.bucket === "IMMEDIATE_ATTENTION" ||
              titleLower.includes("technical") ||
              titleLower.includes("decay")
            ? "Protect"
            : "Grow";

    const effort: V4OpportunityItem["effort"] =
      o.effort === "LOW" ? "Easy" : o.effort === "HIGH" ? "Hard" : "Medium";

    const sureness: V4OpportunityItem["sureness"] =
      o.confidence === "HIGH"
        ? "Sure"
        : o.confidence === "MEDIUM"
          ? "Likely"
          : "Worth checking";

    return {
      id: o.id,
      lane,
      title: o.title,
      metricValue: Math.round(o.scoreBreakdown.finalScore),
      metricLabel: "priority score",
      effort,
      sureness,
      href: `/sites/${siteId}/insights/opportunity/${o.id}`,
      status: o.status,
    };
  });

  const items: V4OpportunityItem[] = [...ruleFindings, ...oppItems].map((it) => ({
    ...it,
    href: it.href.includes("days=")
      ? it.href
      : `${it.href}${it.href.includes("?") ? "&" : "?"}days=${days}`,
  }));
  const aiReads = bundle.fourTool.cloudflare.metrics.aiBotRequests;
  const aiYield = aiReads > 0 ? ((bundle.aiVisitorsTotal / aiReads) * 1000).toFixed(1) : "0.0";
  const orgSess =
    bundle.fourTool.ga4.metrics.organicSessions || bundle.fourTool.ga4.metrics.totalSessions;
  const trackingRatio =
    bundle.overview.current.clicks > 0
      ? (orgSess / bundle.overview.current.clicks).toFixed(2)
      : "—";

  return (
    <div className="space-y-4">
      <ClientTopBar {...bundle.topBar} />
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h2 className="font-serif-display text-[26px] text-[#141413]">
            Ranked actions &amp; Vyuh-only insights
          </h2>
          <p className="text-[13px] text-[#5C5B55]">
            {items.length} cross-source findings across Search, Analytics, Bing, and Cloudflare.
          </p>
        </div>
      </div>

      {/* Vyuh-only Cross-Source Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          { label: "SEO / AEO / GEO", value: `${bundle.visibilityScores.seo} / ${bundle.visibilityScores.aeo} / ${bundle.visibilityScores.geo}`, sub: "Vyuh composite / 100" },
          { label: "AI read-to-visit yield", value: `${aiYield}`, sub: "visits per 1K AI reads" },
          { label: "Tracking ratio", value: `${trackingRatio}×`, sub: "target 0.7–1.3×" },
          { label: "404s with traffic", value: String(bundle.fourTool.ga4.notFoundPagesCount), sub: "active GA4 404 URLs" },
          { label: "Page silos", value: String(bundle.topics.length), sub: "grouped URL clusters" },
          { label: "Findings ready", value: String(items.length), sub: "deduplicated actions" },
        ].map((m) => (
          <div
            key={m.label}
            className="bg-white border border-[#E7E3DA] rounded-[18px] p-3 flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="font-mono-label text-[10px] uppercase text-[#6B6A64] truncate">
                {m.label}
              </span>
              <span className="font-mono-label text-[9px] text-[#7357E8] shrink-0">Vyuh</span>
            </div>
            <div className="mt-1.5 font-doto text-[20px] font-black leading-none text-[#141413]">
              {m.value}
            </div>
            <div className="mt-1.5 font-mono-label text-[10px] text-[#6B6A64] truncate">
              {m.sub}
            </div>
          </div>
        ))}
      </div>

      <V4InsightsBoard siteId={siteId} items={items} />

      {/* Closed Accordion: All Checks, Anomalies & Tests Evaluated by Vyuh */}
      {(() => {
        const triggeredIds = new Set(ruleFindings.map((r) => r.ruleId));
        const allEvaluatedChecks = [
          { id: "R01-01", name: "Search impression expansion", area: "Search & CTR", source: "GSC", metric: `${bundle.overview.current.impressions.toLocaleString("en-US")} impressions` },
          { id: "R02-01", name: "Striking-distance queries (pos 4–10)", area: "Rankings", source: "GSC", metric: `${bundle.rankBuckets.p4_10} queries` },
          { id: "R02-02", name: "Page-two opportunities (pos 11–20)", area: "Rankings", source: "GSC", metric: `${bundle.rankBuckets.p11_20} queries` },
          { id: "R03-02", name: "High impressions with 0 clicks", area: "Search & CTR", source: "GSC", metric: `${bundle.keywords.rows.filter((q) => q.impressions >= 100 && q.clicks === 0).length} queries` },
          { id: "R06-01", name: "Pages losing 20%+ Google clicks", area: "Content Decay", source: "GSC", metric: `${bundle.pages.topPages.filter((p) => p.previousClicks >= 10 && p.clicks < p.previousClicks * 0.8).length} pages` },
          { id: "V-SEO-02", name: "Declining page group (silo) detection", area: "Silos", source: "GSC × Silos", metric: `${bundle.topics.length} silos checked` },
          { id: "V-SEO-01", name: "Local & near-me demand gaps", area: "Local SEO", source: "GSC", metric: `${bundle.keywords.rows.filter((q) => /\b(near me|city|india|dealer|store)\b/i.test(q.query)).length} queries` },
          { id: "R13-01", name: "Top-3 URL click concentration risk", area: "Risk", source: "GSC", metric: `${bundle.pages.topPages.slice(0, 3).reduce((s, p) => s + p.clicks, 0)} top-3 clicks` },
          { id: "R07-03", name: "High-traffic pages with 0 conversions", area: "CRO", source: "GA4", metric: bundle.fourTool.ga4.metrics.keyEvents > 0 ? `${bundle.fourTool.ga4.topLandingPages.filter((p) => p.sessions >= 100 && p.keyEvents === 0).length} pages` : "GA4 keyEvents not configured" },
          { id: "R07-04", name: "High-converting pages needing traffic", area: "CRO", source: "GA4", metric: `${bundle.fourTool.ga4.topLandingPages.filter((p) => p.sessions >= 10 && p.sessions < 1000 && p.keyEvents > 0).length} pages` },
          { id: "V-TECH-01", name: "Active 404 landing pages receiving visitors", area: "Technical", source: "GA4", metric: `${bundle.fourTool.ga4.notFoundPagesCount} 404 URLs` },
          { id: "R08-01", name: "GSC clicks vs GA4 organic tracking ratio", area: "Data Health", source: "GSC × GA4", metric: `${trackingRatio}×` },
          { id: "V-CRO-01", name: "Buy-intent commercial search share", area: "Commercial", source: "GSC × Classifier", metric: `${bundle.intentCounts.Buy ?? 0} buy clicks` },
          { id: "R09-04", name: "Bing-only winning queries", area: "Bing & GEO", source: "Bing × GSC", metric: `${bundle.fourTool.bing.topQueries.length} Bing queries` },
          { id: "V-GEO-01", name: "Google-ranked pages missing from Bing / ChatGPT", area: "Bing & GEO", source: "GSC × Bing", metric: `${bundle.connections.bingConnected ? "Checked" : "Bing not connected"}` },
          { id: "R10-01", name: "Pages returning 4xx/5xx errors to bots", area: "Crawl Health", source: "Cloudflare", metric: bundle.connections.cfConnected ? `${bundle.cfUrlStats.filter((u) => u.statusCode >= 400).length} error URLs` : "Cloudflare not connected" },
          { id: "R12-01", name: "AI assistant referral traffic", area: "AI Visibility", source: "GA4", metric: `${bundle.aiVisitorsTotal} AI visits` },
          { id: "V-GEO-02", name: "AI read-to-visit yield per 1,000 reads", area: "AI Visibility", source: "CF × GA4", metric: bundle.connections.cfConnected ? `${aiYield} visits / 1K` : "Cloudflare not connected" },
          { id: "V-AEO-01", name: "AI Overview squeeze (rank held, CTR fell 25%+)", area: "AEO", source: "GSC", metric: `${bundle.keywords.rows.filter((q) => q.weightedPosition <= 10 && q.previousClicks >= 5 && q.clicks < q.previousClicks * 0.75).length} queries` },
          { id: "V-AEO-02", name: "Question-style searches for Prompt Library", area: "AEO", source: "GSC × Prompts", metric: `${bundle.keywords.rows.filter((q) => q.query.split(/\s+/).length >= 5 || /^(what|how|why|when|where|who|which)\b/i.test(q.query)).length} questions` },
        ];
        const triggeredCount = allEvaluatedChecks.filter((c) => triggeredIds.has(c.id)).length;

        return (
          <details className="group bg-[#FAF9F5] border border-[#E7E3DA] rounded-[20px] overflow-hidden">
            <summary className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 cursor-pointer list-none hover:bg-[#F5F3EE] transition-colors">
              <div className="flex items-center gap-2.5">
                <span className="h-2 w-2 rounded-full bg-[#6B6A64] group-open:bg-[#141413]" />
                <span className="text-[13px] font-medium text-[#3D3C38]">
                  All checks, anomalies &amp; tests evaluated by Vyuh
                </span>
                <span className="font-mono-label text-[11px] text-[#6B6A64]">
                  {allEvaluatedChecks.length} checks run · {triggeredCount} surfaced above for your team
                </span>
              </div>
              <span className="font-mono-label text-[11px] text-[#5C5B55] group-open:hidden">
                Show all checks ↓
              </span>
              <span className="font-mono-label text-[11px] text-[#5C5B55] hidden group-open:inline">
                Hide checks ↑
              </span>
            </summary>

            <div className="p-4 pt-2 border-t border-[#E7E3DA] grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {allEvaluatedChecks.map((chk) => {
                const isTriggered = triggeredIds.has(chk.id);
                return (
                  <div
                    key={chk.id}
                    className="bg-white/80 border border-[#E7E3DA] rounded-[16px] p-3 flex flex-col justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
                          {chk.area} · {chk.source}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono-label text-[10px] ${
                            isTriggered
                              ? "bg-[#FEF3C7] text-[#92400E]"
                              : "bg-[#F5F3EE] text-[#5C5B55]"
                          }`}
                        >
                          {isTriggered ? "Surfaced" : "Passed"}
                        </span>
                      </div>
                      <div className="mt-1.5 text-[12px] font-medium text-[#141413] leading-snug">
                        {chk.name}
                      </div>
                    </div>
                    <div className="font-mono-label text-[11px] text-[#5C5B55] pt-1.5 border-t border-[#F1EDE4]">
                      {chk.metric}
                    </div>
                  </div>
                );
              })}
            </div>
          </details>
        );
      })()}
    </div>
  );
}
