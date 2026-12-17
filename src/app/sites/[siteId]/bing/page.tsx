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
  const { topBar, connections, fourTool, keywords, overview } = data;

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
    </div>
  );
}
