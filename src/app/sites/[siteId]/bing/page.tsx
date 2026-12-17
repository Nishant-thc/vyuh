import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle } from "@/lib/semantic/v4-client-data";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import {
  V4Card,
  V4KpiTile,
  V4UnavailableCard,
} from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";
import { V4RankedBars,
  V4Scatter,
  V4SplitBar,
} from "@/components/v4/charts";

export const dynamic = "force-dynamic";

export default async function ClientBingPage({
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
  const data = await getV4ClientBundle(user, siteId, days);
  const { topBar, connections, fourTool, keywords, overview, pages, aiVis } = data;

  if (!connections.bingConnected) {
    return (
      <div className="space-y-4">
        <ClientTopBar {...topBar} />
        <V4UnavailableCard title="Bing Webmaster Tools" source="bing" />
      </div>
    );
  }

  const bing = fourTool.bing;
  const bingCtr =
    bing.metrics.impressions > 0
      ? ((bing.metrics.clicks / bing.metrics.impressions) * 100).toFixed(2)
      : "0.00";
  const avgPos =
    bing.topQueries.length > 0
      ? (
          bing.topQueries.reduce((s, q) => s + q.weightedPosition, 0) /
          bing.topQueries.length
        ).toFixed(1)
      : "—";

  const gscMap = new Map(keywords.rows.map((q) => [q.query.toLowerCase(), q]));
  const matchedScatter = bing.topQueries
    .map((bq) => {
      const gq = gscMap.get(bq.query.toLowerCase());
      if (!gq) return null;
      return {
        label: bq.query,
        x: Number(gq.weightedPosition.toFixed(1)),
        y: Number(bq.weightedPosition.toFixed(1)),
        flag: (bq.weightedPosition < gq.weightedPosition ? "good" : "warn") as "good" | "warn",
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const winsOnBing = bing.topQueries
    .filter((bq) => {
      const gq = gscMap.get(bq.query.toLowerCase());
      return !gq || bq.weightedPosition + 3 < gq.weightedPosition;
    })
    .slice(0, 6);

  const bingPageSet = new Set(bing.topPages.map((bp) => bp.pageUrl.replace(/\/+$/, "")));
  const missingFromBing = pages.topPages
    .filter((p) => p.clicks > 0 && !bingPageSet.has(p.pageUrl.replace(/\/+$/, "")))
    .slice(0, 6);

  return (
    <div className="space-y-4">
      <ClientTopBar {...topBar} />

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
        <V4KpiTile
          label="Bing clicks"
          value={formatCompact(bing.metrics.clicks)}
          deltaPct={bing.deltas.clicksPct}
          source="bing"
          href={`/sites/${siteId}/detail/google-vs-bing?days=${days}`}
        />
        <V4KpiTile
          label="Bing impressions"
          value={formatCompact(bing.metrics.impressions)}
          deltaPct={bing.deltas.impressionsPct}
          source="bing"
          href={`/sites/${siteId}/detail/google-vs-bing?days=${days}`}
        />
        <V4KpiTile
          label="Click rate"
          value={`${bingCtr}%`}
          source="bing"
          href={`/sites/${siteId}/detail/google-vs-bing?days=${days}`}
        />
        <V4KpiTile
          label="Avg position"
          value={avgPos}
          source="bing"
          href={`/sites/${siteId}/detail/google-vs-bing?days=${days}`}
        />
        <V4KpiTile
          label="Pages indexed"
          value={formatCompact(bing.metrics.inIndex)}
          deltaPct={bing.deltas.inIndexPct}
          source="bing"
          href={`/sites/${siteId}/detail/google-vs-bing?days=${days}`}
        />
      </div>

      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-5">
          <V4Card
            title="Google vs Bing clicks"
            source="bing"
            href={`/sites/${siteId}/detail/google-vs-bing?days=${days}`}
            footerText="Share of search engine clicks"
          >
            <V4SplitBar
              segments={[
                { label: "Google", value: overview.current.clicks, color: "#3B6FD8" },
                { label: "Bing", value: bing.metrics.clicks, color: "#128C84" },
              ]}
            />
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-7">
          <V4Card
            title="Position comparison (Google vs Bing)"
            source="bing"
            href={`/sites/${siteId}/detail/google-vs-bing?days=${days}`}
            footerText="Green = ranks better on Bing"
          >
            <V4Scatter
              xLabel="Google position"
              yLabel="Bing position"
              source="bing"
              points={matchedScatter}
            />
          </V4Card>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="Wins on Bing, weak on Google"
            source="bing"
            href={`/sites/${siteId}/detail/google-vs-bing?days=${days}`}
            footerText={`${winsOnBing.length} queries`}
          >
            {winsOnBing.length > 0 ? (
              <V4RankedBars
                barColor="#128C84"
                rows={winsOnBing.map((q) => ({
                  label: q.query,
                  value: q.clicks || q.impressions,
                  displayValue: `Bing pos ${q.weightedPosition.toFixed(1)}`,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#6B6A64] py-4">
                No Bing-only winning queries in this window.
              </div>
            )}
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-6">
          <V4Card
            title="Crawl health & issues"
            source="bing"
            href={`/sites/${siteId}/detail/google-vs-bing?days=${days}`}
            footerText={`${bing.metrics.crawlErrors} crawl errors`}
          >
            {bing.issues.length > 0 ? (
              <V4RankedBars
                barColor="#D9442B"
                rows={bing.issues.slice(0, 5).map((i) => {
                  const cleanType = i.issueType
                    .replace(/\s*\(\d{3}\)/g, "")
                    .trim();
                  const label =
                    /robots\.txt/i.test(cleanType)
                      ? cleanType
                      : i.statusCode
                        ? `${cleanType} (${i.statusCode})`
                        : cleanType;
                  return {
                    label: i.url.replace(/^https?:\/\/[^/]+/, "") || "/",
                    value: i.statusCode || 400,
                    displayValue: label,
                    highlight: true,
                  };
                })}
              />
            ) : (
              <div className="text-[12px] text-[#17683F] py-4">
                No Bing crawl errors reported.
              </div>
            )}
          </V4Card>
        </div>
      </div>
      {/* Vyuh-only Bing Row: Missing from Bing / ChatGPT search + Copilot AI citations + Conversion by engine */}
      <div className="grid grid-cols-12 gap-3.5">
        <div className="col-span-12 lg:col-span-5">
          <V4Card
            title="Missing from Bing (and ChatGPT search)"
            source="combined"
            rightSlot={<span className="font-mono-label text-[10px] text-[#6B6A64]">Vyuh-only</span>}
            footerText={`${missingFromBing.length} Google-ranked pages absent from Bing`}
          >
            {missingFromBing.length > 0 ? (
              <V4RankedBars
                barColor="#C98A12"
                rows={missingFromBing.map((p) => ({
                  label: p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/",
                  value: p.clicks,
                  displayValue: `${formatCompact(p.clicks)} Google clicks`,
                }))}
              />
            ) : (
              <div className="text-[12px] text-[#17683F] py-4">
                Top Google-performing pages are covered in Bing.
              </div>
            )}
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-4">
          <V4Card
            title="Copilot / Bing AI citations"
            source="bing"
            footerText="Bing AI performance"
          >
            <div className="py-2 space-y-2">
              <div className="font-doto text-[30px] font-black leading-none text-[#128C84]">
                {formatCompact(aiVis.funnel.totalAiViews)}
              </div>
              <p className="text-[12px] text-[#5C5B55]">
                Total AI-attributed views &amp; Copilot citations tracked for this property.
              </p>
            </div>
          </V4Card>
        </div>

        <div className="col-span-12 lg:col-span-3">
          <V4Card
            title="Conversion by engine"
            source="combined"
            rightSlot={<span className="font-mono-label text-[10px] text-[#6B6A64]">Vyuh-only</span>}
            footerText="GA4 organic vs AI"
          >
            <V4RankedBars
              barColor="#128C84"
              rows={fourTool.ga4.channels
                .filter((c) => /organic|ai|referral/i.test(c.name))
                .slice(0, 3)
                .map((c) => ({
                  label: c.name,
                  value: c.sessions > 0 ? Math.round((c.keyEvents / c.sessions) * 1000) / 10 : 0,
                  displayValue: `${c.sessions > 0 ? ((c.keyEvents / c.sessions) * 100).toFixed(1) : "0.0"}%`,
                }))}
            />
          </V4Card>
        </div>
      </div>
    </div>
  );
}
