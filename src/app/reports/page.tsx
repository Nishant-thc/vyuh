import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import {
  createShareLinkAction,
  revokeShareLinkAction,
} from "@/app/actions";
import { ReportBuilderForm } from "@/components/ReportBuilderForm";
import { formatRelativeTime } from "@/lib/utils";
import {
  Download,
  ExternalLink,
  FileBarChart2,
  Link2,
  ShieldOff,
} from "lucide-react";

export default async function ReportsPage() {
  const user = await getCurrentUser();
  const canShareExport = user.permissions.has("share_export");

  const [sites, reports] = await Promise.all([
    prisma.site.findMany({
      where: { clientId: { in: user.authorizedClientIds } },
      include: { client: true },
      orderBy: { hostname: "asc" },
    }),
    prisma.clientReport.findMany({
      where: { clientId: { in: user.authorizedClientIds } },
      include: {
        client: true,
        site: true,
        shareLinks: { orderBy: { createdAt: "desc" } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 flex items-center gap-2">
          <FileBarChart2 className="h-6 w-6 text-teal-600" />
          Client-Branded Reports, Exports & Client Portal
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Generate provenance-backed client reports, download audited CSVs, and publish
          revocable read-only Client Portal links.
        </p>
      </div>

      {/* Quick Provenance-Backed CSV Exports */}
      {canShareExport && sites.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Download className="h-4 w-4 text-teal-600" />
            Direct CSV Exports (with Provenance Headers & Audit Logging)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {sites.map((s) => (
              <div
                key={s.id}
                className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2 text-xs"
              >
                <div className="font-semibold text-slate-900 truncate">
                  {s.client.name}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(["queries", "pages", "alerts"] as const).map((type) => (
                    <a
                      key={type}
                      href={`/api/export?siteId=${s.id}&type=${type}&days=28`}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-slate-200 text-slate-700 hover:border-teal-500 hover:text-teal-700 font-medium capitalize"
                    >
                      <Download className="h-3 w-3" /> {type}
                    </a>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Report Builder */}
      {canShareExport && sites.length > 0 && (
        <ReportBuilderForm
          sites={sites.map((s) => ({
            siteId: s.id,
            label: `${s.client.name} (${s.hostname})`,
          }))}
        />
      )}

      {/* Saved Reports & Share Links */}
      <div className="space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">
          Saved Client Reports & Read-Only Portal Links ({reports.length})
        </h2>
        {reports.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            No client reports created yet.
          </div>
        ) : (
          reports.map((rep) => {
            const mods = JSON.parse(rep.modulesJson) as string[];
            return (
              <div
                key={rep.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-teal-700">
                        {rep.client.name}
                      </span>
                      <span className="text-slate-400">
                        · {rep.site.hostname} · {rep.dateRangeDays}d window · Created{" "}
                        {formatRelativeTime(rep.createdAt)}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                      {rep.title}
                    </h3>
                    {rep.narrative && (
                      <p className="text-xs text-slate-600 mt-1 max-w-3xl leading-relaxed">
                        {rep.narrative}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {mods.map((m) => (
                        <span
                          key={m}
                          className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium"
                        >
                          {m}
                        </span>
                      ))}
                    </div>
                  </div>

                  {canShareExport && (
                    <form
                      action={async () => {
                        "use server";
                        await createShareLinkAction(
                          rep.id,
                          `${rep.client.name} Stakeholder Link`,
                          30
                        );
                      }}
                    >
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
                      >
                        <Link2 className="h-3.5 w-3.5" /> New Share Link
                      </button>
                    </form>
                  )}
                </div>

                {/* Active & Revoked Share Links */}
                {rep.shareLinks.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Isolated Client Portal Links
                    </div>
                    {rep.shareLinks.map((link) => (
                      <div
                        key={link.id}
                        className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                link.revokedAt
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {link.revokedAt ? "REVOKED" : "ACTIVE"}
                            </span>
                            <span className="font-semibold text-slate-800">
                              {link.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            <code>/share/{link.token}</code> ·{" "}
                            <strong>{link.accessCount}</strong> views · Last viewed:{" "}
                            {formatRelativeTime(link.lastAccessedAt)}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {!link.revokedAt && (
                            <>
                              <Link
                                href={`/share/${link.token}`}
                                target="_blank"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-teal-600 text-white font-medium hover:bg-teal-700"
                              >
                                Open Client Portal <ExternalLink className="h-3 w-3" />
                              </Link>
                              {canShareExport && (
                                <form
                                  action={async () => {
                                    "use server";
                                    await revokeShareLinkAction(link.id);
                                  }}
                                >
                                  <button
                                    type="submit"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 font-medium cursor-pointer"
                                  >
                                    <ShieldOff className="h-3 w-3" /> Revoke
                                  </button>
                                </form>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
