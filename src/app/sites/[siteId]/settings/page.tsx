import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getKeywordIntelligence, getSiteOverview } from "@/lib/semantic/queries";
import { SiteSubNav } from "@/components/SiteSubNav";
import { BrandedKeywordsManager } from "@/components/BrandedKeywordsManager";

export default async function SiteSettingsPage({
  params,
}: {
  params: Promise<{ siteId: string }>;
}) {
  const { siteId } = await params;
  const user = await getCurrentUser();

  let overview;
  let brandedKeywords;
  try {
    [overview, brandedKeywords] = await Promise.all([
      getSiteOverview(user, siteId, { days: 28 }),
      getKeywordIntelligence(user, siteId, {
        days: 28,
        branded: "BRANDED",
        limit: 30,
      }),
    ]);
  } catch {
    notFound();
  }

  const buckets = await prisma.keywordBucket.findMany({
    where: { clientId: overview.site.clientId },
    orderBy: { priority: "asc" },
  });

  const terms = overview.site.brandedTerms;
  const matchedQueries = brandedKeywords.rows.map((r) => {
    const match =
      terms.find((t) => r.query.toLowerCase().includes(t.toLowerCase())) ??
      terms[0] ??
      "brand";
    return { query: r.query, matchedBy: match, clicks: r.clicks };
  });

  const brandBook = overview.site.brandBook as {
    summary?: string;
    audience?: string;
    competitors?: string[];
  };

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={overview.site.clientName}
        hostname={overview.site.hostname}
        gscProperty={overview.site.gscProperty}
        openAlertsCount={overview.openAlerts.length}
        activeTab="settings"
      />

      <BrandedKeywordsManager
        clientId={overview.site.clientId}
        siteId={siteId}
        initialTerms={terms}
        canEdit={user.permissions.has("edit_rules")}
        matchedQueries={matchedQueries}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Keyword Buckets */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Keyword Buckets (Ordered First-Match-Wins)
          </h2>
          <div className="space-y-2.5 text-xs">
            {buckets.map((b) => {
              const patterns = JSON.parse(b.rulesJson) as string[];
              return (
                <div
                  key={b.id}
                  className="p-3 rounded-lg border border-slate-100 bg-slate-50/70"
                >
                  <div className="flex items-center justify-between font-semibold text-slate-800">
                    <span>
                      #{b.priority} · {b.name}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {patterns.map((p) => (
                      <span
                        key={p}
                        className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] text-slate-600"
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Brand Book */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
          <h2 className="text-sm font-semibold text-slate-900">Brand Book</h2>
          <div>
            <div className="text-slate-400 font-medium">Summary</div>
            <p className="text-slate-700 mt-0.5">
              {brandBook.summary ?? "No brand summary configured."}
            </p>
          </div>
          <div>
            <div className="text-slate-400 font-medium">Target Audience</div>
            <p className="text-slate-700 mt-0.5">
              {brandBook.audience ?? "Not specified."}
            </p>
          </div>
          <div>
            <div className="text-slate-400 font-medium">Competitors</div>
            <div className="flex flex-wrap gap-1.5 mt-1">
              {(brandBook.competitors ?? []).map((c) => (
                <span
                  key={c}
                  className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium"
                >
                  {c}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
