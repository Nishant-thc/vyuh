import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import {
  resolveCloudflareTokenForSite,
  withBingFailover,
  withGoogleFailover,
} from "@/lib/connectors/credential-resolver";
import { normalizeHostname } from "@/lib/connectors/property-matcher";

function assertUrlMatchesSite(rawUrl: string, siteHostname: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only HTTP/HTTPS URLs are permitted.");
  }
  const urlHost = normalizeHostname(parsed.hostname);
  const siteHost = normalizeHostname(siteHostname);
  if (urlHost !== siteHost && !urlHost.endsWith(`.${siteHost}`)) {
    throw new Error(
      `SSRF guard: URL host (${urlHost}) does not belong to site hostname (${siteHost}).`
    );
  }
  return parsed.toString();
}

export async function executeGscLiveQuery(
  user: AuthContext,
  args: {
    siteId: string;
    startDate: string;
    endDate: string;
    compareStartDate?: string;
    compareEndDate?: string;
    dimensions?: string[];
    searchType?: string;
    dataState?: "final" | "all";
    aggregationType?: "auto" | "byPage" | "byProperty";
    dimensionFilterGroups?: unknown[];
    rowLimit?: number;
  }
) {
  await assertSiteAccess(user, args.siteId, "view_analytics");
  const site = await prisma.site.findUniqueOrThrow({ where: { id: args.siteId } });
  const encodedProp = encodeURIComponent(site.gscProperty);
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodedProp}/searchAnalytics/query`;

  const rowLimit = Math.min(25_000, Math.max(1, Number(args.rowLimit ?? 1000)));
  const baseBody = {
    dimensions: args.dimensions ?? ["query"],
    searchType: args.searchType ?? "web",
    dataState: args.dataState ?? "final",
    aggregationType: args.aggregationType ?? "auto",
    ...(args.dimensionFilterGroups ? { dimensionFilterGroups: args.dimensionFilterGroups } : {}),
    rowLimit,
  };

  async function runSingle(startDate: string, endDate: string) {
    return withGoogleFailover(
      user.orgId,
      { gscProperty: site.gscProperty },
      async ({ accessToken }) => {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ...baseBody, startDate, endDate }),
        });
        const json = (await res.json()) as {
          rows?: Array<{
            keys?: string[];
            clicks: number;
            impressions: number;
            ctr: number;
            position: number;
          }>;
          responseAggregationType?: string;
          error?: { message?: string; code?: number };
        };
        if (!res.ok) {
          throw new Error(json.error?.message ?? `GSC API HTTP ${res.status}`);
        }
        return json;
      }
    );
  }

  const currentCall = await runSingle(args.startDate, args.endDate);
  const currentRows = currentCall.result.rows ?? [];

  let comparison: Record<string, unknown> | undefined;
  if (args.compareStartDate && args.compareEndDate) {
    const priorCall = await runSingle(args.compareStartDate, args.compareEndDate);
    const priorMap = new Map(
      (priorCall.result.rows ?? []).map((r) => [(r.keys ?? []).join(" | "), r])
    );

    const comparedRows = currentRows.map((r) => {
      const k = (r.keys ?? []).join(" | ");
      const p = priorMap.get(k);
      priorMap.delete(k);
      return {
        keys: r.keys ?? [],
        current: { clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position },
        previous: p
          ? { clicks: p.clicks, impressions: p.impressions, ctr: p.ctr, position: p.position }
          : null,
        delta: {
          clicks: r.clicks - (p?.clicks ?? 0),
          impressions: r.impressions - (p?.impressions ?? 0),
          positionImprovement: p ? p.position - r.position : null,
          status: p ? "MATCHED" : "NEW",
        },
      };
    });

    const lostRows = Array.from(priorMap.values()).map((p) => ({
      keys: p.keys ?? [],
      current: null,
      previous: { clicks: p.clicks, impressions: p.impressions, ctr: p.ctr, position: p.position },
      delta: {
        clicks: -p.clicks,
        impressions: -p.impressions,
        positionImprovement: null,
        status: "LOST",
      },
    }));

    comparison = {
      compareRange: `${args.compareStartDate} to ${args.compareEndDate}`,
      matchedOrNewCount: comparedRows.length,
      lostCount: lostRows.length,
      rows: [...comparedRows, ...lostRows].slice(0, 500),
    };
  }

  return {
    provenance: {
      source: "Google Search Console (Live API Passthrough)",
      property: site.gscProperty,
      dateRange: `${args.startDate} to ${args.endDate}`,
      dataState: baseBody.dataState,
      aggregationType: currentCall.result.responseAggregationType ?? baseBody.aggregationType,
      failoverUsed: currentCall.failoverCount > 0,
      authorizedMember: user.email,
    },
    rowCount: currentRows.length,
    rows: currentRows.slice(0, 500),
    comparison,
  };
}

export async function executeGscInspectUrl(
  user: AuthContext,
  args: { siteId: string; inspectionUrl: string }
) {
  await assertSiteAccess(user, args.siteId, "view_analytics");
  const site = await prisma.site.findUniqueOrThrow({ where: { id: args.siteId } });
  const safeUrl = assertUrlMatchesSite(args.inspectionUrl, site.hostname);

  const call = await withGoogleFailover(
    user.orgId,
    { gscProperty: site.gscProperty },
    async ({ accessToken }) => {
      const res = await fetch("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          inspectionUrl: safeUrl,
          siteUrl: site.gscProperty,
        }),
      });
      const json = (await res.json()) as {
        inspectionResult?: Record<string, unknown>;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? `URL Inspection API HTTP ${res.status}`);
      }
      return json.inspectionResult ?? {};
    }
  );

  return {
    provenance: {
      source: "Google Search Console URL Inspection API (Live)",
      property: site.gscProperty,
      inspectedUrl: safeUrl,
      authorizedMember: user.email,
    },
    inspectionResult: call.result,
  };
}

export async function executeGscSitemaps(
  user: AuthContext,
  args: { siteId: string; action?: "list" | "submit"; feedpath?: string }
) {
  const action = args.action ?? "list";
  await assertSiteAccess(user, args.siteId, action === "submit" ? "manage_sources" : "view_analytics");
  const site = await prisma.site.findUniqueOrThrow({ where: { id: args.siteId } });
  const encodedProp = encodeURIComponent(site.gscProperty);

  if (action === "submit") {
    if (!args.feedpath) throw new Error("feedpath is required when action='submit'.");
    const safeFeed = assertUrlMatchesSite(args.feedpath, site.hostname);
    await withGoogleFailover(
      user.orgId,
      { gscProperty: site.gscProperty },
      async ({ accessToken }) => {
        const res = await fetch(
          `https://www.googleapis.com/webmasters/v3/sites/${encodedProp}/sitemaps/${encodeURIComponent(safeFeed)}`,
          {
            method: "PUT",
            headers: { Authorization: `Bearer ${accessToken}` },
          }
        );
        if (!res.ok) {
          throw new Error(`Sitemap submit failed (HTTP ${res.status})`);
        }
        return true;
      }
    );

    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId: site.clientId,
      channel: "MCP",
      action: "GSC_SITEMAP_SUBMITTED",
      target: safeFeed,
    });

    return { ok: true, submitted: safeFeed, property: site.gscProperty };
  }

  const call = await withGoogleFailover(
    user.orgId,
    { gscProperty: site.gscProperty },
    async ({ accessToken }) => {
      const res = await fetch(
        `https://www.googleapis.com/webmasters/v3/sites/${encodedProp}/sitemaps`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const json = (await res.json()) as {
        sitemap?: unknown[];
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? `Sitemaps API HTTP ${res.status}`);
      }
      return json.sitemap ?? [];
    }
  );

  return {
    provenance: {
      source: "Google Search Console Sitemaps API (Live)",
      property: site.gscProperty,
      authorizedMember: user.email,
    },
    sitemaps: call.result,
  };
}

export async function executeGa4LiveReport(
  user: AuthContext,
  args: {
    siteId: string;
    startDate: string;
    endDate: string;
    dimensions: string[];
    metrics: string[];
    limit?: number;
  }
) {
  await assertSiteAccess(user, args.siteId, "view_analytics");
  const site = await prisma.site.findUniqueOrThrow({ where: { id: args.siteId } });
  if (!site.ga4Property) {
    throw new Error(`Site ${site.hostname} has no GA4 property mapped.`);
  }
  const propId = site.ga4Property.startsWith("properties/")
    ? site.ga4Property
    : `properties/${site.ga4Property}`;

  const call = await withGoogleFailover(
    user.orgId,
    { ga4Property: propId },
    async ({ accessToken }) => {
      const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/${propId}:runReport`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          dateRanges: [{ startDate: args.startDate, endDate: args.endDate }],
          dimensions: args.dimensions.map((name) => ({ name })),
          metrics: args.metrics.map((name) => ({ name })),
          limit: Math.min(10_000, Math.max(1, Number(args.limit ?? 200))),
          returnPropertyQuota: true,
        }),
      });
      const json = (await res.json()) as {
        dimensionHeaders?: Array<{ name: string }>;
        metricHeaders?: Array<{ name: string; type: string }>;
        rows?: Array<{
          dimensionValues?: Array<{ value: string }>;
          metricValues?: Array<{ value: string }>;
        }>;
        metadata?: Record<string, unknown>;
        propertyQuota?: Record<string, unknown>;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? `GA4 Data API HTTP ${res.status}`);
      }
      return json;
    }
  );

  const dimNames = (call.result.dimensionHeaders ?? []).map((d) => d.name);
  const metNames = (call.result.metricHeaders ?? []).map((m) => m.name);
  const rows = (call.result.rows ?? []).map((r) => {
    const out: Record<string, string | number> = {};
    (r.dimensionValues ?? []).forEach((v, i) => {
      out[dimNames[i] ?? `dim_${i}`] = v.value;
    });
    (r.metricValues ?? []).forEach((v, i) => {
      const num = Number(v.value);
      out[metNames[i] ?? `metric_${i}`] = Number.isNaN(num) ? v.value : num;
    });
    return out;
  });

  return {
    provenance: {
      source: "Google Analytics 4 Data API (Live)",
      property: propId,
      dateRange: `${args.startDate} to ${args.endDate}`,
      authorizedMember: user.email,
    },
    caveats: call.result.metadata ?? {},
    propertyQuota: call.result.propertyQuota ?? null,
    rowCount: rows.length,
    rows,
  };
}

export async function executeCloudflareZoneAnalytics(
  user: AuthContext,
  args: { siteId: string; days?: number }
) {
  await assertSiteAccess(user, args.siteId, "view_analytics");
  const site = await prisma.site.findUniqueOrThrow({ where: { id: args.siteId } });
  const resolved = await resolveCloudflareTokenForSite(user.orgId, site.hostname);
  if (!resolved.zoneId) {
    return {
      provenance: {
        source: "Cloudflare GraphQL Analytics",
        hostname: site.hostname,
        status: "ZONE_NOT_FOUND",
      },
      message: `No Cloudflare zone matched ${site.hostname} across connected Cloudflare tokens.`,
    };
  }

  const days = Math.min(30, Math.max(1, Number(args.days ?? 14)));
  const end = new Date();
  const start = new Date();
  start.setUTCDate(end.getUTCDate() - days);

  const query = `
    query ZoneStats($zoneTag: string!, $since: Date!, $until: Date!) {
      viewer {
        zones(filter: { zoneTag: $zoneTag }) {
          httpRequests1dGroups(
            limit: 40
            orderBy: [date_ASC]
            filter: { date_geq: $since, date_leq: $until }
          ) {
            dimensions { date }
            sum { requests cachedRequests bytes cachedBytes threats }
          }
        }
      }
    }
  `;

  const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resolved.apiToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query,
      variables: {
        zoneTag: resolved.zoneId,
        since: start.toISOString().slice(0, 10),
        until: end.toISOString().slice(0, 10),
      },
    }),
  });
  const json = (await res.json()) as {
    data?: { viewer?: { zones?: Array<{ httpRequests1dGroups?: unknown[] }> } };
    errors?: Array<{ message: string }>;
  };
  if (!res.ok || (json.errors && json.errors.length > 0)) {
    throw new Error(json.errors?.[0]?.message ?? `Cloudflare GraphQL HTTP ${res.status}`);
  }

  const groups = json.data?.viewer?.zones?.[0]?.httpRequests1dGroups ?? [];
  return {
    provenance: {
      source: "Cloudflare GraphQL Analytics API (Live)",
      zoneId: resolved.zoneId,
      hostname: site.hostname,
      days,
      authorizedMember: user.email,
    },
    dailyGroups: groups,
  };
}

export async function executeBingSubmitUrl(
  user: AuthContext,
  args: { siteId: string; url: string }
) {
  await assertSiteAccess(user, args.siteId, "manage_sources");
  const site = await prisma.site.findUniqueOrThrow({ where: { id: args.siteId } });
  const safeUrl = assertUrlMatchesSite(args.url, site.hostname);
  const bingSiteUrl = site.bingProperty || `https://${site.hostname}/`;

  await withBingFailover(user.orgId, bingSiteUrl, async ({ apiKey, accessToken }) => {
    const endpoint = apiKey
      ? `https://ssl.bing.com/webmaster/api.svc/json/SubmitUrl?apikey=${encodeURIComponent(apiKey)}`
      : `https://ssl.bing.com/webmaster/api.svc/json/SubmitUrl`;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (!apiKey && accessToken) headers.Authorization = `Bearer ${accessToken}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ siteUrl: bingSiteUrl, url: safeUrl }),
    });
    if (!res.ok) {
      throw new Error(`Bing SubmitUrl failed (HTTP ${res.status})`);
    }
    return true;
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    clientId: site.clientId,
    channel: "MCP",
    action: "BING_URL_SUBMITTED",
    target: safeUrl,
  });

  return { ok: true, submittedUrl: safeUrl, bingSiteUrl };
}

export async function executeManageAnnotations(
  user: AuthContext,
  args: {
    siteId: string;
    action?: "list" | "create";
    date?: string;
    category?: string;
    title?: string;
    notes?: string;
  }
) {
  const action = args.action ?? "list";
  await assertSiteAccess(
    user,
    args.siteId,
    action === "create" ? "edit_rules" : "view_analytics"
  );
  const site = await prisma.site.findUniqueOrThrow({ where: { id: args.siteId } });

  if (action === "create") {
    if (!args.title || !args.date) {
      throw new Error("Both date (YYYY-MM-DD) and title are required to create an annotation.");
    }
    const created = await prisma.annotation.create({
      data: {
        siteId: site.id,
        date: args.date.slice(0, 10),
        category: args.category ?? "CAMPAIGN",
        title: args.title.slice(0, 160),
        description: args.notes?.slice(0, 1000) ?? null,
        authorUserId: user.id,
      },
    });
    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId: site.clientId,
      channel: "MCP",
      action: "ANNOTATION_CREATED",
      target: created.id,
      metadata: { date: created.date, title: created.title },
    });
    return { ok: true, annotation: created };
  }

  const rows = await prisma.annotation.findMany({
    where: { siteId: site.id },
    orderBy: { date: "desc" },
    take: 100,
  });
  return { siteId: site.id, hostname: site.hostname, annotations: rows };
}
