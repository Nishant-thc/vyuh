import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getFourToolPortfolioOverview } from "@/lib/semantic/four-tools";
import { V4Card, V4KpiTile } from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";
import { V4RankedBars } from "@/components/v4/charts";

export const dynamic = "force-dynamic";

export default async function AgencyAiVisibilityPage() {
  const user = await getCurrentUser();
  const fourTool = await getFourToolPortfolioOverview(user, { days: 28 });

  const cf = fourTool.cloudflare;
  const ga4 = fourTool.ga4;

  return (
    <div className="space-y-5">
      <div>
        <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
          AGENCY · GEO &amp; AI VISIBILITY
        </div>
        <h1 className="font-serif-display text-[34px] leading-tight text-[#141413]">
          AI Visibility
        </h1>
        <p className="text-[14px] text-[#5C5B55] mt-0.5">
          Portfolio-wide AI bot fetches and identifiable AI referral traffic across authorized clients.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <V4KpiTile
          label="AI bot reads"
          value={formatCompact(cf.metrics.aiBotRequests)}
          deltaPct={cf.deltas.requestsPct}
          source="ai"
        />
        <V4KpiTile
          label="Total bot hits"
          value={formatCompact(cf.metrics.totalBotRequests)}
          source="cloudflare"
        />
        <V4KpiTile
          label="GA4 visitors"
          value={formatCompact(ga4.metrics.totalSessions)}
          deltaPct={ga4.deltas.sessionsPct}
          source="ga4"
        />
        <V4KpiTile
          label="Sign-ups"
          value={formatCompact(ga4.metrics.keyEvents)}
          deltaPct={ga4.deltas.keyEventsPct}
          source="ga4"
        />
      </div>

      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-6">
          <V4Card title="AI & crawler bot activity" source="cloudflare">
            {cf.botBreakdown.length > 0 ? (
              <V4RankedBars
                barColor="#7357E8"
                rows={cf.botBreakdown.slice(0, 8).map((b) => ({
                  label: b.botFamily,
                  value: b.requests,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                Connect Cloudflare on client properties to track verified AI bot reads.
              </div>
            )}
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-6">
          <V4Card title="Acquisition channels across portfolio" source="ga4">
            {ga4.channels.length > 0 ? (
              <V4RankedBars
                barColor="#E07B2C"
                rows={ga4.channels.slice(0, 6).map((c) => ({
                  label: c.name,
                  value: c.sessions,
                  displayValue: `${formatCompact(c.sessions)} visits · ${c.keyEvents} sign-ups`,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                No GA4 channel data synced yet.
              </div>
            )}
          </V4Card>
        </div>
      </div>

      <div className="text-[12px] text-[#5C5B55]">
        Select a client in{" "}
        <Link href="/clients" className="underline text-[#141413]">
          Clients
        </Link>{" "}
        to inspect its 4-layer AI / LLM breakdown.
      </div>
    </div>
  );
}
