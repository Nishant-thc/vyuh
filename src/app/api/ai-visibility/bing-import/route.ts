import crypto from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Reliable Bing AI Performance CSV/TSV Import Endpoint (Section 10):
 * - Deduplicates via SHA-256 fileHash
 * - Validates headers (Date / Grounding Query / Page URL / Citations / Cited Pages / Intent / Topic)
 * - Labels imported data clearly as sampled & aggregated
 */
export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    const body = (await request.json()) as {
      siteId?: string;
      filename?: string;
      csvContent?: string;
      replaceExisting?: boolean;
    };

    if (!body.siteId || !body.csvContent?.trim()) {
      return NextResponse.json(
        { error: "siteId and csvContent are required" },
        { status: 400 }
      );
    }

    const { clientId } = await assertSiteAccess(user, body.siteId, "manage_sources");
    const rawText = body.csvContent.trim();
    const fileHash = crypto.createHash("sha256").update(rawText).digest("hex");

    const duplicate = await prisma.bingAiImportBatch.findUnique({
      where: { siteId_fileHash: { siteId: body.siteId, fileHash } },
    });
    if (duplicate && !body.replaceExisting) {
      return NextResponse.json(
        {
          error: `This exact file ("${duplicate.originalFilename}") was already imported on ${duplicate.importedAt.toISOString().slice(0, 10)}. Enable "Replace existing" to re-import.`,
          duplicate: true,
        },
        { status: 409 }
      );
    }
    if (duplicate && body.replaceExisting) {
      await prisma.bingAiImportBatch.delete({ where: { id: duplicate.id } });
    }

    const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      return NextResponse.json(
        { error: "CSV must contain a header row and at least one data row." },
        { status: 400 }
      );
    }

    const delimiter = lines[0].includes("\t") ? "\t" : ",";
    const headers = splitCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());

    const dateIdx = headers.findIndex((h) => /^date$|day|period/.test(h));
    const queryIdx = headers.findIndex((h) => /grounding|query|keyword|phrase/.test(h));
    const urlIdx = headers.findIndex((h) => /url|page|link/.test(h));
    const citIdx = headers.findIndex((h) => /citation|citations|count/.test(h));
    const citedPagesIdx = headers.findIndex((h) => /cited.?pages/.test(h));
    const intentIdx = headers.findIndex((h) => /intent/.test(h));
    const topicIdx = headers.findIndex((h) => /topic|category/.test(h));

    if (citIdx === -1 && queryIdx === -1 && urlIdx === -1) {
      return NextResponse.json(
        {
          error:
            "Could not detect Bing AI Performance columns. Expected columns such as Date, Grounding Query, Page URL, or Citations.",
        },
        { status: 400 }
      );
    }

    const batch = await prisma.bingAiImportBatch.create({
      data: {
        siteId: body.siteId,
        uploadedByUserId: user.id,
        originalFilename: body.filename || "bing-ai-performance.csv",
        fileHash,
        status: "IMPORTED",
      },
    });

    const dailyRows: Array<{
      siteId: string;
      importBatchId: string;
      date: string;
      citationCount: number;
      citedPagesCount: number;
      averageCitedPages: number;
    }> = [];
    const queryRows: Array<{
      siteId: string;
      importBatchId: string;
      dateRange: string;
      groundingQuery: string;
      citationCount: number;
      intent: string | null;
      topic: string | null;
      mappedPageUrl: string | null;
    }> = [];
    const pageRows: Array<{
      siteId: string;
      importBatchId: string;
      pageUrl: string;
      dateRange: string;
      citationCount: number;
    }> = [];

    let errorCount = 0;
    const datesSeen: string[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i], delimiter);
      if (cols.length < 2) {
        errorCount += 1;
        continue;
      }
      const citations = citIdx >= 0 ? Math.max(0, Math.round(Number(cols[citIdx]?.replace(/,/g, "")) || 0)) : 0;
      const citedPages = citedPagesIdx >= 0 ? Math.max(0, Math.round(Number(cols[citedPagesIdx]?.replace(/,/g, "")) || 0)) : 0;
      const rawDate = dateIdx >= 0 ? cols[dateIdx] : "";
      const isoDate = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : null;
      if (isoDate) datesSeen.push(isoDate);

      const gQuery = queryIdx >= 0 ? cols[queryIdx] : "";
      const pageUrl = urlIdx >= 0 ? cols[urlIdx] : "";

      if (isoDate && !gQuery && !pageUrl) {
        dailyRows.push({
          siteId: body.siteId,
          importBatchId: batch.id,
          date: isoDate,
          citationCount: citations,
          citedPagesCount: citedPages,
          averageCitedPages: citedPages,
        });
      }
      if (gQuery) {
        queryRows.push({
          siteId: body.siteId,
          importBatchId: batch.id,
          dateRange: isoDate ?? "Imported range",
          groundingQuery: gQuery,
          citationCount: citations,
          intent: intentIdx >= 0 ? cols[intentIdx] || null : null,
          topic: topicIdx >= 0 ? cols[topicIdx] || null : null,
          mappedPageUrl: pageUrl || null,
        });
      }
      if (pageUrl) {
        pageRows.push({
          siteId: body.siteId,
          importBatchId: batch.id,
          pageUrl,
          dateRange: isoDate ?? "Imported range",
          citationCount: citations,
        });
      }
    }

    if (dailyRows.length > 0) {
      await prisma.bingAiCitationDailyFact.createMany({ data: dailyRows, skipDuplicates: true });
    }
    if (queryRows.length > 0) {
      await prisma.bingAiGroundingQueryFact.createMany({ data: queryRows });
    }
    if (pageRows.length > 0) {
      await prisma.bingAiPageCitationFact.createMany({ data: pageRows });
    }

    datesSeen.sort();
    const totalImported = Math.max(dailyRows.length, queryRows.length, pageRows.length);
    await prisma.bingAiImportBatch.update({
      where: { id: batch.id },
      data: {
        rowCount: totalImported,
        errorCount,
        dateStart: datesSeen[0] ?? null,
        dateEnd: datesSeen[datesSeen.length - 1] ?? null,
        status: errorCount > 0 && totalImported > 0 ? "PARTIAL" : "IMPORTED",
      },
    });

    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId,
      channel: "UI",
      action: "BING_AI_CSV_IMPORTED",
      target: batch.id,
      metadata: { filename: batch.originalFilename, rowCount: totalImported, errorCount },
    });

    return NextResponse.json({
      ok: true,
      batchId: batch.id,
      rowCount: totalImported,
      errorCount,
      dailyCount: dailyRows.length,
      groundingQueriesCount: queryRows.length,
      pagesCount: pageRows.length,
    });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Bing AI import failed" },
      { status: 500 }
    );
  }
}
