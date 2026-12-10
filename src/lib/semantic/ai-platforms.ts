import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { computeDeltaPct } from "./metrics";
import { resolveSiteDateWindow, type DateRangeOptions } from "./queries";

export const AI_PLATFORM_SLUGS = [
  "chatgpt",
  "claude",
  "perplexity",
  "gemini",
  "copilot",
] as const;

export type AiPlatformSlug = (typeof AI_PLATFORM_SLUGS)[number];

export interface AiPlatformMeta {
  slug: AiPlatformSlug;
  name: string;
  vendor: string;
  bots: string[];
  referrerMatch: RegExp;
  botMatch: RegExp;
  accent: string;
  description: string;
}

export const AI_PLATFORM_META: Record<AiPlatformSlug, AiPlatformMeta> = {
  chatgpt: {
    slug: "chatgpt",
    name: "ChatGPT / OpenAI",
    vendor: "OpenAI",
    bots: ["GPTBot", "ChatGPT-User", "OAI-SearchBot"],
    referrerMatch: /chatgpt|openai/i,
    botMatch: /gptbot|chatgpt|oai-search/i,
    accent: "text-emerald-700",
    description:
      "Tracks OpenAI's live user fetches (ChatGPT-User / OAI-SearchBot), training crawls (GPTBot), and ChatGPT referral traffic.",
  },
  claude: {
    slug: "claude",
    name: "Claude / Anthropic",
    vendor: "Anthropic",
    bots: ["ClaudeBot", "Claude-Web", "anthropic-ai"],
    referrerMatch: /claude\.ai|anthropic/i,
    botMatch: /claude|anthropic/i,
    accent: "text-amber-700",
    description:
      "Tracks Anthropic's ClaudeBot / Claude-Web crawler visits, page frequency, and Claude referral sessions.",
  },
  perplexity: {
    slug: "perplexity",
    name: "Perplexity AI",
    vendor: "Perplexity",
    bots: ["PerplexityBot", "Perplexity-User"],
    referrerMatch: /perplexity/i,
    botMatch: /perplexity/i,
    accent: "text-teal-700",
    description:
      "Tracks PerplexityBot citation fetches, highest-frequency pages, and Perplexity referral visits & conversions.",
  },
  gemini: {
    slug: "gemini",
    name: "Google Gemini & AI Overviews",
    vendor: "Google",
    bots: ["Google-Extended", "Googlebot"],
    referrerMatch: /gemini|bard/i,
    botMatch: /google-extended|googlebot/i,
    accent: "text-indigo-700",
    description:
      "Tracks Googlebot / Google-Extended crawl frequency powering Gemini and Google AI Overviews.",
  },
  copilot: {
    slug: "copilot",
    name: "Microsoft Copilot / Bing",
    vendor: "Microsoft",
    bots: ["Bingbot"],
    referrerMatch: /copilot|bing/i,
    botMatch: /bingbot/i,
    accent: "text-sky-700",
    description:
      "Tracks Bingbot crawl frequency powering Microsoft Copilot and Bing Chat citations.",
  },
};

export function isValidAiPlatform(slug: string): slug is AiPlatformSlug {
  return (AI_PLATFORM_SLUGS as readonly string[]).includes(slug);
}

function classifyPageType(url: string): string {
  const path = url.replace(/^https?:\/\/[^/]+/, "").toLowerCase() || "/";
  if (path === "/") return "Homepage";
  if (/\/(blog|guide|article|learn|resource|news|insight|post)\b/.test(path))
    return "Blog & Guides";
  if (/\/(product|products|p|item|shop|sku)\b/.test(path)) return "Products";
  if (/\/(collection|collections|category|categories|c|catalog)\b/.test(path))
    return "Collections";
  if (/\/(pricing|plans|demo|contact|franchise|dealer)\b/.test(path))
    return "Commercial";
  if (/\/(docs|help|faq|support)\b/.test(path)) return "Docs & FAQ";
  return "Other";
}

/**
 * Pure helper: parses botBreakdownJson from CrawlerUrlStat into platform-specific hit counts.
 */
export function parseUrlPlatformBreakdown(
  botBreakdownJson: string,
  totalRequests: number
): Record<AiPlatformSlug, number> {
  const counts: Record<AiPlatformSlug, number> = {
    chatgpt: 0,
    claude: 0,
    perplexity: 0,
    gemini: 0,
    copilot: 0,
  };

  try {
    const parsed = JSON.parse(botBreakdownJson) as Record<string, unknown>;
    if (parsed && typeof parsed === "object") {
      for (const [botName, rawVal] of Object.entries(parsed)) {
        const val = Number(rawVal) || 0;
        if (val <= 0) continue;
        for (const slug of AI_PLATFORM_SLUGS) {
          if (AI_PLATFORM_META[slug].botMatch.test(botName)) {
            counts[slug] += val;
          }
        }
      }
    }
  } catch {
    // ignore invalid JSON
  }

  // If botBreakdownJson was empty, leave counts at 0 (never fabricate)
  void totalRequests;
  return counts;
}

export async function getAiPlatformsAndPageMatrix(
  user: AuthContext,
  siteId: string,
  opts: DateRangeOptions = { days: 28 }
) {
  await assertSiteAccess(user, siteId, "view_analytics");
  const win = await resolveSiteDateWindow(siteId, opts);
  const weeks = Math.max(1, win.days / 7);
  const minDate =
    win.previousStart < win.currentStart ? win.previousStart : win.currentStart;
  const maxDate =
    win.previousEnd > win.currentEnd ? win.previousEnd : win.currentEnd;

  const [logs, urlStats, ga4AiChannels] = await Promise.all([
    prisma.crawlerLogSummary.findMany({
      where: { siteId, date: { gte: minDate, lte: maxDate } },
    }),
    prisma.crawlerUrlStat.findMany({
      where: { siteId },
      orderBy: { requests: "desc" },
      take: 150,
    }),
    prisma.ga4ChannelFact.findMany({
      where: { siteId, isAiReferral: true, date: { gte: minDate, lte: maxDate } },
    }),
  ]);

  const curLogs = logs.filter(
    (l) => l.date >= win.currentStart && l.date <= win.currentEnd
  );
  const prevLogs = logs.filter(
    (l) => l.date >= win.previousStart && l.date <= win.previousEnd
  );
  const curGa4 = ga4AiChannels.filter(
    (c) => c.date >= win.currentStart && c.date <= win.currentEnd
  );

  // Build per-page crawler frequency matrix
  const pageMatrix = urlStats.map((u) => {
    const byPlatform = parseUrlPlatformBreakdown(u.botBreakdownJson, u.requests);
    const totalPlatformHits = Object.values(byPlatform).reduce((s, v) => s + v, 0);
    const dominantEntry = (
      Object.entries(byPlatform) as Array<[AiPlatformSlug, number]>
    ).sort((a, b) => b[1] - a[1])[0];
    const dominantPlatform =
      dominantEntry && dominantEntry[1] > 0 ? dominantEntry[0] : null;

    return {
      id: u.id,
      url: u.url,
      pageType: classifyPageType(u.url),
      requests: u.requests,
      weeklyFrequency: Number((u.requests / weeks).toFixed(1)),
      aiViews: u.aiViews,
      statusCode: u.statusCode,
      changePct: u.changePct,
      byPlatform,
      totalPlatformHits,
      dominantPlatform,
      lastCrawledAt: u.lastCrawledAt.toISOString(),
    };
  });

  // Build 5 platform cards
  const platformCards = AI_PLATFORM_SLUGS.map((slug) => {
    const meta = AI_PLATFORM_META[slug];
    const curHits = curLogs
      .filter((l) => meta.botMatch.test(l.botFamily))
      .reduce((s, l) => s + l.requests, 0);
    const prevHits = prevLogs
      .filter((l) => meta.botMatch.test(l.botFamily))
      .reduce((s, l) => s + l.requests, 0);
    const verifiedHits = curLogs
      .filter((l) => meta.botMatch.test(l.botFamily) && l.verified)
      .reduce((s, l) => s + l.requests, 0);
    const errorHits = curLogs
      .filter((l) => meta.botMatch.test(l.botFamily))
      .reduce((s, l) => s + l.status4xx + l.status5xx, 0);

    const ga4Sessions = curGa4
      .filter((c) => meta.referrerMatch.test(c.sourceMedium))
      .reduce((s, c) => s + c.sessions, 0);
    const ga4KeyEvents = curGa4
      .filter((c) => meta.referrerMatch.test(c.sourceMedium))
      .reduce((s, c) => s + c.keyEvents, 0);

    const platformPages = pageMatrix
      .filter((p) => p.byPlatform[slug] > 0)
      .sort((a, b) => b.byPlatform[slug] - a.byPlatform[slug]);

    return {
      slug,
      name: meta.name,
      vendor: meta.vendor,
      bots: meta.bots,
      accent: meta.accent,
      description: meta.description,
      crawlerHits: curHits,
      crawlerDeltaPct: computeDeltaPct(curHits, prevHits),
      weeklyFrequency: Number((curHits / weeks).toFixed(1)),
      verifiedSharePct: curHits > 0 ? (verifiedHits / curHits) * 100 : 0,
      errorHits,
      ga4Sessions,
      ga4KeyEvents,
      pagesCrawledCount: platformPages.length,
      topPage: platformPages[0]?.url ?? null,
    };
  });

  return {
    dateRange: `${win.currentStart} to ${win.currentEnd}`,
    days: win.days,
    hasLogData: logs.length > 0 || urlStats.length > 0,
    platformCards,
    pageMatrix,
  };
}

export async function getAiPlatformDetail(
  user: AuthContext,
  siteId: string,
  platformSlug: AiPlatformSlug,
  opts: DateRangeOptions = { days: 28 }
) {
  const full = await getAiPlatformsAndPageMatrix(user, siteId, opts);
  const card = full.platformCards.find((c) => c.slug === platformSlug)!;
  const weeks = Math.max(1, full.days / 7);

  const pages = full.pageMatrix
    .filter((p) => p.byPlatform[platformSlug] > 0)
    .map((p) => ({
      url: p.url,
      pageType: p.pageType,
      platformHits: p.byPlatform[platformSlug],
      weeklyFrequency: Number((p.byPlatform[platformSlug] / weeks).toFixed(1)),
      aiViews: p.aiViews,
      statusCode: p.statusCode,
      changePct: p.changePct,
      lastCrawledAt: p.lastCrawledAt,
    }))
    .sort((a, b) => b.platformHits - a.platformHits);

  // Winning page types for this platform so users can replicate what works
  const typeMap = new Map<string, { pageType: string; pages: number; hits: number }>();
  for (const p of pages) {
    const cur = typeMap.get(p.pageType) ?? { pageType: p.pageType, pages: 0, hits: 0 };
    cur.pages += 1;
    cur.hits += p.platformHits;
    typeMap.set(p.pageType, cur);
  }
  const winningPageTypes = Array.from(typeMap.values()).sort((a, b) => b.hits - a.hits);

  return {
    dateRange: full.dateRange,
    days: full.days,
    hasLogData: full.hasLogData,
    platform: card,
    pages,
    winningPageTypes,
  };
}
