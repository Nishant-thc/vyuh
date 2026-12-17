import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { getSitePromptLibrary } from "@/lib/semantic/prompt-library";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import {
  V4KeywordsPrompts,
  type V4KeywordRow,
  type V4PromptRow,
} from "@/components/v4/V4KeywordsPrompts";

export const dynamic = "force-dynamic";

export default async function SiteKeywordsPage({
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
  const days = Number(sp.days ?? 28) || 28;

  let bundle;
  let promptLib;
  try {
    [bundle, promptLib] = await Promise.all([
      getV4ClientBundle(user, siteId, days),
      getSitePromptLibrary(user, siteId),
    ]);
  } catch {
    notFound();
  }

  const keywordRows: V4KeywordRow[] = bundle.keywords.rows.map((q) => {
    const intent: V4KeywordRow["intent"] = q.isBranded
      ? "Brand"
      : /\b(buy|price|cost|pricing|signup|demo|quote)\b/i.test(q.query)
        ? "Buy"
        : /\b(best|top|vs|versus|compare|review)\b/i.test(q.query)
          ? "Compare"
          : "Learn";

    const queryType = /\bhow to\b/i.test(q.query)
      ? "How-to"
      : /\b(best|top)\b/i.test(q.query)
        ? "Best / Top"
        : /\b(vs|versus|compare)\b/i.test(q.query)
          ? "Comparison"
          : /\b(price|cost)\b/i.test(q.query)
            ? "Price"
            : /\bwhat is\b/i.test(q.query)
              ? "What is"
              : "General";

    return {
      query: q.query,
      brand: q.isBranded ? "Brand" : "Non-brand",
      intent,
      queryType,
      topic: bundle.topics[0]?.label ?? "General",
      clicks: q.clicks,
      previousClicks: q.previousClicks,
      impressions: q.impressions,
      position: q.weightedPosition,
    };
  });

  const promptRows: V4PromptRow[] = (promptLib?.items ?? []).map((p) => ({
    id: p.id,
    prompt: p.promptText,
    topic: p.topic || "General",
    stage: p.funnelStage || "Awareness",
    sourceQuery: p.sourceQueries[0] ?? "",
    impressions: p.totalImpressions ?? 0,
    targetPage: p.mappedUrl ?? null,
  }));

  return (
    <div className="space-y-4">
      <ClientTopBar {...bundle.topBar} />
      <V4KeywordsPrompts
        siteId={siteId}
        topics={bundle.topics}
        keywords={keywordRows}
        prompts={promptRows}
      />
    </div>
  );
}
