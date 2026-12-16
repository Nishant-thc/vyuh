import { prisma } from "@/lib/db";
import { normalizeHostname } from "@/lib/connectors/property-matcher";

/**
 * Live Cloudflare API Connector (Zones Discovery + GraphQL Analytics + Read-Only Client Template)
 * Uses a strictly View-Only Cloudflare API Token (Zone:Read, Analytics:Read, Logs:Read).
 */

export const CLOUDFLARE_READONLY_PERMISSION_GROUPS = [
  { key: "zone", type: "read", label: "Zone — Read (list domain & status)" },
  { key: "analytics", type: "read", label: "Analytics — Read (HTTP requests, status codes & bot metrics)" },
  { key: "logs", type: "read", label: "Logs — Read (view-only server & crawler logs)" },
] as const;

/**
 * Generates a Cloudflare Dashboard URL with strictly View-Only / Read-Only
 * permissions pre-selected so clients can issue a token in 2 clicks.
 */
export function buildCloudflareReadOnlyTemplateUrl(clientName?: string): string {
  const tokenName = clientName
    ? `O+ SEO Hub (View-Only Logs) — ${clientName}`
    : "O+ SEO Hub (View-Only Logs & AI Bot Analytics)";

  const permissionGroups = JSON.stringify(
    CLOUDFLARE_READONLY_PERMISSION_GROUPS.map(({ key, type }) => ({ key, type }))
  );

  const params = new URLSearchParams({
    permissionGroupKeys: permissionGroups,
    name: tokenName,
  });

  return `https://dash.cloudflare.com/profile/api-tokens?${params.toString()}`;
}

export function buildClientCloudflareInviteMessage(clientName = "your website"): string {
  const link = buildCloudflareReadOnlyTemplateUrl(clientName);
  return [
    `Hi team,`,
    ``,
    `To give you first-hand, primary data on how ${clientName} is performing across AI search & crawlers (Googlebot, GPTBot, ChatGPT-User, ClaudeBot, PerplexityBot, Bingbot) and page-level requests, we need strictly View-Only access to your Cloudflare analytics & server logs.`,
    ``,
    `We have prepared a pre-selected Read-Only Cloudflare permission template for you (zero write access to DNS, SSL, or settings):`,
    link,
    ``,
    `Steps (takes ~30 seconds):`,
    `1. Open the link above while signed in to Cloudflare.`,
    `2. Select your domain under "Zone Resources" (all permissions are pre-set to Read-Only).`,
    `3. Click "Continue to summary" -> "Create Token" and share the generated token with us.`,
    ``,
    `Thank you!`,
  ].join("\n");
}

export interface DiscoveredCloudflareZone {
  zoneId: string;
  name: string; // e.g. "nayaraenergy.com"
  status: string;
  planName: string;
}

export async function verifyCloudflareTokenAndListZones(
  apiToken: string
): Promise<{ zones: DiscoveredCloudflareZone[] }> {
  const token = apiToken.trim();
  const res = await fetch(
    "https://api.cloudflare.com/client/v4/zones?per_page=50&status=active",
    {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    }
  );

  const json = (await res.json()) as {
    success?: boolean;
    errors?: Array<{ message: string }>;
    result?: Array<{
      id: string;
      name: string;
      status: string;
      plan?: { name?: string };
    }>;
  };

  if (!res.ok || !json.success) {
    const errMsg =
      json.errors?.[0]?.message ?? `Cloudflare API error (HTTP ${res.status})`;
    throw new Error(errMsg);
  }

  return {
    zones: (json.result ?? []).map((z) => ({
      zoneId: z.id,
      name: normalizeHostname(z.name),
      status: z.status,
      planName: z.plan?.name ?? "Unknown Plan",
    })),
  };
}

export interface MatchedCloudflareZone extends DiscoveredCloudflareZone {
  matchedExistingSiteId: string | null;
}

export function autoMatchCloudflareZones(
  zones: DiscoveredCloudflareZone[],
  existingSites: Array<{ id: string; hostname: string }>
): MatchedCloudflareZone[] {
  const byHost = new Map<string, string>();
  for (const s of existingSites) {
    byHost.set(normalizeHostname(s.hostname), s.id);
  }
  return zones.map((z) => ({
    ...z,
    matchedExistingSiteId: byHost.get(normalizeHostname(z.name)) ?? null,
  }));
}

/**
 * Pulls daily HTTP request & status-code aggregates from Cloudflare GraphQL Analytics API
 * for a connected zone and persists them into CrawlerLogSummary.
 */
export async function syncLiveCloudflareZoneAnalytics(params: {
  siteId: string;
  apiToken: string;
  zoneId: string;
  days?: number;
}) {
  const days = Math.min(params.days ?? 14, 30);
  const end = new Date();
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - days);

  const query = `
    query ZoneDailyHttp($zoneTag: string!, $since: Date!, $until: Date!) {
      viewer {
        zones(filter: { zoneTag: $zoneTag }) {
          httpRequests1dGroups(
            limit: 31
            orderBy: [date_ASC]
            filter: { date_geq: $since, date_leq: $until }
          ) {
            dimensions { date }
            sum {
              requests
              bytes
              cachedRequests
              cachedBytes
              threats
              responseStatusMap { edgeResponseStatus requests }
            }
          }
        }
      }
    }
  `;

  const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.apiToken.trim()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query,
      variables: {
        zoneTag: params.zoneId,
        since: start.toISOString().slice(0, 10),
        until: end.toISOString().slice(0, 10),
      },
    }),
  });

  const json = (await res.json()) as {
    errors?: Array<{ message: string }>;
    data?: {
      viewer?: {
        zones?: Array<{
          httpRequests1dGroups?: Array<{
            dimensions: { date: string };
            sum: {
              requests: number;
              bytes?: number;
              cachedRequests?: number;
              cachedBytes?: number;
              threats?: number;
              responseStatusMap: Array<{
                edgeResponseStatus: number;
                requests: number;
              }>;
            };
          }>;
        }>;
      };
    };
  };

  if (!res.ok || (json.errors && json.errors.length > 0)) {
    throw new Error(
      json.errors?.[0]?.message ?? `Cloudflare GraphQL error (HTTP ${res.status})`
    );
  }

  const groups = json.data?.viewer?.zones?.[0]?.httpRequests1dGroups ?? [];
  let upsertedDays = 0;

  for (const g of groups) {
    let s2 = 0;
    let s3 = 0;
    let s4 = 0;
    let s5 = 0;
    for (const st of g.sum.responseStatusMap ?? []) {
      if (st.edgeResponseStatus >= 500) s5 += st.requests;
      else if (st.edgeResponseStatus >= 400) s4 += st.requests;
      else if (st.edgeResponseStatus >= 300) s3 += st.requests;
      else s2 += st.requests;
    }

    await prisma.cloudflareEdgeDailyFact.upsert({
      where: {
        siteId_date: {
          siteId: params.siteId,
          date: g.dimensions.date,
        },
      },
      update: {
        totalRequests: g.sum.requests,
        cachedRequests: g.sum.cachedRequests ?? 0,
        bandwidthBytes: g.sum.bytes ?? 0,
        cachedBytes: g.sum.cachedBytes ?? 0,
        status2xx: s2,
        status3xx: s3,
        status4xx: s4,
        status5xx: s5,
        threats: g.sum.threats ?? 0,
      },
      create: {
        siteId: params.siteId,
        date: g.dimensions.date,
        totalRequests: g.sum.requests,
        cachedRequests: g.sum.cachedRequests ?? 0,
        bandwidthBytes: g.sum.bytes ?? 0,
        cachedBytes: g.sum.cachedBytes ?? 0,
        status2xx: s2,
        status3xx: s3,
        status4xx: s4,
        status5xx: s5,
        threats: g.sum.threats ?? 0,
      },
    });

    await prisma.crawlerLogSummary.upsert({
      where: {
        siteId_date_botFamily_verified: {
          siteId: params.siteId,
          date: g.dimensions.date,
          botFamily: "Cloudflare Edge (All HTTP)",
          verified: true,
        },
      },
      update: {
        requests: g.sum.requests,
        status2xx: s2,
        status3xx: s3,
        status4xx: s4,
        status5xx: s5,
      },
      create: {
        siteId: params.siteId,
        date: g.dimensions.date,
        botFamily: "Cloudflare Edge (All HTTP)",
        botCategory: "OTHER",
        verified: true,
        requests: g.sum.requests,
        urlsCrawled: 0,
        status2xx: s2,
        status3xx: s3,
        status4xx: s4,
        status5xx: s5,
      },
    });
    upsertedDays += 1;
  }

  await prisma.site.update({
    where: { id: params.siteId },
    data: { logServerType: "CLOUDFLARE" },
  });

  return { upsertedDays, zoneId: params.zoneId };
}
