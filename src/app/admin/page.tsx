import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getFeatureFlags } from "@/lib/feature-flags";
import { revokeUserAccessAction } from "@/app/actions";
import { AdminDedupeCard } from "@/components/AdminDedupeCard";
import { formatRelativeTime } from "@/lib/utils";
import { CheckCircle2, Flag, Link2, Shield, UserX } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getCurrentUser();
  const flags = getFeatureFlags();
  const canManageUsers = user.permissions.has("manage_users");

  const [users, connections] = await Promise.all([
    prisma.user.findMany({
      where: { orgId: user.orgId },
      include: {
        clientAccess: { include: { client: true } },
        mcpSessions: { where: { revokedAt: null } },
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.sourceConnection.findMany({
      where: { orgId: user.orgId },
      orderBy: { provider: "asc" },
    }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
          SETUP · TEAM &amp; ACCESS
        </div>
        <h1 className="font-serif-display text-[34px] leading-tight text-[#141413]">
          Team
        </h1>
        <p className="text-[14px] text-[#5C5B55] mt-0.5">
          Agency members, client access assignments, and Remote MCP session governance.
        </p>
      </div>

      {/* Users & Client Permissions */}
      <AdminDedupeCard isOwner={user.role === "OWNER"} />

      <div className="bg-white border border-[#E7E3DA] rounded-[22px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Team Members, Client Isolation & MCP Sessions
          </h2>
          <p className="text-xs text-slate-500">
            Revoking a user&apos;s O+ access immediately revokes all of their active
            Claude Remote MCP sessions.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                <th className="py-2.5 px-4">User</th>
                <th className="py-2.5 px-3">Role</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Authorized Clients</th>
                <th className="py-2.5 px-3 text-right">Active MCP Tokens</th>
                <th className="py-2.5 px-4 text-right">Governance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{u.name}</div>
                    <div className="text-[11px] text-slate-500">{u.email}</div>
                  </td>
                  <td className="py-3 px-3 font-medium text-slate-700">{u.role}</td>
                  <td className="py-3 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        u.status === "ACTIVE"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-slate-600">
                    {u.role === "OWNER" || u.role === "ADMIN" ? (
                      <span className="text-teal-700 font-medium">
                        All Agency Clients
                      </span>
                    ) : u.clientAccess.length === 0 ? (
                      <span className="text-slate-400">None</span>
                    ) : (
                      u.clientAccess.map((a) => a.client.name).join(", ")
                    )}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums font-semibold">
                    {u.mcpSessions.length}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {canManageUsers &&
                    u.status === "ACTIVE" &&
                    u.id !== user.id ? (
                      <form
                        action={async () => {
                          "use server";
                          await revokeUserAccessAction(u.id);
                        }}
                      >
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 font-medium cursor-pointer"
                        >
                          <UserX className="h-3 w-3" /> Revoke User + MCP
                        </button>
                      </form>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Source Connections + Feature Flags */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Link2 className="h-4 w-4 text-teal-600" />
            Agency Source Connections (Ingestion APIs)
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {connections.map((c) => (
              <div key={c.id} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900">
                    {c.provider} · {c.accountEmail}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Ref: <code>{c.tokenEncryptedRef}</code> · Last sync:{" "}
                    {formatRelativeTime(c.lastSuccessAt)}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold text-[10px]">
                  <CheckCircle2 className="h-3 w-3" /> {c.status}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Flag className="h-4 w-4 text-teal-600" />
            Module Feature Flags
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {Object.entries(flags).map(([k, enabled]) => (
              <div key={k} className="px-4 py-2.5 flex items-center justify-between">
                <span className="font-mono text-slate-700">{k}</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    enabled
                      ? "bg-teal-50 text-teal-700"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {enabled ? "ENABLED" : "DISABLED"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
