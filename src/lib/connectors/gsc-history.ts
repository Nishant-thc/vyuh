import crypto from "crypto";
import { prisma } from "@/lib/db";
import { withReadCache } from "@/lib/cache";
import { withGoogleFailover } from "@/lib/connectors/credential-resolver";
import { getLatestFinalGscDate } from "@/lib/mcp/client-rules";
import { addDays, type DayPoint } from "@/lib/semantic/impact-model";
import { normalizeUrlPath } from "@/lib/semantic/unified-intelligence";

/**
 * Full-length Search Console history for a site, a set of pages, or a set of queries.
 *
 * Vyuh prunes stored query/page rows after 45 days, so a stored-data timeline silently shows
 * zeros for older days. Search Console itself keeps 16 months and can return a scoped daily
 * series in a single call, so we read it live, cache it, and fall back to stored rows (with
 * their true coverage reported) only when the live call fails.
 */
export type GscScope =
  | { kind: "site" }
  | { kind: "pages"; items: string[]; regex?: string }
  | { kind: "queries"; items: string[]; regex?: string; /** ISO alpha-3, lower case */ country?: string };

export interface GscHistory {
  points: DayPoint[];
  source: "live" | "stored";
  coverageStart: string;
  coverageEnd: string;
}

export interface GscRow {
  key: string;
  clicks: number;
  impressions: number;
  positionSum: number;
}

/**
 * After a live failure, skip further live attempts for a minute so one expired sign-in doesn't
 * make a report wait on the same timeout for every scope. Stored fallbacks are never cached long.
 */
const downUntil = new Map<string, number>();
const LIVE_RETRY_MS = 60_000;

async function liveOrStored<T>(siteId: string, key: string, live: () => Promise<T>, stored: () => Promise<T>): Promise<T> {
  if ((downUntil.get(siteId) ?? 0) > Date.now()) return stored();
  try {
    return await withReadCache(key, TTL_MS, live);
  } catch {
    downUntil.set(siteId, Date.now() + LIVE_RETRY_MS);
    return stored();
  }
}

const HISTORY_DAYS = 485; // Search Console's own limit is 16 months
const TTL_MS = 60 * 60 * 1000;
const MAX_REGEX = 3500; // API limit is 4096 characters

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** People type "^/blogs/" meaning the path. Search Console matches the full URL. */
export function toUrlRegex(raw: string): string {
  const r = raw.trim();
  return r.startsWith("^/") ? `^https?://[^/]+${r.slice(1)}` : r;
}

/** Regex expressions covering the scope, split so each stays under the API's length limit. */
export function scopeExpressions(scope: GscScope): string[] {
  if (scope.kind === "site") return [];
  const isPages = scope.kind === "pages";
  const regex = scope.regex ? (isPages ? toUrlRegex(scope.regex) : scope.regex) : null;
  let re: RegExp | null = null;
  try {
    re = regex ? new RegExp(regex, "i") : null;
  } catch {
    re = null;
  }
  // Items the regex already matches are dropped, otherwise they'd be counted once per chunk.
  const items = Array.from(new Set(scope.items.map((i) => (isPages ? normalizeUrlPath(i) : i.trim().toLowerCase()))))
    .filter(Boolean)
    .filter((i) => !re?.test(isPages ? `https://x${i}` : i));

  const wrap = (parts: string[]) =>
    isPages ? `^https?://[^/]+(${parts.join("|")})/?([?#].*)?$` : `^(${parts.join("|")})$`;
  const chunks: string[] = [];
  let cur: string[] = [];
  let len = 0;
  for (const item of items) {
    const e = item === "/" && isPages ? "" : escapeRegex(item);
    if (cur.length > 0 && len + e.length + 1 > MAX_REGEX) {
      chunks.push(wrap(cur));
      cur = [];
      len = 0;
    }
    cur.push(e);
    len += e.length + 1;
  }
  if (cur.length > 0) chunks.push(wrap(cur));
  if (regex) chunks.unshift(regex);
  return chunks.map((c) => `(?i)${c}`);
}

export function scopeKey(scope: GscScope): string {
  return scope.kind === "site"
    ? "site"
    : crypto.createHash("sha1").update(JSON.stringify([scope.kind, [...scope.items].sort(), scope.regex ?? "", scope.kind === "queries" ? scope.country ?? "" : ""])).digest("hex").slice(0, 16);
}

async function callGsc(
  site: { orgId: string; gscProperty: string },
  body: Record<string, unknown>
): Promise<Array<{ keys: string[]; clicks: number; impressions: number; position: number }>> {
  const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site.gscProperty)}/searchAnalytics/query`;
  const { result } = await withGoogleFailover(site.orgId, { gscProperty: site.gscProperty }, async ({ accessToken }) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ searchType: "web", dataState: "final", ...body }),
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json()) as {
      rows?: Array<{ keys: string[]; clicks: number; impressions: number; position: number }>;
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(json.error?.message ?? `Search Console HTTP ${res.status}`);
    return json.rows ?? [];
  });
  return result;
}

async function loadSite(siteId: string) {
  const s = await prisma.site.findUniqueOrThrow({
    where: { id: siteId },
    select: { id: true, gscProperty: true, client: { select: { orgId: true, isDemo: true } } },
  });
  return { siteId: s.id, gscProperty: s.gscProperty, orgId: s.client.orgId, isDemo: s.client.isDemo };
}

const filterFor = (scope: GscScope, expression?: string) =>
  expression
    ? {
        dimensionFilterGroups: [
          {
            groupType: "and",
            filters: [
              { dimension: scope.kind === "pages" ? "page" : "query", operator: "includingRegex", expression },
              ...(scope.kind === "queries" && scope.country ? [{ dimension: "country", operator: "equals", expression: scope.country }] : []),
            ],
          },
        ],
      }
    : {};

/** One row per key, summed over every chunk of the scope. */
async function liveRows(siteId: string, scope: GscScope, dimension: "date" | "query" | "page", start: string, end: string, rowLimit: number): Promise<GscRow[]> {
  const site = await loadSite(siteId);
  if (site.isDemo) throw new Error("Demo workspace has no live Search Console property.");
  const exprs = scopeExpressions(scope);
  if (scope.kind !== "site" && exprs.length === 0) return [];
  const map = new Map<string, GscRow>();
  for (const expression of exprs.length > 0 ? exprs : [undefined]) {
    const rows = await callGsc(site, { startDate: start, endDate: end, dimensions: [dimension], rowLimit, ...filterFor(scope, expression) });
    for (const r of rows) {
      const cur = map.get(r.keys[0]) ?? { key: r.keys[0], clicks: 0, impressions: 0, positionSum: 0 };
      cur.clicks += r.clicks;
      cur.impressions += r.impressions;
      cur.positionSum += r.position * r.impressions;
      map.set(r.keys[0], cur);
    }
  }
  return Array.from(map.values());
}

export function matcherFor(scope: GscScope): (key: string) => boolean {
  if (scope.kind === "site") return () => true;
  const isPages = scope.kind === "pages";
  const set = new Set(scope.items.map((i) => (isPages ? normalizeUrlPath(i) : i.trim().toLowerCase())));
  let re: RegExp | null = null;
  try {
    re = scope.regex ? new RegExp(isPages ? toUrlRegex(scope.regex) : scope.regex, "i") : null;
  } catch {
    re = null;
  }
  return (key) => set.has(isPages ? normalizeUrlPath(key) : key.toLowerCase()) || Boolean(re?.test(key));
}

async function storedHistory(siteId: string, scope: GscScope): Promise<GscHistory> {
  const map = new Map<string, DayPoint>();
  const add = (r: { date: string; clicks: number; impressions: number; positionSum: number }) => {
    const c = map.get(r.date) ?? { date: r.date, clicks: 0, impressions: 0, positionSum: 0 };
    c.clicks += r.clicks;
    c.impressions += r.impressions;
    c.positionSum += r.positionSum;
    map.set(r.date, c);
  };
  let bounds: { start: string | null; end: string | null };
  if (scope.kind === "site") {
    const rows = await prisma.gscDailyTotal.findMany({ where: { siteId, searchType: "WEB", isProvisional: false }, orderBy: { date: "asc" } });
    rows.forEach(add);
    bounds = { start: rows[0]?.date ?? null, end: rows[rows.length - 1]?.date ?? null };
  } else {
    const match = matcherFor(scope);
    const where = { siteId, isProvisional: false };
    const select = { date: true, clicks: true, impressions: true, positionSum: true };
    const rows =
      scope.kind === "pages"
        ? (await prisma.gscPageFact.findMany({ where, select: { ...select, pageUrl: true } })).map((r) => ({ ...r, key: r.pageUrl }))
        : (await prisma.gscQueryFact.findMany({ where, select: { ...select, query: true } })).map((r) => ({ ...r, key: r.query }));
    let start: string | null = null;
    let end: string | null = null;
    for (const r of rows) {
      if (!start || r.date < start) start = r.date;
      if (!end || r.date > end) end = r.date;
      if (match(r.key)) add(r);
    }
    bounds = { start, end };
  }
  const today = getLatestFinalGscDate().date;
  return {
    points: Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date)),
    source: "stored",
    coverageStart: bounds.start ?? today,
    coverageEnd: bounds.end ?? today,
  };
}

/** Every day inside the coverage gets a row, so a missing day can only mean "outside coverage". */
export function fillDays(points: DayPoint[], start: string, end: string): DayPoint[] {
  const map = new Map(points.map((p) => [p.date, p]));
  const out: DayPoint[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(map.get(d) ?? { date: d, clicks: 0, impressions: 0, positionSum: 0 });
  return out;
}

export async function getGscHistory(siteId: string, scope: GscScope): Promise<GscHistory> {
  return liveOrStored(
    siteId,
    `gsc-history:${siteId}:${scopeKey(scope)}`,
    async () => {
      const end = getLatestFinalGscDate().date;
      const start = addDays(end, -(HISTORY_DAYS - 1));
      const rows = await liveRows(siteId, scope, "date", start, end, 1000);
      const points = rows
        .map((r) => ({ date: r.key, clicks: r.clicks, impressions: r.impressions, positionSum: r.positionSum }))
        .sort((a, b) => a.date.localeCompare(b.date));
      if (scope.kind === "site") {
        if (points.length === 0) throw new Error("No Search Console rows");
        const first = points[0].date;
        const last = points[points.length - 1].date;
        return { points: fillDays(points, first, last), source: "live" as const, coverageStart: first, coverageEnd: last };
      }
      // A page can have no rows for months; the site's own coverage says which days are real zeros.
      const site = await getGscHistory(siteId, { kind: "site" });
      if (site.source !== "live") throw new Error("Site coverage unavailable");
      return {
        points: fillDays(points, site.coverageStart, site.coverageEnd),
        source: "live" as const,
        coverageStart: site.coverageStart,
        coverageEnd: site.coverageEnd,
      };
    },
    async () => {
      const h = await storedHistory(siteId, scope);
      return h.points.length > 0 ? { ...h, points: fillDays(h.points, h.coverageStart, h.coverageEnd) } : h;
    }
  );
}

export async function getGscRows(siteId: string, scope: GscScope, dimension: "query" | "page", start: string, end: string): Promise<GscRow[]> {
  return liveOrStored(
    siteId,
    `gsc-rows:${siteId}:${scopeKey(scope)}:${dimension}:${start}:${end}`,
    () => liveRows(siteId, scope, dimension, start, end, 5000),
    async () => {
      // Stored rows have no query-to-page link, so a page scope can't be broken down by query.
      if (scope.kind !== "site" && (scope.kind === "pages") !== (dimension === "page")) return [];
      const where = { siteId, date: { gte: start, lte: end } };
      const match = matcherFor(scope);
      const rows =
        dimension === "page"
          ? (await prisma.gscPageFact.findMany({ where })).map((r) => ({ ...r, key: r.pageUrl }))
          : (await prisma.gscQueryFact.findMany({ where })).map((r) => ({ ...r, key: r.query }));
      const map = new Map<string, GscRow>();
      for (const r of rows) {
        if (!match(r.key)) continue;
        const c = map.get(r.key) ?? { key: r.key, clicks: 0, impressions: 0, positionSum: 0 };
        c.clicks += r.clicks;
        c.impressions += r.impressions;
        c.positionSum += r.positionSum;
        map.set(r.key, c);
      }
      return Array.from(map.values());
    }
  );
}
