import { prisma } from "@/lib/db";
import { recordAuditEvent } from "@/lib/audit";
import { assertClientAccess, assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import {
  getAlertsAndChanges,
  getGbpIntelligence,
  getKeywordIntelligence,
  getPageIntelligence,
  getPortfolioSummary,
  getSiteOverview,
  getSocialSerpIntelligence,
  getStrikingDistanceReport,
  getTechnicalSeoSummary,
} from "@/lib/semantic/queries";
import { getSeasonalFestiveIntelligence } from "@/lib/semantic/seasonal-festive";
import {
  getTrackedGroupDetail,
  listSiteTrackedGroups,
} from "@/lib/semantic/tracked-groups";
import {
  getBingAnalytics,
  getGa4Analytics,
} from "@/lib/semantic/analytics";
import { getSiteAiVisibilityReport } from "@/lib/semantic/ai-visibility";
import { getAiPlatformsAndPageMatrix } from "@/lib/semantic/ai-platforms";
import {
  getInsightDetails,
  getPlatformHealthFindings,
  getRadarAlertDetails,
  getRadarAlerts,
  listClientInsights,
} from "@/lib/ai/insights-radar-tools";
import { explainMetricChange } from "@/lib/semantic/metric-reasoning";
import { getConnectivityStatus } from "@/lib/semantic/connectivity";
import {
  executeBingLiveQuery,
  executeBingSubmitUrl,
  executeCloudflareLive,
  executeCloudflareZoneAnalytics,
  executeGa4GetMetadata,
  executeGa4LiveReport,
  executeGetPageSpeedMetrics,
  executeGscGenerativeAi,
  executeGscInspectUrl,
  executeGscInspectUrlsBatch,
  executeGscLiveQuery,
  executeGscSitemaps,
  executeManageAnnotations,
  executeManageClientRules,
  executeRunLiveRca,
  executeWeeklySepSummary,
} from "@/lib/mcp/live-tools";
import { resolveAuthorizedSite, testBrandedRegex } from "@/lib/mcp/client-rules";
import {
  addSiloItems,
  createSilo,
  deleteSilo,
  findSiloItem,
  getSiloLive,
  listSilos,
  removeSiloItems,
  updateSilo,
  updateSiloItems,
} from "@/lib/mcp/silos";
import {
  addChangeLog,
  detectChanges,
  diffSnapshots,
  listChangeLog,
  listSnapshots,
  takeSnapshots,
} from "@/lib/mcp/snapshots";
import { getImpactReport, getSiloTrend } from "@/lib/mcp/impact";
import { getDataCoverage, runParityCheck, verifyPropertyMapping } from "@/lib/mcp/parity";
import {
  addSiteToClient,
  approveMcpRequest,
  createClientWorkspace,
  getConnectionHealthLive,
  listApprovalRequests,
  listAvailableProperties,
  queueClientOrSiteDelete,
  queuePropertyLinkChange,
  resyncSiteSources,
  updateClientWorkspace,
} from "@/lib/mcp/workspace";
import {
  createMcpReport,
  createMcpReportShareLink,
  getMcpProjectTimeline,
  manageMcpDemand,
  deleteMcpReport,
  getMcpReport,
  getReportTimelineInsights,
  listMcpReports,
  plotReportTimelineEvent,
  updateMcpReport,
} from "@/lib/mcp/reports";
import { executeUndoWrite } from "@/lib/mcp/undo";
import {
  ALL_TOOL_SOURCES,
  getFourToolPortfolioOverview,
  getFourToolSiteOverview,
  type ToolSourceKey,
} from "@/lib/semantic/four-tools";

export interface McpToolDefinition {
  name: string;
  group: string;
  accessMode: "READ_ONLY" | "WRITE" | "APPROVAL_GATED";
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpPromptDefinition {
  name: string;
  title: string;
  description: string;
  arguments: Array<{ name: string; description: string; required: boolean }>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "list_authorized_clients",
    group: "Account & portfolio",
    accessMode: "READ_ONLY",
    description:
      "List clients, sites, sync health and headline 28-day GSC performance authorized for the authenticated O+ user. Pass `search` (client name or domain) or `limit` to avoid returning every site.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Lookback window in days (7, 28, 90). Default 28." },
        search: { type: "string", description: "Optional filter matching clientName or hostname (case-insensitive)." },
        limit: { type: "number", description: "Optional max number of sites to return." },
      },
    },
  },
  {
    name: "get_four_tool_overview",
    group: "All 4 Tools (GSC · GA4 · Cloudflare · Bing)",
    accessMode: "READ_ONLY",
    description:
      "Retrieve unified, reconciled data across ALL 4 connected SEO & edge tools — Google Search Console (both Finalized AND Fresh/Preliminary dates clearly separated), GA4 (organic & total sessions, users, engagement/bounce, conversions/key events, landing pages), Cloudflare (edge requests, bandwidth, cache hit rate, 2xx/3xx/4xx/5xx status codes, availability, Googlebot/Bingbot/AI bot activity), and Bing Webmaster Tools (clicks, impressions, CTR, position, top queries/pages, crawl/index signals) — for an authorized site or entire authorized portfolio. Always returns all 4 tools with explicit per-tool status without summing incompatible metrics across sources.",
    inputSchema: {
      type: "object",
      properties: {
        siteId: {
          type: "string",
          description:
            "Optional authorized O+ site ID. Omit to get the portfolio-wide 4-tool overview across all authorized clients.",
        },
        days: { type: "number", description: "Lookback window in days (7, 28, 60, 90). Default 28." },
        sources: {
          type: "array",
          items: { type: "string", enum: ["gsc", "ga4", "cloudflare", "bing"] },
          description:
            "Sources to include (defaults to all 4: ['gsc', 'ga4', 'cloudflare', 'bing']).",
        },
        includePreliminary: {
          type: "boolean",
          description:
            "Include fresh/preliminary GSC dates alongside finalized totals (default true).",
        },
      },
    },
  },
  {
    name: "get_search_performance",
    group: "Search performance",
    accessMode: "READ_ONLY",
    description:
      "Get GSC clicks, impressions, CTR, impression-weighted average position (both Finalized AND Fresh/Preliminary breakdown), period comparison, branded split, hidden-term gap, provenance, AND unified 4-tool summary across GSC, GA4, Cloudflare, and Bing for an authorized site. Whenever any metric increased or decreased, follow up with explain_metric_change.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string", description: "O+ site ID from list_authorized_clients" },
        days: { type: "number", description: "Lookback days (default 28)" },
        includeProvisional: {
          type: "boolean",
          description: "Include latest 3 provisional GSC days in headline totals (default false; fresh/preliminary days are always returned separately in `preliminary` and `fourTools.gsc.preliminary`).",
        },
        sources: {
          type: "array",
          items: { type: "string", enum: ["gsc", "ga4", "cloudflare", "bing"] },
          description: "Tools to include in the companion 4-tool summary (default: ['gsc', 'ga4', 'cloudflare', 'bing']).",
        },
      },
    },
  },
  {
    name: "get_keyword_intelligence",
    group: "Keyword intelligence",
    accessMode: "READ_ONLY",
    description:
      "Analyze top queries, branded vs non-branded split, keyword buckets and striking distance opportunities (paginated for efficient context).",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        days: { type: "number" },
        branded: { type: "string", enum: ["ALL", "BRANDED", "NON_BRANDED"] },
        bucket: { type: "string" },
        includeStrikingDistance: { type: "boolean" },
        limit: { type: "number", description: "Max 50 (default 20)" },
        offset: { type: "number" },
      },
    },
  },
  {
    name: "get_page_intelligence",
    group: "Page intelligence",
    accessMode: "READ_ONLY",
    description:
      "Retrieve top landing pages, period-over-period click deltas and content decay candidates for an authorized site.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        days: { type: "number" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "get_technical_seo",
    group: "Technical SEO",
    accessMode: "READ_ONLY",
    description:
      "Inspect URL indexing status, coverage states and Google-selected vs declared canonical mismatches.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
      },
    },
  },
  {
    name: "get_gbp_intelligence",
    group: "GBP intelligence",
    accessMode: "READ_ONLY",
    description:
      "Get Google Business Profile location metrics, review volume/rating, coverage start date and versioned O+ review sentiment & themes.",
    inputSchema: {
      type: "object",
      required: ["clientId"],
      properties: {
        clientId: { type: "string" },
      },
    },
  },
  {
    name: "get_social_serp",
    group: "Social SERP",
    accessMode: "READ_ONLY",
    description:
      "Get SERP-only discovered/verified brand social profiles, query coverage and observed Google SERP rankings (no social OAuth analytics).",
    inputSchema: {
      type: "object",
      required: ["clientId"],
      properties: {
        clientId: { type: "string" },
      },
    },
  },
  {
    name: "get_alerts_and_changes",
    group: "Alerts & changes",
    accessMode: "READ_ONLY",
    description:
      "Retrieve deduplicated open/watch/resolved SEO alerts (finalised-data-only) with full structured supporting evidence AND two-sided reasoning: `validReasoning` (why the alert is valid), `incorrectReasoning` (why the alert may be wrong / false-positive risks), and `validityAssessment` (confidence + concrete verification steps), plus timeline annotations for authorized sites. Whenever explaining an SEO alert, clearly present both Why the alert is valid and Why the alert may be wrong grounded strictly in the returned evidence without fabricating claims.",
    inputSchema: {
      type: "object",
      properties: {
        siteId: { type: "string" },
        status: { type: "string", enum: ["OPEN", "RESOLVED", "DISMISSED"] },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "get_report_summary",
    group: "Reporting",
    accessMode: "READ_ONLY",
    description:
      "Compile a structured, provenance-backed client performance summary across GSC, content decay, technical indexing and alerts. Pair with explain_metric_change so every reported metric shift includes quantified drivers, evidence, caveats, and next checks.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        days: { type: "number" },
      },
    },
  },
  {
    name: "get_seasonal_festive_analysis",
    group: "Seasonal & festive",
    accessMode: "READ_ONLY",
    description:
      "Analyze historical monthly seasonality index and India + Global festive window surges or dips (Diwali, Holi, Navratri, BFCM, Year-End) to distinguish seasonal changes from SEO drops.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
      },
    },
  },
  {
    name: "get_tracked_groups",
    group: "Custom tracked silos",
    accessMode: "READ_ONLY",
    description:
      "Retrieve custom Keyword Groups (e.g. product launch clusters) and Page Groups (e.g. agency-published blogs) with isolated clicks, impressions, quick wins, early alerts, and launch ROI impact.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        groupId: {
          type: "string",
          description: "Optional groupId for full per-item silo drilldown",
        },
        days: { type: "number", description: "Lookback window (7, 28, 60, 90)" },
      },
    },
  },
  {
    name: "get_ga4_analytics",
    group: "GA4 analytics",
    accessMode: "READ_ONLY",
    description:
      "Retrieve GA4 sessions, users, views, engagement rate, key events, revenue, channels, source/medium, AI assistant referrals, landing pages, and 404s for an authorized site.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        days: { type: "number" },
      },
    },
  },
  {
    name: "get_bing_analytics",
    group: "Bing Webmaster",
    accessMode: "READ_ONLY",
    description:
      "Retrieve Bing Webmaster clicks, impressions, CTR, average position, index count, Bingbot crawl errors, and inbound links for an authorized site.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        days: { type: "number" },
      },
    },
  },
  {
    name: "get_ai_and_crawler_visibility",
    group: "AI & Cloudflare Crawlers",
    accessMode: "READ_ONLY",
    description:
      "Retrieve unified AI/LLM visibility connecting Cloudflare/server AI bot crawls (ChatGPT, Claude, Perplexity, Gemini, Copilot), per-page crawler frequency, AI citations, and GA4 AI referral sessions & key events.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        days: { type: "number" },
      },
    },
  },
  {
    name: "list_client_insights",
    group: "Insights & Radar",
    accessMode: "READ_ONLY",
    description:
      "Retrieve existing VYUH Insights opportunities (positive & negative findings, priority score, confidence, workflow status) generated by the Insights engine without duplicating detection.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        category: { type: "string" },
        status: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "get_insight_details",
    group: "Insights & Radar",
    accessMode: "READ_ONLY",
    description:
      "Get full evidence, supporting rows, priority breakdown, and related Insights/Radar findings for a specific Insight opportunityId.",
    inputSchema: {
      type: "object",
      required: ["siteId", "opportunityId"],
      properties: {
        siteId: { type: "string" },
        opportunityId: { type: "string" },
      },
    },
  },
  {
    name: "get_radar_alerts",
    group: "Insights & Radar",
    accessMode: "READ_ONLY",
    description:
      "Retrieve deduplicated Radar SEO alerts (open, watch, resolved) detected across 7d, 28d, and 90d horizons for an authorized site, including structured `supportingEvidence`, `validReasoning` (why the alert is valid), `incorrectReasoning` (false-positive risks & caveats), and `validityAssessment` (confidence & verification steps). Present both sides when explaining alerts.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        status: { type: "string", enum: ["OPEN", "RESOLVED", "DISMISSED", "ALL"] },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "get_radar_alert_details",
    group: "Insights & Radar",
    accessMode: "READ_ONLY",
    description:
      "Get full baseline vs current evidence, affected URLs/queries, `validReasoning` (why the alert is valid), `incorrectReasoning` (why the alert may be wrong / false-positive risks), and `validityAssessment` for a specific Radar alertId. Always present both valid and counter-reasoning strictly grounded in returned data.",
    inputSchema: {
      type: "object",
      required: ["siteId", "alertId"],
      properties: {
        siteId: { type: "string" },
        alertId: { type: "string" },
      },
    },
  },
  {
    name: "get_platform_health_findings",
    group: "Platform Health",
    accessMode: "READ_ONLY",
    description:
      "Inspect VYUH connector sync reliability, data freshness, and partial-import anomalies so AI can distinguish platform/sync issues from genuine SEO drops.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
      },
    },
  },
  {
    name: "check_connectivity_status",
    group: "Platform Health",
    accessMode: "READ_ONLY",
    description:
      "Verify live Bing Webmaster, cloud database, Google OAuth, SERP/CrUX, encryption key, and Remote MCP HTTPS/OAuth connectivity. OWNER receives full system & cloud diagnostics; non-OWNER roles receive strictly client-scoped source connectivity for their authorized clients only. Never exposes raw secrets.",
    inputSchema: {
      type: "object",
      properties: {
        scope: {
          type: "string",
          enum: ["auto", "system", "client"],
          description:
            "Diagnostic scope. 'system' requires OWNER role; 'client' scopes to authorized clients; 'auto' defaults to system for OWNER and client for other roles.",
        },
        siteId: {
          type: "string",
          description: "Optional authorized O+ site ID for site-level source connectivity.",
        },
        clientId: {
          type: "string",
          description: "Optional authorized O+ client ID for client-level source connectivity.",
        },
        search: {
          type: "string",
          description: "Optional filter matching clientName or hostname in the returned sites list.",
        },
        summaryOnly: {
          type: "boolean",
          description: "When true, omits the per-site connectivity array to minimize token usage.",
        },
      },
    },
  },
  {
    name: "explain_metric_change",
    group: "Metric reasoning",
    accessMode: "READ_ONLY",
    description:
      "Explain WHY a metric increased, decreased, or stayed flat vs the baseline period. Returns a reconciled factor breakdown (e.g. demand/impressions vs CTR/ranking), ranked primary & offsetting drivers across queries, pages, buckets, devices, countries, channels, or clients, correlated alerts/annotations/seasonal windows, explicit confidence & data caveats, and a human-readable narrative. Call this whenever reporting a metric change and structure the response as: What changed → Why it changed (quantified drivers) → Evidence & caveats → Recommended next checks.",
    inputSchema: {
      type: "object",
      properties: {
        siteId: {
          type: "string",
          description:
            "O+ site ID from list_authorized_clients. Omit to explain portfolio-level changes across all clients authorized for this user.",
        },
        metric: {
          type: "string",
          enum: [
            "clicks",
            "impressions",
            "ctr",
            "weightedPosition",
            "sessions",
            "keyEvents",
            "bingClicks",
          ],
          description: "Metric to explain (default: clicks).",
        },
        days: {
          type: "number",
          description: "Lookback window in days (7, 28, 60, 90). Default 28.",
        },
        includeProvisional: {
          type: "boolean",
          description: "Include latest 3 provisional GSC days (default false).",
        },
        topN: {
          type: "number",
          description: "Max drivers per dimension (3–15, default 5).",
        },
      },
    },
  },
  {
    name: "propose_action",
    group: "Actions",
    accessMode: "APPROVAL_GATED",
    description:
      "Submit an approval-gated write proposal (CREATE_NOTE, RESOLVE_ALERT, ASSIGN_TASK, or DRAFT_GBP_REPLY). Creates a PENDING request in the O+ MCP Approval Queue; never mutates live data without explicit human approval.",
    inputSchema: {
      type: "object",
      required: ["clientId", "actionType", "title", "summary", "payload"],
      properties: {
        clientId: { type: "string" },
        siteId: { type: "string" },
        actionType: {
          type: "string",
          enum: ["CREATE_NOTE", "RESOLVE_ALERT", "ASSIGN_TASK", "DRAFT_GBP_REPLY"],
        },
        title: { type: "string" },
        summary: { type: "string" },
        payload: { type: "object" },
      },
    },
  },
  {
    name: "gsc_live_query",
    group: "Google Search Console (Live API Parity)",
    accessMode: "READ_ONLY",
    description:
      "Execute any official Google Search Console Search Analytics query live through Vyuh with multi-account failover: any combination of dimensions (date, query, page, country, device, searchAppearance), dimensionFilterGroups (equals, contains, includingRegex, excludingRegex), searchType (web, image, video, news, discover, googleNews), dataState (final or all), rowLimit up to 25,000, and optional comparison dates.",
    inputSchema: {
      type: "object",
      required: ["siteId", "startDate", "endDate"],
      properties: {
        siteId: { type: "string" },
        startDate: { type: "string", description: "YYYY-MM-DD" },
        endDate: { type: "string", description: "YYYY-MM-DD" },
        compareStartDate: { type: "string", description: "Optional prior YYYY-MM-DD" },
        compareEndDate: { type: "string", description: "Optional prior YYYY-MM-DD" },
        dimensions: { type: "array", items: { type: "string" } },
        dataState: { type: "string", enum: ["final", "all"] },
        aggregationType: { type: "string", enum: ["auto", "byPage", "byProperty"] },
        dimensionFilterGroups: { type: "array", items: { type: "object" } },
        savedFilter: { type: "string", enum: ["branded", "non_branded", "blogs"], description: "Apply saved client rule" },
        searchType: { type: "string", enum: ["web", "image", "video", "news", "discover", "googleNews"] },
        rowLimit: { type: "number", description: "1 to 25000 (default 1000)" },
        startRow: { type: "number", description: "0-based pagination offset" },
        includeTotals: { type: "boolean", description: "Include 0-dimension exact property totals row (default true)" },
        compact: { type: "boolean", description: "Return compact headers+rows arrays (40-60% fewer tokens)" },
      },
    },
  },
  {
    name: "gsc_inspect_url",
    group: "Google Search Console (Live API Parity)",
    accessMode: "READ_ONLY",
    description:
      "Inspect a specific URL on an authorized site using the live Google Search Console URL Inspection API (coverage state, Google-selected canonical, last crawl time, mobile/rich results).",
    inputSchema: {
      type: "object",
      required: ["siteId", "inspectionUrl"],
      properties: {
        siteId: { type: "string" },
        inspectionUrl: { type: "string" },
      },
    },
  },
  {
    name: "gsc_sitemaps",
    group: "Google Search Console (Live API Parity)",
    accessMode: "APPROVAL_GATED",
    description:
      "List submitted sitemaps for an authorized site or submit a sitemap URL (action='submit', requires manage_sources permission).",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        action: { type: "string", enum: ["list", "submit"] },
        feedpath: { type: "string", description: "Sitemap URL when action='submit'" },
      },
    },
  },
  {
    name: "ga4_live_report",
    group: "Google Analytics 4 (Live API Parity)",
    accessMode: "READ_ONLY",
    description:
      "Run a live Google Analytics 4 Data API runReport query with filtering, sorting, pagination, and optional period comparison.",
    inputSchema: {
      type: "object",
      required: ["siteId", "dimensions", "metrics"],
      properties: {
        siteId: { type: "string" },
        startDate: { type: "string", description: "YYYY-MM-DD or NdaysAgo" },
        endDate: { type: "string", description: "YYYY-MM-DD or today/yesterday" },
        compareStartDate: { type: "string", description: "Optional comparison start date (YYYY-MM-DD or NdaysAgo)" },
        compareEndDate: { type: "string", description: "Optional comparison end date (YYYY-MM-DD or NdaysAgo)" },
        dateRanges: {
          type: "array",
          description: "Optional GA4 dateRanges array [{ startDate, endDate, name? }]; all ranges are honoured.",
          items: { type: "object" },
        },
        segment: { type: "string", description: "Optional 'blog', 'landing', or siloId" },
        dimensions: { type: "array", items: { type: "string" } },
        metrics: { type: "array", items: { type: "string" } },
        dimensionFilter: {
          type: "object",
          description: "Simple { fieldName, matchType, value } OR full GA4 FilterExpression (andGroup/orGroup/inListFilter)",
          properties: {
            fieldName: { type: "string" },
            matchType: { type: "string", enum: ["EXACT", "BEGINS_WITH", "ENDS_WITH", "CONTAINS", "FULL_REGEXP", "PARTIAL_REGEXP"] },
            value: { type: "string" },
            caseSensitive: { type: "boolean" },
          },
        },
        metricFilter: { type: "object", description: "Optional GA4 metricFilter expression" },
        orderBy: {
          type: "object",
          description: "Optional sort: { fieldName, type?: 'metric'|'dimension', desc?: boolean }",
          properties: {
            fieldName: { type: "string" },
            type: { type: "string", enum: ["metric", "dimension"] },
            desc: { type: "boolean" },
          },
        },
        orderBys: { type: "array", items: { type: "object" }, description: "Optional raw GA4 orderBys array" },
        limit: { type: "number", description: "Default 200 (max 10000)" },
        offset: { type: "number", description: "0-based pagination offset (pass nextOffset from previous response)" },
        includeTotals: { type: "boolean", description: "Include GA4 totals row (default true)" },
        includeQuota: { type: "boolean", description: "Include raw GA4 propertyQuota block (default false)" },
        compact: { type: "boolean", description: "Return compact headers+rows arrays (40-60% fewer tokens)" },
      },
    },
  },
  {
    name: "ga4_get_metadata",
    group: "Google Analytics 4 (Live API Parity) · v2",
    accessMode: "READ_ONLY",
    description:
      "List custom dimensions, custom metrics, and key events for a GA4 property so exact API names are known.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string", description: "Site ID, hostname, or GA4 property ID" },
      },
    },
  },
  {
    name: "gsc_inspect_urls_batch",
    group: "Google Search Console (Live API Parity) · v2",
    accessMode: "READ_ONLY",
    description:
      "Batch-inspect up to 10 URLs in parallel via GSC URL Inspection API (verdict, coverageState, canonicals, lastCrawlTime).",
    inputSchema: {
      type: "object",
      required: ["siteId", "urls"],
      properties: {
        siteId: { type: "string" },
        urls: { type: "array", items: { type: "string" }, description: "Up to 10 full URLs on the site" },
      },
    },
  },
  {
    name: "manage_client_rules",
    group: "Token Optimization · v2",
    accessMode: "WRITE",
    description:
      "WRITE tier (undoable): Get or save per-client filter rules (brandedRegex, blogPathRegex, landingPageRegex, llmChannelName, keyEventName, weekStartsOn, timezone, sepSheetUrl, competitors) once inside Vyuh.",
    inputSchema: {
      type: "object",
      required: ["siteId", "action"],
      properties: {
        siteId: { type: "string" },
        action: { type: "string", enum: ["get", "set"] },
        rules: { type: "object" },
      },
    },
  },
  {
    name: "get_weekly_sep_summary",
    group: "Token Optimization · v2",
    accessMode: "READ_ONLY",
    description:
      "Fill a brand's weekly SEP rows in 1 call: overall, branded, non-branded, blogs (GSC) + LLM traffic (GA4) for current vs comparison period.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string", description: "Site ID, hostname, or GA4 property ID" },
        preset: { type: "string", enum: ["last_complete_week", "same_week_last_month", "last_28d", "last_7d"] },
        startDate: { type: "string" },
        endDate: { type: "string" },
        compareStartDate: { type: "string" },
        compareEndDate: { type: "string" },
        brandedRegex: { type: "string" },
        blogPathRegex: { type: "string" },
        llmChannelOrSource: { type: "string" },
      },
    },
  },
  {
    name: "run_live_rca",
    group: "Deep Live RCA · v2",
    accessMode: "READ_ONLY",
    description:
      "Server-side live RCA across up to 25,000 GSC rows + GA4 landing pages: biggest gainers/losers, demand/CTR/position split, daily series, and Google updates.",
    inputSchema: {
      type: "object",
      required: ["siteId", "startDate", "endDate", "compareStartDate", "compareEndDate"],
      properties: {
        siteId: { type: "string" },
        startDate: { type: "string" },
        endDate: { type: "string" },
        compareStartDate: { type: "string" },
        compareEndDate: { type: "string" },
        dimension: { type: "string", enum: ["query", "page"] },
        minClicks: { type: "number" },
        topN: { type: "number" },
      },
    },
  },
  {
    name: "get_pagespeed_metrics",
    group: "Core Web Vitals · v2",
    accessMode: "READ_ONLY",
    description:
      "Fetch live Google PageSpeed Insights metrics (performance score, LCP, INP, CLS, FCP, TTFB) for mobile and desktop.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        url: { type: "string" },
        strategy: { type: "string", enum: ["mobile", "desktop", "both"] },
      },
    },
  },
  {
    name: "cloudflare_zone_analytics",
    group: "Cloudflare (Live API Parity)",
    accessMode: "READ_ONLY",
    description:
      "Fetch live daily Cloudflare GraphQL HTTP traffic analytics (requests, cachedRequests, bandwidth, threats) for an authorized site.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        days: { type: "number", description: "1 to 30 days (default 14)" },
      },
    },
  },
  {
    name: "bing_submit_url",
    group: "Bing Webmaster (Live API Parity)",
    accessMode: "APPROVAL_GATED",
    description:
      "Submit an updated URL from an authorized site directly to Bing Webmaster for indexing (audit-logged, SSRF-checked).",
    inputSchema: {
      type: "object",
      required: ["siteId", "url"],
      properties: {
        siteId: { type: "string" },
        url: { type: "string" },
      },
    },
  },
  {
    name: "manage_annotations",
    group: "Annotations & Seasonality",
    accessMode: "APPROVAL_GATED",
    description:
      "List or create site annotations (launches, deployments, campaigns, algorithm updates) used by metric change explanations and alerts.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        action: { type: "string", enum: ["list", "create"] },
        date: { type: "string", description: "YYYY-MM-DD (required for create)" },
        category: { type: "string" },
        title: { type: "string" },
        notes: { type: "string" },
      },
    },
  },
  // A. Workspace, Clients & Property Mapping
  {
    name: "list_available_properties",
    group: "Workspace & Property Mapping",
    accessMode: "READ_ONLY",
    description: "READ tier: List every GSC, GA4, Bing, and Cloudflare property reachable by agency logins and which client each is linked to.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "create_client",
    group: "Workspace & Property Mapping",
    accessMode: "WRITE",
    description: "WRITE tier (undoable, supports dryRun): Create a new client and one or more sites (domains[]) in Vyuh.",
    inputSchema: {
      type: "object",
      required: ["name"],
      properties: {
        name: { type: "string" },
        domain: { type: "string" },
        domains: { type: "array", items: { type: "string" } },
        country: { type: "string" },
        industry: { type: "string" },
        onboardingDate: { type: "string" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "update_client",
    group: "Workspace & Property Mapping",
    accessMode: "WRITE",
    description: "WRITE tier (undoable, supports dryRun): Rename, merge sites under one client (mergeSiteIds or domains[]), update industry, or archive.",
    inputSchema: {
      type: "object",
      properties: {
        siteId: { type: "string" },
        clientId: { type: "string" },
        name: { type: "string" },
        domain: { type: "string" },
        domains: { type: "array", items: { type: "string" } },
        mergeSiteIds: { type: "array", items: { type: "string" } },
        industry: { type: "string" },
        archived: { type: "boolean" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "delete_client",
    group: "Workspace & Property Mapping",
    accessMode: "APPROVAL_GATED",
    description: "APPROVAL tier: Soft-delete/archive a client (pass autoApprove: true if OWNER/ADMIN, or approve via approve_request).",
    inputSchema: {
      type: "object",
      required: ["clientId"],
      properties: { clientId: { type: "string" }, autoApprove: { type: "boolean" }, dryRun: { type: "boolean" } },
    },
  },
  {
    name: "add_site",
    group: "Workspace & Property Mapping",
    accessMode: "WRITE",
    description: "WRITE tier (undoable, supports dryRun): Add a site/hostname under an existing client.",
    inputSchema: {
      type: "object",
      required: ["clientId", "hostname"],
      properties: { clientId: { type: "string" }, hostname: { type: "string" }, gscProperty: { type: "string" }, dryRun: { type: "boolean" } },
    },
  },
  {
    name: "remove_site",
    group: "Workspace & Property Mapping",
    accessMode: "APPROVAL_GATED",
    description: "APPROVAL tier: Remove/archive a site (pass autoApprove: true if OWNER/ADMIN, or approve via approve_request).",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: { siteId: { type: "string" }, autoApprove: { type: "boolean" }, dryRun: { type: "boolean" } },
    },
  },
  {
    name: "link_property",
    group: "Workspace & Property Mapping",
    accessMode: "APPROVAL_GATED",
    description: "APPROVAL tier: Link a GSC, GA4 (with optional streamId), Bing, or Cloudflare property to a site. Pass autoApprove: true if OWNER/ADMIN, or approve via approve_request.",
    inputSchema: {
      type: "object",
      required: ["siteId", "source", "propertyId"],
      properties: {
        siteId: { type: "string" },
        source: { type: "string", enum: ["gsc", "ga4", "bing", "cloudflare"] },
        propertyId: { type: "string" },
        streamId: { type: "string" },
        autoApprove: { type: "boolean" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "unlink_property",
    group: "Workspace & Property Mapping",
    accessMode: "APPROVAL_GATED",
    description: "APPROVAL tier: Unlink a property from a site (history preserved). Pass autoApprove: true if OWNER/ADMIN, or approve via approve_request.",
    inputSchema: {
      type: "object",
      required: ["siteId", "source"],
      properties: {
        siteId: { type: "string" },
        source: { type: "string", enum: ["gsc", "ga4", "bing", "cloudflare"] },
        autoApprove: { type: "boolean" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "resync_site",
    group: "Workspace & Property Mapping",
    accessMode: "WRITE",
    description: "WRITE tier: Force a fresh live sync from GSC, GA4, Bing, and/or Cloudflare for a site.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        source: { type: "string", enum: ["gsc", "ga4", "bing", "cloudflare", "all"] },
      },
    },
  },
  {
    name: "list_approval_requests",
    group: "Workspace & Property Mapping",
    accessMode: "READ_ONLY",
    description: "READ tier: List pending or processed MCP approval requests.",
    inputSchema: {
      type: "object",
      properties: { status: { type: "string", enum: ["PENDING", "EXECUTED", "REJECTED"] } },
    },
  },
  {
    name: "approve_request",
    group: "Workspace & Property Mapping",
    accessMode: "WRITE",
    description: "WRITE tier (OWNER/ADMIN): Approve and immediately execute (or reject) a pending MCP approval request.",
    inputSchema: {
      type: "object",
      required: ["requestId"],
      properties: { requestId: { type: "string" }, action: { type: "string", enum: ["approve", "reject"] } },
    },
  },
  {
    name: "get_client_settings",
    group: "Workspace & Property Mapping",
    accessMode: "READ_ONLY",
    description: "READ tier: Get saved client rules, branded/blog/landing regexes, week definition, GA4 settings, sheet links, and competitors.",
    inputSchema: { type: "object", required: ["siteId"], properties: { siteId: { type: "string" } } },
  },
  {
    name: "set_client_settings",
    group: "Workspace & Property Mapping",
    accessMode: "WRITE",
    description: "WRITE tier (undoable, supports dryRun): Save client rules, branded/blog/landing regexes, week definition, GA4 settings, sheet links, and competitors.",
    inputSchema: {
      type: "object",
      required: ["siteId", "rules"],
      properties: { siteId: { type: "string" }, rules: { type: "object" }, dryRun: { type: "boolean" } },
    },
  },
  {
    name: "test_branded_regex",
    group: "Workspace & Property Mapping",
    accessMode: "READ_ONLY",
    description: "READ tier: Test a branded regex (including Unicode/Hindi) against site queries and return sample matched and unmatched queries.",
    inputSchema: {
      type: "object",
      required: ["siteId", "regex"],
      properties: { siteId: { type: "string" }, regex: { type: "string" }, sampleLimit: { type: "number" } },
    },
  },
  {
    name: "get_connection_health",
    group: "Workspace & Property Mapping",
    accessMode: "READ_ONLY",
    description: "READ tier: Run real live test calls per source (GSC, GA4, Bing, Cloudflare) and report actual health and errors.",
    inputSchema: { type: "object", properties: { siteId: { type: "string" } } },
  },
  // B. Additional Live Passthrough
  {
    name: "bing_live_query",
    group: "Bing Webmaster (Live)",
    accessMode: "READ_ONLY",
    description: "READ tier: Pull live Bing Webmaster traffic, query, page, or crawl stats with date filtering.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        reportType: { type: "string", enum: ["traffic", "queries", "pages", "crawl"] },
        startDate: { type: "string" },
        endDate: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "cloudflare_live",
    group: "Cloudflare (Live)",
    accessMode: "READ_ONLY",
    description: "READ tier: Pull live Cloudflare edge requests, cache hit rate, bandwidth, and threats for any date range.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        startDate: { type: "string" },
        endDate: { type: "string" },
        days: { type: "number" },
      },
    },
  },
  {
    name: "gsc_generative_ai",
    group: "Google Search Console (Live API Parity)",
    accessMode: "READ_ONLY",
    description: "READ tier: Retrieve GSC Generative AI / AI Mode clicks and impressions per page where available.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        startDate: { type: "string" },
        endDate: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  // C. Data Correctness & Parity
  {
    name: "verify_property_mapping",
    group: "Data Correctness & Parity",
    accessMode: "READ_ONLY",
    description: "READ tier: Verify GSC, GA4, Bing, and Cloudflare properties match the site domain and flag duplicates.",
    inputSchema: { type: "object", required: ["siteId"], properties: { siteId: { type: "string" } } },
  },
  {
    name: "run_parity_check",
    group: "Data Correctness & Parity",
    accessMode: "READ_ONLY",
    description: "READ tier: Compare live GSC & GA4 APIs against Vyuh stored numbers for exact dates and highlight any mismatch.",
    inputSchema: {
      type: "object",
      required: ["siteId", "startDate", "endDate"],
      properties: { siteId: { type: "string" }, startDate: { type: "string" }, endDate: { type: "string" } },
    },
  },
  {
    name: "get_data_coverage",
    group: "Data Correctness & Parity",
    accessMode: "READ_ONLY",
    description: "READ tier: Return first and last stored dates and day counts per source (GSC, GA4, Bing, Cloudflare).",
    inputSchema: { type: "object", required: ["siteId"], properties: { siteId: { type: "string" } } },
  },
  // D. Tracked Silos
  {
    name: "list_silos",
    group: "Tracked Silos",
    accessMode: "READ_ONLY",
    description: "READ tier: List tracked page/query silos for a site with item counts and 28-day baseline.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string" },
        type: { type: "string", enum: ["page", "query"] },
        contentType: { type: "string", enum: ["blog", "landing", "product", "category", "other"] },
        tag: { type: "string" },
      },
    },
  },
  {
    name: "get_silo",
    group: "Tracked Silos",
    accessMode: "READ_ONLY",
    description: "READ tier: Get live GSC & GA4 totals and per-item metrics for a silo.",
    inputSchema: {
      type: "object",
      required: ["siloId"],
      properties: {
        siteId: { type: "string" },
        siloId: { type: "string" },
        startDate: { type: "string" },
        endDate: { type: "string" },
        compareStartDate: { type: "string" },
        compareEndDate: { type: "string" },
      },
    },
  },
  {
    name: "create_silo",
    group: "Tracked Silos",
    accessMode: "WRITE",
    description: "WRITE tier (undoable, supports dryRun): Create a tracked page or query silo.",
    inputSchema: {
      type: "object",
      required: ["siteId", "name", "type"],
      properties: {
        siteId: { type: "string" },
        name: { type: "string" },
        type: { type: "string", enum: ["page", "query"] },
        contentType: { type: "string", enum: ["blog", "landing", "product", "category", "other"] },
        parentId: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        matchRule: { type: "string" },
        launchDate: { type: "string" },
        description: { type: "string" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "update_silo",
    group: "Tracked Silos",
    accessMode: "WRITE",
    description: "WRITE tier (undoable, supports dryRun): Rename, retag, move, or update a silo.",
    inputSchema: {
      type: "object",
      required: ["siloId"],
      properties: {
        siteId: { type: "string" },
        siloId: { type: "string" },
        name: { type: "string" },
        contentType: { type: "string", enum: ["blog", "landing", "product", "category", "other"] },
        parentId: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        matchRule: { type: "string" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "add_silo_items",
    group: "Tracked Silos",
    accessMode: "WRITE",
    description: "WRITE tier (undoable, supports dryRun): Bulk upsert up to 1,000 URLs or queries into a silo with blog-vs-landing conflict enforcement and auto-snapshot.",
    inputSchema: {
      type: "object",
      required: ["siloId", "items"],
      properties: {
        siteId: { type: "string" },
        siloId: { type: "string" },
        items: { type: "array", items: {} },
        skipHttpCheck: { type: "boolean" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "update_silo_items",
    group: "Tracked Silos",
    accessMode: "WRITE",
    description: "WRITE tier (undoable, supports dryRun): Update targetKeywords, goLiveDate, deliverableType, docLink, or status for existing items in a silo.",
    inputSchema: {
      type: "object",
      required: ["siloId", "items"],
      properties: {
        siteId: { type: "string" },
        siloId: { type: "string" },
        items: { type: "array", items: {} },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "remove_silo_items",
    group: "Tracked Silos",
    accessMode: "WRITE",
    description: "WRITE tier (undoable, supports dryRun): Remove items from a silo while preserving item metadata history.",
    inputSchema: {
      type: "object",
      required: ["siloId", "items"],
      properties: {
        siteId: { type: "string" },
        siloId: { type: "string" },
        items: { type: "array", items: { type: "string" } },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "find_item",
    group: "Tracked Silos",
    accessMode: "READ_ONLY",
    description: "READ tier: Find which silos on a site contain a given URL or query.",
    inputSchema: {
      type: "object",
      required: ["siteId", "urlOrQuery"],
      properties: { siteId: { type: "string" }, urlOrQuery: { type: "string" } },
    },
  },
  {
    name: "delete_silo",
    group: "Tracked Silos",
    accessMode: "APPROVAL_GATED",
    description: "APPROVAL tier: Queue soft-deleting a silo in the O+ Approval Queue.",
    inputSchema: {
      type: "object",
      required: ["siteId", "siloId"],
      properties: { siteId: { type: "string" }, siloId: { type: "string" }, dryRun: { type: "boolean" } },
    },
  },
  // E. Page Snapshots & Change Log
  {
    name: "take_snapshot",
    group: "Snapshots & Change Log",
    accessMode: "WRITE",
    description: "WRITE tier (supports dryRun): Capture HTML/SEO snapshots (title, headings, canonical, schema, links, word count) for up to 100 URLs.",
    inputSchema: {
      type: "object",
      required: ["siteId", "urls"],
      properties: { siteId: { type: "string" }, urls: { type: "array", items: { type: "string" } }, dryRun: { type: "boolean" } },
    },
  },
  {
    name: "list_snapshots",
    group: "Snapshots & Change Log",
    accessMode: "READ_ONLY",
    description: "READ tier: List snapshot dates and content hashes for a URL.",
    inputSchema: {
      type: "object",
      required: ["siteId", "url"],
      properties: { siteId: { type: "string" }, url: { type: "string" } },
    },
  },
  {
    name: "diff_snapshots",
    group: "Snapshots & Change Log",
    accessMode: "READ_ONLY",
    description: "READ tier: Field-by-field diff of titles, meta description, canonical, headings, and word count between snapshots.",
    inputSchema: {
      type: "object",
      required: ["siteId", "url"],
      properties: { siteId: { type: "string" }, url: { type: "string" }, fromDate: { type: "string" }, toDate: { type: "string" } },
    },
  },
  {
    name: "detect_changes",
    group: "Snapshots & Change Log",
    accessMode: "READ_ONLY",
    description: "READ tier: Detect tracked pages whose content hash changed since a given date.",
    inputSchema: {
      type: "object",
      required: ["siteId", "since"],
      properties: { siteId: { type: "string" }, siloId: { type: "string" }, since: { type: "string" } },
    },
  },
  {
    name: "add_change_log",
    group: "Snapshots & Change Log",
    accessMode: "WRITE",
    description: "WRITE tier (undoable, supports dryRun): Log a page/silo SEO change (re-optimisation, FAQ, schema, title test).",
    inputSchema: {
      type: "object",
      required: ["siteId", "date", "category", "note"],
      properties: {
        siteId: { type: "string" },
        urls: { type: "array", items: { type: "string" } },
        siloId: { type: "string" },
        date: { type: "string" },
        category: { type: "string" },
        note: { type: "string" },
        docLink: { type: "string" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "list_change_log",
    group: "Snapshots & Change Log",
    accessMode: "READ_ONLY",
    description: "READ tier: List logged SEO changes for a site, silo, or URL.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: { siteId: { type: "string" }, siloId: { type: "string" }, url: { type: "string" }, since: { type: "string" } },
    },
  },
  // F. Impact Reports
  {
    name: "get_impact",
    group: "Impact Reports",
    accessMode: "READ_ONLY",
    description: "READ tier: Compute before/after or since-live SEO impact (GSC, GA4, GenAI, change logs, Google updates) for any silo, URLs, or change log.",
    inputSchema: {
      type: "object",
      required: ["siteId", "mode"],
      properties: {
        siteId: { type: "string" },
        siloId: { type: "string" },
        urls: { type: "array", items: { type: "string" } },
        changeLogId: { type: "string" },
        mode: { type: "string", enum: ["since_live", "before_after", "period"] },
        windowDays: { type: "number" },
        startDate: { type: "string" },
        endDate: { type: "string" },
        compareStartDate: { type: "string" },
        compareEndDate: { type: "string" },
      },
    },
  },
  {
    name: "get_silo_trend",
    group: "Impact Reports",
    accessMode: "READ_ONLY",
    description: "READ tier: Get daily or weekly GSC click/impression trend series for a tracked silo.",
    inputSchema: {
      type: "object",
      required: ["siteId", "siloId"],
      properties: {
        siteId: { type: "string" },
        siloId: { type: "string" },
        grain: { type: "string", enum: ["daily", "weekly"] },
        startDate: { type: "string" },
        endDate: { type: "string" },
      },
    },
  },
  {
    name: "undo_write",
    group: "Undo & Audit",
    accessMode: "WRITE",
    description: "WRITE tier: Undo a previous MCP write operation using its undoToken (valid for 30 days).",
    inputSchema: {
      type: "object",
      required: ["undoToken"],
      properties: { undoToken: { type: "string" } },
    },
  },
];

export const MCP_PROMPTS: McpPromptDefinition[] = [
  {
    name: "explain_metric_change",
    title: "Explain Metric Change (AI Reasoning)",
    description:
      "Diagnose why a metric increased or decreased with reconciled factor breakdown, ranked drivers, correlated events, caveats, and prioritized next checks.",
    arguments: [
      { name: "siteId", description: "O+ site ID (optional for portfolio scope)", required: false },
      {
        name: "metric",
        description: "Metric to explain (clicks, impressions, ctr, weightedPosition, sessions, keyEvents, bingClicks)",
        required: false,
      },
      { name: "days", description: "Lookback window (default 28)", required: false },
    ],
  },
  {
    name: "triage_seo_alerts",
    title: "Triage SEO Alerts (Two-Sided Reasoning)",
    description:
      "Review triggered SEO alerts and present both Why each alert is valid (supporting signals) and Why it may be wrong (false-positive risks & caveats) with confidence and verification steps.",
    arguments: [
      { name: "siteId", description: "O+ site ID (optional for all authorized sites)", required: false },
    ],
  },
  {
    name: "seo_performance_review",
    title: "SEO Performance Review",
    description:
      "Analyze 28-day search performance, branded vs non-branded split, key declines, indexing issues and priority actions.",
    arguments: [
      { name: "clientName", description: "Client name or site hostname", required: true },
      { name: "days", description: "Lookback window (default 28)", required: false },
    ],
  },
  {
    name: "monthly_client_reporting",
    title: "Monthly Client Reporting",
    description:
      "Produce an executive, client-ready monthly SEO summary with provenance, wins, risks and next-month priorities.",
    arguments: [{ name: "clientName", description: "Client name", required: true }],
  },
  {
    name: "technical_seo_investigation",
    title: "Technical SEO Investigation",
    description:
      "Audit URL inspection failures, canonical mismatches, open technical alerts and affected traffic.",
    arguments: [{ name: "siteId", description: "O+ site ID", required: true }],
  },
  {
    name: "content_decay_analysis",
    title: "Content Decay Analysis",
    description:
      "Identify decaying pages, estimate lost clicks, correlate with annotations and prioritize refresh briefs.",
    arguments: [{ name: "siteId", description: "O+ site ID", required: true }],
  },
  {
    name: "gbp_reputation_analysis",
    title: "GBP Reputation Analysis",
    description:
      "Review location ratings, unanswered reviews, O+ sentiment mix, operational themes and draft replies for approval.",
    arguments: [{ name: "clientId", description: "O+ client ID", required: true }],
  },
  {
    name: "brand_serp_visibility_analysis",
    title: "Brand SERP Visibility Analysis",
    description:
      "Evaluate confirmed vs candidate brand social profiles appearing in Google SERPs and identify brand SERP gaps.",
    arguments: [{ name: "clientId", description: "O+ client ID", required: true }],
  },
];

export function renderMcpPrompt(
  name: string,
  args: Record<string, string> = {}
): { description: string; messages: Array<{ role: "user"; content: { type: "text"; text: string } }> } {
  const promptDef = MCP_PROMPTS.find((p) => p.name === name);
  if (!promptDef) {
    throw new Error(`Unknown MCP prompt: ${name}`);
  }

  const target = args.clientName || args.siteId || args.clientId || "the target client";
  const days = args.days || "28";
  const metric = args.metric || "clicks";

  const reasoningRule = `Whenever any metric increases or decreases, do NOT just report the delta — call explain_metric_change and structure your explanation strictly as:
1. What changed (exact baseline → current values, delta, % change, and date windows)
2. Why it changed (quantified factor breakdown and top contributing/offsetting drivers)
3. Evidence & caveats (correlated alerts/annotations/events, confidence score, and explicit data caveats — never fabricate causes)
4. Recommended next checks (prioritized verification and action steps).`;

  const twoSidedAlertRule = `Whenever explaining any triggered SEO alert (from get_alerts_and_changes, get_radar_alerts, or get_radar_alert_details), ALWAYS present both sides grounded strictly in the returned \`validReasoning\`, \`incorrectReasoning\`, and \`validityAssessment\` fields (never fabricate unsupported claims):
- Why the alert is valid: concrete supporting signals, quantified impact, and top drivers.
- Why the alert may be wrong: specific false-positive risks, data caveats, sample size/sync/seasonality/canonical checks.
- Confidence & Verification Steps: overall confidence (\`high\` | \`medium\` | \`low\`), takeaway, and 1–3 concrete steps to confirm or dismiss the alert.`;

  const templates: Record<string, string> = {
    explain_metric_change: `Explain why ${metric} changed for ${target} over the last ${days} finalised days using O+ MCP tools.
1. Call list_authorized_clients if you need to confirm the authorized siteId.
2. Call explain_metric_change (metric="${metric}", days=${days}) and, if needed, get_alerts_and_changes and get_technical_seo for deeper verification.
3. ${reasoningRule}`,
    triage_seo_alerts: `Triage open SEO alerts for ${target} using O+ MCP tools.
1. Call list_authorized_clients if you need to confirm the authorized siteId(s).
2. Call get_alerts_and_changes (and get_radar_alert_details / get_platform_health_findings when deeper inspection is needed).
3. ${twoSidedAlertRule}
4. If an alert should be resolved, dismissed, or annotated, submit it via propose_action so the user can approve it in O+.`,
    seo_performance_review: `Analyze the SEO performance of ${target} over the last ${days} days across all 4 tools (Google Search Console Finalized + Fresh/Preliminary, GA4, Cloudflare, and Bing) using O+ MCP tools.
1. Call list_authorized_clients to confirm the authorized siteId.
2. Call get_four_tool_overview (defaulting to all 4 sources: gsc, ga4, cloudflare, bing), explain_metric_change (for clicks and any other materially moved metric), get_keyword_intelligence, get_page_intelligence, get_technical_seo and get_alerts_and_changes.
3. ${reasoningRule}
4. ${twoSidedAlertRule}
5. Deliver: (a) 4-tool summary keeping GSC Finalized vs Fresh/Preliminary, GA4 organic sessions/key events, Cloudflare edge/cache/bots, and Bing clicks cleanly attributed (never summing incompatible metrics), (b) Quantified reasoning for why headline metrics moved, (c) Two-sided triage of open SEO alerts, (d) Technical/indexing blockers, and (e) Prioritized client-ready next checks.
6. If you recommend logging an annotation or resolving an alert, use propose_action so the user can approve it in O+.`,
    monthly_client_reporting: `Draft a client-ready Monthly SEO Report for ${target} using O+ MCP tools (list_authorized_clients, get_four_tool_overview, get_report_summary, explain_metric_change, get_keyword_intelligence). Cite exact date ranges, clearly label GSC Finalized vs Fresh/Preliminary dates, present GA4, Cloudflare, and Bing metrics with distinct source attribution, and separate observed facts from recommendations. ${reasoningRule}`,
    technical_seo_investigation: `Investigate technical SEO & indexing health for ${target} using get_technical_seo, explain_metric_change, get_alerts_and_changes and get_page_intelligence. Highlight canonical mismatches, unindexed URLs and their quantified traffic impact. ${reasoningRule} ${twoSidedAlertRule}`,
    content_decay_analysis: `Run a content decay audit for ${target} using explain_metric_change, get_page_intelligence and get_alerts_and_changes. Rank decaying URLs by lost clicks and share of total change, correlate with annotations/alerts, state caveats, and propose refresh actions. ${reasoningRule} ${twoSidedAlertRule}`,
    gbp_reputation_analysis: `Analyze Google Business Profile reputation for ${target} using get_gbp_intelligence. Report location ratings, coverage start date, O+ sentiment distribution, rating-sentiment disagreements, top recurring operational themes, and use propose_action (DRAFT_GBP_REPLY) for any suggested review responses. Always explain drivers behind rating or review-volume shifts with evidence and caveats.`,
    brand_serp_visibility_analysis: `Audit brand SERP social visibility for ${target} using get_social_serp. List confirmed official vs candidate profiles needing verification, top-3/top-10 query coverage, and branded queries lacking an owned social result. Remember: SERP-only data, no social engagement metrics. Separate observed correlation from causation.`,
  };

  return {
    description: promptDef.description,
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: templates[name] ?? promptDef.description,
        },
      },
    ],
  };
}

/**
 * Executes an O+ Remote MCP tool directly against the internal authorised semantic/service layer.
 * Enforces user-level client/site permissions and writes a mandatory AuditLog entry.
 */
export async function executeMcpTool(
  user: AuthContext,
  toolName: string,
  args: Record<string, unknown>,
  clientApp = "Claude"
): Promise<unknown> {
  const days = typeof args.days === "number" ? args.days : 28;
  const rawSiteId = typeof args.siteId === "string" ? args.siteId : undefined;
  let siteId = rawSiteId;
  if (rawSiteId && toolName !== "create_client") {
    const resolved = await resolveAuthorizedSite(user, rawSiteId);
    siteId = resolved.id;
  }
  let clientId = typeof args.clientId === "string" ? args.clientId : undefined;
  let dateRange: string | null = `Last ${days}d`;
  let approvalState: string | null = null;
  let result: unknown;

  switch (toolName) {
    case "list_authorized_clients": {
      const portfolio = await getPortfolioSummary(user, { days, includeProvisional: false });
      dateRange = portfolio.provenance.dateRange;
      const search = typeof args.search === "string" ? args.search.trim().toLowerCase() : "";
      const limitArg = typeof args.limit === "number" && args.limit > 0 ? Math.floor(args.limit) : null;
      let filteredSites = portfolio.sites;
      if (search) {
        filteredSites = filteredSites.filter(
          (s) =>
            s.clientName.toLowerCase().includes(search) ||
            s.hostname.toLowerCase().includes(search)
        );
      }
      if (limitArg) {
        filteredSites = filteredSites.slice(0, limitArg);
      }
      const siteRows = await prisma.site.findMany({
        where: { id: { in: filteredSites.map((s) => s.siteId) } },
        select: {
          id: true,
          gscProperty: true,
          ga4Property: true,
          bingProperty: true,
          pinned: true,
          lastSyncAt: true,
          syncStatus: true,
          syncError: true,
        },
      });
      const siteMetaMap = new Map(siteRows.map((r) => [r.id, r]));
      const hostCounts = new Map<string, number>();
      for (const s of portfolio.sites) {
        hostCounts.set(s.hostname, (hostCounts.get(s.hostname) ?? 0) + 1);
      }
      result = {
        authorizedUser: { email: user.email, role: user.role },
        provenance: portfolio.provenance,
        totals: portfolio.totals,
        totalAuthorizedCount: portfolio.sites.length,
        returnedCount: filteredSites.length,
        sites: filteredSites.map((s) => {
          const meta = siteMetaMap.get(s.siteId);
          const dupCount = hostCounts.get(s.hostname) ?? 1;
          const isStale = meta?.lastSyncAt ? Date.now() - meta.lastSyncAt.getTime() > 24 * 60 * 60 * 1000 : false;
          const honestSyncStatus = !meta?.lastSyncAt
            ? "NEVER_SYNCED"
            : meta.syncError
              ? "DEGRADED"
              : isStale
                ? "STALE"
                : s.syncStatus;
          return {
            siteId: s.siteId,
            clientId: s.clientId,
            clientName: s.clientName,
            hostname: s.hostname,
            gscProperty: meta?.gscProperty ?? null,
            ga4Property: meta?.ga4Property ?? null,
            bingProperty: meta?.bingProperty ?? null,
            isPrimary: Boolean(meta?.pinned) || dupCount === 1 || meta?.gscProperty?.startsWith("https://") || meta?.gscProperty?.startsWith("sc-domain:"),
            ...(dupCount > 1 ? { duplicateCount: dupCount } : {}),
            syncStatus: honestSyncStatus,
            lastSyncAt: meta?.lastSyncAt ? meta.lastSyncAt.toISOString() : null,
            clicks: s.current.clicks,
            clicksDeltaPct: Number(s.clicksDeltaPct.toFixed(1)),
            impressions: s.current.impressions,
            weightedPosition: Number(s.current.weightedPosition.toFixed(2)),
            openAlertsCount: s.openAlertsCount,
            highestAlertSeverity: s.highestAlertSeverity,
          };
        }),
      };
      break;
    }

    case "get_four_tool_overview": {
      const requestedSources = Array.isArray(args.sources)
        ? (args.sources.filter((s): s is ToolSourceKey =>
            ALL_TOOL_SOURCES.includes(s as ToolSourceKey)
          ) as ToolSourceKey[])
        : [...ALL_TOOL_SOURCES];
      const includePreliminary =
        typeof args.includePreliminary === "boolean" ? args.includePreliminary : true;

      if (siteId) {
        const access = await assertSiteAccess(user, siteId, "view_analytics");
        clientId = access.clientId;
        const fourTools = await getFourToolSiteOverview(user, siteId, {
          days,
          sources: requestedSources,
          includePreliminary,
        });
        dateRange = fourTools.dateRange;
        result = fourTools;
      } else {
        const portfolioFourTools = await getFourToolPortfolioOverview(user, {
          days,
          sources: requestedSources,
          includePreliminary,
        });
        dateRange = portfolioFourTools.dateRange;
        result = portfolioFourTools;
      }
      break;
    }

    case "get_search_performance": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      const requestedSources = Array.isArray(args.sources)
        ? (args.sources.filter((s): s is ToolSourceKey =>
            ALL_TOOL_SOURCES.includes(s as ToolSourceKey)
          ) as ToolSourceKey[])
        : [...ALL_TOOL_SOURCES];
      const [overview, fourTools] = await Promise.all([
        getSiteOverview(user, siteId, {
          days,
          includeProvisional: Boolean(args.includeProvisional),
        }),
        getFourToolSiteOverview(user, siteId, {
          days,
          sources: requestedSources,
          includePreliminary: true,
          topLimit: 5,
        }),
      ]);
      dateRange = overview.provenance.dateRange;
      result = {
        site: overview.site,
        provenance: overview.provenance,
        current: overview.current,
        previous: overview.previous,
        preliminary: overview.preliminary,
        deltas: overview.deltas,
        brandedSplit: overview.brandedSplit,
        hiddenTermGap: overview.hiddenTermGap,
        buckets: overview.buckets,
        openAlertsCount: overview.openAlerts.length,
        recentAnnotations: overview.annotations.slice(0, 5),
        fourTools: {
          requestedSources: fourTools.requestedSources,
          gsc: {
            status: fourTools.gsc.status,
            dataState: fourTools.gsc.dataState,
            finalized: fourTools.gsc.finalized,
            preliminary: fourTools.gsc.preliminary,
            combined: fourTools.gsc.combined,
          },
          ga4: {
            status: fourTools.ga4.status,
            metrics: fourTools.ga4.metrics,
            deltas: fourTools.ga4.deltas,
          },
          cloudflare: {
            status: fourTools.cloudflare.status,
            metrics: fourTools.cloudflare.metrics,
            deltas: fourTools.cloudflare.deltas,
          },
          bing: {
            status: fourTools.bing.status,
            metrics: fourTools.bing.metrics,
            deltas: fourTools.bing.deltas,
          },
          crossToolComparison: fourTools.crossToolComparison,
        },
      };
      break;
    }

    case "get_keyword_intelligence": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      const keywords = await getKeywordIntelligence(user, siteId, {
        days,
        branded: (args.branded as "ALL" | "BRANDED" | "NON_BRANDED") ?? "ALL",
        bucket: typeof args.bucket === "string" ? args.bucket : undefined,
        limit: typeof args.limit === "number" ? args.limit : 20,
        offset: typeof args.offset === "number" ? args.offset : 0,
      });
      dateRange = keywords.dateRange;
      const kwLimit = typeof args.limit === "number" ? args.limit : 20;
      const strikingDistance = args.includeStrikingDistance
        ? await getStrikingDistanceReport(user, siteId, { days, limit: kwLimit })
        : undefined;
      result = {
        ...keywords,
        ...(strikingDistance ? { strikingDistance: strikingDistance.candidates } : {}),
      };
      break;
    }

    case "get_page_intelligence": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      const data = await getPageIntelligence(user, siteId, {
        days,
        limit: typeof args.limit === "number" ? args.limit : 20,
      });
      dateRange = data.dateRange;
      result = data;
      break;
    }

    case "get_technical_seo": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      dateRange = "Latest inspections";
      result = await getTechnicalSeoSummary(user, siteId);
      break;
    }

    case "get_gbp_intelligence": {
      if (!clientId) throw new Error("clientId is required");
      dateRange = "Latest 28d + captured review history";
      result = await getGbpIntelligence(user, clientId);
      break;
    }

    case "get_social_serp": {
      if (!clientId) throw new Error("clientId is required");
      dateRange = "Latest SERP observations";
      result = await getSocialSerpIntelligence(user, clientId);
      break;
    }

    case "get_alerts_and_changes": {
      if (siteId) {
        const access = await assertSiteAccess(user, siteId, "view_analytics");
        clientId = access.clientId;
      }
      dateRange = "Current open & recent history";
      result = await getAlertsAndChanges(user, {
        siteId,
        status: typeof args.status === "string" ? args.status : undefined,
        limit: typeof args.limit === "number" ? args.limit : 20,
      });
      break;
    }

    case "get_report_summary": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      const [overview, pages, tech, striking, fourTools] = await Promise.all([
        getSiteOverview(user, siteId, { days, includeProvisional: false }),
        getPageIntelligence(user, siteId, { days, limit: 10 }),
        getTechnicalSeoSummary(user, siteId),
        getStrikingDistanceReport(user, siteId, { days, limit: 10 }),
        getFourToolSiteOverview(user, siteId, { days, includePreliminary: true, topLimit: 5 }),
      ]);
      dateRange = overview.provenance.dateRange;
      result = {
        provenance: overview.provenance,
        site: overview.site,
        headline: {
          current: overview.current,
          preliminary: overview.preliminary,
          deltas: overview.deltas,
          brandedSplit: overview.brandedSplit,
          hiddenTermGap: overview.hiddenTermGap,
        },
        fourTools: {
          gsc: {
            status: fourTools.gsc.status,
            dataState: fourTools.gsc.dataState,
            finalized: fourTools.gsc.finalized,
            preliminary: fourTools.gsc.preliminary,
            combined: fourTools.gsc.combined,
          },
          ga4: fourTools.ga4,
          cloudflare: fourTools.cloudflare,
          bing: fourTools.bing,
          crossToolComparison: fourTools.crossToolComparison,
        },
        topBuckets: overview.buckets.slice(0, 6),
        topDecayingPages: pages.contentDecay.slice(0, 5),
        topStrikingDistance: striking.candidates.slice(0, 5),
        technicalSummary: tech.summary,
        openAlerts: overview.openAlerts.slice(0, 5),
      };
      break;
    }

    case "get_seasonal_festive_analysis": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      const seasonal = await getSeasonalFestiveIntelligence(user, siteId);
      dateRange = seasonal.dateRange;
      result = seasonal;
      break;
    }

    case "get_tracked_groups": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      const groupId = typeof args.groupId === "string" ? args.groupId : undefined;
      if (groupId) {
        const detail = await getTrackedGroupDetail(user, siteId, groupId, days);
        dateRange = detail.dateRange;
        result = detail;
      } else {
        const list = await listSiteTrackedGroups(user, siteId, days);
        dateRange = list.dateRange;
        result = list;
      }
      break;
    }

    case "get_ga4_analytics": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      const ga4 = await getGa4Analytics(user, siteId, { days });
      dateRange = ga4.dateRange;
      result = {
        dateRange: ga4.dateRange,
        comparisonRange: ga4.comparisonRange,
        current: ga4.current,
        deltas: ga4.deltas,
        channels: ga4.channels,
        topSourceMediums: ga4.sourceMediums.slice(0, 20),
        aiReferrals: ga4.aiReferrals,
        topLandingPages: ga4.landingPages.slice(0, 20),
        notFoundPages: ga4.notFoundPages.slice(0, 15),
      };
      break;
    }

    case "get_bing_analytics": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      const bing = await getBingAnalytics(user, siteId, { days });
      dateRange = bing.dateRange;
      result = {
        dateRange: bing.dateRange,
        comparisonRange: bing.comparisonRange,
        current: bing.current,
        deltas: bing.deltas,
        issues: bing.issues.slice(0, 25),
      };
      break;
    }

    case "get_ai_and_crawler_visibility": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      const [aiVis, platforms] = await Promise.all([
        getSiteAiVisibilityReport(user, siteId, { days }),
        getAiPlatformsAndPageMatrix(user, siteId, { days }),
      ]);
      dateRange = aiVis.dateRange;
      result = {
        dateRange: aiVis.dateRange,
        funnel: aiVis.funnel,
        platformCards: platforms.platformCards,
        topCitedPageGroups: aiVis.citedPageGroups,
        newlyAppearingInAi: aiVis.newlyAppearingInAi.slice(0, 10),
        topPageCrawlerMatrix: platforms.pageMatrix.slice(0, 20),
      };
      break;
    }

    case "list_client_insights": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      dateRange = "Active Insights";
      const limit = typeof args.limit === "number" ? args.limit : 25;
      const allInsights = await listClientInsights(user, siteId, limit);
      const bucketFilter = typeof args.category === "string" ? args.category : undefined;
      const statusFilter = typeof args.status === "string" ? args.status : undefined;
      result = allInsights.filter(
        (i) =>
          (!bucketFilter || i.bucket === bucketFilter || i.opportunityType === bucketFilter) &&
          (!statusFilter || i.status === statusFilter)
      );
      break;
    }

    case "get_insight_details": {
      if (!siteId) throw new Error("siteId is required");
      const opportunityId = typeof args.opportunityId === "string" ? args.opportunityId : "";
      if (!opportunityId) throw new Error("opportunityId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      dateRange = "Insight detail";
      result = await getInsightDetails(user, siteId, opportunityId);
      break;
    }

    case "get_radar_alerts": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      dateRange = "Radar alerts (7d/28d/90d)";
      const limit = typeof args.limit === "number" ? args.limit : 25;
      const statusFilter =
        typeof args.status === "string" && args.status !== "ALL" ? args.status : undefined;
      const allAlerts = await getRadarAlerts(user, siteId, limit);
      result = statusFilter ? allAlerts.filter((a) => a.status === statusFilter) : allAlerts;
      break;
    }

    case "get_radar_alert_details": {
      if (!siteId) throw new Error("siteId is required");
      const alertId = typeof args.alertId === "string" ? args.alertId : "";
      if (!alertId) throw new Error("alertId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      dateRange = "Radar alert investigation";
      result = await getRadarAlertDetails(user, siteId, alertId);
      break;
    }

    case "get_platform_health_findings": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      dateRange = "Platform sync telemetry";
      result = await getPlatformHealthFindings(user, siteId);
      break;
    }

    case "check_connectivity_status": {
      const scopeArg =
        args.scope === "system" || args.scope === "client" || args.scope === "auto"
          ? args.scope
          : "auto";
      if (siteId) {
        const access = await assertSiteAccess(user, siteId, "view_analytics");
        clientId = access.clientId;
      }
      dateRange = "Live connectivity check";
      const report = await getConnectivityStatus(user, {
        scope: scopeArg,
        siteId,
        clientId,
      });
      const search = typeof args.search === "string" ? args.search.trim().toLowerCase() : "";
      const summaryOnly = Boolean(args.summaryOnly);
      if (summaryOnly) {
        result = { ...report, clientSites: [], sitesOmitted: report.clientSites?.length ?? 0 };
      } else if (search) {
        result = {
          ...report,
          clientSites: (report.clientSites ?? []).filter(
            (s) =>
              s.clientName.toLowerCase().includes(search) ||
              s.hostname.toLowerCase().includes(search)
          ),
        };
      } else {
        result = report;
      }
      break;
    }

    case "explain_metric_change": {
      if (siteId) {
        const access = await assertSiteAccess(user, siteId, "view_analytics");
        clientId = access.clientId;
      }
      const explanation = await explainMetricChange(user, {
        siteId,
        metric: typeof args.metric === "string" ? args.metric : "clicks",
        days,
        includeProvisional: Boolean(args.includeProvisional),
        topN: typeof args.topN === "number" ? args.topN : 5,
      });
      dateRange = explanation.provenance.dateRange;
      result = explanation;
      break;
    }

    case "propose_action": {
      if (!clientId) throw new Error("clientId is required");
      assertClientAccess(user, clientId, "use_ai_mcp");
      if (siteId) {
        await assertSiteAccess(user, siteId, "use_ai_mcp");
      }

      const actionType = String(args.actionType ?? "CREATE_NOTE");
      const title = String(args.title ?? "Proposed action");
      const summary = String(args.summary ?? "");
      const payload = (args.payload as Record<string, unknown>) ?? {};

      const req = await prisma.mcpApprovalRequest.create({
        data: {
          userId: user.id,
          clientId,
          siteId: siteId ?? null,
          actionType,
          title,
          summary,
          payloadJson: JSON.stringify(payload),
          status: "PENDING",
        },
      });

      approvalState = "PENDING";
      dateRange = null;
      result = {
        status: "PENDING_APPROVAL",
        approvalRequestId: req.id,
        message:
          "Action queued for explicit human approval in O+ MCP Hub. No live data or external state has been modified.",
        reviewUrl: `/mcp-hub`,
      };
      break;
    }

    case "gsc_live_query": {
      if (!siteId) throw new Error("siteId is required");
      const site = await prisma.site.findUnique({
        where: { id: siteId },
        select: { clientId: true },
      });
      clientId = site?.clientId;
      dateRange = `${String(args.startDate)} to ${String(args.endDate)}`;
      result = await executeGscLiveQuery(
        user,
        args as Parameters<typeof executeGscLiveQuery>[1]
      );
      break;
    }

    case "gsc_inspect_url": {
      if (!siteId) throw new Error("siteId is required");
      const site = await prisma.site.findUnique({
        where: { id: siteId },
        select: { clientId: true },
      });
      clientId = site?.clientId;
      result = await executeGscInspectUrl(user, {
        siteId,
        inspectionUrl: String(args.inspectionUrl),
      });
      break;
    }

    case "gsc_sitemaps": {
      if (!siteId) throw new Error("siteId is required");
      const site = await prisma.site.findUnique({
        where: { id: siteId },
        select: { clientId: true },
      });
      clientId = site?.clientId;
      result = await executeGscSitemaps(user, {
        siteId,
        action: args.action === "submit" ? "submit" : "list",
        feedpath: args.feedpath ? String(args.feedpath) : undefined,
      });
      break;
    }

    case "ga4_live_report": {
      if (!siteId) throw new Error("siteId is required");
      const resolved = await resolveAuthorizedSite(user, siteId);
      clientId = resolved.clientId;
      dateRange = `${String(args.startDate)} to ${String(args.endDate)}`;
      result = await executeGa4LiveReport(
        user,
        args as Parameters<typeof executeGa4LiveReport>[1]
      );
      break;
    }

    case "ga4_get_metadata": {
      if (!siteId) throw new Error("siteId is required");
      const resolved = await resolveAuthorizedSite(user, siteId);
      clientId = resolved.clientId;
      result = await executeGa4GetMetadata(user, { siteId: resolved.id });
      break;
    }

    case "gsc_inspect_urls_batch": {
      if (!siteId) throw new Error("siteId is required");
      const resolved = await resolveAuthorizedSite(user, siteId);
      clientId = resolved.clientId;
      result = await executeGscInspectUrlsBatch(user, {
        siteId: resolved.id,
        urls: Array.isArray(args.urls) ? args.urls.map(String) : [],
      });
      break;
    }

    case "manage_client_rules": {
      if (!siteId) throw new Error("siteId is required");
      const resolved = await resolveAuthorizedSite(user, siteId);
      clientId = resolved.clientId;
      result = await executeManageClientRules(user, {
        siteId: resolved.id,
        action: args.action === "set" ? "set" : "get",
        rules: (args.rules as Record<string, unknown> | undefined) ?? undefined,
      });
      break;
    }

    case "get_weekly_sep_summary": {
      if (!siteId) throw new Error("siteId is required");
      const resolved = await resolveAuthorizedSite(user, siteId);
      clientId = resolved.clientId;
      result = await executeWeeklySepSummary(
        user,
        args as Parameters<typeof executeWeeklySepSummary>[1]
      );
      break;
    }

    case "run_live_rca": {
      if (!siteId) throw new Error("siteId is required");
      const resolved = await resolveAuthorizedSite(user, siteId);
      clientId = resolved.clientId;
      dateRange = `${String(args.startDate)} to ${String(args.endDate)}`;
      result = await executeRunLiveRca(
        user,
        args as Parameters<typeof executeRunLiveRca>[1]
      );
      break;
    }

    case "get_pagespeed_metrics": {
      if (!siteId) throw new Error("siteId is required");
      const resolved = await resolveAuthorizedSite(user, siteId);
      clientId = resolved.clientId;
      result = await executeGetPageSpeedMetrics(
        user,
        args as Parameters<typeof executeGetPageSpeedMetrics>[1]
      );
      break;
    }

    case "cloudflare_zone_analytics": {
      if (!siteId) throw new Error("siteId is required");
      const site = await prisma.site.findUnique({
        where: { id: siteId },
        select: { clientId: true },
      });
      clientId = site?.clientId;
      result = await executeCloudflareZoneAnalytics(user, {
        siteId,
        days: args.days ? Number(args.days) : undefined,
      });
      break;
    }

    case "bing_submit_url": {
      if (!siteId) throw new Error("siteId is required");
      const site = await prisma.site.findUnique({
        where: { id: siteId },
        select: { clientId: true },
      });
      clientId = site?.clientId;
      result = await executeBingSubmitUrl(user, {
        siteId,
        url: String(args.url),
      });
      break;
    }

    case "manage_annotations": {
      if (!siteId) throw new Error("siteId is required");
      const site = await prisma.site.findUnique({
        where: { id: siteId },
        select: { clientId: true },
      });
      clientId = site?.clientId;
      result = await executeManageAnnotations(
        user,
        args as Parameters<typeof executeManageAnnotations>[1]
      );
      break;
    }

    // A. Workspace, Clients & Property Mapping
    case "list_available_properties": {
      result = await listAvailableProperties(user);
      break;
    }
    case "create_client": {
      result = await createClientWorkspace(user, args as Parameters<typeof createClientWorkspace>[1]);
      break;
    }
    case "update_client": {
      result = await updateClientWorkspace(user, { ...args, ...(siteId ? { siteId } : {}) } as Parameters<typeof updateClientWorkspace>[1]);
      break;
    }
    case "delete_client": {
      approvalState = args.autoApprove ? "EXECUTED" : "PENDING_APPROVAL";
      result = await queueClientOrSiteDelete(user, { ...(args as Record<string, unknown>), actionType: "DELETE_CLIENT" } as Parameters<typeof queueClientOrSiteDelete>[1]);
      break;
    }
    case "add_site": {
      result = await addSiteToClient(user, args as Parameters<typeof addSiteToClient>[1]);
      break;
    }
    case "remove_site": {
      if (!siteId) throw new Error("siteId is required");
      approvalState = args.autoApprove ? "EXECUTED" : "PENDING_APPROVAL";
      result = await queueClientOrSiteDelete(user, { ...(args as Record<string, unknown>), siteId, actionType: "REMOVE_SITE" } as Parameters<typeof queueClientOrSiteDelete>[1]);
      break;
    }
    case "link_property": {
      if (!siteId) throw new Error("siteId is required");
      approvalState = args.autoApprove ? "EXECUTED" : "PENDING_APPROVAL";
      result = await queuePropertyLinkChange(user, { ...(args as Record<string, unknown>), siteId, action: "link" } as Parameters<typeof queuePropertyLinkChange>[1]);
      break;
    }
    case "unlink_property": {
      if (!siteId) throw new Error("siteId is required");
      approvalState = args.autoApprove ? "EXECUTED" : "PENDING_APPROVAL";
      result = await queuePropertyLinkChange(user, { ...(args as Record<string, unknown>), siteId, action: "unlink" } as Parameters<typeof queuePropertyLinkChange>[1]);
      break;
    }
    case "resync_site": {
      if (!siteId) throw new Error("siteId is required");
      result = await resyncSiteSources(user, { siteId, source: args.source as Parameters<typeof resyncSiteSources>[1]["source"] });
      break;
    }
    case "list_approval_requests": {
      result = await listApprovalRequests(user, typeof args.status === "string" ? args.status : undefined);
      break;
    }
    case "approve_request": {
      result = await approveMcpRequest(user, args as Parameters<typeof approveMcpRequest>[1]);
      break;
    }
    case "get_client_settings": {
      if (!siteId) throw new Error("siteId is required");
      result = await executeManageClientRules(user, { siteId, action: "get" });
      break;
    }
    case "set_client_settings": {
      if (!siteId) throw new Error("siteId is required");
      result = await executeManageClientRules(user, { siteId, action: "set", rules: (args.rules ?? {}) as Record<string, unknown> });
      break;
    }
    case "test_branded_regex": {
      if (!siteId) throw new Error("siteId is required");
      result = await testBrandedRegex(siteId, String(args.regex ?? ""), typeof args.sampleLimit === "number" ? args.sampleLimit : 15);
      break;
    }
    case "get_connection_health": {
      result = await getConnectionHealthLive(user, siteId);
      break;
    }

    // B. Additional Live Passthrough
    case "bing_live_query": {
      if (!siteId) throw new Error("siteId is required");
      result = await executeBingLiveQuery(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof executeBingLiveQuery>[1]);
      break;
    }
    case "cloudflare_live": {
      if (!siteId) throw new Error("siteId is required");
      result = await executeCloudflareLive(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof executeCloudflareLive>[1]);
      break;
    }
    case "gsc_generative_ai": {
      if (!siteId) throw new Error("siteId is required");
      result = await executeGscGenerativeAi(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof executeGscGenerativeAi>[1]);
      break;
    }

    // C. Data Correctness & Parity
    case "verify_property_mapping": {
      if (!siteId) throw new Error("siteId is required");
      result = await verifyPropertyMapping(user, siteId);
      break;
    }
    case "run_parity_check": {
      if (!siteId) throw new Error("siteId is required");
      result = await runParityCheck(user, { siteId, startDate: String(args.startDate), endDate: String(args.endDate) });
      break;
    }
    case "get_data_coverage": {
      if (!siteId) throw new Error("siteId is required");
      result = await getDataCoverage(user, siteId);
      break;
    }

    // D. Tracked Silos
    case "list_silos": {
      if (!siteId) throw new Error("siteId is required");
      result = await listSilos(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof listSilos>[1]);
      break;
    }
    case "get_silo": {
      result = await getSiloLive(user, { ...(args as Record<string, unknown>), ...(siteId ? { siteId } : {}) } as Parameters<typeof getSiloLive>[1]);
      break;
    }
    case "create_silo": {
      if (!siteId) throw new Error("siteId is required");
      result = await createSilo(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof createSilo>[1]);
      break;
    }
    case "update_silo": {
      result = await updateSilo(user, { ...(args as Record<string, unknown>), ...(siteId ? { siteId } : {}) } as Parameters<typeof updateSilo>[1]);
      break;
    }
    case "add_silo_items": {
      result = await addSiloItems(user, { ...(args as Record<string, unknown>), ...(siteId ? { siteId } : {}) } as Parameters<typeof addSiloItems>[1]);
      break;
    }
    case "update_silo_items": {
      result = await updateSiloItems(user, { ...(args as Record<string, unknown>), ...(siteId ? { siteId } : {}) } as Parameters<typeof updateSiloItems>[1]);
      break;
    }
    case "remove_silo_items": {
      result = await removeSiloItems(user, { ...(args as Record<string, unknown>), ...(siteId ? { siteId } : {}) } as Parameters<typeof removeSiloItems>[1]);
      break;
    }
    case "find_item": {
      if (!siteId) throw new Error("siteId is required");
      result = await findSiloItem(user, { siteId, urlOrQuery: String(args.urlOrQuery) });
      break;
    }
    case "delete_silo": {
      approvalState = "PENDING_APPROVAL";
      result = await deleteSilo(user, { ...(args as Record<string, unknown>), ...(siteId ? { siteId } : {}) } as Parameters<typeof deleteSilo>[1]);
      break;
    }

    // E. Snapshots & Change Log
    case "take_snapshot": {
      if (!siteId) throw new Error("siteId is required");
      result = await takeSnapshots(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof takeSnapshots>[1]);
      break;
    }
    case "list_snapshots": {
      if (!siteId) throw new Error("siteId is required");
      result = await listSnapshots(user, { siteId, url: String(args.url) });
      break;
    }
    case "diff_snapshots": {
      if (!siteId) throw new Error("siteId is required");
      result = await diffSnapshots(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof diffSnapshots>[1]);
      break;
    }
    case "detect_changes": {
      if (!siteId) throw new Error("siteId is required");
      result = await detectChanges(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof detectChanges>[1]);
      break;
    }
    case "add_change_log": {
      if (!siteId) throw new Error("siteId is required");
      result = await addChangeLog(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof addChangeLog>[1]);
      break;
    }
    case "list_change_log": {
      if (!siteId) throw new Error("siteId is required");
      result = await listChangeLog(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof listChangeLog>[1]);
      break;
    }

    // F. Impact Reports
    case "get_impact": {
      if (!siteId) throw new Error("siteId is required");
      result = await getImpactReport(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof getImpactReport>[1]);
      break;
    }
    case "get_silo_trend": {
      if (!siteId) throw new Error("siteId is required");
      result = await getSiloTrend(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof getSiloTrend>[1]);
      break;
    }

    // Undo
    case "undo_write": {
      result = await executeUndoWrite(user, String(args.undoToken));
      break;
    }

    // Consolidated Action-Dispatched Tools (Token-Optimized tools/list surface)
    case "workspace_manage": {
      const actionMap: Record<string, string> = {
        list_properties: "list_available_properties",
        create_client: "create_client",
        update_client: "update_client",
        delete_client: "delete_client",
        add_site: "add_site",
        remove_site: "remove_site",
        link_property: "link_property",
        unlink_property: "unlink_property",
        resync: "resync_site",
        health: "get_connection_health",
      };
      const target = actionMap[String(args.action ?? "")];
      if (!target) throw new Error(`Invalid workspace_manage action: ${String(args.action)}`);
      return executeMcpTool(user, target, args, clientApp);
    }
    case "silo_manage": {
      const actionMap: Record<string, string> = {
        list: "list_silos",
        get: "get_silo",
        create: "create_silo",
        update: "update_silo",
        delete: "delete_silo",
        add_items: "add_silo_items",
        update_items: "update_silo_items",
        remove_items: "remove_silo_items",
        find_item: "find_item",
      };
      const target = actionMap[String(args.action ?? "")];
      if (!target) throw new Error(`Invalid silo_manage action: ${String(args.action)}`);
      return executeMcpTool(user, target, args, clientApp);
    }
    case "snapshot_manage": {
      const actionMap: Record<string, string> = {
        take: "take_snapshot",
        list: "list_snapshots",
        diff: "diff_snapshots",
        detect_changes: "detect_changes",
        add_log: "add_change_log",
        list_log: "list_change_log",
      };
      const target = actionMap[String(args.action ?? "")];
      if (!target) throw new Error(`Invalid snapshot_manage action: ${String(args.action)}`);
      return executeMcpTool(user, target, args, clientApp);
    }
    case "client_settings": {
      const act = String(args.action ?? "get");
      const target = act === "test_regex" ? "test_branded_regex" : "manage_client_rules";
      return executeMcpTool(user, target, args, clientApp);
    }
    case "parity_check": {
      const actionMap: Record<string, string> = {
        verify_mapping: "verify_property_mapping",
        run_parity: "run_parity_check",
        coverage: "get_data_coverage",
      };
      const target = actionMap[String(args.action ?? "")];
      if (!target) throw new Error(`Invalid parity_check action: ${String(args.action)}`);
      return executeMcpTool(user, target, args, clientApp);
    }
    case "approval_manage": {
      const act = String(args.action ?? "list");
      if (act === "undo") return executeMcpTool(user, "undo_write", args, clientApp);
      if (act === "list") return executeMcpTool(user, "list_approval_requests", args, clientApp);
      return executeMcpTool(user, "approve_request", { ...args, action: act }, clientApp);
    }
    case "report_manage": {
      const act = String(args.action ?? "list");
      if (act === "create") {
        if (!siteId) throw new Error("siteId is required");
        result = await createMcpReport(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof createMcpReport>[1]);
        break;
      }
      if (act === "list") {
        result = await listMcpReports(user, { ...(args as Record<string, unknown>), ...(siteId ? { siteId } : {}) } as Parameters<typeof listMcpReports>[1]);
        break;
      }
      if (act === "get") {
        result = await getMcpReport(user, args as Parameters<typeof getMcpReport>[1]);
        break;
      }
      if (act === "update") {
        result = await updateMcpReport(user, args as Parameters<typeof updateMcpReport>[1]);
        break;
      }
      if (act === "add_card") {
        result = await updateMcpReport(user, {
          reportId: String(args.reportId),
          addCustomCard: (args.card ?? args.addCustomCard) as Parameters<typeof updateMcpReport>[1]["addCustomCard"],
        });
        break;
      }
      if (act === "delete") {
        result = await deleteMcpReport(user, args as Parameters<typeof deleteMcpReport>[1]);
        break;
      }
      if (act === "plot_event") {
        if (!siteId) throw new Error("siteId is required");
        result = await plotReportTimelineEvent(user, { ...(args as Record<string, unknown>), siteId } as Parameters<typeof plotReportTimelineEvent>[1]);
        break;
      }
      if (act === "get_insights") {
        result = await getReportTimelineInsights(user, args as Parameters<typeof getReportTimelineInsights>[1]);
        break;
      }
      if (act === "project_timeline") {
        result = await getMcpProjectTimeline(user, args as Parameters<typeof getMcpProjectTimeline>[1]);
        break;
      }
      if (act === "demand_get" || act === "demand_import" || act === "demand_refresh") {
        result = await manageMcpDemand(user, { ...(args as Record<string, unknown>), ...(siteId ? { siteId } : {}), action: act } as Parameters<typeof manageMcpDemand>[1]);
        break;
      }
      if (act === "share") {
        result = await createMcpReportShareLink(user, args as Parameters<typeof createMcpReportShareLink>[1]);
        break;
      }
      throw new Error(`Invalid report_manage action: ${act}`);
    }
    case "create_report":
      return executeMcpTool(user, "report_manage", { ...args, action: "create" }, clientApp);
    case "list_reports":
      return executeMcpTool(user, "report_manage", { ...args, action: "list" }, clientApp);
    case "get_report":
      return executeMcpTool(user, "report_manage", { ...args, action: "get" }, clientApp);
    case "plot_timeline_event":
      return executeMcpTool(user, "report_manage", { ...args, action: "plot_event" }, clientApp);
    case "get_timeline_insights":
      return executeMcpTool(user, "report_manage", { ...args, action: "get_insights" }, clientApp);

    default:
      throw new Error(`Unknown MCP tool: ${toolName}`);
  }

  try {
    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId: clientId ?? null,
      channel: "MCP",
      toolName,
      action: `MCP_TOOL_${toolName.toUpperCase()}`,
      dateRange,
      target: siteId ?? clientId ?? "portfolio",
      approvalState,
      metadata: { clientApp },
    });
  } catch {
    // Non-fatal: never block MCP reads/results if AuditLog write fails
  }

  return sanitizeMcpPayload(result);
}

const SENSITIVE_MCP_KEYS = new Set([
  "logIngestTokenHash",
  "encryptedCredentials",
  "tokenEncryptedRef",
  "passwordHash",
]);

function sanitizeMcpPayload(value: unknown, seen = new WeakSet()): unknown {
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (seen.has(value)) return undefined;
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeMcpPayload(item, seen));
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_MCP_KEYS.has(k)) continue;
      if (v === null || v === undefined || v === "") continue;
      out[k] = sanitizeMcpPayload(v, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

const COMPACT_PASSTHROUGH_NAMES = new Set([
  "list_authorized_clients",
  "get_four_tool_overview",
  "get_search_performance",
  "get_keyword_intelligence",
  "get_page_intelligence",
  "get_alerts_and_changes",
  "list_client_insights",
  "get_radar_alerts",
  "explain_metric_change",
  "gsc_live_query",
  "gsc_inspect_urls_batch",
  "gsc_sitemaps",
  "gsc_generative_ai",
  "ga4_live_report",
  "ga4_get_metadata",
  "bing_live_query",
  "bing_submit_url",
  "cloudflare_live",
  "get_weekly_sep_summary",
  "run_live_rca",
  "get_pagespeed_metrics",
  "manage_annotations",
  "get_impact",
  "get_silo_trend",
]);

/**
 * Token-optimized tool list served by MCP tools/list (~30 tools instead of ~75+),
 * consolidating CRUD suites into action-dispatched tools while keeping all legacy tool
 * names callable in executeMcpTool.
 */
export const MCP_COMPACT_TOOLS: McpToolDefinition[] = [
  ...MCP_TOOLS.filter((t) => COMPACT_PASSTHROUGH_NAMES.has(t.name)).map((t) => ({
    ...t,
    description: t.description.length > 140 ? `${t.description.slice(0, 137)}...` : t.description,
  })),
  {
    name: "workspace_manage",
    group: "Workspace & Properties",
    accessMode: "WRITE",
    description:
      "Manage clients, sites, property links, live health & resyncs. Actions: list_properties, create_client, update_client, delete_client, add_site, remove_site, link_property, unlink_property, resync, health.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: {
          type: "string",
          enum: [
            "list_properties",
            "create_client",
            "update_client",
            "delete_client",
            "add_site",
            "remove_site",
            "link_property",
            "unlink_property",
            "resync",
            "health",
          ],
        },
        siteId: { type: "string" },
        clientId: { type: "string" },
        name: { type: "string" },
        domain: { type: "string" },
        domains: { type: "array", items: { type: "string" } },
        mergeSiteIds: { type: "array", items: { type: "string" } },
        hostname: { type: "string" },
        country: { type: "string" },
        industry: { type: "string" },
        archived: { type: "boolean" },
        source: { type: "string", enum: ["gsc", "ga4", "bing", "cloudflare", "all"] },
        propertyId: { type: "string" },
        streamId: { type: "string" },
        autoApprove: { type: "boolean" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "silo_manage",
    group: "Tracked Silos",
    accessMode: "WRITE",
    description:
      "CRUD & live metrics for page/query silos (blog vs landing enforced). Actions: list, get, create, update, delete, add_items, update_items, remove_items, find_item.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: {
          type: "string",
          enum: ["list", "get", "create", "update", "delete", "add_items", "update_items", "remove_items", "find_item"],
        },
        siteId: { type: "string" },
        siloId: { type: "string" },
        name: { type: "string" },
        type: { type: "string", enum: ["page", "query"] },
        contentType: { type: "string", enum: ["blog", "landing", "product", "category", "other"] },
        parentId: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        tag: { type: "string" },
        matchRule: { type: "string" },
        launchDate: { type: "string" },
        items: { type: "array", items: {} },
        urlOrQuery: { type: "string" },
        startDate: { type: "string" },
        endDate: { type: "string" },
        compareStartDate: { type: "string" },
        compareEndDate: { type: "string" },
        skipHttpCheck: { type: "boolean" },
        autoApprove: { type: "boolean" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "snapshot_manage",
    group: "Snapshots & Change Log",
    accessMode: "WRITE",
    description:
      "Capture/diff HTML snapshots and log SEO edits. Actions: take, list, diff, detect_changes, add_log, list_log.",
    inputSchema: {
      type: "object",
      required: ["action", "siteId"],
      properties: {
        action: { type: "string", enum: ["take", "list", "diff", "detect_changes", "add_log", "list_log"] },
        siteId: { type: "string" },
        url: { type: "string" },
        urls: { type: "array", items: { type: "string" } },
        siloId: { type: "string" },
        fromDate: { type: "string" },
        toDate: { type: "string" },
        since: { type: "string" },
        date: { type: "string" },
        category: { type: "string" },
        note: { type: "string" },
        docLink: { type: "string" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "client_settings",
    group: "Client Rules & Regex",
    accessMode: "WRITE",
    description:
      "Get/set client rules (brandedRegex, blogPathRegex, weekStartsOn, GA4 settings, sheets) or test regexes. Actions: get, set, test_regex.",
    inputSchema: {
      type: "object",
      required: ["action", "siteId"],
      properties: {
        action: { type: "string", enum: ["get", "set", "test_regex"] },
        siteId: { type: "string" },
        rules: { type: "object" },
        regex: { type: "string" },
        sampleLimit: { type: "number" },
        dryRun: { type: "boolean" },
      },
    },
  },
  {
    name: "parity_check",
    group: "Data Correctness",
    accessMode: "READ_ONLY",
    description:
      "Verify property mapping, run live-vs-stored parity checks, or check stored date coverage. Actions: verify_mapping, run_parity, coverage.",
    inputSchema: {
      type: "object",
      required: ["action", "siteId"],
      properties: {
        action: { type: "string", enum: ["verify_mapping", "run_parity", "coverage"] },
        siteId: { type: "string" },
        startDate: { type: "string" },
        endDate: { type: "string" },
      },
    },
  },
  {
    name: "approval_manage",
    group: "Approvals & Undo",
    accessMode: "WRITE",
    description:
      "List, approve, or reject queued MCP requests (OWNER/ADMIN), or undo a prior write via undoToken. Actions: list, approve, reject, undo.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: { type: "string", enum: ["list", "approve", "reject", "undo"] },
        status: { type: "string", enum: ["PENDING", "EXECUTED", "REJECTED"] },
        requestId: { type: "string" },
        undoToken: { type: "string" },
      },
    },
  },
  {
    name: "report_manage",
    group: "Custom Reports & Event Timeline",
    accessMode: "WRITE",
    description:
      "Create/fetch custom reports, add N custom cards with chosen presentation (kpi_grid|ranked_bars|split_comparison|table|trend_line), plot timeline events, share client links, and get impact insights measured against the rest of the site. project_timeline returns the whole project: all work with impact, KPIs, card findings and Google updates. demand_get / demand_import / demand_refresh read, push or pull Keyword Planner search volumes. Pass urls or queries on plot_event so impact is measured on those pages only. Actions: create, list, get, update, add_card, delete, plot_event, get_insights, share, project_timeline, demand_get, demand_import, demand_refresh.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        action: {
          type: "string",
          enum: ["create", "list", "get", "update", "add_card", "delete", "plot_event", "get_insights", "share", "project_timeline", "demand_get", "demand_import", "demand_refresh"],
        },
        siteId: { type: "string" },
        reportId: { type: "string" },
        eventId: { type: "string" },
        title: { type: "string" },
        reportType: { type: "string", enum: ["CUSTOM_SHEET", "SILO_TRACKER", "QUERY_COHORT", "PAGE_COHORT"] },
        siloId: { type: "string" },
        queries: { type: "array", items: { type: "string" } },
        urls: { type: "array", items: { type: "string" } },
        addQueries: { type: "array", items: { type: "string" } },
        addUrls: { type: "array", items: { type: "string" } },
        removeQueries: { type: "array", items: { type: "string" } },
        removeUrls: { type: "array", items: { type: "string" } },
        urlRegex: { type: "string" },
        queryRegex: { type: "string" },
        cards: { type: "array", items: { type: "string" } },
        customCards: { type: "array", items: { type: "object" }, description: "N custom card specs: { id, title, source, dimension, metrics[], filters?, limit?, presentation }" },
        card: { type: "object", description: "Single custom card spec for action='add_card'" },
        removeCustomCardId: { type: "string" },
        revoke: { type: "boolean" },
        label: { type: "string" },
        metricKeys: { type: "array", items: { type: "string" } },
        cadence: { type: "string", enum: ["Weekly", "Monthly"] },
        projectStart: { type: "string", description: "YYYY-MM-DD the engagement began (action=update)" },
        showImpactToClient: { type: "boolean", description: "Show impact results on the client link (action=update)" },
        keywords: {
          type: "array",
          items: { type: "object" },
          description: "demand_import rows: { keyword, avgMonthly?, monthly?: { 'YYYY-MM': searches } }",
        },
        geo: { type: "string", enum: ["IN", "US", "GB", "AE", "CA", "AU"] },
        date: { type: "string" },
        category: { type: "string" },
        note: { type: "string" },
        trackedMetrics: { type: "array", items: { type: "string" } },
        captureSnapshot: { type: "boolean" },
        windowDays: { type: "number" },
        startDate: { type: "string" },
        endDate: { type: "string" },
        includeTimeline: { type: "boolean" },
        includeInsights: { type: "boolean" },
        compact: { type: "boolean" },
        autoApprove: { type: "boolean" },
        dryRun: { type: "boolean" },
      },
    },
  },
];
