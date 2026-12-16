import { prisma } from "@/lib/db";
import { assertSiteAccess, type AuthContext } from "@/lib/auth/rbac";
import { searchGoogleNewsForEvent, type WebRcaSnippet } from "@/lib/ai/web-rca";
import {
  buildAlertDedupeKey,
  evaluateTwoSidedAlertReasoning,
  upsertCanonicalAlert,
  type AlertSupportingEvidence,
} from "@/lib/semantic/alert-evidence";

export interface DetectedIntentShift {
  siloName: string;
  anomalyDate: string;
  status: "SERP_RESTORED" | "INTENT_SHIFT_ACTIVE";
  baselineClicks: number;
  anomalyClicks: number;
  clicksChangePct: number;
  baselineImpressions: number;
  anomalyImpressions: number;
  impressionsChangePct: number;
  baselinePosition: number;
  anomalyPosition: number;
  latestPosition: number;
  externalEvents: WebRcaSnippet[];
  alertCreated: boolean;
  annotationCreated: boolean;
}

interface DailyPoint {
  date: string;
  clicks: number;
  impressions: number;
  posSum: number;
}

function addDays(iso: string, delta: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function analyzeSeriesForIntentShift(points: DailyPoint[]): {
  anomalyDate: string;
  status: "SERP_RESTORED" | "INTENT_SHIFT_ACTIVE";
  baselineClicks: number;
  anomalyClicks: number;
  clicksChangePct: number;
  baselineImpressions: number;
  anomalyImpressions: number;
  impressionsChangePct: number;
  baselinePosition: number;
  anomalyPosition: number;
  latestPosition: number;
} | null {
  if (points.length < 10) return null;
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));

  // Scan the most recent 14 finalised days against each day's trailing 7-day baseline
  const startIdx = Math.max(7, sorted.length - 14);
  for (let i = sorted.length - 1; i >= startIdx; i--) {
    const window = sorted.slice(i - 7, i);
    const baseClicks = window.reduce((s, p) => s + p.clicks, 0) / window.length;
    const baseImpr = window.reduce((s, p) => s + p.impressions, 0) / window.length;
    const baseImprSum = window.reduce((s, p) => s + p.impressions, 0);
    const basePosSum = window.reduce((s, p) => s + p.posSum, 0);
    const basePos = baseImprSum > 0 ? basePosSum / baseImprSum : 0;

    if (baseClicks < 3 || baseImpr < 30 || basePos <= 0) continue;

    const cur = sorted[i];
    const curPos = cur.impressions > 0 ? cur.posSum / cur.impressions : 0;
    const clicksChangePct = ((cur.clicks - baseClicks) / baseClicks) * 100;
    const impressionsChangePct = ((cur.impressions - baseImpr) / baseImpr) * 100;
    const posDip = curPos - basePos; // positive = worse rank

    // Exact SERP Intent-Shift signature:
    // Clicks drop (<= -20%) WHILE Impressions rise (>= +15%) AND Average Position dips (>= +1.0)
    if (clicksChangePct <= -20 && impressionsChangePct >= 15 && posDip >= 1.0) {
      const latest = sorted[sorted.length - 1];
      const latestPos = latest.impressions > 0 ? latest.posSum / latest.impressions : curPos;
      // Check if position regained close to baseline after the anomaly day
      const regained = i < sorted.length - 1 && latestPos <= basePos + 0.8;

      return {
        anomalyDate: cur.date,
        status: regained ? "SERP_RESTORED" : "INTENT_SHIFT_ACTIVE",
        baselineClicks: Math.round(baseClicks),
        anomalyClicks: cur.clicks,
        clicksChangePct: Number(clicksChangePct.toFixed(1)),
        baselineImpressions: Math.round(baseImpr),
        anomalyImpressions: cur.impressions,
        impressionsChangePct: Number(impressionsChangePct.toFixed(1)),
        baselinePosition: Number(basePos.toFixed(1)),
        anomalyPosition: Number(curPos.toFixed(1)),
        latestPosition: Number(latestPos.toFixed(1)),
      };
    }
  }

  return null;
}

/**
 * Proactive Silo SERP Intent-Shift & External Event Detector:
 * 1. Scans Tracked Silos (Keyword Groups) + site-level GSC series for the exact signature:
 *    Clicks drop + Impressions spike + Position dip (and optional SERP restoration).
 * 2. Automatically searches Google News RSS around the anomaly date to find the external event.
 * 3. Creates a deduplicated Alert + Timeline Annotation in Supabase so nobody on the team misses it!
 */
export async function detectAndAlertSiloIntentShifts(
  user: AuthContext,
  siteId: string
): Promise<DetectedIntentShift[]> {
  await assertSiteAccess(user, siteId, "view_analytics");

  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - 35);
  const cutoffIso = cutoff.toISOString().slice(0, 10);

  const [site, groups, dailyTotals, queryFacts] = await Promise.all([
    prisma.site.findUniqueOrThrow({
      where: { id: siteId },
      include: { client: { select: { name: true } } },
    }),
    prisma.trackedGroup.findMany({
      where: { siteId, groupType: "KEYWORD_GROUP" },
      take: 15,
    }),
    prisma.gscDailyTotal.findMany({
      where: { siteId, searchType: "WEB", isProvisional: false, date: { gte: cutoffIso } },
      orderBy: { date: "asc" },
    }),
    prisma.gscQueryFact.findMany({
      where: { siteId, searchType: "WEB", isProvisional: false, date: { gte: cutoffIso } },
      select: { date: true, query: true, clicks: true, impressions: true, positionSum: true },
    }),
  ]);

  const candidates: Array<{ siloName: string; searchTerm: string; points: DailyPoint[] }> = [];

  // 1. Check each custom Keyword Silo
  for (const g of groups) {
    let items: string[] = [];
    try {
      items = (JSON.parse(g.itemsJson) as string[]).map((s) => s.toLowerCase().trim()).filter(Boolean);
    } catch {
      items = [];
    }
    if (items.length === 0) continue;

    const byDate = new Map<string, DailyPoint>();
    for (const q of queryFacts) {
      const qLower = q.query.toLowerCase();
      const matched = items.some((it) =>
        g.matchMode === "EXACT" ? qLower === it : qLower.includes(it)
      );
      if (!matched) continue;
      const cur = byDate.get(q.date) ?? { date: q.date, clicks: 0, impressions: 0, posSum: 0 };
      cur.clicks += q.clicks;
      cur.impressions += q.impressions;
      cur.posSum += q.positionSum;
      byDate.set(q.date, cur);
    }
    candidates.push({
      siloName: g.name,
      searchTerm: `${g.name} ${items[0] ?? ""}`.trim(),
      points: Array.from(byDate.values()),
    });
  }

  // 2. Also check overall site SERP intent-shift
  candidates.push({
    siloName: `${site.client.name} (Site-wide)`,
    searchTerm: site.client.name,
    points: dailyTotals.map((d) => ({
      date: d.date,
      clicks: d.clicks,
      impressions: d.impressions,
      posSum: d.positionSum,
    })),
  });

  const detected: DetectedIntentShift[] = [];

  for (const cand of candidates) {
    const shift = analyzeSeriesForIntentShift(cand.points);
    if (!shift) continue;

    // Proactively search Google News RSS around the anomaly date (+/- 3 days)
    const externalEvents = await searchGoogleNewsForEvent(cand.searchTerm, {
      afterDate: addDays(shift.anomalyDate, -3),
      beforeDate: addDays(shift.anomalyDate, 3),
      limit: 4,
    });

    const topHeadline = externalEvents[0]?.title;
    const statusText =
      shift.status === "SERP_RESTORED"
        ? `Position dipped (${shift.baselinePosition} → ${shift.anomalyPosition}) and has since recovered to ${shift.latestPosition}.`
        : `Position dipped (${shift.baselinePosition} → ${shift.anomalyPosition}) and intent shift is still active.`;

    const title = `SERP Intent Shift in "${cand.siloName}" (${shift.anomalyDate})`;
    const summary = [
      `Clicks dropped ${shift.clicksChangePct}% (${shift.baselineClicks} → ${shift.anomalyClicks}) while Impressions rose +${shift.impressionsChangePct}% (${shift.baselineImpressions} → ${shift.anomalyImpressions}).`,
      statusText,
      topHeadline
        ? `Likely external event found on Google News: "${topHeadline}".`
        : "Temporary breaking news / SERP intent shift likely pushed organic results down.",
    ].join(" ");

    // Idempotent deduplicated Alert upsert with structured v2 supporting evidence
    const dedupeKey = buildAlertDedupeKey({
      type: "SERP_INTENT_SHIFT",
      metricKey: "clicks_vs_impressions_intent_shift",
      entity: cand.siloName,
      windowTag: shift.anomalyDate,
    });

    const clicksDelta = shift.anomalyClicks - shift.baselineClicks;
    const imprDelta = shift.anomalyImpressions - shift.baselineImpressions;
    const twoSided = evaluateTwoSidedAlertReasoning({
      alertType: "SERP_INTENT_SHIFT",
      metricKey: "clicks_vs_impressions_intent_shift",
      baselineValue: shift.baselineClicks,
      currentValue: shift.anomalyClicks,
      pctChange: shift.clicksChangePct,
      daysAnalyzed: cand.points.length,
      expectedDays: 14,
      includeProvisional: false,
      siteHostname: site.hostname,
    });
    const evidence: AlertSupportingEvidence = {
      version: "v2",
      trigger_condition: {
        rule_name: "SERP Intent-Shift Signature Detector",
        alert_type: "SERP_INTENT_SHIFT",
        metric_key: "clicks_vs_impressions_intent_shift",
        direction: "DROP",
        threshold_description:
          "Clicks <= -20% while Impressions >= +15% and Weighted Position dipped >= +1.0 vs trailing 7-day baseline.",
        window_label: shift.anomalyDate,
        comparison_window: `Trailing 7d prior to ${shift.anomalyDate}`,
      },
      quantified_comparison: {
        metric_label: "Silo Clicks (Intent Shift)",
        baseline_value: shift.baselineClicks,
        current_value: shift.anomalyClicks,
        delta: clicksDelta,
        pct_change: shift.clicksChangePct,
      },
      top_drivers: [
        {
          dimension: "silo",
          entity: cand.siloName,
          baseline: shift.baselineClicks,
          current: shift.anomalyClicks,
          delta: clicksDelta,
          pct_change: shift.clicksChangePct,
          share_of_change_pct: 100,
          context: `Impressions ${shift.baselineImpressions} → ${shift.anomalyImpressions} (+${shift.impressionsChangePct}%) · Pos #${shift.baselinePosition} → #${shift.anomalyPosition} (latest #${shift.latestPosition})`,
        },
      ],
      factor_breakdown: [
        {
          factor: "serp_intent_compression",
          label: "Impressions Surge / CTR Compression",
          contribution: clicksDelta,
          share_of_change_pct: 100,
          interpretation: `Impressions spiked by +${imprDelta} (+${shift.impressionsChangePct}%) while clicks dropped ${shift.clicksChangePct}%, indicating fresh/news SERP features displaced evergreen listings.`,
        },
      ],
      sources_and_caveats: {
        sources: [
          "Google Search Console (Finalised Daily)",
          ...(externalEvents.length > 0 ? ["Google News RSS Corroboration"] : []),
        ],
        date_range: shift.anomalyDate,
        comparison_range: `Trailing 7d baseline`,
        last_sync_at: null,
        provisional_days_excluded: true,
        confidence: externalEvents.length > 0 ? "HIGH" : "MEDIUM",
        confidence_score: externalEvents.length > 0 ? 86 : 70,
        caveats: [
          "External news correlation indicates temporal overlap, not guaranteed causation.",
          "Latest 3 provisional GSC days are excluded from intent-shift triggers.",
        ],
      },
      explanation_summary: summary,
      next_steps:
        shift.status === "SERP_RESTORED"
          ? [
              "Avoid rewriting evergreen content — rankings have already restored to baseline.",
              "Keep the timeline annotation for stakeholder reporting.",
            ]
          : [
              "Inspect live SERPs for top queries in this silo to verify Top Stories / AI Overview takeover.",
              "Add a timely FAQ or update section if the intent shift persists beyond 7 days.",
            ],
      reconciled_with_semantic_layer: true,
      ...twoSided,
    };

    const upsertRes = await upsertCanonicalAlert({
      siteId,
      dedupeKey,
      type: "SERP_INTENT_SHIFT",
      category: shift.status === "INTENT_SHIFT_ACTIVE" ? "NEEDS_ATTENTION" : "WATCH",
      severity: shift.status === "INTENT_SHIFT_ACTIVE" ? "HIGH" : "MEDIUM",
      title,
      summary,
      metricKey: "clicks_vs_impressions_intent_shift",
      baselineValue: shift.baselineClicks,
      currentValue: shift.anomalyClicks,
      evidence,
    });

    const alertCreated = upsertRes.action === "created";

    // Deduplicate Timeline Annotation so the chart & AI bot permanently remember this event
    const existingNote = await prisma.annotation.findFirst({
      where: { siteId, date: shift.anomalyDate, title },
      select: { id: true },
    });

    let annotationCreated = false;
    if (!existingNote) {
      await prisma.annotation.create({
        data: {
          siteId,
          date: shift.anomalyDate,
          title,
          description: summary,
          category: "NOTE",
        },
      });
      annotationCreated = true;
    }

    detected.push({
      siloName: cand.siloName,
      ...shift,
      externalEvents,
      alertCreated,
      annotationCreated,
    });
  }

  return detected;
}
