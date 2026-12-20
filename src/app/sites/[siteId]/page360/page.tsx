import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { getUnifiedUrl360 } from "@/lib/semantic/unified-intelligence";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { V4Card, V4KpiTile } from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";
import { V4RankedBars, V4TrendChart } from "@/components/v4/charts";

export const dynamic = "force-dynamic";

export default async function Page360View({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string }>;
  searchParams: Promise<{ url?: string; days?: string }>;
}) {
  const [{ siteId }, sp, user] = await Promise.all([
    params,
    searchParams,
    getCurrentUser(),
  ]);
  const days = Number(sp.days ?? 28) || 28;
  const bundle = await getV4ClientBundle(user, siteId, days);
  const targetUrl = sp.url ?? bundle.pages.topPages[0]?.pageUrl ?? "/";
  const u360 = await getUnifiedUrl360(siteId, targetUrl, days);
  const daysParam = days !== 28 ? `&days=${days}` : "";

  return (
    <div className="space-y-4">
      <ClientTopBar {...bundle.topBar} />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link
            href={`/sites/${siteId}${days !== 28 ? `?days=${days}` : ""}`}
            className="inline-flex items-center gap-1.5 text-[12px] text-[#5C5B55] hover:text-[#141413] mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Overview
          </Link>
          <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
            PAGE 360 · GSC + GA4 + BING + CLOUDFLARE
          </div>
          <h2 className="font-serif-display text-[24px] text-[#141413] break-all">
            {u360.targetUrl}
          </h2>
        </div>
        {u360.ga4.is404 && (
          <span className="inline-flex items-center rounded-full bg-[#FDECE9] px-2.5 py-1 text-[11px] font-medium text-[#B33622]">
            GA4 flagged 404 on this path
          </span>
        )}
      </div>

      {/* Quick switcher for top URLs */}
      {bundle.pages.topPages.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-mono-label uppercase text-[#6B6A64] mr-1">Inspect URL:</span>
          {bundle.pages.topPages.slice(0, 6).map((p) => {
            const active = p.pageUrl === u360.targetUrl;
            const short = p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/";
            return (
              <Link
                key={p.pageUrl}
                href={`/sites/${siteId}/page360?url=${encodeURIComponent(p.pageUrl)}${daysParam}`}
                className={`rounded-full border px-2.5 py-0.5 transition-colors ${
                  active
                    ? "border-[#141413] bg-[#141413] text-white"
                    : "border-[#E3DFD4] bg-white text-[#5C5B55] hover:border-[#141413]"
                }`}
              >
                {short.length > 32 ? `${short.slice(0, 30)}…` : short}
              </Link>
            );
          })}
        </div>
      )}

      {/* 6 Tiles spanning all 4 sources */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <V4KpiTile
          label="Google clicks"
          value={formatCompact(u360.gsc.clicks)}
          subtitle={`Pos ${u360.gsc.avgPos || "—"} · ${u360.gsc.ctrPct}% CTR`}
          source="gsc"
        />
        <V4KpiTile
          label="Google impr"
          value={formatCompact(u360.gsc.impressions)}
          subtitle={u360.gsc.genAi.impressions > 0 ? `GenAI ${formatCompact(u360.gsc.genAi.impressions)}` : undefined}
          source="gsc"
        />
        <V4KpiTile
          label="GA4 sessions"
          value={formatCompact(u360.ga4.totalSessions)}
          subtitle={`Org ${formatCompact(u360.ga4.organicSessions)} · AI ${formatCompact(u360.ga4.aiReferralSessions)}`}
          source="ga4"
        />
        <V4KpiTile
          label="Key events"
          value={formatCompact(u360.ga4.keyEvents)}
          subtitle={u360.ga4.revenue > 0 ? `Rev ${formatCompact(u360.ga4.revenue)}` : `Engaged ${formatCompact(u360.ga4.engagedSessions)}`}
          source="ga4"
        />
        <V4KpiTile
          label="Bing clicks"
          value={bundle.connections.bingConnected ? formatCompact(u360.bing.clicks) : "—"}
          subtitle={
            bundle.connections.bingConnected
              ? `Impr ${formatCompact(u360.bing.impressions)} · AI cites ${u360.bing.aiCitations}`
              : "Not connected"
          }
          source="bing"
        />
        <V4KpiTile
          label="Bot reads"
          value={bundle.connections.cfConnected ? formatCompact(u360.cloudflare.totalBotReads) : "—"}
          subtitle={bundle.connections.cfConnected ? `${u360.cloudflare.bots.length} bot families` : "Not connected"}
          source="cloudflare"
        />
      </div>

      {/* Timeline */}
      <V4Card title="Daily Google clicks for this URL" source="gsc">
        <V4TrendChart
          series={u360.gsc.dailySeries.map((d) => ({ date: d.date, primary: d.clicks }))}
          primaryColor="#3B6FD8"
          height={150}
        />
      </V4Card>

      {/* Indexation, Canonicals & Technical Health (GSC Inspection + Bing Issues) */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-6">
          <V4Card title="Google URL Inspection & Canonical State" source="gsc">
            {u360.gsc.inspection ? (
              <div className="grid grid-cols-2 gap-3 text-[12px]">
                <div>
                  <div className="text-[#6B6A64] text-[11px]">Verdict</div>
                  <div className="font-semibold text-[#141413]">{u360.gsc.inspection.verdict}</div>
                </div>
                <div>
                  <div className="text-[#6B6A64] text-[11px]">Robots.txt</div>
                  <div className="font-semibold text-[#141413]">{u360.gsc.inspection.robotsTxtState}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-[#6B6A64] text-[11px]">Coverage state</div>
                  <div className="text-[#141413]">{u360.gsc.inspection.coverageState}</div>
                </div>
                <div className="col-span-2">
                  <div className="text-[#6B6A64] text-[11px]">Declared vs Google Canonical</div>
                  <div className="text-[#141413] break-all">
                    {u360.gsc.inspection.declaredCanonical || "—"} →{" "}
                    <span className="font-medium">{u360.gsc.inspection.googleCanonical || "—"}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-3">
                No URL Inspection snapshot recorded for this URL yet.
              </div>
            )}
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-6">
          <V4Card title="GA4 Channels & Bing Technical Issues" source="combined">
            <div className="space-y-3 text-[12px]">
              <div>
                <div className="font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">
                  GA4 Channel Mix on this URL
                </div>
                {u360.ga4.channels.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {u360.ga4.channels.slice(0, 5).map((c) => (
                      <span
                        key={`${c.channel}-${c.sourceMedium}`}
                        className="rounded border border-[#E3DFD4] bg-[#FAF8F4] px-2 py-1 text-[11px] text-[#141413]"
                      >
                        {c.sourceMedium}: <strong>{formatCompact(c.sessions)}</strong>
                        {c.keyEvents > 0 ? ` · ${c.keyEvents} conv` : ""}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-[#6B6A64]">No GA4 channel breakdown matched this URL path.</div>
                )}
              </div>
              <div>
                <div className="font-mono-label text-[10px] uppercase text-[#6B6A64] mb-1">
                  Bing Crawl Issues on this URL
                </div>
                {u360.bing.issues.length > 0 ? (
                  <ul className="space-y-1">
                    {u360.bing.issues.map((iss, idx) => (
                      <li key={idx} className="text-[#B33622]">
                        {iss.issueType} (HTTP {iss.statusCode}) · {iss.inboundLinks} inbound links
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="text-[#6B6A64]">
                    {bundle.connections.bingConnected
                      ? "No Bing crawl errors flagged on this URL."
                      : "Bing Webmaster not connected."}
                  </div>
                )}
              </div>
            </div>
          </V4Card>
        </div>
      </div>

      {/* Searches & Bots */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-7">
          <V4Card title="Searches bringing clicks" source="gsc">
            {u360.gsc.topQueries.length > 0 ? (
              <V4RankedBars
                barColor="#3B6FD8"
                rows={u360.gsc.topQueries.map((q) => ({
                  label: q.query,
                  value: q.clicks || q.impressions,
                  displayValue: `${q.clicks} clicks · pos ${q.pos.toFixed(1)}`,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                No query × page pairs recorded for this URL yet.
              </div>
            )}
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-5">
          <V4Card title="Bots visiting this URL" source="cloudflare">
            {u360.cloudflare.bots.length > 0 ? (
              <V4RankedBars
                barColor="#C98A12"
                rows={u360.cloudflare.bots.slice(0, 6).map((b) => ({
                  label: b.verified ? `${b.label} · ${b.verified}` : b.label,
                  value: b.requests,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                {bundle.connections.cfConnected
                  ? "No Cloudflare crawler logs recorded for this specific URL."
                  : "Cloudflare not connected for this project."}
              </div>
            )}
          </V4Card>
        </div>
      </div>
    </div>
  );
}
