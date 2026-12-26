import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    const { searchParams } = new URL(request.url);
    const siteId = searchParams.get("siteId");
    const start = searchParams.get("start");
    const end = searchParams.get("end");
    const groupId = searchParams.get("groupId");

    if (!siteId || !start || !end) {
      return NextResponse.json(
        { error: "siteId, start, and end are required" },
        { status: 400 }
      );
    }

    await assertSiteAccess(user, siteId, "view_analytics");

    if (groupId) {
      const group = await prisma.trackedGroup.findFirst({
        where: { id: groupId, siteId },
      });
      if (!group) {
        return NextResponse.json({ error: "Tracked group not found" }, { status: 404 });
      }
      let items: string[] = [];
      try {
        items = (JSON.parse(group.itemsJson) as string[]).map((s) => s.trim().toLowerCase()).filter(Boolean);
      } catch {
        items = [];
      }

      if (group.groupType === "KEYWORD_GROUP") {
        const [gscQueries, bingQueries] = await Promise.all([
          prisma.gscQueryFact.findMany({
            where: { siteId, date: { gte: start, lte: end }, query: { in: items } },
          }),
          prisma.bingQueryFact.findMany({
            where: { siteId, date: { gte: start, lte: end }, query: { in: items } },
          }),
        ]);
        const clicks = gscQueries.reduce((s, r) => s + r.clicks, 0);
        const impressions = gscQueries.reduce((s, r) => s + r.impressions, 0);
        const posSum = gscQueries.reduce((s, r) => s + r.positionSum, 0);
        const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
        const avgPos = impressions > 0 ? posSum / impressions : 0;
        const brandClicks = gscQueries.filter((r) => r.isBranded).reduce((s, r) => s + r.clicks, 0);
        const nonBrandClicks = clicks - brandClicks;
        const qMap = new Map<string, { imp: number; pos: number }>();
        for (const r of gscQueries) {
          const cur = qMap.get(r.query) ?? { imp: 0, pos: 0 };
          cur.imp += r.impressions;
          cur.pos += r.positionSum;
          qMap.set(r.query, cur);
        }
        const top10Count = Array.from(qMap.values()).filter((v) => v.imp > 0 && v.pos / v.imp <= 10).length;
        return NextResponse.json({
          metrics: {
            gsc_clicks: clicks,
            gsc_impressions: impressions,
            gsc_ctr: Number(ctr.toFixed(2)),
            gsc_position: Number(avgPos.toFixed(1)),
            gsc_brand_clicks: brandClicks,
            gsc_nonbrand_clicks: nonBrandClicks,
            bing_clicks: bingQueries.reduce((s, r) => s + r.clicks, 0),
            bing_impressions: bingQueries.reduce((s, r) => s + r.impressions, 0),
            group_top10_queries: top10Count,
            group_member_count: items.length,
          },
        });
      }

      // PAGE_GROUP
      const [gscPages, ga4Pages, bingPages, cfUrls] = await Promise.all([
        prisma.gscPageFact.findMany({ where: { siteId, date: { gte: start, lte: end } } }),
        prisma.ga4LandingPageFact.findMany({ where: { siteId, date: { gte: start, lte: end } } }),
        prisma.bingPageFact.findMany({ where: { siteId, date: { gte: start, lte: end } } }),
        prisma.crawlerUrlStat.findMany({ where: { siteId } }),
      ]);
      const matchesPage = (url: string) => {
        const lower = url.toLowerCase();
        return items.some((pat) => lower.includes(pat));
      };
      const fgsc = gscPages.filter((p) => matchesPage(p.pageUrl));
      const fga4 = ga4Pages.filter((p) => matchesPage(p.pagePath));
      const fbing = bingPages.filter((p) => matchesPage(p.pageUrl));
      const fcf = cfUrls.filter((p) => matchesPage(p.url));

      const clicks = fgsc.reduce((s, r) => s + r.clicks, 0);
      const impressions = fgsc.reduce((s, r) => s + r.impressions, 0);
      const posSum = fgsc.reduce((s, r) => s + r.positionSum, 0);
      return NextResponse.json({
        metrics: {
          gsc_clicks: clicks,
          gsc_impressions: impressions,
          gsc_ctr: Number((impressions > 0 ? (clicks / impressions) * 100 : 0).toFixed(2)),
          gsc_position: Number((impressions > 0 ? posSum / impressions : 0).toFixed(1)),
          ga4_visitors: fga4.reduce((s, r) => s + r.sessions, 0),
          ga4_signups: fga4.reduce((s, r) => s + r.keyEvents, 0),
          bing_clicks: fbing.reduce((s, r) => s + r.clicks, 0),
          bing_impressions: fbing.reduce((s, r) => s + r.impressions, 0),
          cf_ai_reads: fcf.reduce((s, r) => s + r.aiViews, 0),
          group_member_count: items.length,
        },
      });
    }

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
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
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
      groupId?: string | null;
      groupName?: string | null;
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
          groupId: body.groupId ?? null,
          groupName: body.groupName ?? null,
        }),
        narrative: body.quickWinsSummary ?? "",
        createdByUserId: user.id,
      },
    });

    return NextResponse.json({ id: created.id, ok: true });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save custom report" },
      { status: 400 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await getCurrentUser();
    const body = (await request.json()) as {
      id: string;
      siteId: string;
      title: string;
      cadence: "Weekly" | "Monthly";
      columns: Array<{ id: string; label: string; start: string; end: string }>;
      metricKeys: string[];
      groupId?: string | null;
      groupName?: string | null;
      quickWinsSummary?: string;
    };

    if (!body.id || !body.siteId) {
      return NextResponse.json({ error: "id and siteId are required" }, { status: 400 });
    }

    await assertSiteAccess(user, body.siteId, "share_export");

    const updated = await prisma.clientReport.update({
      where: { id: body.id },
      data: {
        title: body.title.trim() || "Custom Performance Report",
        dateRangeDays: body.cadence === "Weekly" ? 7 : 28,
        modulesJson: JSON.stringify({
          type: "CUSTOM_SHEET",
          cadence: body.cadence,
          columns: body.columns,
          metricKeys: body.metricKeys,
          groupId: body.groupId ?? null,
          groupName: body.groupName ?? null,
        }),
        narrative: body.quickWinsSummary ?? "",
      },
    });

    return NextResponse.json({ id: updated.id, ok: true });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update custom report" },
      { status: 400 }
    );
  }
}
