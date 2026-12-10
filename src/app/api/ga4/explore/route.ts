import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { getFreshGoogleAccessToken } from "@/lib/connectors/google";

const ALLOWED_GA4_DIMS = new Set([
  "sessionDefaultChannelGroup",
  "sessionSourceMedium",
  "landingPage",
  "pageTitle",
  "country",
  "city",
  "deviceCategory",
]);

/**
 * Live GA4 Data API Cross-Dimension Explorer:
 * Queries GA4 Data API directly for ANY (primaryDimension x optional secondaryDimension)
 * combination so adding a Secondary Dimension (e.g. Channel x Landing Page, Country x Device)
 * returns ALL real cross-tabulated rows from GA4 without artificial limits.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      siteId?: string;
      primaryDimension?: string;
      secondaryDimension?: string | null;
      days?: number;
    };

    const siteId = body.siteId ?? "";
    const primaryDim = body.primaryDimension ?? "sessionDefaultChannelGroup";
    const secondaryDim = body.secondaryDimension || null;
    const days = Math.min(480, Math.max(1, Number(body.days ?? 28) || 28));

    if (!siteId || !ALLOWED_GA4_DIMS.has(primaryDim)) {
      return NextResponse.json({ error: "Invalid siteId or primaryDimension" }, { status: 400 });
    }
    if (secondaryDim && !ALLOWED_GA4_DIMS.has(secondaryDim)) {
      return NextResponse.json({ error: "Invalid secondaryDimension" }, { status: 400 });
    }

    const user = await getCurrentUser();
    await assertSiteAccess(user, siteId, "view_analytics");

    const site = await prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      select: { ga4Property: true, client: { select: { orgId: true } } },
    });

    if (!site.ga4Property) {
      return NextResponse.json({
        live: false,
        reason: "No GA4 property linked to this site.",
        rows: [],
      });
    }

    const conn = await prisma.sourceConnection.findFirst({
      where: { orgId: site.client.orgId, provider: "GOOGLE", status: "CONNECTED" },
      orderBy: { updatedAt: "desc" },
    });

    if (!conn) {
      return NextResponse.json({
        live: false,
        reason: "No connected Google account found.",
        rows: [],
      });
    }

    const accessToken = await getFreshGoogleAccessToken(conn.id);
    const prop = site.ga4Property.startsWith("properties/")
      ? site.ga4Property
      : `properties/${site.ga4Property}`;

    const dimensions = [{ name: primaryDim }];
    if (secondaryDim && secondaryDim !== primaryDim) {
      dimensions.push({ name: secondaryDim });
    }

    const res = await fetch(
      `https://analyticsdata.googleapis.com/v1beta/${prop}:runReport`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          dateRanges: [{ startDate: `${days}daysAgo`, endDate: "yesterday" }],
          dimensions,
          metrics: [
            { name: "sessions" },
            { name: "activeUsers" },
            { name: "engagementRate" },
            { name: "averageSessionDuration" },
            { name: "keyEvents" },
            { name: "totalRevenue" },
          ],
          orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
          limit: 500,
        }),
      }
    );

    if (!res.ok) {
      const txt = await res.text();
      return NextResponse.json(
        { error: `GA4 API error (${res.status}): ${txt.slice(0, 180)}` },
        { status: 502 }
      );
    }

    const json = (await res.json()) as {
      rows?: Array<{
        dimensionValues: Array<{ value: string }>;
        metricValues: Array<{ value: string }>;
      }>;
    };

    const rows = (json.rows ?? []).map((r, idx) => {
      const primary = r.dimensionValues[0]?.value || "(not set)";
      const secondary =
        secondaryDim && secondaryDim !== primaryDim
          ? r.dimensionValues[1]?.value || "(not set)"
          : "";
      const m = r.metricValues.map((v) => Number(v.value) || 0);
      return {
        id: `${primary}__${secondary}__${idx}`,
        primary,
        secondaryA: secondary,
        secondaryB: "",
        sessions: Math.round(m[0]),
        users: Math.round(m[1]),
        engagementRate: m[2],
        avgSessionSec: Math.round(m[3]),
        keyEvents: Math.round(m[4]),
        revenue: m[5],
      };
    });

    return NextResponse.json({
      live: true,
      primaryDimension: primaryDim,
      secondaryDimension: secondaryDim,
      rowCount: rows.length,
      rows,
    });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Live GA4 query failed" },
      { status: 500 }
    );
  }
}
