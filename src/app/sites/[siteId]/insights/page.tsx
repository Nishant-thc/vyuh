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

  return (
    <div className="space-y-4">
      <ClientTopBar {...bundle.topBar} />
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <h2 className="font-serif-display text-[26px] text-[#141413]">
            Ranked actions
          </h2>
          <p className="text-[13px] text-[#5C5B55]">
            {items.length} verified findings from the VYUH v2 Rule Library (R01–R13) &amp; Opportunity Engine, gated by E33.
          </p>
        </div>
      </div>
      <V4InsightsBoard siteId={siteId} items={items} />
    </div>
  );
}
