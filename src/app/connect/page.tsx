import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/rbac";
import { decryptSecret } from "@/lib/crypto";
import { isGoogleOAuthConfigured } from "@/lib/connectors/google";
import { getAdsAccountsSummary } from "@/lib/connectors/google-ads";
import type {
  DiscoveredGa4Property,
  DiscoveredGscProperty,
} from "@/lib/connectors/property-matcher";
import type { DiscoveredCloudflareZone } from "@/lib/connectors/cloudflare";
import type { ConnectedAccountCard } from "@/components/UnifiedAgencyAccountsBar";
import { ConnectAccountsStrip } from "@/components/ConnectAccountsStrip";
import { ClientPlatformMappingTable } from "@/components/ClientPlatformMappingTable";
import { Plug } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function ConnectSourcesPage({
  searchParams,
}: {
  searchParams: Promise<{
    welcome?: string;
    google?: string;
    gsc?: string;
    ga4?: string;
    bing?: string;
    sites?: string;
    next?: string;
    info?: string;
    error?: string;
  }>;
}) {
  const sp = await searchParams;
  const user = await getCurrentUser();

  const [sites, connections, googleAdsAccounts] = await Promise.all([
    prisma.site.findMany({
      where: { clientId: { in: user.authorizedClientIds } },
      include: { client: true },
      orderBy: [{ client: { isDemo: "asc" } }, { createdAt: "desc" }],
    }),
    prisma.sourceConnection.findMany({
      where: { orgId: user.orgId },
      orderBy: { updatedAt: "desc" },
    }),
    getAdsAccountsSummary(user.orgId),
  ]);

  const allGsc: DiscoveredGscProperty[] = [];
  const allGa4: DiscoveredGa4Property[] = [];
  const allBing: Array<{ url: string; isVerified: boolean }> = [];
  const allCfZones: DiscoveredCloudflareZone[] = [];
  const googleAccountCards: ConnectedAccountCard[] = [];

  for (const c of connections) {
    try {
      const meta = JSON.parse(c.metadataJson) as {
        gscSites?: DiscoveredGscProperty[];
        ga4Properties?: DiscoveredGa4Property[];
        sites?: Array<{ url: string; isVerified: boolean }>;
        zones?: DiscoveredCloudflareZone[];
      };

      if (c.provider === "GOOGLE") {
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
        googleAccountCards.push({
          id: c.id,
          email: c.accountEmail,
          gscCount: meta.gscSites?.length ?? 0,
          ga4Count: meta.ga4Properties?.length ?? 0,
          status: c.status,
          needsReauth: (() => {
            if (c.status !== "CONNECTED") return true;
            try {
              const creds = JSON.parse(decryptSecret(c.encryptedCredentials ?? "")) as { refreshToken?: string | null };
              return !creds.refreshToken;
            } catch {
              return true;
            }
          })(),
          gscProperties: (meta.gscSites ?? []).map((s) => s.siteUrl),
          ga4Properties: (meta.ga4Properties ?? []).map(
            (p) =>
              `${p.accountName ? `${p.accountName} › ` : ""}${p.displayName} (${p.propertyId})`
          ),
        });
      } else if (c.provider === "BING" && meta.sites) {
        allBing.push(...meta.sites);
      } else if (c.provider === "CLOUDFLARE" && meta.zones) {
        allCfZones.push(...meta.zones);
      }
    } catch {
      // ignore malformed metadata
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#6B6A64]">
          SETUP · SOURCES &amp; ACCOUNTS
        </div>
        <h1 className="font-serif-display text-[34px] leading-tight text-[#141413]">
          Sources
        </h1>
        <p className="text-[14px] text-[#5C5B55] mt-0.5">
          Connect your agency accounts below, then pick the exact property for each client in the table.
        </p>
      </div>

      {sp.welcome && (
        <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-900">
          Welcome, <strong>{user.name}</strong>! Connect Google below to pull all your GSC &amp; GA4 properties into the mapping table.
        </div>
      )}
      {sp.google === "connected" && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          Google connected! Discovered <strong>{sp.gsc ?? 0}</strong> GSC property(ies) and{" "}
          <strong>{sp.ga4 ?? 0}</strong> GA4 property(ies).
          {sp.bing === "connected" && (
            <>
              {" "}Bing Webmaster connected too (<strong>{sp.sites ?? 0}</strong> site(s)).
            </>
          )}
          {sp.next === "cloudflare"
            ? " Final optional step: connect Cloudflare read-only logs below (or skip and map your properties in the table)."
            : " Map them in the table below and click Save All & Sync."}
        </div>
      )}
      {sp.bing === "connected" && sp.google !== "connected" && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          Bing Webmaster connected! Discovered <strong>{sp.sites ?? 0}</strong> site(s).
          {sp.next === "cloudflare" &&
            " Next step: connect Cloudflare read-only logs below (or skip anytime)."}
        </div>
      )}
      {sp.info && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          {sp.info}
        </div>
      )}
      {sp.error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {sp.error}
        </div>
      )}

      {/* 1. Compact Platform Accounts Strip */}
      <ConnectAccountsStrip
        googleAccounts={googleAccountCards}
        googleAdsAccounts={googleAdsAccounts}
        googleConfigured={isGoogleOAuthConfigured()}
        bingSiteCount={allBing.length}
        cloudflareZoneCount={allCfZones.length}
        autoOpenBing={sp.next === "bing"}
        autoOpenCloudflare={sp.next === "cloudflare"}
        sites={sites.map((s) => ({
          id: s.id,
          clientName: s.client.name,
          gscProperty: s.gscProperty,
        }))}
      />

      {/* 2. Single Unified Client-to-Platform Mapping Table */}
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
    </div>
  );
}
