import Link from "next/link";
import type { UnifiedSiteIntelligence } from "@/lib/semantic/unified-intelligence";
import { V4Card } from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";

export function CrossSourceIntelligenceSection({
  data,
}: {
  data: UnifiedSiteIntelligence;
}) {
  const { siteId, days, connections, gscGa4Funnel, gscBingParity, cloudflareEdge, aiGeoLoop } = data;
  const daysParam = days !== 28 ? `&days=${days}` : "";

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 pt-1">
        <div>
          <div className="font-mono-label text-[10px] uppercase tracking-[0.08em] text-[#6B6A64]">
            CROSS-SOURCE INTELLIGENCE · GSC + GA4 + BING + CLOUDFLARE
          </div>
          <h3 className="font-serif-display text-[20px] text-[#141413]">
            Unified 4-Source Diagnostics
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-label text-[#5C5B55]">
          <span className={connections.gsc ? "text-[#2E9E66]" : "text-[#9A9890]"}>
            ● GSC {connections.gsc ? "Live" : "Off"}
          </span>
          <span className={connections.ga4 ? "text-[#2E9E66]" : "text-[#9A9890]"}>
            ● GA4 {connections.ga4 ? "Live" : "Off"}
          </span>
          <span className={connections.bing ? "text-[#2E9E66]" : "text-[#9A9890]"}>
            ● Bing {connections.bing ? "Live" : "Off"}
          </span>
          <span className={connections.cloudflare ? "text-[#2E9E66]" : "text-[#9A9890]"}>
            ● Cloudflare {connections.cloudflare ? "Live" : "Off"}
          </span>
        </div>
      </div>

      {/* Row A: GSC+GA4 Funnel + AI/GEO Attribution Loop */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-7">
          <V4Card
            title="Search → Revenue Funnel & Page Leaks"
            source="combined"
            rightSlot={
              <span className="font-mono-label text-[11px] text-[#5C5B55]">
                GA4/GSC ratio:{" "}
                <strong className="text-[#141413]">
                  {gscGa4Funnel.trackingRatio !== null ? `${gscGa4Funnel.trackingRatio}×` : "—"}
                </strong>
              </span>
            }
            footerText={
              !connections.ga4HasKeyEvents && connections.ga4
                ? "GA4 keyEvents not configured globally — zero-conversion leak alerts suppressed"
                : "Click any URL to open 360° GSC + GA4 + Bing + Cloudflare diagnostics"
            }
          >
            {gscGa4Funnel.topFunnelPages.length > 0 ? (
              <div className="space-y-2.5">
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px]">
                    <thead>
                      <tr className="border-b border-[#EFECE4] text-left font-mono-label text-[10px] uppercase text-[#6B6A64]">
                        <th className="pb-1.5 pr-2">URL</th>
                        <th className="pb-1.5 px-2 text-right">GSC Clicks</th>
                        <th className="pb-1.5 px-2 text-right">Pos</th>
                        <th className="pb-1.5 px-2 text-right">GA4 Org</th>
                        <th className="pb-1.5 pl-2 text-right">Key Events</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F4F1EA]">
                      {gscGa4Funnel.topFunnelPages.slice(0, 6).map((row) => (
                        <tr key={row.path} className="hover:bg-[#FAF8F4]">
                          <td className="py-1.5 pr-2 max-w-[220px] truncate">
                            <Link
                              href={`/sites/${siteId}/page360?url=${encodeURIComponent(row.fullUrl)}${daysParam}`}
                              className="text-[#141413] hover:text-[#3B6FD8] font-medium"
                            >
                              {row.path}
                            </Link>
                            {row.is404 && (
                              <span className="ml-1.5 rounded bg-[#FDECE9] px-1 py-0.5 text-[10px] text-[#B33622]">
                                404
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-right tabular-nums text-[#141413]">
                            {formatCompact(row.gscClicks)}
                          </td>
                          <td className="py-1.5 px-2 text-right tabular-nums text-[#5C5B55]">
                            {row.gscAvgPos > 0 ? row.gscAvgPos.toFixed(1) : "—"}
                          </td>
                          <td className="py-1.5 px-2 text-right tabular-nums text-[#141413]">
                            {formatCompact(row.ga4OrganicSessions || row.ga4Sessions)}
                          </td>
                          <td className="py-1.5 pl-2 text-right tabular-nums text-[#141413]">
                            {connections.ga4HasKeyEvents ? formatCompact(row.ga4KeyEvents) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {(gscGa4Funnel.broken404Leaks.length > 0 || gscGa4Funnel.zeroConversionLeaks.length > 0) && (
                  <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                    {gscGa4Funnel.broken404Leaks.slice(0, 2).map((p) => (
                      <Link
                        key={`404-${p.path}`}
                        href={`/sites/${siteId}/page360?url=${encodeURIComponent(p.fullUrl)}${daysParam}`}
                        className="rounded-md bg-[#FDECE9] px-2 py-1 text-[#B33622] hover:underline"
                      >
                        404 Leak: {p.path} ({formatCompact(p.gscClicks)} GSC clicks)
                      </Link>
                    ))}
                    {gscGa4Funnel.zeroConversionLeaks.slice(0, 2).map((p) => (
                      <Link
                        key={`zc-${p.path}`}
                        href={`/sites/${siteId}/page360?url=${encodeURIComponent(p.fullUrl)}${daysParam}`}
                        className="rounded-md bg-[#FEF5E4] px-2 py-1 text-[#996609] hover:underline"
                      >
                        0-Conv Leak: {p.path} ({formatCompact(p.ga4Sessions)} sessions)
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                Connect GSC and GA4 to see joined Search-to-Revenue funnel metrics.
              </div>
            )}
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-5">
          <V4Card
            title="AI / GEO Attribution Loop"
            source="ai"
            footerText="Cloudflare AI Bots → Bing AI / GSC GenAI Citations → GA4 AI Referral Outcomes"
          >
            <div className="space-y-2.5 text-[12px]">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F4] p-2.5">
                  <div className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
                    1 · CF AI Bots
                  </div>
                  <div className="mt-1 font-doto text-[18px] font-bold text-[#141413]">
                    {connections.cloudflare ? formatCompact(aiGeoLoop.stage1CfAiBots.requests) : "—"}
                  </div>
                  <div className="text-[11px] text-[#5C5B55]">
                    {connections.cloudflare
                      ? `${aiGeoLoop.stage1CfAiBots.blocked4xx5xx} blocked`
                      : "CF not connected"}
                  </div>
                </div>

                <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F4] p-2.5">
                  <div className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
                    2 · AI Citations
                  </div>
                  <div className="mt-1 font-doto text-[18px] font-bold text-[#141413]">
                    {formatCompact(
                      aiGeoLoop.stage2Citations.bingAiCitations +
                        aiGeoLoop.stage2Citations.gscGenAiImpressions
                    )}
                  </div>
                  <div className="text-[11px] text-[#5C5B55]">
                    Bing {formatCompact(aiGeoLoop.stage2Citations.bingAiCitations)} · GSC{" "}
                    {formatCompact(aiGeoLoop.stage2Citations.gscGenAiImpressions)}
                  </div>
                </div>

                <div className="rounded-lg border border-[#EFECE4] bg-[#FAF8F4] p-2.5">
                  <div className="font-mono-label text-[10px] uppercase text-[#6B6A64]">
                    3 · GA4 AI Visits
                  </div>
                  <div className="mt-1 font-doto text-[18px] font-bold text-[#141413]">
                    {connections.ga4 ? formatCompact(aiGeoLoop.stage3Ga4Referral.sessions) : "—"}
                  </div>
                  <div className="text-[11px] text-[#5C5B55]">
                    {connections.ga4HasKeyEvents
                      ? `${formatCompact(aiGeoLoop.stage3Ga4Referral.keyEvents)} conv`
                      : "GA4 referrals"}
                  </div>
                </div>
              </div>

              {aiGeoLoop.stage3Ga4Referral.topSources.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {aiGeoLoop.stage3Ga4Referral.topSources.slice(0, 4).map((s) => (
                    <span
                      key={s.sourceMedium}
                      className="rounded-full border border-[#E3DFD4] bg-white px-2.5 py-0.5 text-[11px] text-[#141413]"
                    >
                      {s.sourceMedium}: <strong>{formatCompact(s.sessions)}</strong>
                    </span>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-[#6B6A64]">
                  No AI assistant referrals recorded in GA4 for this window yet.
                </div>
              )}
            </div>
          </V4Card>
        </div>
      </div>

      {/* Row B: GSC+Bing Dual-Engine Parity + Cloudflare Edge & Crawl Health */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="Dual-Engine Search & Query Gaps"
            source="bing"
            footerText="Queries ranking well on Bing where Google lags or is missing"
          >
            <div className="space-y-2.5 text-[12px]">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-[#EFECE4] p-2.5">
                  <div className="font-mono-label text-[10px] uppercase text-[#3B6FD8]">Google (GSC)</div>
                  <div className="mt-1 font-semibold text-[#141413]">
                    {formatCompact(gscBingParity.gsc.clicks)} clicks ·{" "}
                    {formatCompact(gscBingParity.gsc.impressions)} impr
                  </div>
                  <div className="text-[11px] text-[#5C5B55]">
                    CTR {gscBingParity.gsc.ctrPct}% · Avg pos {gscBingParity.gsc.avgPos || "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-[#EFECE4] p-2.5">
                  <div className="font-mono-label text-[10px] uppercase text-[#128C84]">Bing Webmaster</div>
                  {connections.bing ? (
                    <>
                      <div className="mt-1 font-semibold text-[#141413]">
                        {formatCompact(gscBingParity.bing.clicks)} clicks ·{" "}
                        {formatCompact(gscBingParity.bing.impressions)} impr
                      </div>
                      <div className="text-[11px] text-[#5C5B55]">
                        In index {formatCompact(gscBingParity.bing.inIndex)} · Errors{" "}
                        {formatCompact(gscBingParity.bing.crawlErrors)}
                      </div>
                    </>
                  ) : (
                    <div className="mt-1 text-[11px] text-[#6B6A64]">Bing not connected</div>
                  )}
                </div>
              </div>

              {gscBingParity.queryGaps.length > 0 ? (
                <div className="space-y-1">
                  {gscBingParity.queryGaps.slice(0, 4).map((g) => (
                    <div
                      key={g.query}
                      className="flex items-center justify-between gap-2 rounded bg-[#FAF8F4] px-2.5 py-1 text-[11px]"
                    >
                      <span className="truncate font-medium text-[#141413]">{g.query}</span>
                      <span className="shrink-0 text-[#5C5B55]">
                        Bing #{g.bingPos} · GSC {g.gscPos !== null ? `#${g.gscPos}` : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-[#6B6A64]">
                  {connections.bing
                    ? "No cross-engine query gaps detected in this window."
                    : "Connect Bing Webmaster to unlock Google vs Bing query gap analysis."}
                </div>
              )}
            </div>
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="Edge Reliability, Crawl & Indexation"
            source="cloudflare"
            footerText="Cloudflare edge status + GSC URL Inspection + Bing backlink-weighted issues"
          >
            <div className="space-y-2.5 text-[12px]">
              {connections.cloudflare ? (
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="rounded-lg border border-[#EFECE4] p-2">
                    <div className="text-[10px] font-mono-label uppercase text-[#6B6A64]">Cache Hit</div>
                    <div className="font-semibold text-[#141413]">
                      {cloudflareEdge.cacheHitRatePct}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#EFECE4] p-2">
                    <div className="text-[10px] font-mono-label uppercase text-[#6B6A64]">Edge ms</div>
                    <div className="font-semibold text-[#141413]">
                      {cloudflareEdge.avgEdgeResponseMs}ms
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#EFECE4] p-2">
                    <div className="text-[10px] font-mono-label uppercase text-[#6B6A64]">5xx Edge</div>
                    <div className="font-semibold text-[#141413]">
                      {formatCompact(cloudflareEdge.status5xx)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#EFECE4] p-2">
                    <div className="text-[10px] font-mono-label uppercase text-[#6B6A64]">Bot Blocks</div>
                    <div className="font-semibold text-[#141413]">
                      {formatCompact(cloudflareEdge.blockedBotRequests)}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-[#E3DFD4] px-3 py-2 text-[11px] text-[#6B6A64]">
                  Cloudflare not connected — edge cache, latency, and live bot blocks unavailable.
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5C5B55] pt-0.5">
                <span>
                  GSC URL Inspection:{" "}
                  {gscBingParity.urlInspectionSummary.total > 0
                    ? `${gscBingParity.urlInspectionSummary.pass} PASS · ${gscBingParity.urlInspectionSummary.fail} FAIL`
                    : "No snapshots yet"}
                </span>
                <span>
                  Bing Issues:{" "}
                  {connections.bing
                    ? `${gscBingParity.topBingIssues.length} flagged URLs`
                    : "Bing off"}
                </span>
              </div>
            </div>
          </V4Card>
        </div>
      </div>
    </div>
  );
}
