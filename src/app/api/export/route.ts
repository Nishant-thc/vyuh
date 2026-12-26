import { NextResponse } from "next/server";
import { AuthorizationError, assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";
import {
  getAlertsAndChanges,
  getContentDecayReport,
  getKeywordIntelligence,
  getPageIntelligence,
  getSiteOverview,
  getStrikingDistanceReport,
} from "@/lib/semantic/queries";
import { getGa4Analytics } from "@/lib/semantic/analytics";
import {
  getCannibalizationDetail,
  getCoreWebVitalsDetail,
  getFlatTrafficDetail,
  getGoogleUpdatesDetail,
  getHeatmapDetail,
  getLowCtrDetail,
  getNotFoundPagesDetail,
  getPerformanceAuditDetail,
  getSeoTestsDetail,
  getTrendingPagesDetail,
} from "@/lib/semantic/insights-detail";
import { getSeasonalFestiveIntelligence } from "@/lib/semantic/seasonal-festive";
import { getTrackedGroupDetail } from "@/lib/semantic/tracked-groups";

function escapeDelimited(v: unknown, delimiter: string): string {
  let s = String(v ?? "");
  if (delimiter === "\t") {
    return s.replace(/\t/g, " ").replace(/\r?\n/g, " ");
  }
  if (/^[=+@]/.test(s) || /^-[^0-9.]/.test(s)) {
    s = `'${s}`;
  }
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const siteId = searchParams.get("siteId") ?? "";
  const type = searchParams.get("type") ?? "queries";
  const format = searchParams.get("format") === "tsv" ? "tsv" : "csv";
  const days = Math.min(Math.max(Number(searchParams.get("days") ?? "28"), 7), 480);
  const rawLimit = searchParams.get("limit");
  const isUnlimited = !rawLimit || rawLimit.toLowerCase() === "all";
  const rowLimit = isUnlimited
    ? 1_000_000
    : Math.max(1, Math.floor(Number(rawLimit) || 1_000_000));
  const cap = <T,>(arr: T[]): T[] => (isUnlimited ? arr : arr.slice(0, rowLimit));

  if (!siteId) {
    return NextResponse.json({ error: "siteId is required" }, { status: 400 });
  }

  try {
    const user = await getCurrentUser();
    const { clientId } = await assertSiteAccess(user, siteId, "share_export");
    const overview = await getSiteOverview(user, siteId, { days });
    const sep = format === "tsv" ? "\t" : ",";
    const row = (cols: unknown[]) =>
      cols.map((c) => escapeDelimited(c, sep)).join(sep);

    const lines: string[] = [];
    if (format === "csv") {
      lines.push(
        `# O+ SEO Hub Card Export — Provenance Header`,
        `# Client: ${overview.site.clientName} | Property: ${overview.site.gscProperty}`,
        `# Source: ${overview.provenance.source} | Window: ${overview.provenance.dateRange}`,
        `# Note: ${overview.provenance.provisionalDaysExcludedNote}`,
        `# Exported By: ${user.email} | Exported At: ${new Date().toISOString()}`
      );
    }

    if (type === "queries") {
      const kw = await getKeywordIntelligence(user, siteId, { days, limit: rowLimit });
      lines.push(row(["Top queries", "Clicks", "Impressions", "CTR", "Position"]));
      for (const r of cap(kw.rows)) {
        lines.push(
          row([
            r.query,
            r.clicks,
            r.impressions,
            (r.ctr * 100).toFixed(2) + "%",
            r.weightedPosition.toFixed(2),
          ])
        );
      }
    } else if (type === "pages") {
      const pg = await getPageIntelligence(user, siteId, { days, limit: rowLimit });
      lines.push(row(["Top pages", "Clicks", "Impressions", "CTR", "Position"]));
      for (const p of cap(pg.topPages)) {
        lines.push(
          row([
            p.pageUrl,
            p.clicks,
            p.impressions,
            (p.ctr * 100).toFixed(2) + "%",
            p.weightedPosition.toFixed(2),
          ])
        );
      }
    } else if (type === "buckets") {
      lines.push(
        row(["Keyword Group", "Queries", "Clicks", "Impressions", "CTR", "Average Position"])
      );
      for (const b of cap(overview.buckets)) {
        lines.push(
          row([
            b.name,
            b.queryCount,
            b.clicks,
            b.impressions,
            (b.ctr * 100).toFixed(2) + "%",
            b.weightedPosition.toFixed(2),
          ])
        );
      }
    } else if (type === "striking_distance") {
      const sd = await getStrikingDistanceReport(user, siteId, { days, limit: rowLimit });
      lines.push(
        row([
          "Query",
          "Keyword Group",
          "Average Position",
          "Impressions",
          "Clicks",
          "CTR",
          "Estimated Additional Clicks (Top 3)",
        ])
      );
      for (const c of cap(sd.candidates)) {
        lines.push(
          row([
            c.query,
            c.bucketName ?? "",
            c.weightedPosition.toFixed(2),
            c.impressions,
            c.clicks,
            (c.ctr * 100).toFixed(2) + "%",
            c.estimatedIncrementalClicks,
          ])
        );
      }
    } else if (type === "content_decay") {
      const cd = await getContentDecayReport(user, siteId, { limit: rowLimit });
      lines.push(
        row([
          "Page",
          "Peak Clicks",
          "Recent Clicks",
          "Lost Clicks",
          "Change (%)",
          "Average Position",
        ])
      );
      for (const p of cap(cd.candidates)) {
        lines.push(
          row([
            p.pageUrl,
            p.peakPeriodClicks,
            p.recentPeriodClicks,
            p.lostClicks,
            p.decayPercent.toFixed(1) + "%",
            p.recentWeightedPosition.toFixed(2),
          ])
        );
      }
    } else if (type === "ga4_channels") {
      const ga4 = await getGa4Analytics(user, siteId, { days });
      lines.push(
        row([
          "Session source / medium",
          "Session primary channel group",
          "Sessions",
          "Key events",
          "Change (%)",
        ])
      );
      for (const sm of cap(ga4.sourceMediums)) {
        lines.push(
          row([
            sm.sourceMedium,
            sm.channel,
            sm.sessions,
            sm.keyEvents,
            sm.deltaPct.toFixed(1) + "%",
          ])
        );
      }
    } else if (type === "alerts") {
      const al = await getAlertsAndChanges(user, { siteId, limit: rowLimit });
      lines.push(
        row([
          "id",
          "type",
          "category",
          "severity",
          "status",
          "title",
          "metric",
          "baseline",
          "current",
          "detected_at",
        ])
      );
      for (const a of al.alerts) {
        lines.push(
          row([
            a.id,
            a.type,
            a.category,
            a.severity,
            a.status,
            a.title,
            a.metricKey,
            a.baselineValue,
            a.currentValue,
            a.detectedAt.toISOString(),
          ])
        );
      }
    } else if (type === "low_ctr") {
      const lc = await getLowCtrDetail(user, siteId, { days });
      lines.push(
        row([
          "Query",
          "Average Position",
          "CTR",
          "Expected CTR",
          "Impressions",
          "Clicks",
          "Recoverable Clicks / Month",
        ])
      );
      for (const x of cap(lc.items)) {
        lines.push(
          row([
            x.query,
            x.weightedPosition.toFixed(2),
            (x.observedCtr * 100).toFixed(2) + "%",
            (x.expectedCtr * 100).toFixed(2) + "%",
            x.impressions,
            x.clicks,
            x.recoverableClicks,
          ])
        );
      }
    } else if (type === "cannibalization") {
      const cb = await getCannibalizationDetail(user, siteId, { days });
      lines.push(
        row([
          "query",
          "severity",
          "source",
          "total_impressions",
          "clicks_at_stake",
          "competing_urls",
        ])
      );
      for (const c of cb.items) {
        lines.push(
          row([
            c.query,
            c.severity,
            c.source,
            c.totalImpressions,
            c.clicksAtStake,
            c.competingUrls.map((u) => `${u.url} (${u.sharePct}%)`).join(" | "),
          ])
        );
      }
    } else if (type === "google_updates") {
      const gu = await getGoogleUpdatesDetail(user, siteId, { windowDays: 14 });
      lines.push(
        row(["date", "title", "verdict", "pre_clicks", "post_clicks", "delta_pct"])
      );
      for (const u of gu.updates) {
        lines.push(
          row([u.date, u.title, u.verdict, u.preClicks, u.postClicks, u.deltaPct.toFixed(1) + "%"])
        );
      }
    } else if (type === "cwv") {
      const cwv = await getCoreWebVitalsDetail(user, siteId, { device: "PHONE" });
      lines.push(
        row(["page_url", "clicks", "lcp_ms", "lcp_status", "inp_ms", "inp_status", "cls", "cls_status", "origin_fallback"])
      );
      for (const p of cwv.pageDiagnostics) {
        lines.push(
          row([p.pageUrl, p.clicks, p.lcpMs, p.lcpStatus, p.inpMs, p.inpStatus, p.cls, p.clsStatus, p.originFallback])
        );
      }
    } else if (type === "trending_pages") {
      const tp = await getTrendingPagesDetail(user, siteId, { days });
      lines.push(
        row(["Page", "Clicks", "Previous Clicks", "Gained Clicks", "Change (%)", "Impressions", "Position"])
      );
      for (const p of cap(tp.items)) {
        lines.push(
          row([p.pageUrl, p.recentClicks, p.previousClicks, p.gainedClicks, p.deltaPct.toFixed(1) + "%", p.impressions, p.weightedPosition.toFixed(2)])
        );
      }
    } else if (type === "flat_traffic") {
      const ft = await getFlatTrafficDetail(user, siteId, { days });
      lines.push(
        row(["Page", "Clicks", "Previous Clicks", "Change (%)", "Impressions", "Position"])
      );
      for (const p of cap(ft.items)) {
        lines.push(
          row([p.pageUrl, p.recentClicks, p.previousClicks, p.deltaPct.toFixed(1) + "%", p.impressions, p.weightedPosition.toFixed(2)])
        );
      }
    } else if (type === "heatmap") {
      const hm = await getHeatmapDetail(user, siteId, { days });
      lines.push(
        row(["Date", "Weekday", "Clicks", "Impressions", "CTR", "Position"])
      );
      for (const c of cap(hm.cells)) {
        lines.push(
          row([c.date, c.weekday, c.clicks, c.impressions, (c.ctr * 100).toFixed(2) + "%", c.weightedPosition.toFixed(2)])
        );
      }
    } else if (type === "pages_by_month") {
      const pm = await getPerformanceAuditDetail(user, siteId, { months: 12 });
      lines.push(row(["page_url", "page_type", "total_clicks", "total_impressions", "total_ga4_sessions", ...pm.months]));
      for (const r of pm.rows) {
        lines.push(
          row([
            r.pageUrl,
            r.pageType,
            r.totalClicks,
            r.totalImpressions,
            r.totalSessions,
            ...pm.months.map((m) => r.byMonth[m]?.clicks ?? 0),
          ])
        );
      }
    } else if (type === "not_found_pages") {
      const nf = await getNotFoundPagesDetail(user, siteId, { days });
      lines.push(row(["url", "issue", "source", "is_ai", "sessions", "last_seen"]));
      for (const item of nf.items) {
        lines.push(
          row([item.url, item.issue, item.source, item.isAi, item.sessions, item.lastSeen])
        );
      }
    } else if (type === "seo_tests") {
      const st = await getSeoTestsDetail(user, siteId, { windowDays: 28 });
      lines.push(
        row(["date", "title", "verdict", "pre_clicks", "post_clicks", "clicks_delta_pct", "tested_urls"])
      );
      for (const t of st.tests) {
        lines.push(
          row([
            t.date,
            t.title,
            t.verdict,
            t.metrics.preClicks,
            t.metrics.postClicks,
            t.metrics.clicksDeltaPct.toFixed(1) + "%",
            t.testedUrls.join(" | "),
          ])
        );
      }
    } else if (type === "seasonal_festive") {
      const sf = await getSeasonalFestiveIntelligence(user, siteId);
      lines.push(
        row([
          "event_name",
          "region",
          "category",
          "start_date",
          "end_date",
          "pre_baseline_avg_clicks",
          "festive_avg_clicks",
          "lift_pct",
          "verdict",
          "ai_interpretation",
        ])
      );
      for (const ev of sf.observedEvents) {
        lines.push(
          row([
            ev.name,
            ev.region,
            ev.category,
            ev.startDate,
            ev.endDate,
            ev.preBaselineAvgClicks,
            ev.festiveAvgClicks,
            ev.liftPct.toFixed(1) + "%",
            ev.verdict,
            ev.aiInterpretation,
          ])
        );
      }
    } else if (type === "tracked_group") {
      const groupId = searchParams.get("groupId") ?? "";
      if (!groupId) {
        return NextResponse.json({ error: "groupId is required for tracked_group export" }, { status: 400 });
      }
      const grp = await getTrackedGroupDetail(user, siteId, groupId, days);
      lines.push(
        row([
          "group_name",
          "item",
          "matched_rule",
          "status",
          "clicks",
          "previous_clicks",
          "delta_pct",
          "impressions",
          "ctr",
          "weighted_position",
        ])
      );
      for (const r of grp.rows) {
        lines.push(
          row([
            grp.group.name,
            r.label,
            r.matchedRule,
            r.status,
            r.clicks,
            r.previousClicks,
            r.clicksDeltaPct.toFixed(1) + "%",
            r.impressions,
            (r.ctr * 100).toFixed(2) + "%",
            r.weightedPosition.toFixed(2),
          ])
        );
      }
    } else {
      return NextResponse.json({ error: `Unsupported export type: ${type}` }, { status: 400 });
    }

    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      clientId,
      channel: "UI",
      action: `${format.toUpperCase()}_EXPORT_${type.toUpperCase()}`,
      dateRange: overview.provenance.dateRange,
      target: siteId,
    });

    if (format === "tsv") {
      return new NextResponse(lines.join("\n"), {
        status: 200,
        headers: { "Content-Type": "text/tab-separated-values; charset=utf-8" },
      });
    }

    const filename = `oplus-${overview.site.hostname}-${type}-${days}d.csv`;
    return new NextResponse(lines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: "Export failed" }, { status: 500 });
  }
}
