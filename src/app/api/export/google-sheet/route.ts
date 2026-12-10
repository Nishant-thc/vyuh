import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import { getFreshGoogleAccessToken } from "@/lib/connectors/google";
import { GET as exportGet } from "../route";

/**
 * Creates a brand-new Google Sheet pre-populated with the exact card data
 * using the agency's connected Google OAuth token (drive.file scope).
 * Falls back cleanly to TSV copy + sheets.new if Google Sheets API or scope
 * hasn't been authorized yet.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      siteId?: string;
      type?: string;
      days?: number;
      extraQuery?: string;
      customTitle?: string;
      customRows?: string[][];
      limit?: number | "all";
    };

    const siteId = body.siteId ?? "";
    const type = body.type ?? "queries";
    const days = Math.min(480, Math.max(1, Number(body.days ?? 28) || 28));
    const limitParam =
      body.limit === undefined || body.limit === "all"
        ? "all"
        : String(Math.max(1, Math.floor(Number(body.limit) || 1000)));
    const extra = body.extraQuery ? `&${body.extraQuery}` : "";

    if (!siteId) {
      return NextResponse.json({ error: "siteId is required" }, { status: 400 });
    }

    const user = await getCurrentUser();
    const { clientId } = await assertSiteAccess(user, siteId, "share_export");
    const site = await prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      include: { client: { select: { name: true } } },
    });

    let tsv = "";
    let rows: string[][] = [];

    if (Array.isArray(body.customRows) && body.customRows.length > 0) {
      const allCustom = body.customRows.map((r) => r.map((c) => String(c ?? "")));
      if (limitParam === "all") {
        rows = allCustom;
      } else {
        const maxDataRows = Number(limitParam);
        // Preserve header row + requested number of data rows
        rows = [allCustom[0], ...allCustom.slice(1, 1 + maxDataRows)];
      }
      tsv = rows.map((r) => r.join("\t")).join("\n");
    } else {
      // Generate the authoritative TSV using our canonical /api/export handler (uncapped when limit=all)
      const internalUrl = `http://localhost/api/export?siteId=${encodeURIComponent(
        siteId
      )}&type=${encodeURIComponent(type)}&days=${days}&limit=${encodeURIComponent(limitParam)}${extra}&format=tsv`;
      const exportRes = await exportGet(
        new Request(internalUrl, { headers: request.headers })
      );
      if (!exportRes.ok) {
        return NextResponse.json(
          { error: "Failed to build export dataset" },
          { status: exportRes.status }
        );
      }
      tsv = await exportRes.text();
      rows = tsv
        .split("\n")
        .filter((line) => line.trim().length > 0)
        .map((line) => line.split("\t"));
    }

    // Find an active Google connection for this organisation
    const googleConn = await prisma.sourceConnection.findFirst({
      where: { orgId: user.orgId, provider: "GOOGLE", status: "CONNECTED" },
      orderBy: { updatedAt: "desc" },
    });

    if (!googleConn) {
      return NextResponse.json({
        fallback: true,
        reason: "Connect a Google account to auto-create populated Google Sheets.",
        tsv,
      });
    }

    let accessToken: string;
    try {
      accessToken = await getFreshGoogleAccessToken(googleConn.id);
    } catch {
      return NextResponse.json({
        fallback: true,
        reason: "Reconnect Google account to enable 1-click populated Google Sheets.",
        tsv,
      });
    }

    const sheetTitle =
      body.customTitle?.trim() ||
      `O+ SEO Hub — ${site.client.name} — ${type.replace(/_/g, " ")} (${days}d)`;

    // 1. Create the spreadsheet via Google Sheets API v4
    const createRes = await fetch("https://sheets.googleapis.com/v4/spreadsheets", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        properties: { title: sheetTitle },
        sheets: [{ properties: { title: "O+ Data" } }],
      }),
    });

    if (!createRes.ok) {
      const errTxt = await createRes.text();
      return NextResponse.json({
        fallback: true,
        needsReconnect: createRes.status === 401 || createRes.status === 403,
        reason:
          createRes.status === 403
            ? "Reconnect Google once to grant Google Sheets write permission (1-click auto-fill)."
            : `Google Sheets API (${createRes.status}): ${errTxt.slice(0, 140)}`,
        tsv,
      });
    }

    const created = (await createRes.json()) as {
      spreadsheetId?: string;
      spreadsheetUrl?: string;
      sheets?: Array<{ properties?: { sheetId?: number } }>;
    };

    if (!created.spreadsheetId || !created.spreadsheetUrl) {
      return NextResponse.json({ fallback: true, reason: "Unexpected Sheets API response", tsv });
    }

    // 2. Populate ALL rows in safe 5,000-row chunks (no cap!)
    const CHUNK_SIZE = 5000;
    for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
      const chunk = rows.slice(i, i + CHUNK_SIZE);
      if (i === 0) {
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
            created.spreadsheetId
          )}/values/${encodeURIComponent("'O+ Data'!A1")}?valueInputOption=USER_ENTERED`,
          {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ values: chunk }),
          }
        );
      } else {
        await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
            created.spreadsheetId
          )}/values/${encodeURIComponent("'O+ Data'!A1")}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ values: chunk }),
          }
        );
      }
    }

    // 3. Freeze & bold header row for agency-ready presentation
    const sheetId = created.sheets?.[0]?.properties?.sheetId ?? 0;
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        created.spreadsheetId
      )}:batchUpdate`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          requests: [
            {
              updateSheetProperties: {
                properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
                fields: "gridProperties.frozenRowCount",
              },
            },
            {
              repeatCell: {
                range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
                cell: { userEnteredFormat: { textFormat: { bold: true } } },
                fields: "userEnteredFormat.textFormat.bold",
              },
            },
          ],
        }),
      }
    ).catch(() => {});

    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId,
      channel: "UI",
      action: `GOOGLE_SHEET_CREATED_${type.toUpperCase()}`,
      target: created.spreadsheetId,
      metadata: { rowCount: rows.length, siteId },
    });

    return NextResponse.json({
      fallback: false,
      spreadsheetUrl: created.spreadsheetUrl,
      rowCount: rows.length,
    });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Google Sheet export failed" },
      { status: 500 }
    );
  }
}
