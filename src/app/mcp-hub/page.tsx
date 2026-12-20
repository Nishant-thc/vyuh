import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getOrCreateAgencyMcpConnector } from "@/lib/mcp/agency-connector";
import { getConnectivityStatus } from "@/lib/semantic/connectivity";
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
    host ? `${proto}://${host}` : process.env.NEXT_PUBLIC_APP_URL ?? "https://vyuh-sigma.vercel.app"
  ).replace(/\/+$/, "");

  const canUseAgencyWideConnector =
    user.status === "ACTIVE" && (user.role === "OWNER" || user.role === "ADMIN");

  const [authorizedSites, initialConnectivity, agencyConnector] = await Promise.all([
    user.status === "ACTIVE" && user.authorizedClientIds.length > 0
      ? prisma.site.findMany({
          where: { clientId: { in: user.authorizedClientIds } },
          include: { client: true },
          orderBy: { hostname: "asc" },
        })
      : Promise.resolve([]),
    user.status === "ACTIVE"
      ? getConnectivityStatus(user, { scope: "auto", probeNetwork: false }).catch(() => null)
      : Promise.resolve(null),
    canUseAgencyWideConnector
      ? getOrCreateAgencyMcpConnector(user.orgId).catch(() => null)
      : Promise.resolve(null),
  ]);

  const mcpEndpointUrl =
    canUseAgencyWideConnector && agencyConnector
      ? `${baseUrl}/api/mcp/${agencyConnector.connectorKey}`
      : `${baseUrl}/mcp`;

  return (
    <div className="space-y-6">
      <div>
        <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
          SETUP · CLAUDE REMOTE MCP
        </div>
        <h1 className="font-serif-display text-[34px] leading-tight text-[#141413]">
          MCP
        </h1>
        <p className="text-[14px] text-[#5C5B55] mt-0.5">
          Connect Claude once at <code className="font-mono-label text-[12px]">/mcp</code> for live GSC, GA4, Bing, Cloudflare, Insights, and Radar access.
        </p>
      </div>

      {user.status !== "ACTIVE" && (
        <div className="max-w-3xl p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2.5">
          <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">
              Access Revoked ({user.name} · {user.email})
            </div>
            <p className="mt-0.5 text-rose-800">
              This account has been revoked. All MCP calls are rejected.
            </p>
          </div>
        </div>
      )}

      <McpSimpleConnectCard
        mcpUrl={mcpEndpointUrl}
        userEmail={user.email}
        authorizedClientsCount={user.authorizedClientIds.length}
        canRotate={canUseAgencyWideConnector}
      />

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
            Test live JSON-RPC tool calls against <code className="font-mono">/mcp</code> using a
            personal access token.
          </p>
        </div>
        <McpPlayground
          defaultDemoToken=""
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
