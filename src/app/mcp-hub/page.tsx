import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getConnectivityStatus } from "@/lib/semantic/connectivity";
import { McpSimpleConnectCard } from "@/components/McpSimpleConnectCard";
import { McpPlayground } from "@/components/McpPlayground";
import { ConnectivityStatusPanel } from "@/components/ConnectivityStatusPanel";
import { ShieldAlert } from "lucide-react";

const DEMO_TOKEN_BY_EMAIL: Record<string, string> = {
  "aarav@opositive.io": "oplus_mcp_demo_owner_aarav",
  "priya@opositive.io": "oplus_mcp_demo_priya_nayara",
  "rohan@opositive.io": "oplus_mcp_demo_rohan_local",
  "former.member@opositive.io": "oplus_mcp_demo_revoked",
};

export default async function McpHubPage() {
  const user = await getCurrentUser();
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3005"
  ).replace(/\/+$/, "");

  const [authorizedSites, initialConnectivity] = await Promise.all([
    user.status === "ACTIVE" && user.authorizedClientIds.length > 0
      ? prisma.site.findMany({
          where: { clientId: { in: user.authorizedClientIds } },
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

  const defaultDemoToken = DEMO_TOKEN_BY_EMAIL[user.email] ?? "";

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
              This user&apos;s O+ access has been revoked. All Remote MCP calls with their Bearer
              token are immediately rejected with HTTP 401. Test it live in the MCP Playground
              below.
            </p>
          </div>
        </div>
      )}

      <McpSimpleConnectCard
        mcpUrl={`${baseUrl}/api/mcp`}
        userEmail={user.email}
        authorizedClientsCount={user.authorizedClientIds.length}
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
            Test live JSON-RPC tool calls against <code className="font-mono">/api/mcp</code>{" "}
            including <code className="font-mono">explain_metric_change</code> and{" "}
            <code className="font-mono">check_connectivity_status</code> using your active
            identity ({user.name} · {user.role}).
          </p>
        </div>
        <McpPlayground
          defaultDemoToken={defaultDemoToken}
          canIssueToken={user.status === "ACTIVE" && user.permissions.has("use_ai_mcp")}
          authorizedSites={authorizedSites.map((s) => ({
            siteId: s.id,
            clientId: s.clientId,
            label: `${s.client.name} (${s.hostname})`,
          }))}
        />
      </div>
    </div>
  );
}
