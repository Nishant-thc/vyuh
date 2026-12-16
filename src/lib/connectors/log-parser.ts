import { prisma } from "@/lib/db";
import { normalizeHostname } from "@/lib/connectors/property-matcher";

/**
 * Multi-Server Crawler Log Parser & Ingestion Engine (PRD §4.8)
 *
 * Supports 3 server/CDN log sources + Multi-Domain routing (1 server -> many sites):
 * 1. CLOUDFLARE         — Cloudflare Worker / Logpush JSON or NDJSON
 * 2. NGINX_APACHE       — Standard Nginx / Apache / IIS Combined Log Format (.log / .txt)
 * 3. CLOUDFRONT_VERCEL  — AWS CloudFront W3C TSV (.log) or Vercel/Generic JSON webhook
 */

export type LogServerFormat = "CLOUDFLARE" | "NGINX_APACHE" | "CLOUDFRONT_VERCEL";

export interface ParsedLogHit {
  date: string; // YYYY-MM-DD
  host?: string; // Optional hostname for multi-domain server routing
  url: string;
  statusCode: number;
  userAgent: string;
  botFamily: string;
  botCategory: "SEARCH" | "AI_ASSISTANT" | "AI_TRAINING" | "SEO_TOOL" | "OTHER";
  verified: boolean;
}

const BOT_RULES: Array<{
  pattern: RegExp;
  family: string;
  category: ParsedLogHit["botCategory"];
  verifiedDefault: boolean;
}> = [
  { pattern: /googlebot|google-inspectiontool|storebot-google/i, family: "Googlebot", category: "SEARCH", verifiedDefault: true },
  { pattern: /bingbot|msnbot/i, family: "Bingbot", category: "SEARCH", verifiedDefault: true },
  { pattern: /applebot/i, family: "Applebot", category: "SEARCH", verifiedDefault: true },
  { pattern: /chatgpt-user|oai-searchbot/i, family: "ChatGPT-User", category: "AI_ASSISTANT", verifiedDefault: true },
  { pattern: /gptbot/i, family: "GPTBot", category: "AI_TRAINING", verifiedDefault: true },
  { pattern: /claudebot|anthropic-ai|claude-web/i, family: "ClaudeBot", category: "AI_ASSISTANT", verifiedDefault: true },
  { pattern: /perplexitybot|perplexity-user/i, family: "PerplexityBot", category: "AI_ASSISTANT", verifiedDefault: true },
  { pattern: /ahrefsbot/i, family: "AhrefsBot", category: "SEO_TOOL", verifiedDefault: false },
  { pattern: /semrushbot/i, family: "SemrushBot", category: "SEO_TOOL", verifiedDefault: false },
  { pattern: /bot|crawler|spider|slurp|duckduckbot|yandex/i, family: "OtherBot", category: "OTHER", verifiedDefault: false },
];

export function classifyBotUserAgent(
  userAgent: string
): {
  botFamily: string;
  botCategory: ParsedLogHit["botCategory"];
  verified: boolean;
} | null {
  for (const rule of BOT_RULES) {
    if (rule.pattern.test(userAgent)) {
      return {
        botFamily: rule.family,
        botCategory: rule.category,
        verified: rule.verifiedDefault,
      };
    }
  }
  return null;
}

function normalizeUrlPath(rawUrl: string): string {
  try {
    if (rawUrl.startsWith("http")) {
      const u = new URL(rawUrl);
      return u.pathname + (u.search ? u.search : "");
    }
  } catch {
    // keep raw
  }
  return rawUrl.startsWith("/") ? rawUrl : `/${rawUrl}`;
}

function parseClfTimestamp(ts: string): string {
  // e.g. 30/Nov/2026:14:22:10 +0000
  const m = /^(\d{2})\/([A-Za-z]{3})\/(\d{4})/.exec(ts);
  if (!m) return new Date().toISOString().slice(0, 10);
  const months: Record<string, string> = {
    Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
    Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12",
  };
  return `${m[3]}-${months[m[2]] ?? "01"}-${m[1]}`;
}

function parseIsoOrEpochDate(raw: unknown): string {
  if (typeof raw === "number") {
    const ms = raw > 1e12 ? raw : raw * 1000;
    return new Date(ms).toISOString().slice(0, 10);
  }
  if (typeof raw === "string" && raw.length >= 10) {
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Pure parser for Cloudflare JSON/NDJSON, Nginx/Apache Combined Log Format,
 * and AWS CloudFront TSV / Vercel JSON logs. Extracts bot hits only.
 */
export function parseServerLogPayload(
  rawText: string,
  format: LogServerFormat
): { hits: ParsedLogHit[]; totalLinesParsed: number; nonBotSkipped: number } {
  const hits: ParsedLogHit[] = [];
  let totalLinesParsed = 0;
  let nonBotSkipped = 0;

  const trimmed = rawText.trim();
  if (!trimmed) return { hits, totalLinesParsed, nonBotSkipped };

  // JSON array or NDJSON (Cloudflare Worker/Logpush, Vercel, Generic Webhook)
  if (format === "CLOUDFLARE" || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let records: Array<Record<string, unknown>> = [];
    if (trimmed.startsWith("[")) {
      records = JSON.parse(trimmed) as Array<Record<string, unknown>>;
    } else {
      for (const line of trimmed.split(/\r?\n/)) {
        const l = line.trim();
        if (!l) continue;
        try {
          records.push(JSON.parse(l) as Record<string, unknown>);
        } catch {
          // skip malformed line
        }
      }
    }

    for (const rec of records) {
      totalLinesParsed += 1;
      const ua = String(
        rec.ClientRequestUserAgent ?? rec.userAgent ?? rec.ua ?? rec.user_agent ?? ""
      );
      const bot = classifyBotUserAgent(ua);
      if (!bot) {
        nonBotSkipped += 1;
        continue;
      }
      const rawUrl = String(
        rec.ClientRequestURI ?? rec.url ?? rec.path ?? rec.requestPath ?? "/"
      );
      const status = Number(
        rec.EdgeResponseStatus ?? rec.status ?? rec.statusCode ?? 200
      );
      const date = parseIsoOrEpochDate(
        rec.EdgeStartTimestamp ?? rec.timestamp ?? rec.date
      );
      const rawHost = rec.ClientRequestHost ?? rec.host ?? rec.hostname;
      hits.push({
        date,
        host: rawHost ? normalizeHostname(String(rawHost)) : undefined,
        url: normalizeUrlPath(rawUrl),
        statusCode: status,
        userAgent: ua,
        ...bot,
      });
    }
    return { hits, totalLinesParsed, nonBotSkipped };
  }

  // Nginx / Apache Combined Log Format
  if (format === "NGINX_APACHE") {
    const clfRegex =
      /^\S+\s+\S+\s+\S+\s+\[([^\]]+)\]\s+"[A-Z]+\s+([^\s"]+)[^"]*"\s+(\d{3})\s+\S+(?:\s+"[^"]*"\s+"([^"]*)")?/;
    for (const line of trimmed.split(/\r?\n/)) {
      const l = line.trim();
      if (!l || l.startsWith("#")) continue;
      const m = clfRegex.exec(l);
      if (!m) continue;
      totalLinesParsed += 1;
      const ua = m[4] ?? "";
      const bot = classifyBotUserAgent(ua);
      if (!bot) {
        nonBotSkipped += 1;
        continue;
      }
      hits.push({
        date: parseClfTimestamp(m[1]),
        url: normalizeUrlPath(m[2]),
        statusCode: Number(m[3]),
        userAgent: ua,
        ...bot,
      });
    }
    return { hits, totalLinesParsed, nonBotSkipped };
  }

  // AWS CloudFront W3C Tab-Separated Format (#Fields: date time ... cs-uri-stem sc-status ... cs(User-Agent))
  for (const line of trimmed.split(/\r?\n/)) {
    const l = line.trim();
    if (!l || l.startsWith("#")) continue;
    const cols = l.split("\t");
    if (cols.length < 11) continue;
    totalLinesParsed += 1;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(cols[0])
      ? cols[0]
      : new Date().toISOString().slice(0, 10);
    const host = cols[6] ? normalizeHostname(cols[6]) : undefined;
    const url = normalizeUrlPath(cols[7] ?? "/");
    const statusCode = Number(cols[8]) || 200;
    const ua = decodeURIComponent(cols[10] ?? "");
    const bot = classifyBotUserAgent(ua);
    if (!bot) {
      nonBotSkipped += 1;
      continue;
    }
    hits.push({
      date,
      host,
      url,
      statusCode,
      userAgent: ua,
      ...bot,
    });
  }

  return { hits, totalLinesParsed, nonBotSkipped };
}

/**
 * Aggregates parsed bot hits and persists them into CrawlerLogSummary + CrawlerUrlStat.
 */
export async function ingestParsedCrawlerLogs(params: {
  siteId: string;
  format: LogServerFormat;
  rawPayload: string;
}): Promise<{
  totalLinesParsed: number;
  botHitsIngested: number;
  nonBotSkipped: number;
  uniqueUrlsUpdated: number;
}> {
  const { hits, totalLinesParsed, nonBotSkipped } = parseServerLogPayload(
    params.rawPayload,
    params.format
  );

  // Group by date + botFamily
  const summaryMap = new Map<
    string,
    {
      date: string;
      botFamily: string;
      botCategory: string;
      verified: boolean;
      requests: number;
      urls: Set<string>;
      s2: number;
      s3: number;
      s4: number;
      s5: number;
    }
  >();

  const urlMap = new Map<
    string,
    {
      requests: number;
      statusCode: number;
      aiViews: number;
      bots: Record<string, number>;
    }
  >();

  for (const h of hits) {
    const key = `${h.date}__${h.botFamily}`;
    const s = summaryMap.get(key) ?? {
      date: h.date,
      botFamily: h.botFamily,
      botCategory: h.botCategory,
      verified: h.verified,
      requests: 0,
      urls: new Set<string>(),
      s2: 0,
      s3: 0,
      s4: 0,
      s5: 0,
    };
    s.requests += 1;
    s.urls.add(h.url);
    if (h.statusCode >= 500) s.s5 += 1;
    else if (h.statusCode >= 400) s.s4 += 1;
    else if (h.statusCode >= 300) s.s3 += 1;
    else s.s2 += 1;
    summaryMap.set(key, s);

    const u = urlMap.get(h.url) ?? {
      requests: 0,
      statusCode: h.statusCode,
      aiViews: 0,
      bots: {},
    };
    u.requests += 1;
    u.statusCode = h.statusCode;
    if (h.botCategory === "AI_ASSISTANT" || h.botCategory === "AI_TRAINING") {
      u.aiViews += 1;
    }
    u.bots[h.botFamily] = (u.bots[h.botFamily] ?? 0) + 1;
    urlMap.set(h.url, u);
  }

  for (const s of summaryMap.values()) {
    await prisma.crawlerLogSummary.upsert({
      where: {
        siteId_date_botFamily_verified: {
          siteId: params.siteId,
          date: s.date,
          botFamily: s.botFamily,
          verified: s.verified,
        },
      },
      update: {
        requests: { increment: s.requests },
        urlsCrawled: Math.max(s.urls.size, 1),
        status2xx: { increment: s.s2 },
        status3xx: { increment: s.s3 },
        status4xx: { increment: s.s4 },
        status5xx: { increment: s.s5 },
      },
      create: {
        siteId: params.siteId,
        date: s.date,
        botFamily: s.botFamily,
        botCategory: s.botCategory,
        verified: s.verified,
        requests: s.requests,
        urlsCrawled: s.urls.size,
        status2xx: s.s2,
        status3xx: s.s3,
        status4xx: s.s4,
        status5xx: s.s5,
      },
    });
  }

  for (const [url, u] of urlMap.entries()) {
    const existing = await prisma.crawlerUrlStat.findFirst({
      where: { siteId: params.siteId, url },
    });
    if (existing) {
      await prisma.crawlerUrlStat.update({
        where: { id: existing.id },
        data: {
          requests: existing.requests + u.requests,
          statusCode: u.statusCode,
          aiViews: existing.aiViews + u.aiViews,
          lastCrawledAt: new Date(),
        },
      });
    } else {
      await prisma.crawlerUrlStat.create({
        data: {
          siteId: params.siteId,
          url,
          requests: u.requests,
          changePct: 0,
          statusCode: u.statusCode,
          googleIndexStatus: u.statusCode === 404 ? "Not found (404)" : "Crawled (log)",
          aiViews: u.aiViews,
          botBreakdownJson: JSON.stringify(u.bots),
          lastCrawledAt: new Date(),
        },
      });
    }
  }

  return {
    totalLinesParsed,
    botHitsIngested: hits.length,
    nonBotSkipped,
    uniqueUrlsUpdated: urlMap.size,
  };
}

/**
 * Multi-domain server ingestion: routes each bot hit to the matching O+ Site
 * in the organisation by normalized hostname (1 server -> many websites).
 */
export async function ingestMultiDomainServerLogs(params: {
  orgId: string;
  format: LogServerFormat;
  rawPayload: string;
}) {
  const { hits, totalLinesParsed, nonBotSkipped } = parseServerLogPayload(
    params.rawPayload,
    params.format
  );

  const orgSites = await prisma.site.findMany({
    where: { client: { orgId: params.orgId } },
    select: { id: true, hostname: true },
  });

  const siteByHost = new Map<string, string>();
  for (const s of orgSites) {
    siteByHost.set(normalizeHostname(s.hostname), s.id);
  }

  const hitsBySite = new Map<string, ParsedLogHit[]>();
  let unmatchedHostHits = 0;

  for (const h of hits) {
    const targetSiteId = h.host ? siteByHost.get(h.host) : undefined;
    if (!targetSiteId) {
      unmatchedHostHits += 1;
      continue;
    }
    const list = hitsBySite.get(targetSiteId) ?? [];
    list.push(h);
    hitsBySite.set(targetSiteId, list);
  }

  let totalIngested = 0;
  for (const [siteId, siteHits] of hitsBySite.entries()) {
    const jsonPayload = JSON.stringify(
      siteHits.map((h) => ({
        timestamp: `${h.date}T12:00:00Z`,
        url: h.url,
        status: h.statusCode,
        userAgent: h.userAgent,
      }))
    );
    const res = await ingestParsedCrawlerLogs({
      siteId,
      format: "CLOUDFLARE",
      rawPayload: jsonPayload,
    });
    totalIngested += res.botHitsIngested;
  }

  return {
    totalLinesParsed,
    botHitsIngested: totalIngested,
    sitesMatched: hitsBySite.size,
    unmatchedHostHits,
    nonBotSkipped,
  };
}
