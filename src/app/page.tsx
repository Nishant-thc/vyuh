import { getCurrentUser } from "@/lib/auth/rbac";
import { getAlertsAndChanges, getPortfolioSummary } from "@/lib/semantic/queries";
import { PortfolioView } from "@/components/PortfolioView";
import { DateRangePicker } from "@/components/DateRangePicker";
import { formatRelativeTime } from "@/lib/utils";
import { Info } from "lucide-react";

export default async function PortfolioPage({
  searchParams,
}: {
  searchParams: Promise<{
    days?: string;
    start?: string;
    end?: string;
    compare?: "prev" | "dod" | "wow" | "mom" | "custom";
    cStart?: string;
    cEnd?: string;
  }>;
}) {
  const sp = await searchParams;
  const days = sp.days ? Math.min(480, Math.max(1, Number(sp.days) || 28)) : 28;
  const user = await getCurrentUser();
  const [portfolio, alertData] = await Promise.all([
    getPortfolioSummary(user, {
      days,
      start: sp.start,
      end: sp.end,
      compare: sp.compare,
      compareStart: sp.cStart,
      compareEnd: sp.cEnd,
      includeProvisional: false,
    }),
    getAlertsAndChanges(user, { status: "OPEN", limit: 12 }),
  ]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Portfolio Overview
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Multi-client SEO health scoped to <strong>{user.name}</strong> ({user.role})
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <DateRangePicker defaultDays={days} />
          <div className="flex items-center gap-2 text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2">
            <Info className="h-3.5 w-3.5 text-teal-600 shrink-0" />
            <span>
              <strong>{portfolio.provenance.source}</strong> · Synced{" "}
              {formatRelativeTime(portfolio.provenance.lastSyncAt)} ·{" "}
              <span className="text-amber-700 font-medium">
                Latest 3 provisional days excluded
              </span>
            </span>
          </div>
        </div>
      </div>

      <PortfolioView
        sites={portfolio.sites}
        aggregateSeries={portfolio.aggregateSeries}
        totals={portfolio.totals}
        dateRange={portfolio.provenance.dateRange}
        comparisonRange={portfolio.provenance.comparisonRange}
        openAlerts={alertData.alerts.map((a) => ({
          id: a.id,
          siteId: a.siteId,
          clientName: a.site.client.name,
          hostname: a.site.hostname,
          title: a.title,
          severity: a.severity,
          category: a.category,
        }))}
      />
    </div>
  );
}
