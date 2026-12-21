import { prisma } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/rbac";
import { resolveAuthorizedSite } from "@/lib/mcp/client-rules";
import { executeGscLiveQuery, executeGa4LiveReport } from "@/lib/mcp/live-tools";
import { normalizeHostname } from "@/lib/connectors/property-matcher";

export async function verifyPropertyMapping(user: AuthContext, siteIdentifier: string) {
  const site = await resolveAuthorizedSite(user, siteIdentifier);
  const siteHost = normalizeHostname(site.hostname);

  const checks: Array<{
    source: "GSC" | "GA4" | "BING" | "CLOUDFLARE" | "DUPLICATES";
    pass: boolean;
    reason: string;
    suggestedFix?: string;
  }> = [];

  // 1. GSC Property Check
  const gscHost = site.gscProperty
    ? normalizeHostname(site.gscProperty.replace(/^sc-domain:/i, ""))
    : "";
  const gscMatches = Boolean(site.gscProperty) && (gscHost === siteHost || gscHost.endsWith(`.${siteHost}`) || siteHost.endsWith(`.${gscHost}`));
  checks.push({
    source: "GSC",
    pass: gscMatches,
    reason: gscMatches
      ? `GSC property "${site.gscProperty}" matches hostname "${site.hostname}".`
      : `GSC property "${site.gscProperty || "none"}" does not match "${site.hostname}".`,
    ...(!gscMatches ? { suggestedFix: `Call link_property to map sc-domain:${siteHost} or https://${siteHost}/.` } : {}),
  });

  // 2. GA4 Property Check (verify via live GA4 report on hostName / landingPage)
  if (!site.ga4Property) {
    checks.push({
      source: "GA4",
      pass: false,
      reason: "No GA4 property linked to this site.",
      suggestedFix: "Call list_available_properties and link_property to attach the right GA4 property.",
    });
  } else {
    try {
      const end = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
      const start = new Date(Date.now() - 8 * 86400_000).toISOString().slice(0, 10);
      const ga4Live = await executeGa4LiveReport(user, {
        siteId: site.id,
        startDate: start,
        endDate: end,
        dimensions: ["hostName"],
        metrics: ["sessions"],
        limit: 5,
        compact: false,
      });
      const rows = ((ga4Live as { rows?: Array<{ hostName?: string; sessions?: number }> }).rows ?? []);
      const matchingHost = rows.some((r) => {
        const h = normalizeHostname(String(r.hostName ?? ""));
        return h === siteHost || h.endsWith(`.${siteHost}`);
      });
      const topHosts = rows.map((r) => `${r.hostName} (${r.sessions})`).join(", ");
      checks.push({
        source: "GA4",
        pass: matchingHost,
        reason: matchingHost
          ? `GA4 property ${site.ga4Property} serves "${siteHost}" (top hosts: ${topHosts}).`
          : `GA4 property ${site.ga4Property} top hosts (${topHosts || "no traffic"}) do not match "${siteHost}".`,
        ...(!matchingHost
          ? { suggestedFix: `Relink GA4 property for ${site.hostname} via link_property.` }
          : {}),
      });
    } catch (e) {
      checks.push({
        source: "GA4",
        pass: false,
        reason: `GA4 live check failed: ${e instanceof Error ? e.message : String(e)}`,
        suggestedFix: "Verify GA4 OAuth scopes or relink the GA4 property.",
      });
    }
  }

  // 3. Bing Property Check
  if (!site.bingProperty) {
    checks.push({
      source: "BING",
      pass: false,
      reason: "No Bing Webmaster site mapped.",
      suggestedFix: "Call link_property with the Bing site URL.",
    });
  } else {
    const bingHost = normalizeHostname(site.bingProperty);
    const bingMatch = bingHost === siteHost || bingHost.endsWith(`.${siteHost}`);
    checks.push({
      source: "BING",
      pass: bingMatch,
      reason: bingMatch
        ? `Bing property "${site.bingProperty}" matches "${site.hostname}".`
        : `Bing property "${site.bingProperty}" does not match "${site.hostname}".`,
    });
  }

  // 4. Cloudflare Zone Check
  const cfConn = await prisma.sourceConnection.findFirst({
    where: { orgId: user.orgId, provider: "CLOUDFLARE" },
    select: { metadataJson: true, status: true },
  });
  checks.push({
    source: "CLOUDFLARE",
    pass: Boolean(site.logServerType === "CLOUDFLARE" || cfConn?.status === "CONNECTED"),
    reason:
      site.logServerType === "CLOUDFLARE"
        ? "Cloudflare edge/crawler logging configured for this site."
        : "Cloudflare zone not linked to this site.",
  });

  // 5. Duplicate Site Check
  const siblings = await prisma.site.findMany({
    where: {
      client: { orgId: user.orgId },
      id: { not: site.id },
      OR: [
        { hostname: site.hostname },
        { gscProperty: site.gscProperty },
        ...(site.ga4Property ? [{ ga4Property: site.ga4Property }] : []),
      ],
    },
    select: { id: true, hostname: true, gscProperty: true, ga4Property: true },
  });
  checks.push({
    source: "DUPLICATES",
    pass: siblings.length === 0,
    reason:
      siblings.length === 0
        ? "No duplicate site records share these properties."
        : `${siblings.length} other site record(s) share hostname or properties: ${siblings.map((s) => s.id).join(", ")}`,
  });

  return {
    siteId: site.id,
    hostname: site.hostname,
    allPassed: checks.every((c) => c.pass),
    checks,
  };
}

export async function runParityCheck(
  user: AuthContext,
  args: { siteId: string; startDate: string; endDate: string }
) {
  const site = await resolveAuthorizedSite(user, args.siteId);
  const { startDate, endDate } = args;

  const [storedGsc, storedGa4, storedBing] = await Promise.all([
    prisma.gscDailyTotal.findMany({
      where: { siteId: site.id, date: { gte: startDate, lte: endDate }, searchType: "WEB" },
    }),
    prisma.ga4DailyFact.findMany({
      where: { siteId: site.id, date: { gte: startDate, lte: endDate } },
    }),
    prisma.bingDailyFact.findMany({
      where: { siteId: site.id, date: { gte: startDate, lte: endDate } },
    }),
  ]);

  const compareMetric = (live: number | null, stored: number | null, hasStoredRows: boolean) => {
    if (!hasStoredRows) {
      return {
        liveValue: live,
        storedValue: null,
        diffPct: null,
        status: "NO_STORED_DATA",
        likelyCause: "No stored rows in Vyuh DB for this date range.",
      };
    }
    if (live === null || stored === null) {
      return { liveValue: live, storedValue: stored, diffPct: null, status: "UNAVAILABLE" };
    }
    const base = Math.max(Math.abs(live), 1);
    const diffPct = Number((((stored - live) / base) * 100).toFixed(2));
    const status = Math.abs(diffPct) <= 0.5 || Math.abs(stored - live) <= 2 ? "MATCH" : "MISMATCH";
    return {
      liveValue: live,
      storedValue: stored,
      diffPct,
      status,
      ...(status === "MISMATCH"
        ? { likelyCause: "Missing days in sync, provisional GSC rows, or property/timezone offset." }
        : {}),
    };
  };

  // Live GSC
  let gscLiveClicks: number | null = null;
  let gscLiveImpr: number | null = null;
  try {
    const gscRes = (await executeGscLiveQuery(user, {
      siteId: site.id,
      startDate,
      endDate,
      dimensions: [],
      rowLimit: 1,
      includeTotals: false,
    })) as { current?: { totals?: { clicks?: number; impressions?: number } } };
    gscLiveClicks = gscRes.current?.totals?.clicks ?? null;
    gscLiveImpr = gscRes.current?.totals?.impressions ?? null;
  } catch {
    // leave null
  }

  // Live GA4
  let ga4LiveSessions: number | null = null;
  let ga4LiveUsers: number | null = null;
  let ga4LiveKeyEvents: number | null = null;
  if (site.ga4Property) {
    try {
      const ga4Res = (await executeGa4LiveReport(user, {
        siteId: site.id,
        startDate,
        endDate,
        dimensions: [],
        metrics: ["sessions", "totalUsers", "keyEvents"],
        limit: 1,
      })) as { totals?: { sessions?: number; totalUsers?: number; keyEvents?: number } };
      ga4LiveSessions = Number(ga4Res.totals?.sessions ?? 0);
      ga4LiveUsers = Number(ga4Res.totals?.totalUsers ?? 0);
      ga4LiveKeyEvents = Number(ga4Res.totals?.keyEvents ?? 0);
    } catch {
      // leave null
    }
  }

  const storedGscClicks = storedGsc.reduce((s, r) => s + r.clicks, 0);
  const storedGscImpr = storedGsc.reduce((s, r) => s + r.impressions, 0);
  const storedGa4Sessions = storedGa4.reduce((s, r) => s + r.sessions, 0);
  const storedGa4Users = storedGa4.reduce((s, r) => s + r.users, 0);
  const storedGa4KeyEvents = storedGa4.reduce((s, r) => s + r.keyEvents, 0);

  return {
    siteId: site.id,
    hostname: site.hostname,
    dateRange: `${startDate} to ${endDate}`,
    gsc: {
      storedDays: storedGsc.length,
      clicks: compareMetric(gscLiveClicks, storedGscClicks, storedGsc.length > 0),
      impressions: compareMetric(gscLiveImpr, storedGscImpr, storedGsc.length > 0),
    },
    ga4: {
      storedDays: storedGa4.length,
      sessions: compareMetric(ga4LiveSessions, storedGa4Sessions, storedGa4.length > 0),
      users: compareMetric(ga4LiveUsers, storedGa4Users, storedGa4.length > 0),
      keyEvents: compareMetric(ga4LiveKeyEvents, storedGa4KeyEvents, storedGa4.length > 0),
    },
    bing: {
      storedDays: storedBing.length,
      clicks: storedBing.reduce((s, r) => s + r.clicks, 0),
      impressions: storedBing.reduce((s, r) => s + r.impressions, 0),
    },
  };
}

export async function getDataCoverage(user: AuthContext, siteIdentifier: string) {
  const site = await resolveAuthorizedSite(user, siteIdentifier);
  const [gsc, ga4, bing, cf] = await Promise.all([
    prisma.gscDailyTotal.aggregate({
      where: { siteId: site.id, searchType: "WEB" },
      _min: { date: true },
      _max: { date: true },
      _count: { date: true },
    }),
    prisma.ga4DailyFact.aggregate({
      where: { siteId: site.id },
      _min: { date: true },
      _max: { date: true },
      _count: { date: true },
    }),
    prisma.bingDailyFact.aggregate({
      where: { siteId: site.id },
      _min: { date: true },
      _max: { date: true },
      _count: { date: true },
    }),
    prisma.cloudflareEdgeDailyFact.aggregate({
      where: { siteId: site.id },
      _min: { date: true },
      _max: { date: true },
      _count: { date: true },
    }),
  ]);

  return {
    siteId: site.id,
    hostname: site.hostname,
    sources: {
      gsc: { firstDate: gsc._min.date, lastDate: gsc._max.date, storedDays: gsc._count.date },
      ga4: { firstDate: ga4._min.date, lastDate: ga4._max.date, storedDays: ga4._count.date },
      bing: { firstDate: bing._min.date, lastDate: bing._max.date, storedDays: bing._count.date },
      cloudflare: { firstDate: cf._min.date, lastDate: cf._max.date, storedDays: cf._count.date },
    },
  };
}
