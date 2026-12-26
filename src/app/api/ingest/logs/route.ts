import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { assertPermission, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import {
  ingestMultiDomainServerLogs,
  ingestParsedCrawlerLogs,
  type LogServerFormat,
} from "@/lib/connectors/log-parser";

/**
 * Multi-Server Crawler Log Ingestion Endpoint (POST /api/ingest/logs)
 *
 * Supports BOTH:
 * 1. Single-site mode:   ?siteId=<siteId>&format=CLOUDFLARE|NGINX_APACHE|CLOUDFRONT_VERCEL
 * 2. Multi-domain mode:  ?siteId=auto&format=CLOUDFLARE|NGINX_APACHE|CLOUDFRONT_VERCEL
 *    (Routes hits across ALL sites in the organisation by hostname — 1 server -> many domains!)
 */
export async function POST(request: Request) {
  const { searchParams } = new URL(request.url);
  const siteId = searchParams.get("siteId") ?? "";
  const rawFormat = (searchParams.get("format") ?? "CLOUDFLARE").toUpperCase();
  const format: LogServerFormat =
    rawFormat === "NGINX_APACHE" || rawFormat === "CLOUDFRONT_VERCEL"
      ? rawFormat
      : "CLOUDFLARE";

  if (!siteId) {
    return NextResponse.json(
      { error: "siteId query parameter is required (or use siteId=auto for multi-domain routing)" },
      { status: 400 }
    );
  }

  const rawPayload = await request.text();
  if (!rawPayload.trim()) {
    return NextResponse.json({ error: "Empty log payload" }, { status: 400 });
  }
  if (rawPayload.length > 10 * 1024 * 1024) {
    return NextResponse.json(
      { error: "Log payload exceeds 10 MB limit. Split into smaller batches." },
      { status: 413 }
    );
  }

  // Multi-domain org-level routing (`siteId=auto`)
  if (siteId === "auto") {
    const orgKey = request.headers.get("x-oplus-org-ingest-key")?.trim();
    let orgId = "";
    let actorUserId: string | null = null;

    if (orgKey) {
      const conn = await prisma.sourceConnection.findFirst({
        where: {
          provider: "SERVER_LOGS",
          tokenEncryptedRef: sha256Hex(orgKey),
          status: "CONNECTED",
        },
      });
      if (!conn) {
        return NextResponse.json({ error: "Invalid X-OPlus-Org-Ingest-Key." }, { status: 401 });
      }
      orgId = conn.orgId;
    } else {
      try {
        const user = await getCurrentUser();
        assertPermission(user, "manage_sources");
        orgId = user.orgId;
        actorUserId = user.id;
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "Unauthorized" },
          { status: 401 }
        );
      }
    }

    const summary = await ingestMultiDomainServerLogs({
      orgId,
      format,
      rawPayload,
    });

    await recordAuditEvent({
      orgId,
      userId: actorUserId,
      channel: "SYNC",
      action: `MULTI_DOMAIN_LOGS_INGESTED_${format}`,
      target: "auto",
      metadata: summary,
    });

    return NextResponse.json({ ok: true, mode: "multi-domain", format, ...summary });
  }

  // Single-site ingestion mode
  const ingestKey = request.headers.get("x-oplus-ingest-key")?.trim();
  let orgId = "";
  let clientId = "";
  let actorUserId: string | null = null;

  if (ingestKey) {
    const site = await prisma.site.findUnique({
      where: { id: siteId },
      include: { client: true },
    });
    if (!site || !site.logIngestTokenHash || site.logIngestTokenHash !== sha256Hex(ingestKey)) {
      return NextResponse.json(
        { error: "Invalid X-OPlus-Ingest-Key for this site." },
        { status: 401 }
      );
    }
    orgId = site.client.orgId;
    clientId = site.clientId;
  } else {
    try {
      const user = await getCurrentUser();
      const access = await assertSiteAccess(user, siteId, "manage_sources");
      orgId = user.orgId;
      clientId = access.clientId;
      actorUserId = user.id;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unauthorized";
      return NextResponse.json({ error: msg }, { status: 401 });
    }
  }

  try {
    const summary = await ingestParsedCrawlerLogs({
      siteId,
      format,
      rawPayload,
    });

    await prisma.site.update({
      where: { id: siteId },
      data: { logServerType: format },
    });

    await recordAuditEvent({
      orgId,
      userId: actorUserId,
      clientId,
      channel: "SYNC",
      action: `CRAWLER_LOGS_INGESTED_${format}`,
      target: siteId,
      metadata: summary,
    });

    return NextResponse.json({ ok: true, mode: "single-site", format, ...summary });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to parse crawler logs";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
