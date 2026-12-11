import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSessionUserId } from "@/lib/auth/session";
import { signOutAction } from "@/app/connect/actions";
import { GlobalAiDrawer } from "@/components/GlobalAiDrawer";
import {
  LayoutGrid,
  Plug,
  TrendingUp,
  Bell,
  FileBarChart2,
  Cpu,
  Shield,
  LogOut,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Portfolio", icon: LayoutGrid },
  { href: "/connect", label: "Connect Sources", icon: Plug },
  { href: "/insights", label: "Insights", icon: TrendingUp },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/reports", label: "Reports & Portal", icon: FileBarChart2 },
  { href: "/mcp-hub", label: "MCP & AI Hub", icon: Cpu },
  { href: "/admin", label: "Admin & Access", icon: Shield },
];

export async function AppShell({ children }: { children: React.ReactNode }) {
  const realSessionUserId = await getSessionUserId();
  const isRealAuth = Boolean(realSessionUserId);

  // Clean, focused Sign Up / Sign In shell for unauthenticated visitors
  if (!isRealAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between">
          <Link href="/signup" className="flex items-center gap-2.5">
            <div className="h-7 w-7 rounded-md bg-teal-600 text-white font-bold flex items-center justify-center text-sm tracking-tight">
              O+
            </div>
            <span className="text-sm font-semibold text-slate-900">O+ SEO Hub</span>
          </Link>
          <div className="flex items-center gap-2 text-xs">
            <Link
              href="/login"
              className="px-3 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium"
            >
              Sign In
            </Link>
            <Link
              href="/signup"
              className="px-3 py-1.5 rounded-md bg-teal-600 text-white hover:bg-teal-700 font-medium"
            >
              Sign Up
            </Link>
          </div>
        </header>
        <main className="flex-1 p-6 max-w-5xl w-full mx-auto">{children}</main>
      </div>
    );
  }

  let user = null;
  let pendingApprovals = 0;
  let authorizedSites: Array<{ id: string; clientName: string; hostname: string }> = [];

  try {
    user = await getCurrentUser();
    if (user.status === "ACTIVE" && user.authorizedClientIds.length > 0) {
      const [approvalsCount, sitesList] = await Promise.all([
        prisma.mcpApprovalRequest.count({
          where: {
            clientId: { in: user.authorizedClientIds },
            status: "PENDING",
          },
        }),
        prisma.site.findMany({
          where: { clientId: { in: user.authorizedClientIds } },
          select: {
            id: true,
            hostname: true,
            client: { select: { name: true } },
          },
          orderBy: { createdAt: "desc" },
        }),
      ]);
      pendingApprovals = approvalsCount;
      authorizedSites = sitesList.map((s) => ({
        id: s.id,
        hostname: s.hostname,
        clientName: s.client.name,
      }));
    }
  } catch {
    // Graceful fallback if DB is temporarily unreachable
  }

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Sidebar */}
      <aside className="w-60 bg-slate-950 text-slate-200 flex flex-col shrink-0 border-r border-slate-800">
        <div className="h-14 px-5 flex items-center gap-2.5 border-b border-slate-800/80">
          <div className="h-7 w-7 rounded-md bg-teal-500 text-slate-950 font-bold flex items-center justify-center text-sm tracking-tight">
            O+
          </div>
          <div>
            <div className="text-sm font-semibold text-white leading-tight">
              O+ SEO Hub
            </div>
            <div className="text-[10px] uppercase tracking-wider text-teal-400 font-medium">
              MCP-Native Platform
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-md text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 text-slate-400" />
                  {item.label}
                </span>
                {item.href === "/mcp-hub" && pendingApprovals > 0 && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    {pendingApprovals}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 m-3 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-400 space-y-1">
          <div className="flex items-center gap-1.5 text-teal-400 font-medium">
            <Cpu className="h-3.5 w-3.5" />
            Claude Remote MCP
          </div>
          <p className="leading-relaxed text-[11px]">
            Endpoint <code className="text-slate-200">/api/mcp</code> active. Per-user
            OAuth isolation enforced server-side.
          </p>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
              {user?.email ?? "Workspace"}
            </span>
            {user && (
              <span className="text-xs text-slate-500 hidden md:inline">
                Scope:{" "}
                <strong className="text-slate-700">
                  {user.authorizedClientIds.length} authorized client
                  {user.authorizedClientIds.length === 1 ? "" : "s"}
                </strong>
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <form action={signOutAction}>
              <button
                type="submit"
                className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            </form>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {user?.status === "REVOKED" ? (
            <div className="max-w-xl mx-auto mt-16 bg-white border border-rose-200 rounded-xl p-6 shadow-xs">
              <h1 className="text-lg font-semibold text-rose-800">
                Access Revoked (UI &amp; Remote MCP)
              </h1>
              <p className="mt-2 text-sm text-slate-600">
                User <strong>{user.email}</strong> has status{" "}
                <code className="text-rose-700 font-semibold">REVOKED</code>. Both
                platform access and all Remote MCP OAuth tokens for this identity are
                immediately blocked.
              </p>
            </div>
          ) : (
            children
          )}
        </main>
        <GlobalAiDrawer sites={authorizedSites} />
      </div>
    </div>
  );
}
