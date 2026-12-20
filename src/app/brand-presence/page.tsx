import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getFeatureFlags } from "@/lib/feature-flags";
import { getBrandPresenceFull } from "@/lib/semantic/brand-presence";
import { verifySocialProfileAction } from "@/app/actions";
import { GbpTrendChart } from "@/components/GbpTrendChart";
import { GbpReplyWorkflow } from "@/components/GbpReplyWorkflow";
import { formatNumber } from "@/lib/utils";

export const dynamic = "force-dynamic";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Globe,
  MapPin,
  MessageSquare,
  Star,
} from "lucide-react";

export default async function BrandPresencePage({
  searchParams,
}: {
  searchParams: Promise<{ clientId?: string }>;
}) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  const flags = getFeatureFlags();

  const clients = await prisma.client.findMany({
    where: { id: { in: user.authorizedClientIds } },
    orderBy: { name: "asc" },
  });

  const selectedClient =
    clients.find((c) => c.id === sp.clientId) ?? clients[0];

  if (!selectedClient) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
        No authorized clients available.
      </div>
    );
  }

  const data = await getBrandPresenceFull(user, selectedClient.id);
  const canEditRules = user.permissions.has("edit_rules");
  const canManageGbp = user.permissions.has("manage_gbp");
  const canPublishReplies = user.permissions.has("publish_replies");

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Brand Presence
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Google Business Profile historical trends, O+ derived sentiment & response
            SLA + SERP-only Social Intelligence.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {clients.map((c) => (
            <Link
              key={c.id}
              href={`/brand-presence?clientId=${c.id}`}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                c.id === selectedClient.id
                  ? "bg-teal-600 text-white border-teal-600"
                  : "bg-white text-slate-700 border-slate-200 hover:border-teal-400"
              }`}
            >
              {c.name}
            </Link>
          ))}
        </div>
      </div>

      {/* GBP Section */}
      {flags.gbpIntelligence && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <MapPin className="h-4 w-4 text-teal-600" />
              Google Business Profile — Multi-Location Roll-Up & Historical Sentiment
            </h2>
            {data.gbp.earliestCoverageStartDate && (
              <span className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full">
                Captured history starts {data.gbp.earliestCoverageStartDate} (pre-connection
                periods not fabricated)
              </span>
            )}
          </div>

          {data.gbp.locations.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-slate-500">
              No verified GBP locations connected for {selectedClient.name}.
            </div>
          ) : (
            <>
              {/* Roll-up KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Locations</div>
                  <div className="text-2xl font-semibold tabular-nums mt-1">
                    {data.gbp.rollup.locationCount}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Weighted Rating</div>
                  <div className="text-2xl font-semibold tabular-nums mt-1 flex items-center gap-1">
                    <Star className="h-4 w-4 fill-amber-500 text-amber-500" />
                    {data.gbp.rollup.weightedAvgRating.toFixed(2)}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Total Reviews</div>
                  <div className="text-2xl font-semibold tabular-nums mt-1">
                    {formatNumber(data.gbp.rollup.totalReviews)}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Response Coverage</div>
                  <div className="text-2xl font-semibold tabular-nums text-teal-700 mt-1">
                    {data.gbp.rollup.latestResponseCoveragePct}%
                  </div>
                  <div className="text-[11px] text-rose-700">
                    {data.gbp.rollup.totalUnanswered} unanswered
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500">Median Response SLA</div>
                  <div className="text-2xl font-semibold tabular-nums mt-1">
                    {data.gbp.rollup.latestMedianResponseHours}h
                  </div>
                  <div className="text-[11px] text-slate-400">
                    createTime → replyUpdateTime
                  </div>
                </div>
              </div>

              {/* Historical Monthly Sentiment & Rating Trend Chart */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Monthly Review Volume, O+ Derived Sentiment Mix & Weighted Rating
                    </h3>
                    <p className="text-xs text-slate-500">
                      Model version: <code>o-plus-sentiment-v1.2</code> (independent of star
                      rating)
                    </p>
                  </div>
                </div>
                <GbpTrendChart data={data.gbp.monthlyTrends} />
              </div>

              {/* Multi-Location Comparison Table */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
                  Location Comparison & Response Operations
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                        <th className="py-2.5 px-4">Location</th>
                        <th className="py-2.5 px-3 text-right">Rating</th>
                        <th className="py-2.5 px-3 text-right">Reviews</th>
                        <th className="py-2.5 px-3 text-right">Unanswered</th>
                        <th className="py-2.5 px-3 text-right">Coverage</th>
                        <th className="py-2.5 px-3 text-right">Median SLA</th>
                        <th className="py-2.5 px-4 text-right">Views (28d)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.gbp.locations.map((loc) => (
                        <tr key={loc.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-slate-900">
                              {loc.locationName}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {loc.region} · {loc.storeCode} · Since {loc.coverageStartDate}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                            {loc.currentRating.toFixed(1)}★
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {formatNumber(loc.totalReviews)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-rose-700">
                            {loc.unansweredCount}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-teal-700 font-medium">
                            {loc.responseCoveragePct}%
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">
                            {loc.medianResponseHours}h
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums">
                            {formatNumber(loc.profileViews28d)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Review Queue + Approval-Gated Reply Workflow */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <MessageSquare className="h-4 w-4 text-teal-600" />
                  Review Response Queue & Sentiment Triage
                </div>
                <div className="space-y-3">
                  {data.gbp.locations.flatMap((loc) =>
                    loc.reviews.map((r) => (
                      <div
                        key={r.id}
                        className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/60 text-xs space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              {r.rating}★ · {r.reviewerLabel}
                            </span>
                            <span className="text-slate-400">· {loc.locationName}</span>
                            {r.analysis && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  r.analysis.sentiment === "POSITIVE"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : r.analysis.sentiment === "NEGATIVE"
                                      ? "bg-rose-100 text-rose-800"
                                      : "bg-amber-100 text-amber-800"
                                }`}
                              >
                                O+ Sentiment: {r.analysis.sentiment} (
                                {Math.round(r.analysis.confidence * 100)}%)
                              </span>
                            )}
                            {r.analysis?.ratingSentimentDisagreement && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 text-indigo-800">
                                <AlertCircle className="h-3 w-3" /> Rating–Sentiment
                                Disagreement
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="text-slate-700 leading-relaxed">{r.comment}</p>
                        <GbpReplyWorkflow
                          reviewSnapshotId={r.id}
                          clientName={selectedClient.name}
                          rating={r.rating}
                          comment={r.comment}
                          existingReply={r.replyText}
                          initialDraft={r.replyDraft?.draftText ?? null}
                          canManageGbp={canManageGbp}
                          canPublishReplies={canPublishReplies}
                        />
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Social SERP Intelligence (SERP-only) */}
      {flags.socialSerp && (
        <div className="space-y-4 pt-4 border-t border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Globe className="h-4 w-4 text-teal-600" />
              Social SERP Intelligence & Brand SERP Map (SERP-Only)
            </h2>
            <span className="text-[11px] text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
              No social OAuth · Observed Google SERP results only
            </span>
          </div>

          {/* Brand SERP Map */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
              Brand SERP Map (Co-Appearing Brand Assets by Query)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                    <th className="py-2.5 px-4">Tracked Brand Query</th>
                    <th className="py-2.5 px-3">Website</th>
                    <th className="py-2.5 px-3">Knowledge Panel</th>
                    <th className="py-2.5 px-3">Local Pack / GBP</th>
                    <th className="py-2.5 px-4">Confirmed Social Profiles</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.socialSerp.brandSerpMap.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-5 text-center text-slate-400">
                        No tracked brand SERP observations yet.
                      </td>
                    </tr>
                  ) : (
                    data.socialSerp.brandSerpMap.map((row) => (
                      <tr key={row.query}>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">
                          {row.query}
                        </td>
                        <td className="py-2.5 px-3">
                          {row.hasWebsite ? (
                            <span className="text-emerald-700 font-semibold">
                              Present (#{row.websitePos})
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {row.hasKnowledgePanel ? (
                            <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 font-medium">
                              Present
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {row.hasLocalPack ? (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 font-medium">
                              Present
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          {row.socialProfiles.length === 0 ? (
                            <span className="text-amber-700 font-medium">
                              None observed (Gap)
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {row.socialProfiles.map((sp, i) => (
                                <span
                                  key={i}
                                  className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-medium"
                                >
                                  {sp.platform} (#{sp.position})
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Opportunities + Discovered Profiles */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                Social SERP Opportunities ({data.socialSerp.opportunities.length})
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {data.socialSerp.opportunities.length === 0 ? (
                  <div className="p-5 text-slate-400">
                    No open brand SERP gaps or unverified candidates.
                  </div>
                ) : (
                  data.socialSerp.opportunities.map((o, idx) => (
                    <div key={idx} className="p-4 space-y-1">
                      <div className="font-semibold text-slate-900">{o.title}</div>
                      <p className="text-slate-600">{o.detail}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">
                Discovered & Verified Social Profiles ({data.socialSerp.profiles.length})
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {data.socialSerp.profiles.map((p) => (
                  <div
                    key={p.id}
                    className="p-4 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        {p.platform} · {p.handle}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {p.discoverySource} · {Math.round(p.confidence * 100)}% confidence
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          p.verificationState === "CONFIRMED_OFFICIAL"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {p.verificationState}
                      </span>
                      {canEditRules &&
                        p.verificationState !== "CONFIRMED_OFFICIAL" && (
                          <form
                            action={async () => {
                              "use server";
                              await verifySocialProfileAction(
                                p.id,
                                "CONFIRMED_OFFICIAL"
                              );
                            }}
                          >
                            <button
                              type="submit"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-teal-600 text-white text-[11px] font-medium hover:bg-teal-700 cursor-pointer"
                            >
                              <CheckCircle2 className="h-3 w-3" /> Confirm
                            </button>
                          </form>
                        )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
