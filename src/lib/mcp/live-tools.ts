import { googleUpdatesBetween } from "@/lib/semantic/google-updates";
import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import {
  resolveCloudflareTokenForSite,
  withBingFailover,
  withGoogleFailover,
} from "@/lib/connectors/credential-resolver";
import { normalizeHostname } from "@/lib/connectors/property-matcher";
import {
  GOOGLE_SEARCH_UPDATES,
  getClientMcpRules,
  getLatestFinalGscDate,
  resolveAuthorizedSite,
  resolveDatePreset,
  saveClientMcpRules,
  type ClientMcpRules,
} from "@/lib/mcp/client-rules";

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

function parseJsonIfString<T>(val: unknown): T | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      throw new Error(`Invalid JSON string parameter: ${trimmed.slice(0, 120)}`);
    }
  }
  return val as T;
}

function normalizeUrlPath(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.startsWith("http") ? rawUrl : `https://example.com${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`);
    return u.pathname.replace(/\/+$/, "") || "/";
  } catch {
    return rawUrl.split("?")[0].replace(/\/+$/, "") || "/";
  }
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
    searchType?: "web" | "image" | "video" | "news" | "discover" | "googleNews" | string;
    dataState?: "final" | "all";
    aggregationType?: "auto" | "byPage" | "byProperty";
    dimensionFilterGroups?: unknown[];
    savedFilter?: "branded" | "non_branded" | "blogs";
    segment?: string;
    brandSplit?: boolean;
    rowLimit?: number;
    startRow?: number;
    includeTotals?: boolean;
    compact?: boolean;
    verbose?: boolean;
  }
) {
  const isCompact = args.compact !== false;
  const site = await resolveAuthorizedSite(user, args.siteId);
  const encodedProp = encodeURIComponent(site.gscProperty);
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodedProp}/searchAnalytics/query`;

  const dimensions = args.dimensions ?? [];
  const rowLimit = Math.min(25_000, Math.max(1, Number(args.rowLimit ?? (dimensions.length === 0 ? 1 : 50))));
  const startRow = Math.max(0, Number(args.startRow ?? 0));

  const parsedFilterGroups = parseJsonIfString<unknown[]>(args.dimensionFilterGroups);
  let filterGroups = Array.isArray(parsedFilterGroups)
    ? [...parsedFilterGroups]
    : [];

  if (args.savedFilter) {
    const rules = await getClientMcpRules(site.id);
    if (args.savedFilter === "branded") {
      if (!rules.brandedRegex) {
        throw new Error(`No saved brandedRegex for ${site.hostname}. Save one via manage_client_rules first.`);
      }
      filterGroups.push({
        filters: [{ dimension: "query", operator: "includingRegex", expression: rules.brandedRegex }],
      });
    } else if (args.savedFilter === "non_branded") {
      if (!rules.brandedRegex) {
        throw new Error(`No saved brandedRegex for ${site.hostname}. Save one via manage_client_rules first.`);
      }
      filterGroups.push({
        filters: [{ dimension: "query", operator: "excludingRegex", expression: rules.brandedRegex }],
      });
    } else if (args.savedFilter === "blogs") {
      const blogRegex = rules.blogPathRegex ?? "/blog";
      filterGroups.push({
        filters: [{ dimension: "page", operator: "includingRegex", expression: blogRegex }],
      });
    }
  }

  if (args.segment) {
    const rules = await getClientMcpRules(site.id);
    if (args.segment === "blog") {
      filterGroups.push({
        filters: [{ dimension: "page", operator: "includingRegex", expression: rules.blogPathRegex ?? "/blog" }],
      });
    } else if (args.segment === "landing") {
      const expr = rules.landingPageRegex ?? (rules.landingPageUrls?.length ? rules.landingPageUrls.join("|") : null);
      if (expr) {
        filterGroups.push({
          filters: [{ dimension: "page", operator: "includingRegex", expression: expr }],
        });
      }
    } else {
      const silo = await prisma.trackedGroup.findFirst({
        where: { id: args.segment, siteId: site.id, deletedAt: null },
      });
      if (silo) {
        const items = JSON.parse(silo.itemsJson) as string[];
        if (items.length > 0) {
          const escaped = items.slice(0, 100).map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
          filterGroups.push({
            filters: [{
              dimension: silo.groupType === "KEYWORD_GROUP" ? "query" : "page",
              operator: "includingRegex",
              expression: escaped.join("|"),
            }],
          });
        }
      }
    }
  }

  const baseBody = {
    dimensions,
    searchType: args.searchType ?? "web",
    dataState: args.dataState ?? "final",
    aggregationType: args.aggregationType ?? "auto",
    ...(filterGroups.length > 0 ? { dimensionFilterGroups: filterGroups } : {}),
    rowLimit,
    ...(startRow > 0 ? { startRow } : {}),
  };

  async function runSingle(startDate: string, endDate: string, overrideDims?: string[], overrideLimit?: number) {
    return withGoogleFailover(
      user.orgId,
      { gscProperty: site.gscProperty },
      async ({ accessToken }) => {
        const payload = {
          ...baseBody,
          ...(overrideDims !== undefined ? { dimensions: overrideDims, startRow: undefined } : {}),
          ...(overrideLimit !== undefined ? { rowLimit: overrideLimit } : {}),
          startDate,
          endDate,
        };
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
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

  const wantTotals = args.includeTotals !== false && dimensions.length > 0;
  const [currentCall, totalsCall] = await Promise.all([
    runSingle(args.startDate, args.endDate),
    wantTotals ? runSingle(args.startDate, args.endDate, [], 1).catch(() => null) : Promise.resolve(null),
  ]);

  const currentRows = currentCall.result.rows ?? [];
  const totalsRow = totalsCall?.result.rows?.[0] ?? null;

  let comparison: Record<string, unknown> | undefined;
  if (args.compareStartDate && args.compareEndDate) {
    const [priorCall, priorTotalsCall] = await Promise.all([
      runSingle(args.compareStartDate, args.compareEndDate),
      wantTotals ? runSingle(args.compareStartDate, args.compareEndDate, [], 1).catch(() => null) : Promise.resolve(null),
    ]);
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

    const allCompared = [...comparedRows, ...lostRows];
    const priorTotalsRow = priorTotalsCall?.result.rows?.[0] ?? null;
    comparison = {
      compareRange: `${args.compareStartDate} to ${args.compareEndDate}`,
      totals: priorTotalsRow,
      matchedOrNewCount: comparedRows.length,
      lostCount: lostRows.length,
      totalComparedCount: allCompared.length,
      rows: isCompact
        ? allCompared.map((r) => [
            ...(r.keys ?? []),
            r.current?.clicks ?? 0,
            r.previous?.clicks ?? 0,
            r.delta.clicks,
            r.current?.impressions ?? 0,
            r.previous?.impressions ?? 0,
            r.delta.status,
          ])
        : allCompared,
      ...(isCompact
        ? {
            headers: [
              ...dimensions,
              "currClicks",
              "prevClicks",
              "deltaClicks",
              "currImpr",
              "prevImpr",
              "status",
            ],
          }
        : {}),
    };
  }

  const hasMore = currentRows.length >= rowLimit;
  const nextStartRow = hasMore ? startRow + currentRows.length : null;
  const warning = hasMore
    ? `Showing ${currentRows.length} rows starting at row ${startRow} (rowLimit=${rowLimit}). More rows may exist; pass startRow=${nextStartRow} to fetch the next page.`
    : undefined;

  return {
    dataOrigin: "LIVE_GOOGLE_API",
    freshness: getLatestFinalGscDate(),
    _meta: {
      src: "live",
      prop: site.gscProperty,
      range: `${args.startDate}..${args.endDate}`,
      dataState: baseBody.dataState,
      rows: currentRows.length,
      more: hasMore,
    },
    ...(args.verbose
      ? {
          provenance: {
            source: "Google Search Console (Live API Passthrough)",
            property: site.gscProperty,
            dateRange: `${args.startDate} to ${args.endDate}`,
            searchType: baseBody.searchType,
            dataState: baseBody.dataState,
            aggregationType: currentCall.result.responseAggregationType ?? baseBody.aggregationType,
            failoverUsed: currentCall.failoverCount > 0,
            authorizedMember: user.email,
          },
        }
      : {}),
    totals: totalsRow,
    startRow,
    rowCount: currentRows.length,
    hasMore,
    nextStartRow,
    ...(warning ? { warning } : {}),
    ...(args.compact
      ? {
          headers: [...dimensions, "clicks", "impressions", "ctr", "position"],
          rows: currentRows.map((r) => [
            ...(r.keys ?? []),
            r.clicks,
            r.impressions,
            Number(r.ctr.toFixed(4)),
            Number(r.position.toFixed(2)),
          ]),
        }
      : { rows: currentRows }),
    comparison,
  };
}

export async function executeGscInspectUrl(
  user: AuthContext,
  args: { siteId: string; inspectionUrl: string }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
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
    dataOrigin: "LIVE_GOOGLE_API",
    provenance: {
      source: "Google Search Console URL Inspection API (Live)",
      property: site.gscProperty,
      inspectedUrl: safeUrl,
      authorizedMember: user.email,
    },
    inspectionResult: call.result,
  };
}

export async function executeGscInspectUrlsBatch(
  user: AuthContext,
  args: { siteId: string; urls: string[] }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const uniqueUrls = Array.from(new Set(args.urls)).slice(0, 10);
  if (uniqueUrls.length === 0) throw new Error("Provide 1 to 10 URLs in `urls`.");

  const results = await Promise.all(
    uniqueUrls.map(async (rawUrl) => {
      try {
        const res = await executeGscInspectUrl(user, { siteId: site.id, inspectionUrl: rawUrl });
        const idx = (res.inspectionResult as { indexStatusResult?: Record<string, unknown> })?.indexStatusResult;
        return {
          url: rawUrl,
          ok: true,
          verdict: idx?.verdict ?? null,
          coverageState: idx?.coverageState ?? null,
          indexingState: idx?.indexingState ?? null,
          lastCrawlTime: idx?.lastCrawlTime ?? null,
          googleCanonical: idx?.googleCanonical ?? null,
          userCanonical: idx?.userCanonical ?? null,
        };
      } catch (err) {
        return {
          url: rawUrl,
          ok: false,
          error: err instanceof Error ? err.message : "Inspection failed",
        };
      }
    })
  );

  return {
    dataOrigin: "LIVE_GOOGLE_API",
    property: site.gscProperty,
    inspectedCount: results.length,
    results,
  };
}

export async function executeGscSitemaps(
  user: AuthContext,
  args: { siteId: string; action?: "list" | "submit"; feedpath?: string }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const action = args.action ?? "list";
  await assertSiteAccess(user, site.id, action === "submit" ? "manage_sources" : "view_analytics");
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
    dataOrigin: "LIVE_GOOGLE_API",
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
    startDate?: string;
    endDate?: string;
    compareStartDate?: string;
    compareEndDate?: string;
    dateRanges?: Array<{ startDate: string; endDate: string; name?: string }>;
    dimensions: string[];
    metrics: string[];
    segment?: string;
    dimensionFilter?:
      | {
          fieldName: string;
          matchType?: "EXACT" | "BEGINS_WITH" | "ENDS_WITH" | "CONTAINS" | "FULL_REGEXP" | "PARTIAL_REGEXP";
          value: string;
          caseSensitive?: boolean;
        }
      | Record<string, unknown>;
    metricFilter?: Record<string, unknown>;
    orderBy?: { fieldName: string; type?: "metric" | "dimension"; desc?: boolean };
    orderBys?: unknown[];
    limit?: number;
    offset?: number;
    includeTotals?: boolean;
    includeQuota?: boolean;
    compact?: boolean;
    verbose?: boolean;
  }
) {
  const isCompact = args.compact !== false;
  const site = await resolveAuthorizedSite(user, args.siteId);
  if (!site.ga4Property) {
    throw new Error(`Site ${site.hostname} has no GA4 property mapped.`);
  }
  const propId = site.ga4Property.startsWith("properties/")
    ? site.ga4Property
    : `properties/${site.ga4Property}`;

  const limit = Math.min(10_000, Math.max(1, Number(args.limit ?? 50)));
  const offset = Math.max(0, Number(args.offset ?? 0));
  const parsedDateRanges = parseJsonIfString<Array<{ startDate: string; endDate: string; name?: string }>>(args.dateRanges);
  const dateRanges =
    Array.isArray(parsedDateRanges) && parsedDateRanges.length > 0
      ? parsedDateRanges.map((dr, idx) => ({
          startDate: dr.startDate,
          endDate: dr.endDate,
          name: dr.name ?? (idx === 0 ? "current" : idx === 1 ? "previous" : `range_${idx}`),
        }))
      : args.compareStartDate && args.compareEndDate
        ? [
            { startDate: args.startDate ?? "28daysAgo", endDate: args.endDate ?? "yesterday", name: "current" },
            { startDate: args.compareStartDate, endDate: args.compareEndDate, name: "previous" },
          ]
        : [{ startDate: args.startDate ?? "28daysAgo", endDate: args.endDate ?? "yesterday", name: "current" }];
  const hasCompare = dateRanges.length >= 2;

  let ga4DimensionFilter: Record<string, unknown> | undefined;
  const parsedDf = parseJsonIfString<Record<string, unknown>>(args.dimensionFilter);
  if (parsedDf && typeof parsedDf === "object") {
    if ("fieldName" in parsedDf && typeof parsedDf.fieldName === "string") {
      ga4DimensionFilter = {
        filter: {
          fieldName: parsedDf.fieldName,
          stringFilter: {
            matchType: (parsedDf.matchType as string) ?? "CONTAINS",
            value: String(parsedDf.value ?? ""),
            caseSensitive: Boolean(parsedDf.caseSensitive),
          },
        },
      };
    } else {
      ga4DimensionFilter = parsedDf;
    }
  }

  const parsedMf = parseJsonIfString<Record<string, unknown>>(args.metricFilter);
  const parsedOrderBys = parseJsonIfString<unknown[]>(args.orderBys);
  const parsedOrderBy = parseJsonIfString<{ fieldName?: string; type?: "metric" | "dimension"; desc?: boolean }>(args.orderBy);

  const ga4OrderBys = Array.isArray(parsedOrderBys)
    ? parsedOrderBys
    : parsedOrderBy?.fieldName
      ? [
          parsedOrderBy.type === "dimension"
            ? { dimension: { dimensionName: parsedOrderBy.fieldName }, desc: parsedOrderBy.desc ?? false }
            : { metric: { metricName: parsedOrderBy.fieldName }, desc: parsedOrderBy.desc ?? true },
        ]
      : undefined;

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
          dateRanges,
          dimensions: args.dimensions.map((name) => ({ name })),
          metrics: args.metrics.map((name) => ({ name })),
          ...(ga4DimensionFilter ? { dimensionFilter: ga4DimensionFilter } : {}),
          ...(parsedMf ? { metricFilter: parsedMf } : {}),
          ...(ga4OrderBys ? { orderBys: ga4OrderBys } : {}),
          ...(args.includeTotals !== false ? { metricAggregations: ["TOTAL"] } : {}),
          limit,
          ...(offset > 0 ? { offset } : {}),
          ...(args.includeQuota ? { returnPropertyQuota: true } : {}),
        }),
      });
      const json = (await res.json()) as {
        dimensionHeaders?: Array<{ name: string }>;
        metricHeaders?: Array<{ name: string; type: string }>;
        rows?: Array<{
          dimensionValues?: Array<{ value: string }>;
          metricValues?: Array<{ value: string }>;
        }>;
        totals?: Array<{
          dimensionValues?: Array<{ value: string }>;
          metricValues?: Array<{ value: string }>;
        }>;
        rowCount?: number;
        metadata?: {
          dataLossFromOtherRow?: boolean;
          subjectToThresholding?: boolean;
          samplingMetadatas?: unknown[];
          timeZone?: string;
        };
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

  const mapRow = (r: { dimensionValues?: Array<{ value: string }>; metricValues?: Array<{ value: string }> }) => {
    const out: Record<string, string | number> = {};
    (r.dimensionValues ?? []).forEach((v, i) => {
      out[dimNames[i] ?? `dim_${i}`] = v.value;
    });
    (r.metricValues ?? []).forEach((v, i) => {
      const num = Number(v.value);
      out[metNames[i] ?? `metric_${i}`] = Number.isNaN(num) ? v.value : num;
    });
    return out;
  };

  const rows = (call.result.rows ?? []).map(mapRow);
  const totals = (call.result.totals ?? []).map(mapRow);
  const totalRows = call.result.rowCount ?? rows.length;
  const effectiveReturned = hasCompare ? Math.ceil(rows.length / 2) : rows.length;
  const hasMore = offset + effectiveReturned < totalRows;
  const nextOffset = hasMore ? offset + effectiveReturned : null;

  let comparison: Array<Record<string, unknown>> | undefined;
  if (hasCompare) {
    const keyDims = dimNames.filter((d) => d !== "dateRange");
    const paired = new Map<
      string,
      { dimensions: Record<string, string | number>; current: Record<string, number>; previous: Record<string, number> }
    >();
    for (const r of rows) {
      const dr = String(r.dateRange ?? "current");
      const key = keyDims.map((d) => String(r[d] ?? "")).join(" | ");
      let entry = paired.get(key);
      if (!entry) {
        const dims: Record<string, string | number> = {};
        for (const d of keyDims) dims[d] = r[d] ?? "";
        entry = { dimensions: dims, current: {}, previous: {} };
        paired.set(key, entry);
      }
      const target = dr === "previous" || dr === "date_range_1" ? entry.previous : entry.current;
      for (const m of metNames) target[m] = Number(r[m] ?? 0);
    }
    comparison = Array.from(paired.values()).map((e) => {
      const delta: Record<string, number> = {};
      for (const m of metNames) {
        delta[m] = Number(((e.current[m] ?? 0) - (e.previous[m] ?? 0)).toFixed(2));
      }
      return { ...e.dimensions, current: e.current, previous: e.previous, delta };
    });
  }

  const meta = call.result.metadata;
  const samplingWarning =
    meta?.samplingMetadatas && meta.samplingMetadatas.length > 0
      ? "GA4 applied sampling to this report."
      : meta?.dataLossFromOtherRow
        ? "Some long-tail rows were grouped into (other)."
        : null;

  return {
    dataOrigin: "LIVE_GOOGLE_API",
    _meta: {
      src: "live",
      prop: propId,
      tz: meta?.timeZone ?? site.timezone,
      range: `${dateRanges[0].startDate}..${dateRanges[0].endDate}`,
      ranges: dateRanges,
      rows: rows.length,
      totalRows,
      more: hasMore,
    },
    ...(args.verbose
      ? {
          provenance: {
            source: "Google Analytics 4 Data API (Live)",
            property: propId,
            timeZone: meta?.timeZone ?? site.timezone,
            dateRange: `${dateRanges[0].startDate} to ${dateRanges[0].endDate}`,
            ...(hasCompare ? { compareRange: `${dateRanges[1].startDate} to ${dateRanges[1].endDate}` } : {}),
            dateRangesReturned: dateRanges,
            authorizedMember: user.email,
          },
        }
      : {}),
    samplingWarning,
    thresholdingApplied: Boolean(meta?.subjectToThresholding),
    ...(args.includeQuota ? { propertyQuota: call.result.propertyQuota ?? null } : {}),
    totals: totals.length === 1 ? totals[0] : totals,
    ...(comparison ? { comparison } : {}),
    offset,
    totalRows,
    rowCount: rows.length,
    hasMore,
    nextOffset,
    ...(isCompact
      ? {
          headers: [...dimNames, ...metNames],
          rows: (call.result.rows ?? []).map((r) => [
            ...(r.dimensionValues ?? []).map((v) => v.value),
            ...(r.metricValues ?? []).map((v) => {
              const n = Number(v.value);
              return Number.isNaN(n) ? v.value : n;
            }),
          ]),
        }
      : { rows }),
  };
}

export async function executeGa4GetMetadata(
  user: AuthContext,
  args: { siteId: string }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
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
      const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/${propId}/metadata`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const json = (await res.json()) as {
        dimensions?: Array<{ apiName: string; uiName: string; customDefinition?: boolean; category?: string }>;
        metrics?: Array<{ apiName: string; uiName: string; customDefinition?: boolean; category?: string }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message ?? `GA4 Metadata API HTTP ${res.status}`);
      }
      return json;
    }
  );

  const customDimensions = (call.result.dimensions ?? [])
    .filter((d) => d.customDefinition)
    .map((d) => ({ apiName: d.apiName, uiName: d.uiName }));
  const customMetrics = (call.result.metrics ?? [])
    .filter((m) => m.customDefinition)
    .map((m) => ({ apiName: m.apiName, uiName: m.uiName }));
  const keyEventMetrics = (call.result.metrics ?? [])
    .filter((m) => m.apiName.startsWith("keyEvents:") || m.apiName === "keyEvents" || m.apiName === "conversions")
    .map((m) => ({ apiName: m.apiName, uiName: m.uiName }));

  return {
    dataOrigin: "LIVE_GOOGLE_API",
    property: propId,
    customDimensions,
    customMetrics,
    keyEventMetrics,
  };
}

export async function executeManageClientRules(
  user: AuthContext,
  args: {
    siteId: string;
    action: "get" | "set";
    rules?: ClientMcpRules;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  if (args.action === "set") {
    const saved = await saveClientMcpRules(user, site.id, args.rules ?? {});
    return { ok: true, siteId: site.id, hostname: site.hostname, rules: saved };
  }
  const rules = await getClientMcpRules(site.id);
  return { siteId: site.id, hostname: site.hostname, rules };
}

export async function executeWeeklySepSummary(
  user: AuthContext,
  args: {
    siteId: string;
    preset?: "last_complete_week" | "same_week_last_month" | "last_28d" | "last_7d";
    startDate?: string;
    endDate?: string;
    compareStartDate?: string;
    compareEndDate?: string;
    brandedRegex?: string;
    blogPathRegex?: string;
    llmChannelOrSource?: string;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const rules = await getClientMcpRules(site.id);
  const presetDates = resolveDatePreset(
    args.preset ?? "last_complete_week",
    rules.weekStartsOn ?? 1
  );
  const startDate = args.startDate ?? presetDates.startDate;
  const endDate = args.endDate ?? presetDates.endDate;
  const compareStartDate = args.compareStartDate ?? presetDates.compareStartDate;
  const compareEndDate = args.compareEndDate ?? presetDates.compareEndDate;

  const brandedRegex = args.brandedRegex ?? rules.brandedRegex;
  const blogRegex = args.blogPathRegex ?? rules.blogPathRegex ?? "/blog";
  const llmChannel = args.llmChannelOrSource ?? rules.llmChannelName ?? "AI Assistant";

  const gscOverallP = executeGscLiveQuery(user, {
    siteId: site.id,
    startDate,
    endDate,
    compareStartDate,
    compareEndDate,
    dimensions: [],
    rowLimit: 1,
    includeTotals: false,
  });

  const gscBrandedP = brandedRegex
    ? executeGscLiveQuery(user, {
        siteId: site.id,
        startDate,
        endDate,
        compareStartDate,
        compareEndDate,
        dimensions: [],
        dimensionFilterGroups: [
          { filters: [{ dimension: "query", operator: "includingRegex", expression: brandedRegex }] },
        ],
        rowLimit: 1,
        includeTotals: false,
      })
    : Promise.resolve(null);

  const gscBlogsP = executeGscLiveQuery(user, {
    siteId: site.id,
    startDate,
    endDate,
    compareStartDate,
    compareEndDate,
    dimensions: [],
    dimensionFilterGroups: [
      { filters: [{ dimension: "page", operator: "includingRegex", expression: blogRegex }] },
    ],
    rowLimit: 1,
    includeTotals: false,
  });

  const ga4LlmP = site.ga4Property
    ? executeGa4LiveReport(user, {
        siteId: site.id,
        startDate,
        endDate,
        compareStartDate,
        compareEndDate,
        dimensions: ["sessionDefaultChannelGroup"],
        metrics: ["sessions", "activeUsers", "keyEvents"],
        dimensionFilter: {
          fieldName: "sessionDefaultChannelGroup",
          matchType: "CONTAINS",
          value: llmChannel,
        },
        includeTotals: true,
        compact: true,
      }).catch(() => null)
    : Promise.resolve(null);

  const [overall, branded, blogs, ga4Llm] = await Promise.all([
    gscOverallP,
    gscBrandedP,
    gscBlogsP,
    ga4LlmP,
  ]);

  const extractGsc = (res: Awaited<typeof gscOverallP> | null) => {
    if (!res) return null;
    const row = (res.rows as Array<{ clicks: number; impressions: number; ctr: number; position: number }>)[0];
    const cmpRows = (res.comparison as { rows?: Array<{ previous?: { clicks: number; impressions: number } | null }> } | undefined)?.rows;
    const prev = cmpRows?.[0]?.previous;
    return {
      clicks: row?.clicks ?? 0,
      impressions: row?.impressions ?? 0,
      ctr: row ? Number((row.ctr * 100).toFixed(2)) : 0,
      position: row ? Number(row.position.toFixed(2)) : 0,
      prevClicks: prev?.clicks ?? null,
      prevImpressions: prev?.impressions ?? null,
    };
  };

  const ov = extractGsc(overall)!;
  const br = extractGsc(branded);
  const bl = extractGsc(blogs);
  const nonBranded = br
    ? {
        clicks: Math.max(0, ov.clicks - br.clicks),
        impressions: Math.max(0, ov.impressions - br.impressions),
        prevClicks: ov.prevClicks !== null && br.prevClicks !== null ? Math.max(0, ov.prevClicks - br.prevClicks) : null,
        prevImpressions: ov.prevImpressions !== null && br.prevImpressions !== null ? Math.max(0, ov.prevImpressions - br.prevImpressions) : null,
      }
    : null;

  return {
    dataOrigin: "LIVE_GOOGLE_API",
    site: { siteId: site.id, hostname: site.hostname, gscProperty: site.gscProperty, ga4Property: site.ga4Property },
    dateRange: `${startDate} to ${endDate}`,
    compareRange: `${compareStartDate} to ${compareEndDate}`,
    freshness: getLatestFinalGscDate(),
    sepRows: {
      overall: ov,
      branded: br ?? { note: "Pass brandedRegex or save via manage_client_rules to split branded vs non-branded." },
      nonBranded,
      blogs: bl,
      ga4Llm: ga4Llm ? { totals: ga4Llm.totals, rows: ga4Llm.rows } : null,
    },
  };
}

export async function executeRunLiveRca(
  user: AuthContext,
  args: {
    siteId: string;
    startDate: string;
    endDate: string;
    compareStartDate: string;
    compareEndDate: string;
    dimension?: "query" | "page";
    minClicks?: number;
    topN?: number;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const dim = args.dimension ?? "query";
  const minClicks = Math.max(0, Number(args.minClicks ?? 5));
  const topN = Math.min(50, Math.max(5, Number(args.topN ?? 20)));

  const [dimRes, dailyRes, ga4PagesRes] = await Promise.all([
    executeGscLiveQuery(user, {
      siteId: site.id,
      startDate: args.startDate,
      endDate: args.endDate,
      compareStartDate: args.compareStartDate,
      compareEndDate: args.compareEndDate,
      dimensions: [dim],
      rowLimit: 25_000,
      includeTotals: true,
    }),
    executeGscLiveQuery(user, {
      siteId: site.id,
      startDate: args.startDate,
      endDate: args.endDate,
      compareStartDate: args.compareStartDate,
      compareEndDate: args.compareEndDate,
      dimensions: ["date"],
      rowLimit: 500,
      includeTotals: false,
      compact: true,
    }),
    site.ga4Property && dim === "page"
      ? executeGa4LiveReport(user, {
          siteId: site.id,
          startDate: args.startDate,
          endDate: args.endDate,
          dimensions: ["landingPagePlusQueryString"],
          metrics: ["sessions", "keyEvents"],
          limit: 1000,
        }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const compared = (
    (dimRes.comparison as {
      rows?: Array<{
        keys: string[];
        current: { clicks: number; impressions: number; ctr: number; position: number } | null;
        previous: { clicks: number; impressions: number; ctr: number; position: number } | null;
        delta: { clicks: number; impressions: number; status: string };
      }>;
    })?.rows ?? []
  ).filter((r) => Math.max(r.current?.clicks ?? 0, r.previous?.clicks ?? 0) >= minClicks);

  const gainers = [...compared]
    .filter((r) => r.delta.clicks > 0)
    .sort((a, b) => b.delta.clicks - a.delta.clicks)
    .slice(0, topN);

  const losers = [...compared]
    .filter((r) => r.delta.clicks < 0)
    .sort((a, b) => a.delta.clicks - b.delta.clicks)
    .slice(0, topN);

  const currTot = (dimRes.totals as { clicks: number; impressions: number; ctr: number; position: number } | null);
  const prevTot = ((dimRes.comparison as { totals?: { clicks: number; impressions: number; ctr: number; position: number } | null })?.totals ?? null);

  let driverSplit: Record<string, number> | null = null;
  if (currTot && prevTot && prevTot.impressions > 0) {
    const netClicks = currTot.clicks - prevTot.clicks;
    const expectedFromDemand = (currTot.impressions - prevTot.impressions) * prevTot.ctr;
    const expectedFromCtr = currTot.impressions * (currTot.ctr - prevTot.ctr);
    driverSplit = {
      netClicksDelta: Math.round(netClicks),
      demandContribution: Math.round(expectedFromDemand),
      ctrAndRankingContribution: Math.round(expectedFromCtr),
    };
  }

  let matchedPages: Array<Record<string, unknown>> | undefined;
  if (dim === "page" && ga4PagesRes && Array.isArray(ga4PagesRes.rows)) {
    const gaMap = new Map<string, { sessions: number; keyEvents: number }>();
    for (const r of ga4PagesRes.rows as Array<Record<string, string | number>>) {
      const p = normalizeUrlPath(String(r.landingPagePlusQueryString ?? "/"));
      const prev = gaMap.get(p) ?? { sessions: 0, keyEvents: 0 };
      gaMap.set(p, {
        sessions: prev.sessions + Number(r.sessions ?? 0),
        keyEvents: prev.keyEvents + Number(r.keyEvents ?? 0),
      });
    }
    matchedPages = losers.map((r) => {
      const path = normalizeUrlPath(r.keys[0] ?? "/");
      const ga = gaMap.get(path);
      return {
        url: r.keys[0],
        path,
        gscClicksDelta: r.delta.clicks,
        gscCurrentClicks: r.current?.clicks ?? 0,
        gscPrevClicks: r.previous?.clicks ?? 0,
        ga4Sessions: ga?.sessions ?? null,
        ga4KeyEvents: ga?.keyEvents ?? null,
      };
    });
  }

  const relevantUpdates = googleUpdatesBetween(args.compareStartDate, args.endDate);

  return {
    dataOrigin: "VYUH_ANALYSIS",
    underlyingSource: "LIVE_GOOGLE_API",
    site: { siteId: site.id, hostname: site.hostname },
    dimension: dim,
    totalEvaluatedRows: dimRes.rowCount,
    truncated: dimRes.hasMore,
    ...(dimRes.hasMore
      ? {
          truncationWarning: `Evaluated the top 25,000 ${dim} rows by clicks; additional long-tail rows exist beyond 25,000.`,
        }
      : {}),
    totals: { current: currTot, previous: prevTot },
    driverSplit,
    gainers,
    losers,
    ...(matchedPages ? { matchedGscGa4Losers: matchedPages } : {}),
    dailySeries: dailyRes.rows,
    googleUpdatesInWindow: relevantUpdates,
  };
}

export async function executeGetPageSpeedMetrics(
  user: AuthContext,
  args: { siteId: string; url?: string; strategy?: "mobile" | "desktop" | "both" }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const targetUrl = args.url
    ? assertUrlMatchesSite(args.url, site.hostname)
    : `https://${site.hostname}/`;
  const strategy = args.strategy ?? "both";
  const strategies = strategy === "both" ? (["mobile", "desktop"] as const) : ([strategy] as const);
  const apiKey = process.env.PAGESPEED_API_KEY ?? process.env.GOOGLE_PAGESPEED_API_KEY;

  const runs = await Promise.all(
    strategies.map(async (strat) => {
      const qs = new URLSearchParams({ url: targetUrl, strategy: strat, category: "performance" });
      if (apiKey) qs.set("key", apiKey);
      const res = await fetch(
        `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${qs.toString()}`,
        { signal: AbortSignal.timeout(25_000) }
      );
      const json = (await res.json()) as {
        lighthouseResult?: {
          categories?: { performance?: { score?: number } };
          audits?: Record<string, { displayValue?: string; numericValue?: number }>;
        };
        error?: { message?: string };
      };
      if (!res.ok) {
        return { strategy: strat, ok: false, error: json.error?.message ?? `HTTP ${res.status}` };
      }
      const lhr = json.lighthouseResult;
      const audits = lhr?.audits ?? {};
      return {
        strategy: strat,
        ok: true,
        performanceScore: lhr?.categories?.performance?.score
          ? Math.round(lhr.categories.performance.score * 100)
          : null,
        lcp: audits["largest-contentful-paint"]?.displayValue ?? null,
        cls: audits["cumulative-layout-shift"]?.displayValue ?? null,
        inp: audits["interaction-to-next-paint"]?.displayValue ?? null,
        fcp: audits["first-contentful-paint"]?.displayValue ?? null,
        ttfb: audits["server-response-time"]?.displayValue ?? null,
      };
    })
  );

  return {
    dataOrigin: "LIVE_GOOGLE_API",
    url: targetUrl,
    results: runs,
  };
}

export async function executeCloudflareZoneAnalytics(
  user: AuthContext,
  args: { siteId: string; days?: number }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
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
    daysCount: groups.length,
    daily: groups,
  };
}

export async function executeBingSubmitUrl(
  user: AuthContext,
  args: { siteId: string; url: string }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  await assertSiteAccess(user, site.id, "manage_sources");
  const safeUrl = assertUrlMatchesSite(args.url, site.hostname);
  const siteUrl = site.bingProperty ?? `https://${site.hostname}/`;

  await withBingFailover(user.orgId, siteUrl, async ({ apiKey, accessToken }) => {
    const endpoint = apiKey
      ? `https://ssl.bing.com/webmaster/api.svc/json/SubmitUrl?apikey=${encodeURIComponent(apiKey)}`
      : "https://ssl.bing.com/webmaster/api.svc/json/SubmitUrl";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ siteUrl, url: safeUrl }),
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
    action: "BING_SUBMIT_URL",
    target: safeUrl,
  });

  return { ok: true, submittedUrl: safeUrl, bingProperty: siteUrl };
}

export async function executeManageAnnotations(
  user: AuthContext,
  args: {
    siteId: string;
    action?: "list" | "create";
    date?: string;
    title?: string;
    category?: string;
    notes?: string;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  if (args.action === "create") {
    await assertSiteAccess(user, site.id, "edit_rules");
    if (!args.date || !args.title) {
      throw new Error("date (YYYY-MM-DD) and title are required when creating an annotation.");
    }
    const created = await prisma.annotation.create({
      data: {
        siteId: site.id,
        date: args.date,
        title: args.title,
        category: args.category ?? "SITE_CHANGE",
        description: args.notes ?? "",
        authorUserId: user.id,
      },
    });
    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId: site.clientId,
      channel: "MCP",
      action: "ANNOTATION_CREATED",
      target: `${args.date}: ${args.title}`,
    });
    return { ok: true, annotation: created, googleUpdates: GOOGLE_SEARCH_UPDATES };
  }

  const rows = await prisma.annotation.findMany({
    where: { siteId: site.id },
    orderBy: { date: "desc" },
    take: 50,
  });
  return { siteId: site.id, annotations: rows, googleUpdates: GOOGLE_SEARCH_UPDATES };
}

export async function executeBingLiveQuery(
  user: AuthContext,
  args: {
    siteId: string;
    reportType?: "traffic" | "queries" | "pages" | "crawl";
    startDate?: string;
    endDate?: string;
    limit?: number;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  if (!site.bingProperty) {
    return {
      ok: false,
      error: {
        code: "BING_NOT_CONNECTED",
        message: `Site ${site.hostname} has no Bing Webmaster property linked.`,
        retryable: false,
        nextAction: "Call link_property with source='bing' to connect a Bing Webmaster site.",
      },
    };
  }

  const reportType = args.reportType ?? "traffic";
  const endpointMap: Record<string, string> = {
    traffic: "GetRankAndTrafficStats",
    queries: "GetQueryStats",
    pages: "GetPageStats",
    crawl: "GetCrawlStats",
  };
  const method = endpointMap[reportType] ?? "GetRankAndTrafficStats";
  const base = "https://ssl.bing.com/webmaster/api.svc/json";

  const call = await withBingFailover<{ d?: Array<Record<string, unknown>> }>(
    user.orgId,
    site.bingProperty,
    async (cred) => {
      const qs = cred.accessToken
        ? `siteUrl=${encodeURIComponent(site.bingProperty!)}`
        : `siteUrl=${encodeURIComponent(site.bingProperty!)}&apikey=${encodeURIComponent((cred.apiKey ?? "").trim())}`;
      const headers: Record<string, string> = cred.accessToken
        ? { Authorization: `Bearer ${cred.accessToken}` }
        : {};
      const res = await fetch(`${base}/${method}?${qs}`, { headers });
      if (!res.ok) throw new Error(`Bing ${method} HTTP ${res.status}`);
      return res.json() as Promise<{ d?: Array<Record<string, unknown>> }>;
    }
  );

  const parseBingDate = (raw: unknown): string => {
    const m = String(raw ?? "").match(/\/Date\((\d+)/);
    return m ? new Date(Number(m[1])).toISOString().slice(0, 10) : String(raw ?? "").slice(0, 10);
  };

  let rows = (call.result.d ?? []).map((r) => ({
    ...r,
    date: parseBingDate(r.Date),
  }));

  if (args.startDate) rows = rows.filter((r) => r.date >= args.startDate!);
  if (args.endDate) rows = rows.filter((r) => r.date <= args.endDate!);

  const limit = Math.min(500, Math.max(1, Number(args.limit ?? 50)));
  const truncated = rows.length > limit;
  const sliced = rows.slice(0, limit);

  const totals =
    reportType === "traffic" || reportType === "queries" || reportType === "pages"
      ? {
          clicks: rows.reduce((s, r) => s + Number((r as Record<string, unknown>).Clicks ?? 0), 0),
          impressions: rows.reduce((s, r) => s + Number((r as Record<string, unknown>).Impressions ?? 0), 0),
        }
      : undefined;

  return {
    meta: {
      source: "live",
      provider: "Bing Webmaster API",
      property: site.bingProperty,
      dateRange: args.startDate && args.endDate ? `${args.startDate} to ${args.endDate}` : "API available window",
      rowCount: sliced.length,
      totalRows: rows.length,
      truncated,
    },
    ...(totals ? { totals } : {}),
    rows: sliced,
  };
}

export async function executeCloudflareLive(
  user: AuthContext,
  args: {
    siteId: string;
    startDate?: string;
    endDate?: string;
    days?: number;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const cfTok = await resolveCloudflareTokenForSite(user.orgId, site.id);
  if (!cfTok?.apiToken) {
    return {
      ok: false,
      error: {
        code: "CLOUDFLARE_NOT_CONNECTED",
        message: `Site ${site.hostname} has no Cloudflare API token configured.`,
        retryable: false,
        nextAction: "Connect Cloudflare on Connect Sources or via link_property.",
      },
    };
  }

  const endDate = args.endDate ?? new Date().toISOString().slice(0, 10);
  const days = Math.min(90, Math.max(1, Number(args.days ?? 28)));
  const startDate =
    args.startDate ??
    new Date(new Date(`${endDate}T00:00:00Z`).getTime() - (days - 1) * 86400_000)
      .toISOString()
      .slice(0, 10);

  // Resolve matching zone
  const zonesRes = await fetch("https://api.cloudflare.com/client/v4/zones?per_page=50", {
    headers: { Authorization: `Bearer ${cfTok.apiToken}` },
  });
  const zonesJson = (await zonesRes.json()) as {
    success?: boolean;
    result?: Array<{ id: string; name: string }>;
  };
  const siteHost = normalizeHostname(site.hostname);
  const zone = (zonesJson.result ?? []).find(
    (z) => normalizeHostname(z.name) === siteHost || siteHost.endsWith(`.${normalizeHostname(z.name)}`)
  );
  if (!zone) {
    return {
      ok: false,
      error: {
        code: "CLOUDFLARE_ZONE_NOT_FOUND",
        message: `No Cloudflare zone matching "${site.hostname}" found on the configured token.`,
        retryable: false,
      },
    };
  }

  const query = `query($zoneTag: string!, $since: Date!, $until: Date!) {
    viewer {
      zones(filter: { zoneTag: $zoneTag }) {
        httpRequests1dGroups(limit: 90, filter: { date_geq: $since, date_leq: $until }, orderBy: [date_ASC]) {
          dimensions { date }
          sum { requests cachedRequests bytes cachedBytes threats }
        }
      }
    }
  }`;

  const gqlRes = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfTok.apiToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query,
      variables: { zoneTag: zone.id, since: startDate, until: endDate },
    }),
  });
  const gqlJson = (await gqlRes.json()) as {
    data?: {
      viewer?: {
        zones?: Array<{
          httpRequests1dGroups?: Array<{
            dimensions: { date: string };
            sum: { requests: number; cachedRequests: number; bytes: number; cachedBytes: number; threats: number };
          }>;
        }>;
      };
    };
  };

  const groups = gqlJson.data?.viewer?.zones?.[0]?.httpRequests1dGroups ?? [];
  const totals = groups.reduce(
    (acc, g) => {
      acc.requests += g.sum.requests;
      acc.cachedRequests += g.sum.cachedRequests;
      acc.threats += g.sum.threats;
      return acc;
    },
    { requests: 0, cachedRequests: 0, threats: 0 }
  );

  return {
    meta: {
      source: "live",
      provider: "Cloudflare GraphQL API",
      zone: zone.name,
      dateRange: `${startDate} to ${endDate}`,
      rowCount: groups.length,
    },
    totals,
    daily: groups.map((g) => ({ date: g.dimensions.date, ...g.sum })),
  };
}

export async function executeGscGenerativeAi(
  user: AuthContext,
  args: { siteId: string; startDate?: string; endDate?: string; limit?: number }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const end = args.endDate ?? getLatestFinalGscDate().date;
  const start =
    args.startDate ??
    new Date(new Date(`${end}T00:00:00Z`).getTime() - 27 * 86400_000).toISOString().slice(0, 10);

  const rows = await prisma.gscGenerativeAiDailyFact.findMany({
    where: { siteId: site.id, date: { gte: start, lte: end } },
    orderBy: [{ impressions: "desc" }],
    take: Math.min(500, Math.max(1, Number(args.limit ?? 50))),
  });

  return {
    meta: {
      source: rows.length > 0 ? "cache" : "unavailable",
      dateRange: `${start} to ${end}`,
      rowCount: rows.length,
      note:
        rows.length === 0
          ? "GSC API does not currently expose AI Overviews/AI Mode breakdown for this property; sync or import Generative AI data where supported."
          : "Stored GSC Generative AI facts",
    },
    totals: {
      clicks: rows.reduce((s, r) => s + r.clicks, 0),
      impressions: rows.reduce((s, r) => s + r.impressions, 0),
    },
    rows,
  };
}
