/**
 * Grounded Google Gemini AI Service (`src/lib/ai/gemini.ts`)
 *
 * Connects O+ SEO Hub's AI Assistant to Google Gemini via the official `@google/genai` SDK,
 * grounded directly in the shared semantic layer (`src/lib/semantic/`) through function calling
 * with strict per-user RBAC enforcement.
 *
 * Security invariants:
 * - Server-side ONLY. Never import this module into client components or return `GEMINI_API_KEY`.
 * - Every tool call executes strictly under the authenticated user's `AuthContext`.
 * - Revoked users (e.g. Vikram) and unauthorized client/site requests are rejected immediately
 *   with `AuthorizationError` (401 / 403) before any semantic query or model call executes.
 */

import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type Part,
} from "@google/genai";
import {
  AuthorizationError,
  assertActiveUser,
  assertPermission,
  assertSiteAccess,
  type AuthContext,
} from "@/lib/auth/rbac";
import {
  getAlertsAndChanges,
  getKeywordIntelligence,
  getPageIntelligence,
  getPortfolioSummary,
  getTechnicalSeoSummary,
} from "@/lib/semantic/queries";
import {
  ALL_TOOL_SOURCES,
  getFourToolPortfolioOverview,
  getFourToolSiteOverview,
  type ToolSourceKey,
} from "@/lib/semantic/four-tools";
import { explainMetricChange } from "@/lib/semantic/metric-reasoning";
import { getConnectivityStatus } from "@/lib/semantic/connectivity";
import { redactSensitiveStrings } from "@/lib/connectivity";
import type { EvidenceCitation, ExecutionStep } from "@/lib/ai/local-llm";

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";

export const SUPPORTED_GEMINI_MODELS = [
  "gemini-4-hydrogen",
  "gemini-4-neon",
  "gemini-4-carbon",
] as const;

export type GeminiErrorCode =
  | "MISSING_API_KEY"
  | "INVALID_API_KEY"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR";

export interface GeminiConfigStatus {
  configured: boolean;
  model: string;
  supportedModels: readonly string[];
}

export interface GeminiClientLike {
  models: {
    generateContent: (params: {
      model: string;
      contents: Content[];
      config?: {
        systemInstruction?: string;
        temperature?: number;
        tools?: Array<{ functionDeclarations: FunctionDeclaration[] }>;
      };
    }) => Promise<{
      text?: string;
      functionCalls?: FunctionCall[];
      candidates?: Array<{
        content?: Content;
      }>;
    }>;
  };
}

export type GeminiClientFactory = (apiKey: string) => GeminiClientLike;

export interface GeminiAnalystRequest {
  user: AuthContext;
  siteId?: string;
  question: string;
  days?: number;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  alertId?: string;
  opportunityId?: string;
  moduleContext?: string;
  modelOverride?: string;
  apiKeyOverride?: string;
  maxToolRounds?: number;
  clientFactory?: GeminiClientFactory;
}

export interface GeminiToolInvocationRecord {
  tool: string;
  args: Record<string, unknown>;
  status: "ok" | "denied" | "error";
  detail: string;
}

export type GeminiAnalystOutcome =
  | {
      ok: true;
      mode: "GEMINI";
      model: string;
      answer: string;
      toolsCalled: GeminiToolInvocationRecord[];
      executionPlan: ExecutionStep[];
      citations: EvidenceCitation[];
      suggestedFollowUps: string[];
    }
  | {
      ok: false;
      errorCode: GeminiErrorCode;
      model: string;
      message: string;
      toolsCalled: GeminiToolInvocationRecord[];
    };

export function resolveGeminiModel(
  modelOverride?: string,
  env: Record<string, string | undefined> = process.env
): string {
  const candidate = (modelOverride || env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
  return candidate || DEFAULT_GEMINI_MODEL;
}

export function getGeminiConfigStatus(
  env: Record<string, string | undefined> = process.env
): GeminiConfigStatus {
  const apiKey = (env.GEMINI_API_KEY ?? "").trim();
  return {
    configured: apiKey.length > 0,
    model: resolveGeminiModel(undefined, env),
    supportedModels: SUPPORTED_GEMINI_MODELS,
  };
}

/**
 * Function-calling declarations connecting Google Gemini directly to `src/lib/semantic/`.
 */
export const GEMINI_SEMANTIC_TOOLS: FunctionDeclaration[] = [
  {
    name: "list_authorized_clients",
    description:
      "List all clients, sites, sync health, and headline 28-day GSC performance authorized for the current O+ user.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        days: {
          type: Type.NUMBER,
          description: "Lookback window in days (7, 28, 60, 90). Default 28.",
        },
      },
    },
  },
  {
    name: "get_four_tool_overview",
    description:
      "Fetch unified, source-attributed metrics across ALL 4 tools — Google Search Console (both Finalized AND Fresh/Preliminary dates separated), GA4 (organic & total sessions, users, engagement/bounce, conversions/key events, landing pages), Cloudflare (edge requests, bandwidth, cache hit rate, 2xx/3xx/4xx/5xx status codes, availability, Googlebot/Bingbot/AI crawlers), and Bing Webmaster Tools (clicks, impressions, CTR, position, top queries/pages, crawl/index signals) — for an authorized site or portfolio.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        siteId: {
          type: Type.STRING,
          description: "Authorized O+ siteId. Omit for portfolio-wide summary across authorized clients.",
        },
        days: {
          type: Type.NUMBER,
          description: "Lookback days (default 28).",
        },
        includePreliminary: {
          type: Type.BOOLEAN,
          description: "Include fresh/preliminary GSC days alongside finalized totals (default true).",
        },
      },
    },
  },
  {
    name: "explain_metric_change",
    description:
      "Explain WHY a metric increased, decreased, or stayed flat vs baseline. Returns reconciled factor breakdown (demand/impressions vs CTR/ranking), top contributing & offsetting drivers (queries, pages, buckets, devices, countries, clients), correlated events, confidence, caveats, and next checks.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        siteId: {
          type: Type.STRING,
          description: "Authorized O+ siteId. Omit for portfolio-level metric reasoning.",
        },
        metric: {
          type: Type.STRING,
          description:
            "Metric to explain: clicks, impressions, ctr, weightedPosition, sessions, keyEvents, or bingClicks (default clicks).",
        },
        days: {
          type: Type.NUMBER,
          description: "Lookback window in days (default 28).",
        },
      },
    },
  },
  {
    name: "get_seo_alerts",
    description:
      "Retrieve deduplicated SEO alerts for authorized site(s) including full structured supporting evidence AND two-sided reasoning: `validReasoning` (why the alert is valid), `incorrectReasoning` (why the alert may be wrong / false-positive risks), and `validityAssessment` (confidence + verification steps).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        siteId: {
          type: Type.STRING,
          description: "Optional authorized O+ siteId.",
        },
        status: {
          type: Type.STRING,
          description: "Optional alert status filter: OPEN, RESOLVED, or DISMISSED.",
        },
        limit: {
          type: Type.NUMBER,
          description: "Maximum alerts to return (default 10).",
        },
      },
    },
  },
  {
    name: "get_keyword_and_page_intelligence",
    description:
      "Inspect top queries, branded vs non-branded split, top landing pages, and content decay candidates for an authorized site.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        siteId: {
          type: Type.STRING,
          description: "Authorized O+ siteId.",
        },
        days: {
          type: Type.NUMBER,
          description: "Lookback days (default 28).",
        },
        limit: {
          type: Type.NUMBER,
          description: "Max rows to return (default 10).",
        },
      },
      required: ["siteId"],
    },
  },
  {
    name: "get_technical_seo",
    description:
      "Inspect URL indexation status, coverage states, and Google-selected vs declared canonical mismatches for an authorized site.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        siteId: {
          type: Type.STRING,
          description: "Authorized O+ siteId.",
        },
      },
      required: ["siteId"],
    },
  },
  {
    name: "check_connectivity_status",
    description:
      "Check live connectivity and health status across Bing, cloud database, Google OAuth, Cloudflare/SERP, Remote MCP, and Google Gemini (OWNER receives system + client diagnostics; non-OWNER roles receive strictly client-scoped diagnostics).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        siteId: {
          type: Type.STRING,
          description: "Optional authorized siteId for client-scoped connectivity.",
        },
      },
    },
  },
];

function buildGeminiSystemInstruction(params: {
  user: AuthContext;
  siteId?: string;
  days: number;
  alertId?: string;
  opportunityId?: string;
  moduleContext?: string;
}): string {
  return [
    "You are O+ SEO Strategist AI, an evidence-first SEO analyst powered by Google Gemini inside O+ SEO Hub.",
    `Active authenticated user: ${params.user.name} (${params.user.role}), strictly scoped to ${params.user.authorizedClientIds.length} authorized client(s).`,
    params.siteId
      ? `Active selected siteId: ${params.siteId} (default lookback window: ${params.days} days).`
      : `Scope: Authorized portfolio (default lookback window: ${params.days} days).`,
    params.alertId ? `Focused alertId: ${params.alertId}.` : "",
    params.opportunityId ? `Focused opportunityId: ${params.opportunityId}.` : "",
    params.moduleContext ? `UI context: ${params.moduleContext}.` : "",
    "",
    "STRICT GROUNDING & REASONING RULES:",
    "1. NEVER fabricate metrics, URLs, queries, percentages, dates, or causes. Always call the provided semantic tools before citing numbers.",
    "2. Whenever a metric increased or decreased, call `explain_metric_change` and structure your explanation as: What changed → Why it changed (quantified factor breakdown & ranked drivers) → Evidence & caveats → Recommended next checks.",
    "3. Whenever discussing any triggered SEO alert, call `get_seo_alerts` and ALWAYS present BOTH sides grounded strictly in the tool output: (a) Why the alert is valid (`validReasoning`), (b) Why the alert may be wrong / false-positive risks (`incorrectReasoning`), and (c) Confidence & verification steps (`validityAssessment`).",
    "4. When presenting multi-tool data (`get_four_tool_overview`), clearly label Google Search Console **Finalized** vs **Fresh/Preliminary** dates and keep GSC clicks, GA4 organic sessions, Cloudflare edge HTTP requests, and Bing clicks separately attributed — NEVER sum incompatible metrics across tools.",
    "5. Enforce RBAC strictly: only discuss clients/sites returned by your authorized semantic tools. If the user asks about an unauthorized client or a tool returns ACCESS_DENIED, state clearly that their role/account is not authorized for that client.",
    "6. Be concise, plain-English, and executive-ready. Use clean markdown headings (`###`) and short bullets.",
  ]
    .filter(Boolean)
    .join("\n");
}

function summarizeToolResultForTrace(toolName: string, data: unknown): string {
  if (!data || typeof data !== "object") return "Completed semantic query";
  const rec = data as Record<string, unknown>;
  if (rec.error === "ACCESS_DENIED") {
    return `RBAC blocked unauthorized access (${String(rec.message ?? "403 Forbidden")})`;
  }
  if (toolName === "list_authorized_clients" && Array.isArray(rec.sites)) {
    return `Returned ${rec.sites.length} authorized site(s)`;
  }
  if (toolName === "get_four_tool_overview") {
    const gsc = rec.gsc as { finalized?: { clicks?: number }; preliminary?: { daysCount?: number } } | undefined;
    return `Loaded GSC (${gsc?.finalized?.clicks ?? 0} finalized clicks, ${gsc?.preliminary?.daysCount ?? 0}d fresh), GA4, Cloudflare & Bing`;
  }
  if (toolName === "explain_metric_change") {
    return `${String(rec.metric_label ?? "Metric")} ${String(rec.direction ?? "moved")} (${String(rec.pct_change ?? 0)}%, confidence ${String(rec.confidence ?? "N/A")})`;
  }
  if (toolName === "get_seo_alerts" && Array.isArray(rec.alerts)) {
    return `Retrieved ${rec.alerts.length} deduplicated SEO alert(s) with two-sided reasoning`;
  }
  if (toolName === "get_keyword_and_page_intelligence") {
    const kws = Array.isArray(rec.topQueries) ? rec.topQueries.length : 0;
    const pgs = Array.isArray(rec.topPages) ? rec.topPages.length : 0;
    return `Loaded ${kws} top queries & ${pgs} top pages`;
  }
  if (toolName === "get_technical_seo" && rec.summary && typeof rec.summary === "object") {
    const sum = rec.summary as { indexed?: number; totalChecked?: number; canonicalMismatches?: number };
    return `${sum.indexed ?? 0}/${sum.totalChecked ?? 0} URLs indexed (${sum.canonicalMismatches ?? 0} canonical mismatches)`;
  }
  if (toolName === "check_connectivity_status") {
    return `Connectivity status: ${String(rec.overallStatus ?? "checked")} (scope: ${String(rec.scope ?? "client")})`;
  }
  return "Loaded verified semantic layer data";
}

/**
 * Executes a single Gemini semantic tool call strictly under the authenticated user's RBAC context.
 */
export async function executeGeminiSemanticTool(
  user: AuthContext,
  toolName: string,
  rawArgs: Record<string, unknown> | undefined,
  defaultSiteId?: string,
  defaultDays = 28
): Promise<{ ok: boolean; status: "ok" | "denied" | "error"; data: unknown; detail: string }> {
  assertActiveUser(user);
  assertPermission(user, "use_ai_mcp");

  const args = rawArgs ?? {};
  const days =
    typeof args.days === "number" && Number.isFinite(args.days)
      ? Math.min(480, Math.max(1, Math.round(args.days)))
      : defaultDays;
  const requestedSiteId =
    typeof args.siteId === "string" && args.siteId.trim()
      ? args.siteId.trim()
      : defaultSiteId;

  try {
    let data: unknown;

    switch (toolName) {
      case "list_authorized_clients": {
        const portfolio = await getPortfolioSummary(user, { days, includeProvisional: false });
        data = {
          authorizedClientCount: portfolio.totals.clientCount,
          dateRange: portfolio.provenance.dateRange,
          sites: portfolio.sites.map((s) => ({
            siteId: s.siteId,
            clientId: s.clientId,
            clientName: s.clientName,
            hostname: s.hostname,
            syncStatus: s.syncStatus,
            finalizedClicks: s.current.clicks,
            clicksDeltaPct: Number(s.clicksDeltaPct.toFixed(1)),
            openAlertsCount: s.openAlertsCount,
          })),
        };
        break;
      }

      case "get_four_tool_overview": {
        const includePreliminary =
          typeof args.includePreliminary === "boolean" ? args.includePreliminary : true;
        if (requestedSiteId) {
          await assertSiteAccess(user, requestedSiteId, "use_ai_mcp");
          const full = await getFourToolSiteOverview(user, requestedSiteId, {
            days,
            sources: ALL_TOOL_SOURCES as ToolSourceKey[],
            includePreliminary,
            topLimit: 6,
          });
          data = {
            scope: full.scope,
            site: full.site,
            dateRange: full.dateRange,
            comparisonRange: full.comparisonRange,
            gsc: {
              status: full.gsc.status,
              dataState: full.gsc.dataState,
              finalized: full.gsc.finalized,
              preliminary: full.gsc.preliminary,
              combined: full.gsc.combined,
              topQueries: full.gsc.topQueries.slice(0, 5),
              topPages: full.gsc.topPages.slice(0, 5),
            },
            ga4: {
              status: full.ga4.status,
              metrics: full.ga4.metrics,
              deltas: full.ga4.deltas,
              channels: full.ga4.channels.slice(0, 5),
              topLandingPages: full.ga4.topLandingPages.slice(0, 5),
            },
            cloudflare: {
              status: full.cloudflare.status,
              metrics: full.cloudflare.metrics,
              deltas: full.cloudflare.deltas,
              botBreakdown: full.cloudflare.botBreakdown.slice(0, 6),
              topUrls: full.cloudflare.topUrls.slice(0, 5),
            },
            bing: {
              status: full.bing.status,
              metrics: full.bing.metrics,
              deltas: full.bing.deltas,
              topQueries: full.bing.topQueries.slice(0, 5),
              topPages: full.bing.topPages.slice(0, 5),
              issues: full.bing.issues.slice(0, 5),
            },
            crossToolComparison: full.crossToolComparison,
          };
        } else {
          const port = await getFourToolPortfolioOverview(user, {
            days,
            sources: ALL_TOOL_SOURCES as ToolSourceKey[],
            includePreliminary,
            topLimit: 5,
          });
          data = {
            scope: port.scope,
            authorizedClientCount: port.authorizedClientCount,
            siteCount: port.siteCount,
            dateRange: port.dateRange,
            gsc: {
              status: port.gsc.status,
              dataState: port.gsc.dataState,
              finalized: port.gsc.finalized,
              preliminary: port.gsc.preliminary,
              combined: port.gsc.combined,
            },
            ga4: { status: port.ga4.status, metrics: port.ga4.metrics, deltas: port.ga4.deltas },
            cloudflare: {
              status: port.cloudflare.status,
              metrics: port.cloudflare.metrics,
              deltas: port.cloudflare.deltas,
            },
            bing: { status: port.bing.status, metrics: port.bing.metrics, deltas: port.bing.deltas },
            crossToolComparison: port.crossToolComparison,
            perSiteSummary: port.perSiteSummary,
          };
        }
        break;
      }

      case "explain_metric_change": {
        if (requestedSiteId) {
          await assertSiteAccess(user, requestedSiteId, "use_ai_mcp");
        }
        const metric = typeof args.metric === "string" ? args.metric : "clicks";
        const exp = await explainMetricChange(user, {
          siteId: requestedSiteId,
          metric,
          days,
          includeProvisional: false,
          topN: 5,
        });
        data = {
          metric: exp.metric,
          metric_label: exp.metric_label,
          direction: exp.direction,
          baseline_value: exp.baseline_value,
          current_value: exp.current_value,
          delta: exp.delta,
          pct_change: exp.pct_change,
          summary: exp.summary,
          narrative: exp.narrative,
          confidence: exp.confidence,
          confidence_score: exp.confidence_score,
          factor_breakdown: exp.factor_breakdown,
          primary_drivers: exp.primary_drivers.slice(0, 6),
          offsetting_drivers: exp.offsetting_drivers.slice(0, 3),
          correlated_events: exp.correlated_events.slice(0, 5),
          caveats: exp.caveats,
          next_steps: exp.next_steps,
          provenance: exp.provenance,
        };
        break;
      }

      case "get_seo_alerts": {
        if (requestedSiteId) {
          await assertSiteAccess(user, requestedSiteId, "use_ai_mcp");
        }
        const limit =
          typeof args.limit === "number" ? Math.min(20, Math.max(1, args.limit)) : 10;
        const status = typeof args.status === "string" ? args.status : undefined;
        const res = await getAlertsAndChanges(user, {
          siteId: requestedSiteId,
          status,
          limit,
        });
        data = {
          alerts: res.alerts.map((a) => ({
            id: a.id,
            siteId: a.siteId,
            clientName: a.site.client.name,
            hostname: a.site.hostname,
            type: a.type,
            severity: a.severity,
            status: a.status,
            title: a.title,
            summary: a.summary,
            metricKey: a.metricKey,
            baselineValue: a.baselineValue,
            currentValue: a.currentValue,
            occurrenceCount: a.occurrenceCount,
            validReasoning: a.validReasoning,
            incorrectReasoning: a.incorrectReasoning,
            validityAssessment: a.validityAssessment,
            topDrivers: a.supportingEvidence.top_drivers.slice(0, 4),
          })),
          recentAnnotations: res.annotations.slice(0, 6).map((an) => ({
            date: an.date,
            title: an.title,
            category: an.category,
            hostname: an.site.hostname,
          })),
        };
        break;
      }

      case "get_keyword_and_page_intelligence": {
        if (!requestedSiteId) {
          throw new Error("siteId is required for get_keyword_and_page_intelligence");
        }
        await assertSiteAccess(user, requestedSiteId, "use_ai_mcp");
        const limit =
          typeof args.limit === "number" ? Math.min(20, Math.max(1, args.limit)) : 10;
        const [kw, pg] = await Promise.all([
          getKeywordIntelligence(user, requestedSiteId, { days, limit }),
          getPageIntelligence(user, requestedSiteId, { days, limit }),
        ]);
        data = {
          dateRange: kw.dateRange,
          totalQueries: kw.totalCount,
          topQueries: kw.rows.slice(0, limit),
          topPages: pg.topPages.slice(0, limit),
          contentDecay: pg.contentDecay.slice(0, 6),
        };
        break;
      }

      case "get_technical_seo": {
        if (!requestedSiteId) {
          throw new Error("siteId is required for get_technical_seo");
        }
        await assertSiteAccess(user, requestedSiteId, "use_ai_mcp");
        const tech = await getTechnicalSeoSummary(user, requestedSiteId);
        data = {
          summary: tech.summary,
          nonPassingUrls: tech.inspections
            .filter((i) => i.verdict !== "PASS")
            .slice(0, 10)
            .map((i) => ({
              url: i.url,
              verdict: i.verdict,
              coverageState: i.coverageState,
              declaredCanonical: i.declaredCanonical,
              googleCanonical: i.googleCanonical,
            })),
        };
        break;
      }

      case "check_connectivity_status": {
        if (requestedSiteId) {
          await assertSiteAccess(user, requestedSiteId, "use_ai_mcp");
        }
        const report = await getConnectivityStatus(user, {
          scope: requestedSiteId ? "client" : "auto",
          siteId: requestedSiteId,
          probeNetwork: false,
        });
        data = {
          scope: report.scope,
          overallStatus: report.overallStatus,
          counts: report.counts,
          checks: report.checks.map((c) => ({
            id: c.id,
            name: c.name,
            status: c.status,
            mode: c.mode,
            summary: c.summary,
          })),
        };
        break;
      }

      default:
        return {
          ok: false,
          status: "error",
          data: { error: `Unknown semantic tool: ${toolName}` },
          detail: `Unknown tool ${toolName}`,
        };
    }

    const detail = summarizeToolResultForTrace(toolName, data);
    return { ok: true, status: "ok", data, detail };
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return {
        ok: false,
        status: "denied",
        data: {
          error: "ACCESS_DENIED",
          statusCode: err.statusCode,
          message: err.message,
        },
        detail: `RBAC blocked (${err.statusCode}): ${err.message}`,
      };
    }
    const msg = redactSensitiveStrings(
      err instanceof Error ? err.message : "Semantic tool failed"
    );
    return {
      ok: false,
      status: "error",
      data: { error: msg },
      detail: msg,
    };
  }
}

export function classifyGeminiError(
  err: unknown,
  apiKey?: string
): { errorCode: GeminiErrorCode; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? "Gemini request failed");
  const status =
    typeof err === "object" && err !== null && "status" in err
      ? Number((err as { status?: unknown }).status)
      : undefined;
  let safe = redactSensitiveStrings(raw);
  if (apiKey && apiKey.trim().length >= 6) {
    safe = safe.split(apiKey.trim()).join("[REDACTED]");
  }

  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|API key not valid|PERMISSION_DENIED|UNAUTHENTICATED|invalid api key/i.test(
      raw
    )
  ) {
    return {
      errorCode: "INVALID_API_KEY",
      message:
        "Google Gemini rejected GEMINI_API_KEY (401/403). Verify your key in server environment variables.",
    };
  }

  if (
    status === 429 ||
    /RESOURCE_EXHAUSTED|quota|rate limit|429/i.test(raw)
  ) {
    return {
      errorCode: "RATE_LIMITED",
      message:
        "Google Gemini rate limit or quota reached (HTTP 429). Fell back cleanly to deterministic semantic reasoning.",
    };
  }

  return {
    errorCode: "UPSTREAM_ERROR",
    message: `Google Gemini request could not be completed (${safe.slice(0, 160)}).`,
  };
}

function defaultCreateGeminiClient(apiKey: string): GeminiClientLike {
  return new GoogleGenAI({ apiKey }) as unknown as GeminiClientLike;
}

/**
 * Runs a grounded Google Gemini conversation with multi-step function calling
 * into `src/lib/semantic/`, strictly scoped to the active user's RBAC permissions.
 */
export async function askGeminiAnalyst(
  params: GeminiAnalystRequest
): Promise<GeminiAnalystOutcome> {
  // 1. Strict RBAC pre-flight BEFORE touching any data or external API
  assertActiveUser(params.user);
  assertPermission(params.user, "use_ai_mcp");
  if (params.siteId) {
    await assertSiteAccess(params.user, params.siteId, "use_ai_mcp");
  }

  const model = resolveGeminiModel(params.modelOverride);
  const apiKey = (params.apiKeyOverride ?? process.env.GEMINI_API_KEY ?? "").trim();

  if (!apiKey) {
    return {
      ok: false,
      errorCode: "MISSING_API_KEY",
      model,
      message:
        "GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in .env to enable Google Gemini.",
      toolsCalled: [],
    };
  }

  const days = params.days ?? 28;
  const maxRounds = Math.min(Math.max(params.maxToolRounds ?? 5, 1), 8);
  const client = (params.clientFactory ?? defaultCreateGeminiClient)(apiKey);
  const systemInstruction = buildGeminiSystemInstruction({
    user: params.user,
    siteId: params.siteId,
    days,
    alertId: params.alertId,
    opportunityId: params.opportunityId,
    moduleContext: params.moduleContext,
  });

  // Build conversation history
  const contents: Content[] = [];
  for (const h of (params.history ?? []).slice(-6)) {
    if (!h.content?.trim()) continue;
    contents.push({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: h.content }],
    });
  }
  contents.push({
    role: "user",
    parts: [{ text: params.question.trim() }],
  });

  const toolsCalled: GeminiToolInvocationRecord[] = [];
  const executionPlan: ExecutionStep[] = [];
  const citations: EvidenceCitation[] = [];

  try {
    let finalText = "";

    for (let round = 0; round < maxRounds; round++) {
      const response = await client.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          temperature: 0.2,
          tools: [{ functionDeclarations: GEMINI_SEMANTIC_TOOLS }],
        },
      });

      const functionCalls = response.functionCalls ?? [];
      if (functionCalls.length === 0) {
        finalText = (response.text ?? "").trim();
        break;
      }

      // Append model's function-call turn
      const modelContent: Content = response.candidates?.[0]?.content ?? {
        role: "model",
        parts: functionCalls.map((fc) => ({ functionCall: fc })),
      };
      contents.push(modelContent);

      // Execute every requested semantic tool strictly under the user's RBAC AuthContext
      const responseParts: Part[] = [];
      for (const fc of functionCalls) {
        const toolName = fc.name ?? "unknown";
        const toolArgs = (fc.args as Record<string, unknown> | undefined) ?? {};
        const execRes = await executeGeminiSemanticTool(
          params.user,
          toolName,
          toolArgs,
          params.siteId,
          days
        );

        toolsCalled.push({
          tool: toolName,
          args: toolArgs,
          status: execRes.status,
          detail: execRes.detail,
        });

        executionPlan.push({
          step: `Gemini Tool · ${toolName}`,
          source: "src/lib/semantic/",
          status: execRes.ok ? "ok" : "skipped",
          detail: execRes.detail,
        });

        if (execRes.ok) {
          citations.push({
            source: `O+ Semantic Layer (${toolName})`,
            dateRange: `Last ${days}d`,
            metric: toolName,
            value: execRes.detail,
          });
        }

        responseParts.push({
          functionResponse: {
            name: toolName,
            response:
              typeof execRes.data === "object" && execRes.data !== null
                ? (execRes.data as Record<string, unknown>)
                : { result: execRes.data },
          },
        });
      }

      contents.push({
        role: "user",
        parts: responseParts,
      });
    }

    if (!finalText) {
      return {
        ok: false,
        errorCode: "UPSTREAM_ERROR",
        model,
        message: "Google Gemini returned an empty response after tool execution.",
        toolsCalled,
      };
    }

    return {
      ok: true,
      mode: "GEMINI",
      model,
      answer: finalText,
      toolsCalled,
      executionPlan,
      citations,
      suggestedFollowUps: [
        "Break down the top queries and pages behind this change",
        "Compare GSC finalized vs fresh data alongside GA4, Cloudflare, and Bing",
        "Review open SEO alerts with valid vs false-positive reasoning",
      ],
    };
  } catch (err) {
    if (err instanceof AuthorizationError) {
      throw err;
    }
    const classified = classifyGeminiError(err, apiKey);
    return {
      ok: false,
      errorCode: classified.errorCode,
      model,
      message: classified.message,
      toolsCalled,
    };
  }
}
