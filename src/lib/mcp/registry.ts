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

export interface McpToolDefinition {
  name: string;
  group: string;
  accessMode: "READ_ONLY" | "APPROVAL_GATED";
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
      "List all clients, sites, sync health and headline 28-day GSC performance authorized for the authenticated O+ user.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Lookback window in days (7, 28, 90). Default 28." },
      },
    },
  },
  {
    name: "get_search_performance",
    group: "Search performance",
    accessMode: "READ_ONLY",
    description:
      "Get GSC clicks, impressions, CTR, impression-weighted average position, period comparison, branded split, hidden-term gap and provenance for an authorized site.",
    inputSchema: {
      type: "object",
      required: ["siteId"],
      properties: {
        siteId: { type: "string", description: "O+ site ID from list_authorized_clients" },
        days: { type: "number", description: "Lookback days (default 28)" },
        includeProvisional: {
          type: "boolean",
          description: "Include latest 3 provisional GSC days (default false)",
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
      "Retrieve open/watch/resolved alerts (finalised-data-only) and timeline annotations for authorized sites.",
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
      "Compile a structured, provenance-backed client performance summary across GSC, content decay, technical indexing and alerts.",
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
      "Retrieve existing Radar alerts (open, watch, resolved) detected across 7d, 28d, and 90d horizons for an authorized site.",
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
      "Get full baseline vs current evidence, affected URLs/queries, and cross-linked Insights for a specific Radar alertId.",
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
];

export const MCP_PROMPTS: McpPromptDefinition[] = [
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

  const templates: Record<string, string> = {
    seo_performance_review: `Analyze the SEO performance of ${target} over the last ${days} finalised days using O+ MCP tools.
1. Call list_authorized_clients to confirm the authorized siteId.
2. Call get_search_performance, get_keyword_intelligence, get_page_intelligence, get_technical_seo and get_alerts_and_changes.
3. Deliver: (a) Performance summary with provenance & provisional-day caveat, (b) Branded vs non-branded comparison, (c) Biggest declines & decaying pages, (d) Technical/indexing blockers, and (e) Prioritized client-ready recommendations.
4. If you recommend logging an annotation or resolving an alert, use propose_action so the user can approve it in O+.`,
    monthly_client_reporting: `Draft a client-ready Monthly SEO Report for ${target} using O+ MCP tools (list_authorized_clients, get_report_summary, get_keyword_intelligence). Cite exact date ranges, note that latest 3 provisional GSC days are excluded from headline totals, and separate observed facts from recommendations.`,
    technical_seo_investigation: `Investigate technical SEO & indexing health for ${target} using get_technical_seo, get_alerts_and_changes and get_page_intelligence. Highlight canonical mismatches, unindexed URLs and their traffic impact.`,
    content_decay_analysis: `Run a content decay audit for ${target} using get_page_intelligence and get_alerts_and_changes. Rank decaying URLs by lost clicks, identify likely causes from annotations, and propose refresh actions.`,
    gbp_reputation_analysis: `Analyze Google Business Profile reputation for ${target} using get_gbp_intelligence. Report location ratings, coverage start date, O+ sentiment distribution, rating-sentiment disagreements, top recurring operational themes, and use propose_action (DRAFT_GBP_REPLY) for any suggested review responses.`,
    brand_serp_visibility_analysis: `Audit brand SERP social visibility for ${target} using get_social_serp. List confirmed official vs candidate profiles needing verification, top-3/top-10 query coverage, and branded queries lacking an owned social result. Remember: SERP-only data, no social engagement metrics.`,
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
  const siteId = typeof args.siteId === "string" ? args.siteId : undefined;
  let clientId = typeof args.clientId === "string" ? args.clientId : undefined;
  let dateRange: string | null = `Last ${days}d`;
  let approvalState: string | null = null;
  let result: unknown;

  switch (toolName) {
    case "list_authorized_clients": {
      const portfolio = await getPortfolioSummary(user, { days, includeProvisional: false });
      dateRange = portfolio.provenance.dateRange;
      result = {
        authorizedUser: { email: user.email, role: user.role },
        provenance: portfolio.provenance,
        totals: portfolio.totals,
        sites: portfolio.sites.map((s) => ({
          siteId: s.siteId,
          clientId: s.clientId,
          clientName: s.clientName,
          hostname: s.hostname,
          syncStatus: s.syncStatus,
          clicks: s.current.clicks,
          clicksDeltaPct: Number(s.clicksDeltaPct.toFixed(1)),
          impressions: s.current.impressions,
          weightedPosition: Number(s.current.weightedPosition.toFixed(2)),
          openAlertsCount: s.openAlertsCount,
          highestAlertSeverity: s.highestAlertSeverity,
        })),
      };
      break;
    }

    case "get_search_performance": {
      if (!siteId) throw new Error("siteId is required");
      const access = await assertSiteAccess(user, siteId, "view_analytics");
      clientId = access.clientId;
      const overview = await getSiteOverview(user, siteId, {
        days,
        includeProvisional: Boolean(args.includeProvisional),
      });
      dateRange = overview.provenance.dateRange;
      result = {
        site: overview.site,
        provenance: overview.provenance,
        current: overview.current,
        previous: overview.previous,
        deltas: overview.deltas,
        brandedSplit: overview.brandedSplit,
        hiddenTermGap: overview.hiddenTermGap,
        buckets: overview.buckets,
        openAlertsCount: overview.openAlerts.length,
        recentAnnotations: overview.annotations.slice(0, 5),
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
      const strikingDistance = args.includeStrikingDistance
        ? await getStrikingDistanceReport(user, siteId, { days, limit: 15 })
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
      const [overview, pages, tech, striking] = await Promise.all([
        getSiteOverview(user, siteId, { days, includeProvisional: false }),
        getPageIntelligence(user, siteId, { days, limit: 10 }),
        getTechnicalSeoSummary(user, siteId),
        getStrikingDistanceReport(user, siteId, { days, limit: 10 }),
      ]);
      dateRange = overview.provenance.dateRange;
      result = {
        provenance: overview.provenance,
        site: overview.site,
        headline: {
          current: overview.current,
          deltas: overview.deltas,
          brandedSplit: overview.brandedSplit,
          hiddenTermGap: overview.hiddenTermGap,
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

    default:
      throw new Error(`Unknown MCP tool: ${toolName}`);
  }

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

  return result;
}
