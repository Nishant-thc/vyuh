import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getConnectivityStatus } from "@/lib/semantic/connectivity";
import { getOrCreateAgencyMcpConnector } from "@/lib/mcp/agency-connector";
import { McpSimpleConnectCard } from "@/components/McpSimpleConnectCard";
import { McpPlayground } from "@/components/McpPlayground";
import { ConnectivityStatusPanel } from "@/components/ConnectivityStatusPanel";
import { ShieldAlert } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function McpHubPage() {
  const user = await getCurrentUser();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.includes("localhost") ? "http" : "https");
  const baseUrl = (
    host
      ? `${proto}://${host}`
      : process.env.NEXT_PUBLIC_APP_URL ?? "https://vyuh.vercel.app"
  ).replace(/\/+$/, "");

  const [agencyConnector, agencySites, initialConnectivity] = await Promise.all([
    user.status === "ACTIVE"
      ? getOrCreateAgencyMcpConnector(user.orgId)
      : Promise.resolve(null),
    user.status === "ACTIVE"
      ? prisma.site.findMany({
          where: { client: { orgId: user.orgId } },
          include: { client: true },
          orderBy: { hostname: "asc" },
        })
      : Promise.resolve([]),
    user.status === "ACTIVE"
      ? getConnectivityStatus(user, { scope: "auto", probeNetwork: false }).catch(
          () => null
        )
      : Promise.resolve(null),
  ]);

  const agencyMcpUrl = agencyConnector
    ? `${baseUrl}/api/mcp/${agencyConnector.connectorKey}`
    : `${baseUrl}/api/mcp`;

  return (
    <div className="space-y-6">
      {user.status !== "ACTIVE" && (
        <div className="max-w-3xl p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2.5">
          <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">
              Access Revoked ({user.name} · {user.email})
            </div>
            <p className="mt-0.5 text-rose-800">
              This user&apos;s workspace access has been revoked.
            </p>
          </div>
        </div>
      )}

      <McpSimpleConnectCard
        mcpUrl={agencyMcpUrl}
        agencyName={agencyConnector?.orgName ?? "Your Agency"}
        connectedClientsCount={agencyConnector?.clientCount ?? agencySites.length}
        canRotate={user.status === "ACTIVE" && user.permissions.has("manage_sources")}
      />

      {/* Bing & Cloud Connectivity Health Section */}
      <ConnectivityStatusPanel
        userEmail={user.email}
        userRole={user.role}
        userStatus={user.status}
        initialReport={initialConnectivity}
      />

      <div className="space-y-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Interactive Remote MCP &amp; AI Reasoning Playground
          </h2>
          <p className="text-xs text-slate-500">
            Test live JSON-RPC tool calls against your agency&apos;s unique MCP connector
            including <code className="font-mono">explain_metric_change</code> and{" "}
            <code className="font-mono">check_connectivity_status</code>.
          </p>
        </div>
        <McpPlayground
          defaultDemoToken={agencyConnector?.connectorKey ?? ""}
          canIssueToken={user.status === "ACTIVE" && user.permissions.has("use_ai_mcp")}
          authorizedSites={agencySites.map((s) => ({
            siteId: s.id,
            clientId: s.clientId,
            label: `${s.client.name} (${s.hostname})`,
          }))}
        />
      </div>
    </div>
  );
}
