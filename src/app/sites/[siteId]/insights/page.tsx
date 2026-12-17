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

  const items: V4OpportunityItem[] = [...ruleFindings, ...oppItems];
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
    </div>
  );
}
