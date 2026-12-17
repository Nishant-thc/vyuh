import Link from "next/link";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getPortfolioSummary } from "@/lib/semantic/queries";
import { DeltaChip } from "@/components/v4/primitives";
import { formatCompact } from "@/components/v4/format";

export const dynamic = "force-dynamic";

export default async function BenchmarksPage() {
  const user = await getCurrentUser();
  const portfolio = await getPortfolioSummary(user, { days: 28, includeProvisional: true });
  const sufficientPeers = portfolio.sites.length >= 5;

  return (
    <div className="space-y-5">
      <div>
        <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
          AGENCY · PEER BENCHMARKS
        </div>
        <h1 className="font-serif-display text-[34px] leading-tight text-[#141413]">
          Benchmarks
        </h1>
        <p className="text-[14px] text-[#5C5B55] mt-0.5">
          Adjusted comparisons across {portfolio.sites.length} authorized properties. Peer percentile ranking requires at least 5 comparable clients.
        </p>
      </div>

      {!sufficientPeers && (
        <div className="bg-[#ECEAE3] border border-dashed border-[#CFC9BC] rounded-[22px] p-5 text-[13px] text-[#3D3C38]">
          <strong>Percentile ranking hidden:</strong> Fewer than 5 comparable clients ({portfolio.sites.length} currently authorized). Showing raw period metrics instead of peer rankings to prevent false benchmarks (FS09).
        </div>
      )}

      <div className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[11px] uppercase text-[#6B6A64]">
              <tr>
                <th className="py-3 px-4 text-left">Client</th>
                <th className="py-3 px-4 text-right">Clicks</th>
                <th className="py-3 px-4 text-right">Growth</th>
                <th className="py-3 px-4 text-right">Click rate</th>
                <th className="py-3 px-4 text-right">Avg position</th>
                <th className="py-3 px-4 text-right">Health</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EDE4]">
              {portfolio.sites.map((s) => (
                <tr key={s.siteId} className="hover:bg-[#FAF9F5]">
                  <td className="py-3 px-4 font-medium text-[#141413]">
                    <Link href={`/sites/${s.siteId}`} className="hover:underline">
                      {s.clientName}
                    </Link>
                  </td>
                  <td className="py-3 px-4 text-right font-mono-label tabular-nums">
                    {formatCompact(s.current.clicks)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <DeltaChip deltaPct={s.clicksDeltaPct} />
                  </td>
                  <td className="py-3 px-4 text-right font-mono-label tabular-nums text-[#5C5B55]">
                    {(s.current.ctr * 100).toFixed(2)}%
                  </td>
                  <td className="py-3 px-4 text-right font-mono-label tabular-nums text-[#5C5B55]">
                    {s.current.weightedPosition > 0
                      ? s.current.weightedPosition.toFixed(1)
                      : "—"}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-label text-[11px]">
                    {s.openAlertsCount === 0 ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#E4F3EA] text-[#17683F]">
                        Healthy
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-[#FBE8E3] text-[#A3301B]">
                        {s.openAlertsCount} alert(s)
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
