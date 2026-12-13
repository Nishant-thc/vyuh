import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { isGoogleOAuthConfigured } from "@/lib/connectors/google";
import {
  autoMatchBingSites,
  autoMatchGoogleProperties,
  type DiscoveredGa4Property,
  type DiscoveredGscProperty,
} from "@/lib/connectors/property-matcher";
import {
  autoMatchCloudflareZones,
  type DiscoveredCloudflareZone,
} from "@/lib/connectors/cloudflare";
import { FriendlyOnboardingWizard } from "@/components/FriendlyOnboardingWizard";
import { ConnectWizard } from "@/components/ConnectWizard";
import { BulkPropertyImporter } from "@/components/BulkPropertyImporter";
import {
  UnifiedAgencyAccountsBar,
  type ConnectedAccountCard,
} from "@/components/UnifiedAgencyAccountsBar";
import { ClientPlatformMappingTable } from "@/components/ClientPlatformMappingTable";
import { Plug } from "lucide-react";

export default async function ConnectSourcesPage({
  searchParams,
}: {
  searchParams: Promise<{
    welcome?: string;
    google?: string;
    gsc?: string;
    ga4?: string;
    error?: string;
  }>;
}) {
  const sp = await searchParams;
  const user = await getCurrentUser();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3005";

  const [sites, connections] = await Promise.all([
    prisma.site.findMany({
      where: { clientId: { in: user.authorizedClientIds } },
      include: { client: true },
      orderBy: [{ client: { isDemo: "asc" } }, { createdAt: "desc" }],
    }),
    prisma.sourceConnection.findMany({
      where: { orgId: user.orgId },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  const allGsc: DiscoveredGscProperty[] = [];
  const allGa4: DiscoveredGa4Property[] = [];
  const allBing: Array<{ url: string; isVerified: boolean }> = [];
  const allCfZones: DiscoveredCloudflareZone[] = [];
  const googleConnectedEmails: string[] = [];
  const connectedAccountCards: ConnectedAccountCard[] = [];
  const pendingCfRequests: Array<{
    id: string;
    siteId: string;
    hostname: string;
    ownerEmail: string;
    status: string;
    clientSubmitUrl: string;
  }> = [];

  for (const c of connections) {
    try {
      const meta = JSON.parse(c.metadataJson) as {
        gscSites?: DiscoveredGscProperty[];
        ga4Properties?: DiscoveredGa4Property[];
        sites?: Array<{ url: string; isVerified: boolean }>;
        zones?: DiscoveredCloudflareZone[];
        siteId?: string;
        hostname?: string;
        ownerEmail?: string;
        clientSubmitUrl?: string;
      };
      if (c.provider === "GOOGLE") {
        googleConnectedEmails.push(c.accountEmail);
        if (meta.gscSites) {
          allGsc.push(
            ...meta.gscSites.map((s) => ({
              ...s,
              accountEmail: c.accountEmail,
            }))
          );
        }
        if (meta.ga4Properties) {
          allGa4.push(
            ...meta.ga4Properties.map((p) => ({
              ...p,
              accountEmail: c.accountEmail,
            }))
          );
        }
        connectedAccountCards.push({
          id: c.id,
          email: c.accountEmail,
          gscCount: meta.gscSites?.length ?? 0,
          ga4Count: meta.ga4Properties?.length ?? 0,
          status: c.status,
          gscProperties: (meta.gscSites ?? []).map((s) => s.siteUrl),
          ga4Properties: (meta.ga4Properties ?? []).map(
            (p) => `${p.accountName ? `${p.accountName} › ` : ""}${p.displayName} (${p.propertyId})`
          ),
        });
      } else if (c.provider === "BING" && meta.sites) {
        allBing.push(...meta.sites);
      } else if (c.provider === "CLOUDFLARE" && meta.zones) {
        allCfZones.push(...meta.zones);
      }
      if (
        (c.provider === "CLOUDFLARE_REQUEST" || c.provider === "CLOUDFLARE") &&
        meta.siteId &&
        meta.ownerEmail
      ) {
        pendingCfRequests.push({
          id: c.id,
          siteId: meta.siteId,
          hostname: meta.hostname ?? "",
          ownerEmail: meta.ownerEmail,
          status: c.status,
          clientSubmitUrl: meta.clientSubmitUrl ?? "",
        });
      }
    } catch {
      // ignore
    }
  }

  const googleMatches = autoMatchGoogleProperties(allGsc, allGa4);
  const bingMatches = autoMatchBingSites(
    allBing,
    sites.map((s) => ({ id: s.id, hostname: s.hostname }))
  );
  const cloudflareMatches = autoMatchCloudflareZones(
    allCfZones,
    sites.map((s) => ({ id: s.id, hostname: s.hostname }))
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 flex items-center gap-2">
          <Plug className="h-6 w-6 text-teal-600" />
          Connect Your Data Sources
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Sign in with one or multiple Google emails into this single agency workspace, pull all GSC, GA4 &amp; Bing properties, and align them into unified client projects.
        </p>
      </div>

      <UnifiedAgencyAccountsBar
        accounts={connectedAccountCards}
        googleConfigured={isGoogleOAuthConfigured()}
      />

      <ClientPlatformMappingTable
        initialRows={sites.map((s) => ({
          rowKey: s.id,
          siteId: s.id,
          clientName: s.client.name,
          gscProperty: s.gscProperty,
          ga4Property: s.ga4Property ?? "",
          bingProperty: s.bingProperty ?? "",
          cloudflareZoneId: "",
          isDemo: s.client.isDemo,
        }))}
        gscOptions={allGsc}
        ga4Options={allGa4}
        bingOptions={allBing}
        cloudflareOptions={allCfZones}
      />

      {sp.welcome && (
        <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-900">
          Welcome, <strong>{user.name}</strong>! Connect Google below to import all your
          properties in under 2 minutes.
        </div>
      )}
      {sp.google === "connected" && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          Google connected! Discovered <strong>{sp.gsc ?? 0}</strong> GSC property(ies)
          and <strong>{sp.ga4 ?? 0}</strong> GA4 property(ies). Review them below and
          click <strong>Import All Selected</strong>.
        </div>
      )}
      {sp.error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {sp.error}
        </div>
      )}

      <FriendlyOnboardingWizard
        googleConnectedEmails={googleConnectedEmails}
        googleMatches={googleMatches}
        ga4Options={allGa4}
        bingMatches={bingMatches}
        pendingCfRequests={pendingCfRequests}
        sites={sites.map((s) => ({
          id: s.id,
          clientName: s.client.name,
          hostname: s.hostname,
          gscProperty: s.gscProperty,
          ga4Property: s.ga4Property,
          bingProperty: s.bingProperty,
          isDemo: s.client.isDemo,
        }))}
        advancedChildren={
          <>
            <BulkPropertyImporter
              baseUrl={baseUrl}
              googleMatches={googleMatches}
              ga4Options={allGa4}
              bingMatches={bingMatches}
              cloudflareMatches={cloudflareMatches}
            />
            <ConnectWizard
              baseUrl={baseUrl}
              googleConfigured={isGoogleOAuthConfigured()}
              cruxConfigured={Boolean(process.env.CRUX_API_KEY)}
              sites={sites.map((s) => ({
                id: s.id,
                clientName: s.client.name,
                hostname: s.hostname,
                gscProperty: s.gscProperty,
                ga4Property: s.ga4Property,
                bingProperty: s.bingProperty,
                logServerType: s.logServerType,
                hasLogToken: Boolean(s.logIngestTokenHash),
                isDemo: s.client.isDemo,
              }))}
              connections={connections.map((c) => {
                let gscCount = 0;
                let ga4Count = 0;
                try {
                  const meta = JSON.parse(c.metadataJson) as {
                    gscSites?: unknown[];
                    ga4Properties?: unknown[];
                  };
                  gscCount = meta.gscSites?.length ?? 0;
                  ga4Count = meta.ga4Properties?.length ?? 0;
                } catch {
                  // ignore
                }
                return {
                  id: c.id,
                  provider: c.provider,
                  accountEmail: c.accountEmail,
                  status: c.status,
                  gscCount,
                  ga4Count,
                };
              })}
            />
          </>
        }
      />
    </div>
  );
}
