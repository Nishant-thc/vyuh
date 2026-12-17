import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getKeywordIntelligence, getSiteOverview } from "@/lib/semantic/queries";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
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
  let bundle;
  try {
    [overview, brandedKeywords, bundle] = await Promise.all([
      getSiteOverview(user, siteId, { days: 28 }),
      getKeywordIntelligence(user, siteId, {
        days: 28,
        branded: "BRANDED",
        limit: 30,
      }),
      getV4ClientBundle(user, siteId, 28),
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
      <ClientTopBar {...bundle.topBar} />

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

      {/* Connected Properties & Client Profile (Pages 20–21) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-[#E7E3DA] rounded-[20px] p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#141413]">Connected properties</h2>
            <a href="/connect" className="font-mono-label text-[11px] text-[#3B6FD8] hover:underline">
              Manage sources →
            </a>
          </div>
          <table className="w-full text-[12px]">
            <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[10px] uppercase text-[#6B6A64]">
              <tr>
                <th className="py-2 px-2.5 text-left">Source</th>
                <th className="py-2 px-2.5 text-left">Property ID</th>
                <th className="py-2 px-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EDE4]">
              {[
                { label: "GSC", prop: bundle.site.gscProperty, ok: bundle.connections.gscConnected },
                { label: "GA4", prop: bundle.site.ga4Property ?? "Not mapped", ok: bundle.connections.ga4Connected },
                { label: "Bing", prop: bundle.site.bingProperty ?? "Not mapped", ok: bundle.connections.bingConnected },
                { label: "Cloudflare", prop: bundle.site.logServerType ?? "Edge logs", ok: bundle.connections.cfConnected },
              ].map((row) => (
                <tr key={row.label}>
                  <td className="py-2 px-2.5 font-semibold text-[#141413]">{row.label}</td>
                  <td className="py-2 px-2.5 font-mono-label text-[11px] text-[#5C5B55] truncate max-w-[220px]">
                    {row.prop}
                  </td>
                  <td className="py-2 px-2.5 text-right">
                    <span className={row.ok ? "text-[#17683F] font-semibold" : "text-[#92400E]"}>
                      {row.ok ? "Connected" : "Connect"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-[#E7E3DA] rounded-[20px] p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#141413]">Client profile &amp; page groups (silos)</h2>
            <a href="/data-checks" className="font-mono-label text-[11px] text-[#3B6FD8] hover:underline">
              Data checks →
            </a>
          </div>
          <div className="grid grid-cols-2 gap-3 text-[12px]">
            <div>
              <span className="text-[#6B6A64]">Industry</span>
              <div className="font-semibold text-[#141413]">{bundle.site.client.industry || "General"}</div>
            </div>
            <div>
              <span className="text-[#6B6A64]">Currency</span>
              <div className="font-semibold text-[#141413]">
                {/\.in\b|nayara|mgmotor/i.test(bundle.site.hostname) ? "INR (₹)" : "USD ($)"}
              </div>
            </div>
          </div>
          <div className="pt-2 border-t border-[#F1EDE4]">
            <div className="text-[#6B6A64] mb-1.5">Detected URL silos ({bundle.topics.length})</div>
            <div className="flex flex-wrap gap-1.5">
              {bundle.topics.slice(0, 8).map((t) => (
                <span key={t.label} className="px-2.5 py-0.5 rounded-full bg-[#FAF9F5] border border-[#E7E3DA] text-[11px] text-[#141413]">
                  /{t.label.toLowerCase()} ({t.pageCount} pages)
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
