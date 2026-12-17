import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { assertSiteAccess, getCurrentUser } from "@/lib/auth/rbac";
import { getV4ClientBundle, parseBotBreakdown } from "@/lib/semantic/v4-client-data";
import { V4InvestigationView } from "@/components/v4/V4InvestigationView";

export const dynamic = "force-dynamic";

export default async function AlertInvestigationPage({
  params,
}: {
  params: Promise<{ alertId: string }>;
}) {
  const [{ alertId }, user] = await Promise.all([params, getCurrentUser()]);

  const alert = await prisma.alert.findUnique({
    where: { id: alertId },
    include: { site: { include: { client: true } } },
  });
  if (!alert) notFound();

  await assertSiteAccess(user, alert.siteId, "view_analytics");
  const bundle = await getV4ClientBundle(user, alert.siteId, 28);

  const botMap = new Map<string, string>();
  for (const u of bundle.cfUrlStats) {
    const bMap = parseBotBreakdown(u.botBreakdownJson);
    const topBot = Object.entries(bMap).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Bot";
    botMap.set(u.url, `${topBot} (${u.statusCode})`);
  }

  const affectedPages = bundle.pages.topPages.slice(0, 15).map((p) => ({
    url: p.pageUrl,
    before: p.previousClicks,
    now: p.clicks,
    botStatus: botMap.get(p.pageUrl) ?? "—",
  }));

  const timeline = bundle.overview.dailySeries.map((d) => ({
    date: d.date,
    primary: d.clicks,
    eventLabel: bundle.overview.annotations.find((a) => a.date === d.date)?.title,
  }));

  const evidenceRows = [
    {
      source: "Google Search Console",
      signal: `Clicks moved ${bundle.overview.previous.clicks} → ${bundle.overview.current.clicks} across ${bundle.overview.provenance.dateRange}.`,
      direction: "supports" as const,
    },
    {
      source: "Google Analytics 4",
      signal: bundle.connections.ga4Connected
        ? `Organic Search recorded ${bundle.fourTool.ga4.metrics.totalSessions} total site sessions.`
        : "GA4 not connected for outcome corroboration.",
      direction: bundle.connections.ga4Connected ? ("supports" as const) : ("against" as const),
    },
    {
      source: "Bing Webmaster",
      signal: bundle.connections.bingConnected
        ? `Bing recorded ${bundle.fourTool.bing.metrics.clicks} clicks across ${bundle.fourTool.bing.metrics.inIndex} indexed pages.`
        : "Bing not connected for cross-engine check.",
      direction: "against" as const,
    },
  ];

  const possibleCauses = [
    {
      cause: "CTR or SERP presentation shift",
      forText: `Impressions changed ${bundle.overview.deltas.impressionsPct?.toFixed(1) ?? "0"}% while CTR is ${(bundle.overview.current.ctr * 100).toFixed(2)}%.`,
      againstText: "Requires live SERP check for AI Overviews or new paid ads.",
      verdict: "Probable" as const,
    },
    {
      cause: "Crawler or technical access error",
      forText: `${bundle.cfUrlStats.filter((u) => u.statusCode >= 500).length} 5xx bot hits logged.`,
      againstText: "Most top landing pages return 200 OK.",
      verdict: "Unlikely" as const,
    },
  ];

  return (
    <V4InvestigationView
      alertId={alert.id}
      siteId={alert.siteId}
      clientName={alert.site.client.name}
      title={alert.title}
      severity={alert.severity}
      status={alert.status}
      factStatement={alert.summary}
      baselineValue={alert.baselineValue}
      currentValue={alert.currentValue}
      verification={bundle.verifications.gsc}
      timeline={timeline}
      evidenceRows={evidenceRows}
      affectedPages={affectedPages}
      possibleCauses={possibleCauses}
      howChecked={{
        formula: "Metric delta compared against 28-day finalized baseline.",
        threshold: "E33 5-gate verification with minimum sample exposure.",
        snapshotWindow: bundle.overview.provenance.dateRange,
        ruleVersion: `E33-v2 · ${alert.type}`,
      }}
    />
  );
}
