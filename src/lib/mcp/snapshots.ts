import crypto from "crypto";
import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { resolveAuthorizedSite } from "@/lib/mcp/client-rules";
import { createUndoToken, mcpStructuredError } from "@/lib/mcp/undo";
import { normalizeHostname } from "@/lib/connectors/property-matcher";

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(html: string, regex: RegExp): string | null {
  const m = html.match(regex);
  return m?.[1] ? stripHtml(m[1]) : null;
}

function parseHtmlSnapshot(html: string, pageUrl: string) {
  const title = extractTag(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const metaDescMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ??
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const metaRobotsMatch =
    html.match(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']*)["']/i) ??
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']robots["']/i);
  const canonicalMatch =
    html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i) ??
    html.match(/<link[^>]+href=["']([^"']*)["'][^>]+rel=["']canonical["']/i);

  const headings: Array<{ level: string; text: string }> = [];
  const headingRe = /<(h[1-6])[^>]*>([\s\S]*?)<\/\1>/gi;
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(html)) !== null && headings.length < 100) {
    const text = stripHtml(hm[2]);
    if (text) headings.push({ level: hm[1].toUpperCase(), text });
  }

  const hreflang: Array<{ lang: string; href: string }> = [];
  const hrefRe = /<link[^>]+rel=["']alternate["'][^>]*hreflang=["']([^"']+)["'][^>]*href=["']([^"']+)["']/gi;
  let hl: RegExpExecArray | null;
  while ((hl = hrefRe.exec(html)) !== null && hreflang.length < 50) {
    hreflang.push({ lang: hl[1], href: hl[2] });
  }

  const pageHost = normalizeHostname(new URL(pageUrl).hostname);
  const internalLinks: Array<{ href: string; anchor: string }> = [];
  const externalLinks: Array<{ href: string; anchor: string; rel?: string }> = [];
  const linkRe = /<a\s+([^>]*?)href=["']([^"']+)["']([^>]*)>([\s\S]*?)<\/a>/gi;
  let lm: RegExpExecArray | null;
  while ((lm = linkRe.exec(html)) !== null && internalLinks.length + externalLinks.length < 300) {
    const attrs = `${lm[1]} ${lm[3]}`;
    const href = lm[2].trim();
    const anchor = stripHtml(lm[4]).slice(0, 120);
    if (!href || href.startsWith("#") || href.startsWith("javascript:") || href.startsWith("mailto:")) continue;
    try {
      const resolved = new URL(href, pageUrl);
      const h = normalizeHostname(resolved.hostname);
      if (h === pageHost || h.endsWith(`.${pageHost}`)) {
        internalLinks.push({ href: resolved.toString(), anchor });
      } else {
        const relMatch = attrs.match(/rel=["']([^"']+)["']/i);
        externalLinks.push({ href: resolved.toString(), anchor, ...(relMatch ? { rel: relMatch[1] } : {}) });
      }
    } catch {
      // ignore invalid URL
    }
  }

  const images: Array<{ src: string; alt: string }> = [];
  const imgRe = /<img\s+([^>]*?)src=["']([^"']+)["']([^>]*)>/gi;
  let im: RegExpExecArray | null;
  while ((im = imgRe.exec(html)) !== null && images.length < 100) {
    const attrs = `${im[1]} ${im[3]}`;
    const altM = attrs.match(/alt=["']([^"']*)["']/i);
    images.push({ src: im[2], alt: altM?.[1] ?? "" });
  }

  const schemas: unknown[] = [];
  const schemaRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = schemaRe.exec(html)) !== null && schemas.length < 20) {
    try {
      schemas.push(JSON.parse(sm[1].trim()));
    } catch {
      // ignore invalid json-ld
    }
  }

  const mainBodyText = stripHtml(html).slice(0, 12000);
  const wordCount = mainBodyText ? mainBodyText.split(/\s+/).length : 0;
  const contentHash = crypto
    .createHash("sha256")
    .update(JSON.stringify({ title, metaDesc: metaDescMatch?.[1], canonical: canonicalMatch?.[1], headings, mainBodyText }))
    .digest("hex");

  return {
    canonical: canonicalMatch?.[1] ?? null,
    metaRobots: metaRobotsMatch?.[1] ?? null,
    hreflang,
    title,
    metaDescription: metaDescMatch?.[1] ?? null,
    headings,
    wordCount,
    mainBodyText,
    internalLinks,
    externalLinks,
    images,
    schemas,
    contentHash,
  };
}

export async function takeSnapshots(
  user: AuthContext,
  args: { siteId: string; urls: string[]; dryRun?: boolean }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  await assertSiteAccess(user, site.id, "edit_rules");
  const urls = args.urls.slice(0, 100);
  const siteHost = normalizeHostname(site.hostname);

  if (args.dryRun) {
    return { ok: true, dryRun: true, wouldCaptureCount: urls.length, urls };
  }

  const results: Array<{ url: string; status: string; snapshotId?: string; unchanged?: boolean; error?: string }> = [];

  for (const rawUrl of urls) {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
      const h = normalizeHostname(parsed.hostname);
      if (h !== siteHost && !h.endsWith(`.${siteHost}`)) {
        results.push({ url: rawUrl, status: "REJECTED", error: `Host ${h} != ${siteHost}` });
        continue;
      }
    } catch {
      results.push({ url: rawUrl, status: "REJECTED", error: "Invalid URL" });
      continue;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(parsed.toString(), {
        signal: controller.signal,
        redirect: "follow",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
        },
      });
      clearTimeout(timer);
      const html = await res.text();
      const parsedSnap = parseHtmlSnapshot(html, res.url || parsed.toString());

      const latest = await prisma.pageSnapshot.findFirst({
        where: { siteId: site.id, url: parsed.toString() },
        orderBy: { capturedAt: "desc" },
        select: { id: true, contentHash: true },
      });

      if (latest && latest.contentHash === parsedSnap.contentHash) {
        results.push({ url: parsed.toString(), status: `HTTP_${res.status}`, snapshotId: latest.id, unchanged: true });
        continue;
      }

      const created = await prisma.pageSnapshot.create({
        data: {
          siteId: site.id,
          url: parsed.toString(),
          statusCode: res.status,
          finalUrl: res.url || parsed.toString(),
          canonical: parsedSnap.canonical,
          metaRobots: parsedSnap.metaRobots,
          hreflangJson: JSON.stringify(parsedSnap.hreflang),
          title: parsedSnap.title,
          metaDescription: parsedSnap.metaDescription,
          headingsJson: JSON.stringify(parsedSnap.headings),
          wordCount: parsedSnap.wordCount,
          mainBodyText: parsedSnap.mainBodyText,
          internalLinksJson: JSON.stringify(parsedSnap.internalLinks),
          externalLinksJson: JSON.stringify(parsedSnap.externalLinks),
          imagesJson: JSON.stringify(parsedSnap.images),
          faqBlocksJson: "[]",
          schemaJson: JSON.stringify(parsedSnap.schemas),
          contentHash: parsedSnap.contentHash,
        },
      });
      results.push({ url: parsed.toString(), status: `HTTP_${res.status}`, snapshotId: created.id, unchanged: false });
    } catch (e) {
      results.push({
        url: rawUrl,
        status: "FETCH_ERROR",
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return { ok: true, siteId: site.id, capturedCount: results.length, results };
}

export async function listSnapshots(user: AuthContext, args: { siteId: string; url: string }) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const snaps = await prisma.pageSnapshot.findMany({
    where: { siteId: site.id, url: args.url },
    orderBy: { capturedAt: "desc" },
    select: {
      id: true,
      url: true,
      capturedAt: true,
      statusCode: true,
      title: true,
      wordCount: true,
      contentHash: true,
    },
    take: 50,
  });
  return { siteId: site.id, url: args.url, count: snaps.length, snapshots: snaps };
}

export async function diffSnapshots(
  user: AuthContext,
  args: { siteId: string; url: string; fromDate?: string; toDate?: string }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const snaps = await prisma.pageSnapshot.findMany({
    where: { siteId: site.id, url: args.url },
    orderBy: { capturedAt: "asc" },
  });
  if (snaps.length < 2) {
    return mcpStructuredError(
      "INSUFFICIENT_SNAPSHOTS",
      `Need at least 2 snapshots for "${args.url}" to diff (currently ${snaps.length}).`,
      "Call take_snapshot after page changes to record a new version."
    );
  }

  const fromSnap = args.fromDate
    ? snaps.find((s) => s.capturedAt.toISOString().slice(0, 10) >= args.fromDate!) ?? snaps[0]
    : snaps[snaps.length - 2];
  const toSnap = args.toDate
    ? [...snaps].reverse().find((s) => s.capturedAt.toISOString().slice(0, 10) <= args.toDate!) ?? snaps[snaps.length - 1]
    : snaps[snaps.length - 1];

  const fromHeadings = (JSON.parse(fromSnap.headingsJson) as Array<{ level: string; text: string }>).map(
    (h) => `${h.level}: ${h.text}`
  );
  const toHeadings = (JSON.parse(toSnap.headingsJson) as Array<{ level: string; text: string }>).map(
    (h) => `${h.level}: ${h.text}`
  );

  return {
    url: args.url,
    from: { id: fromSnap.id, capturedAt: fromSnap.capturedAt.toISOString() },
    to: { id: toSnap.id, capturedAt: toSnap.capturedAt.toISOString() },
    changes: {
      titleChanged: fromSnap.title !== toSnap.title,
      title: { before: fromSnap.title, after: toSnap.title },
      metaDescriptionChanged: fromSnap.metaDescription !== toSnap.metaDescription,
      metaDescription: { before: fromSnap.metaDescription, after: toSnap.metaDescription },
      canonicalChanged: fromSnap.canonical !== toSnap.canonical,
      canonical: { before: fromSnap.canonical, after: toSnap.canonical },
      wordCountDelta: toSnap.wordCount - fromSnap.wordCount,
      headingsAdded: toHeadings.filter((h) => !fromHeadings.includes(h)),
      headingsRemoved: fromHeadings.filter((h) => !toHeadings.includes(h)),
    },
  };
}

export async function detectChanges(
  user: AuthContext,
  args: { siteId: string; siloId?: string; since: string }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  let filterUrls: string[] | undefined;
  if (args.siloId) {
    const silo = await prisma.trackedGroup.findFirst({
      where: { id: args.siloId, siteId: site.id, deletedAt: null },
    });
    if (silo) filterUrls = JSON.parse(silo.itemsJson) as string[];
  }

  const sinceDt = new Date(`${args.since}T00:00:00Z`);
  const snaps = await prisma.pageSnapshot.findMany({
    where: {
      siteId: site.id,
      capturedAt: { gte: sinceDt },
      ...(filterUrls ? { url: { in: filterUrls } } : {}),
    },
    orderBy: { capturedAt: "asc" },
    select: { id: true, url: true, capturedAt: true, title: true, wordCount: true, contentHash: true },
  });

  const byUrl = new Map<string, typeof snaps>();
  for (const s of snaps) {
    const arr = byUrl.get(s.url) ?? [];
    arr.push(s);
    byUrl.set(s.url, arr);
  }

  const changed: Array<{ url: string; snapshotsInWindow: number; summary: string }> = [];
  for (const [url, list] of byUrl.entries()) {
    const hashes = new Set(list.map((x) => x.contentHash));
    if (hashes.size > 1) {
      const first = list[0];
      const last = list[list.length - 1];
      const parts: string[] = [];
      if (first.title !== last.title) parts.push("title updated");
      if (first.wordCount !== last.wordCount) parts.push(`words ${last.wordCount - first.wordCount >= 0 ? "+" : ""}${last.wordCount - first.wordCount}`);
      changed.push({
        url,
        snapshotsInWindow: list.length,
        summary: parts.length > 0 ? parts.join(", ") : "content hash changed",
      });
    }
  }

  return { siteId: site.id, since: args.since, changedCount: changed.length, changed };
}

export async function addChangeLog(
  user: AuthContext,
  args: {
    siteId: string;
    urls?: string[];
    siloId?: string;
    date: string;
    category: string;
    note: string;
    docLink?: string;
    dryRun?: boolean;
  }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  await assertSiteAccess(user, site.id, "edit_rules");
  const urls = args.urls ?? [];

  if (args.dryRun) {
    return { ok: true, dryRun: true, wouldLog: { siteId: site.id, urls, siloId: args.siloId, date: args.date, category: args.category, note: args.note } };
  }

  let beforeSnapId: string | null = null;
  if (urls[0]) {
    const prev = await prisma.pageSnapshot.findFirst({
      where: { siteId: site.id, url: urls[0] },
      orderBy: { capturedAt: "desc" },
      select: { id: true },
    });
    beforeSnapId = prev?.id ?? null;
  }

  const created = await prisma.pageChangeLog.create({
    data: {
      siteId: site.id,
      siloId: args.siloId ?? null,
      urlsJson: JSON.stringify(urls),
      date: args.date,
      category: args.category,
      note: args.note,
      docLink: args.docLink ?? null,
      beforeSnapshotId: beforeSnapId,
      createdByUserId: user.id,
    },
  });

  const undoToken = await createUndoToken({
    orgId: user.orgId,
    userId: user.id,
    toolName: "add_change_log",
    entityType: "PageChangeLog",
    entityId: created.id,
    before: null,
    after: created,
  });

  return { ok: true, undoToken, changeLog: created };
}

export async function listChangeLog(
  user: AuthContext,
  args: { siteId: string; siloId?: string; url?: string; since?: string }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const rows = await prisma.pageChangeLog.findMany({
    where: {
      siteId: site.id,
      ...(args.siloId ? { siloId: args.siloId } : {}),
      ...(args.since ? { date: { gte: args.since } } : {}),
    },
    orderBy: { date: "desc" },
    take: 100,
  });
  const filtered = args.url
    ? rows.filter((r) => (JSON.parse(r.urlsJson) as string[]).includes(args.url!))
    : rows;
  return { siteId: site.id, count: filtered.length, entries: filtered };
}
