import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { V4KpiTile } from "@/components/v4/primitives";

export const dynamic = "force-dynamic";

export default async function DataChecksPage() {
  const user = await getCurrentUser();

  const [sites, connections] = await Promise.all([
    prisma.site.findMany({
      where: { clientId: { in: user.authorizedClientIds } },
      include: { client: true },
      orderBy: { hostname: "asc" },
    }),
    prisma.sourceConnection.findMany({
      where: {
        orgId: user.orgId,
        provider: { in: ["GOOGLE", "BING", "CLOUDFLARE", "GOOGLE_SEARCH_CONSOLE"] },
      },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  const healthyCount = connections.filter((c) => c.status === "CONNECTED").length;
  const issueCount = connections.filter((c) => c.status !== "CONNECTED").length;

  return (
    <div className="space-y-5">
      <div>
        <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
          SETUP · E33 DATA INTEGRITY &amp; FRESHNESS
        </div>
        <h1 className="font-serif-display text-[34px] leading-tight text-[#141413]">
          Data checks
        </h1>
        <p className="text-[14px] text-[#5C5B55] mt-0.5">
          Source connection health, sync freshness, and E33 gate readiness across all authorized clients.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <V4KpiTile label="Properties" value={String(sites.length)} source="combined" />
        <V4KpiTile label="Healthy logins" value={String(healthyCount)} source="gsc" />
        <V4KpiTile label="Needs reconnect" value={String(issueCount)} source="cloudflare" />
        <V4KpiTile label="E33 gates" value="5 / 5" source="ai" subtitle="Active on all cards" />
      </div>

      <div className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E7E3DA] flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[#141413]">
            Property source status
          </h2>
          <Link href="/connect" className="font-mono-label text-[11px] text-[#3B6FD8] hover:underline">
            Manage connections →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-[#FAF9F5] border-b border-[#E7E3DA] font-mono-label text-[11px] uppercase text-[#6B6A64]">
              <tr>
                <th className="py-2.5 px-4 text-left">Client</th>
                <th className="py-2.5 px-4 text-left">GSC</th>
                <th className="py-2.5 px-4 text-left">GA4</th>
                <th className="py-2.5 px-4 text-left">Bing</th>
                <th className="py-2.5 px-4 text-left">Cloudflare</th>
                <th className="py-2.5 px-4 text-right">Last update</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EDE4]">
              {sites.map((s) => (
                <tr key={s.id} className="hover:bg-[#FAF9F5]">
                  <td className="py-2.5 px-4 font-medium text-[#141413]">
                    <Link href={`/sites/${s.id}`} className="hover:underline">
                      {s.client.name}
                    </Link>
                  </td>
                  <td className="py-2.5 px-4 font-mono-label text-[11px]">
                    {s.gscProperty ? "Connected" : "—"}
                  </td>
                  <td className="py-2.5 px-4 font-mono-label text-[11px]">
                    {s.ga4Property ? "Connected" : "—"}
                  </td>
                  <td className="py-2.5 px-4 font-mono-label text-[11px]">
                    {s.bingProperty ? "Connected" : "—"}
                  </td>
                  <td className="py-2.5 px-4 font-mono-label text-[11px]">
                    {s.logServerType ? "Connected" : "—"}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-label text-[11px] text-[#5C5B55]">
                    {s.lastSyncAt ? s.lastSyncAt.toISOString().slice(0, 10) : "Never"}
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
