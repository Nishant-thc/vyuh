import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    const { searchParams } = new URL(request.url);
    const siteId = searchParams.get("siteId");
    const start = searchParams.get("start");
    const end = searchParams.get("end");

    if (!siteId || !start || !end) {
      return NextResponse.json(
        { error: "siteId, start, and end are required" },
        { status: 400 }
      );
    }

    await assertSiteAccess(user, siteId, "view_analytics");

    const [
      gscTotals,
      gscBranded,
      ga4Daily,
      ga4Channels,
      bingDaily,
      cfDaily,
      crawlerLogs,
      openAlerts,
      oppsCount,
    ] = await Promise.all([
      prisma.gscDailyTotal.findMany({
        where: { siteId, date: { gte: start, lte: end } },
      }),
      prisma.gscQueryFact.findMany({
        where: { siteId, date: { gte: start, lte: end } },
        select: { clicks: true, isBranded: true },
      }),
      prisma.ga4DailyFact.findMany({
        where: { siteId, date: { gte: start, lte: end } },
      }),
      prisma.ga4ChannelFact.findMany({
        where: { siteId, date: { gte: start, lte: end } },
      }),
      prisma.bingDailyFact.findMany({
        where: { siteId, date: { gte: start, lte: end } },
      }),
      prisma.cloudflareEdgeDailyFact.findMany({
        where: { siteId, date: { gte: start, lte: end } },
      }),
      prisma.crawlerLogSummary.findMany({
        where: { siteId, date: { gte: start, lte: end } },
      }),
      prisma.alert.count({ where: { siteId, status: "OPEN" } }),
      prisma.opportunity.count({ where: { siteId, status: "OPEN" } }),
    ]);

    const gscClicks = gscTotals.reduce((s, r) => s + r.clicks, 0);
    const gscImpressions = gscTotals.reduce((s, r) => s + r.impressions, 0);
    const gscPosSum = gscTotals.reduce((s, r) => s + r.positionSum, 0);
    const gscCtr = gscImpressions > 0 ? (gscClicks / gscImpressions) * 100 : 0;
    const gscAvgPos = gscImpressions > 0 ? gscPosSum / gscImpressions : 0;

    let brandClicks = 0;
    let nonBrandClicks = 0;
    for (const q of gscBranded) {
      if (q.isBranded) brandClicks += q.clicks;
      else nonBrandClicks += q.clicks;
    }

    const ga4TotalSessions = ga4Daily.reduce((s, r) => s + r.sessions, 0);
    const ga4EngagedSessions = ga4Daily.reduce(
      (s, r) => s + r.sessions * r.engagementRate,
      0
    );
    const ga4KeyEvents = ga4Daily.reduce((s, r) => s + r.keyEvents, 0);
    const ga4EngagedRate =
      ga4TotalSessions > 0 ? (ga4EngagedSessions / ga4TotalSessions) * 100 : 0;

    const ga4OrganicSessions = ga4Channels
      .filter((c) => /organic search/i.test(c.channel))
      .reduce((s, r) => s + r.sessions, 0);
    const ga4AiSessions = ga4Channels
      .filter((c) => c.isAiReferral)
      .reduce((s, r) => s + r.sessions, 0);

    const bingClicks = bingDaily.reduce((s, r) => s + r.clicks, 0);
    const bingImpressions = bingDaily.reduce((s, r) => s + r.impressions, 0);
    const bingIndexed =
      bingDaily.length > 0 ? bingDaily[bingDaily.length - 1].inIndex : 0;

    const cfRequests = cfDaily.reduce((s, r) => s + r.totalRequests, 0);
    const cfBotRequests = crawlerLogs.reduce((s, r) => s + r.requests, 0);
    const cfAiBotReads = crawlerLogs
      .filter((r) => /ai/i.test(r.botCategory))
      .reduce((s, r) => s + r.requests, 0);

    return NextResponse.json({
      metrics: {
        gsc_clicks: gscClicks,
        gsc_impressions: gscImpressions,
        gsc_ctr: Number(gscCtr.toFixed(2)),
        gsc_position: Number(gscAvgPos.toFixed(1)),
        gsc_brand_clicks: brandClicks,
        gsc_nonbrand_clicks: nonBrandClicks,
        ga4_visitors: ga4TotalSessions,
        ga4_organic_visitors: ga4OrganicSessions,
        ga4_engaged_rate: Number(ga4EngagedRate.toFixed(1)),
        ga4_signups: ga4KeyEvents,
        ga4_ai_visitors: ga4AiSessions,
        bing_clicks: bingClicks,
        bing_impressions: bingImpressions,
        bing_indexed: bingIndexed,
        cf_requests: cfRequests,
        cf_bot_requests: cfBotRequests,
        cf_ai_reads: cfAiBotReads,
        vyuh_open_alerts: openAlerts,
        vyuh_opportunities: oppsCount,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to compute report metrics" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    const body = (await request.json()) as {
      siteId: string;
      title: string;
      cadence: "Weekly" | "Monthly";
      columns: Array<{ id: string; label: string; start: string; end: string }>;
      metricKeys: string[];
      quickWinsSummary?: string;
    };

    const { clientId } = await assertSiteAccess(user, body.siteId, "share_export");

    const created = await prisma.clientReport.create({
      data: {
        clientId,
        siteId: body.siteId,
        title: body.title.trim() || "Custom Performance Report",
        dateRangeDays: body.cadence === "Weekly" ? 7 : 28,
        modulesJson: JSON.stringify({
          type: "CUSTOM_SHEET",
          cadence: body.cadence,
          columns: body.columns,
          metricKeys: body.metricKeys,
        }),
        narrative: body.quickWinsSummary ?? "",
        createdByUserId: user.id,
      },
    });

    return NextResponse.json({ id: created.id, ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save custom report" },
      { status: 400 }
    );
  }
}
