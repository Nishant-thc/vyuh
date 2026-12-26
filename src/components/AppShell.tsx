import Link from "next/link";
import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSessionUserId } from "@/lib/auth/session";
import { signOutAction } from "@/app/connect/actions";
import { GlobalAiDrawer } from "@/components/GlobalAiDrawer";
import { SidebarNav } from "@/components/v4/SidebarNav";

export async function AppShell({ children }: { children: React.ReactNode }) {
  if ((await headers()).get("x-vyuh-client-view") === "1") {
    return <main className="min-h-screen bg-[#F5F3EE] text-[#141413]">{children}</main>;
  }

  const realSessionUserId = await getSessionUserId();
  const isStagingPreview =
    process.env.VERCEL_GIT_COMMIT_REF === "staging" ||
    process.env.STAGING_OPEN_ACCESS === "true";
  const isRealAuth = Boolean(realSessionUserId) || isStagingPreview;

  if (!isRealAuth) {
    return (
      <div className="min-h-screen bg-[#F5F3EE] text-[#141413] flex flex-col">
        <header className="h-14 bg-white border-b border-[#E7E3DA] px-6 flex items-center justify-between">
          <Link href="/signup" className="flex items-baseline gap-2">
            <span className="font-serif-display text-[22px] text-[#141413]">Vyuh</span>
            <span className="h-1.5 w-1.5 rounded-full bg-[#D97757]" />
          </Link>
          <div className="flex items-center gap-2 text-[13px]">
            <Link
              href="/login"
              className="px-3.5 py-1.5 rounded-full border border-[#E7E3DA] text-[#141413] hover:bg-[#F5F3EE] font-medium"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="px-3.5 py-1.5 rounded-full bg-[#141413] text-white hover:bg-[#2C2B28] font-medium"
            >
              Get started
            </Link>
          </div>
        </header>
        <main className="flex-1 p-4 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    );
  }

  let user = null;
  let pendingApprovals = 0;
  let openAlertCount = 0;
  let criticalAlertOpen = false;
  let needsReconnectCount = 0;
  let authorizedSites: Array<{ id: string; clientName: string; hostname: string }> = [];

  try {
    user = await getCurrentUser();
    if (user.status === "ACTIVE" && user.authorizedClientIds.length > 0) {
      const [approvalsCount, sitesList, openAlerts, reconnectCount] = await Promise.all([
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
        prisma.alert.findMany({
          where: {
            site: { clientId: { in: user.authorizedClientIds } },
            status: "OPEN",
          },
          select: { severity: true },
        }),
        prisma.sourceConnection.count({
          where: {
            orgId: user.orgId,
            status: { in: ["NEEDS_RECONNECT", "ERROR"] },
          },
        }),
      ]);

      pendingApprovals = approvalsCount;
      openAlertCount = openAlerts.length;
      criticalAlertOpen = openAlerts.some((a) => a.severity === "CRITICAL");
      needsReconnectCount = reconnectCount;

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
    <div className="min-h-screen flex bg-[#F5F3EE] text-[#141413]">
      <SidebarNav
        openAlertCount={openAlertCount}
        criticalAlertOpen={criticalAlertOpen}
        needsReconnectCount={needsReconnectCount}
        pendingApprovals={pendingApprovals}
        userEmail={user?.email ?? "Workspace"}
        userRole={user?.role ?? "MEMBER"}
        authorizedClientCount={user?.authorizedClientIds.length ?? 0}
        signOutAction={signOutAction}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <main className="flex-1 px-5 py-6 md:px-10 md:py-7 max-w-[1440px] w-full mx-auto">
          {user?.status === "REVOKED" ? (
            <div className="max-w-xl mx-auto mt-16 bg-white border border-[#E7E3DA] rounded-[22px] p-6">
              <h1 className="font-serif-display text-2xl text-[#A3301B]">
                Access Revoked
              </h1>
              <p className="mt-2 text-sm text-[#5C5B55]">
                User <strong>{user.email}</strong> has status{" "}
                <code className="text-[#A3301B] font-semibold">REVOKED</code>. Both
                platform access and Remote MCP OAuth tokens for this identity are
                blocked.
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
