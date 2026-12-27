import { prisma } from "@/lib/db";
import { decryptSecret } from "@/lib/crypto";
import { getFreshGoogleAccessToken } from "@/lib/connectors/google";
import { looksBucketed, normalizeKeyword, type KeywordDemandRow } from "@/lib/semantic/keyword-demand";

/**
 * Google Ads API: Keyword Planner historical metrics.
 *
 * Access facts that shape this file (developers.google.com/google-ads/api/docs/access-levels):
 *  - Keyword planning is blocked on Test and Explorer access. The Cloud project needs BASIC access.
 *  - Access now belongs to the Google Cloud project. Developer tokens were retired in Sept 2026, so
 *    GOOGLE_ADS_DEVELOPER_TOKEN is only sent when someone has explicitly set one.
 */
export const GOOGLE_ADS_SCOPE = "https://www.googleapis.com/auth/adwords";
export const GOOGLE_ADS_PROVIDER = "GOOGLE_ADS";
const API_VERSION = process.env.GOOGLE_ADS_API_VERSION || "v26"; // Google lists v26 until Nov 2027
const MAX_KEYWORDS = 1000;

/** Language and geo target constants for the markets the agency works in. */
export const DEMAND_GEOS: Record<string, { label: string; id: string }> = {
  IN: { label: "India", id: "2356" },
  US: { label: "United States", id: "2840" },
  GB: { label: "United Kingdom", id: "2826" },
  AE: { label: "United Arab Emirates", id: "2784" },
  CA: { label: "Canada", id: "2124" },
  AU: { label: "Australia", id: "2036" },
};
const LANGUAGE_IDS: Record<string, string> = { en: "1000", hi: "1023" };

const digits = (s: string | undefined) => (s ?? "").replace(/\D/g, "");

export interface DiscoveredAdsCustomer {
  customerId: string;
  resourceName: string;
}

export interface AdsAccountCard {
  id: string;
  email: string;
  status: string;
  needsReauth: boolean;
  customerIds: string[];
}

export async function listAccessibleAdsCustomers(
  accessToken: string
): Promise<DiscoveredAdsCustomer[]> {
  const res = await fetch(
    `https://googleads.googleapis.com/${API_VERSION}/customers:listAccessibleCustomers`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(process.env.GOOGLE_ADS_DEVELOPER_TOKEN
          ? { "developer-token": process.env.GOOGLE_ADS_DEVELOPER_TOKEN }
          : {}),
      },
      signal: AbortSignal.timeout(15_000),
    }
  );
  if (!res.ok) return [];
  const json = (await res.json()) as { resourceNames?: string[] };
  return (json.resourceNames ?? [])
    .map((rn) => ({
      resourceName: rn,
      customerId: digits(rn.replace(/^customers\//, "")),
    }))
    .filter((c) => c.customerId.length > 0);
}

function parseAdsCustomers(metadataJson: string): string[] {
  try {
    const parsed = JSON.parse(metadataJson) as {
      customers?: Array<{ customerId?: string }>;
    };
    return (parsed.customers ?? [])
      .map((c) => digits(c.customerId))
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function getAdsAccountsSummary(orgId: string): Promise<AdsAccountCard[]> {
  const conns = await prisma.sourceConnection.findMany({
    where: { orgId, provider: GOOGLE_ADS_PROVIDER },
    orderBy: { updatedAt: "desc" },
  });
  return conns.map((c) => {
    let needsReauth = c.status !== "CONNECTED";
    if (!needsReauth) {
      try {
        const creds = JSON.parse(decryptSecret(c.encryptedCredentials ?? "")) as {
          refreshToken?: string | null;
        };
        if (!creds.refreshToken) needsReauth = true;
      } catch {
        needsReauth = true;
      }
    }
    return {
      id: c.id,
      email: c.accountEmail,
      status: c.status,
      needsReauth,
      customerIds: parseAdsCustomers(c.metadataJson),
    };
  });
}

export async function getAdsConnection(orgId: string) {
  return prisma.sourceConnection.findFirst({
    where: { orgId, provider: GOOGLE_ADS_PROVIDER },
    orderBy: { updatedAt: "desc" },
  });
}

export async function getAdsStatus(
  orgId: string,
  preferredCustomerId?: string
): Promise<{
  connected: boolean;
  ready: boolean;
  email: string | null;
  accountCount: number;
  customerIds: string[];
  activeCustomerId: string | null;
  missing: string | null;
}> {
  const accounts = await getAdsAccountsSummary(orgId);
  if (accounts.length === 0) {
    return {
      connected: false,
      ready: false,
      email: null,
      accountCount: 0,
      customerIds: [],
      activeCustomerId: null,
      missing: "Connect a Google Ads account.",
    };
  }
  const healthy = accounts.filter((a) => !a.needsReauth);
  if (healthy.length === 0) {
    return {
      connected: false,
      ready: false,
      email: accounts[0].email,
      accountCount: accounts.length,
      customerIds: [],
      activeCustomerId: null,
      missing: "Google Ads sign-in expired. Connect it again.",
    };
  }
  const allCustomerIds = Array.from(
    new Set(healthy.flatMap((a) => a.customerIds))
  );
  const activeCustomerId =
    digits(preferredCustomerId) ||
    digits(process.env.GOOGLE_ADS_CUSTOMER_ID) ||
    allCustomerIds[0] ||
    "";
  if (!activeCustomerId) {
    return {
      connected: true,
      ready: false,
      email: healthy[0].email,
      accountCount: healthy.length,
      customerIds: allCustomerIds,
      activeCustomerId: null,
      missing:
        "No Google Ads customer ID found on the connected account. Add your 10-digit Customer ID in Brand & Competitor settings or GOOGLE_ADS_CUSTOMER_ID.",
    };
  }
  return {
    connected: true,
    ready: true,
    email: healthy[0].email,
    accountCount: healthy.length,
    customerIds: allCustomerIds,
    activeCustomerId,
    missing: null,
  };
}

const MONTH_INDEX = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];

interface AdsResult {
  text?: string;
  closeVariants?: string[];
  keywordMetrics?: {
    avgMonthlySearches?: string;
    competition?: string;
    competitionIndex?: string;
    lowTopOfPageBidMicros?: string;
    highTopOfPageBidMicros?: string;
    monthlySearchVolumes?: Array<{ year?: string; month?: string; monthlySearches?: string }>;
  };
}

/** REST JSON -> rows. Google merges close variants, so requested keywords are mapped back to their merged row. */
export function mapAdsResults(results: AdsResult[], requested: string[]): KeywordDemandRow[] {
  const want = new Set(requested.map(normalizeKeyword));
  const num = (s?: string) => (s === undefined ? null : Number(s));
  const out = new Map<string, KeywordDemandRow>();
  for (const r of results) {
    if (!r.text) continue;
    const m = r.keywordMetrics;
    const monthly: Record<string, number> = {};
    for (const v of m?.monthlySearchVolumes ?? []) {
      const mi = MONTH_INDEX.indexOf(v.month ?? "");
      if (mi >= 0 && v.year && v.monthlySearches !== undefined) monthly[`${v.year}-${String(mi + 1).padStart(2, "0")}`] = Number(v.monthlySearches);
    }
    const comp = m?.competition;
    const variants = (r.closeVariants ?? []).map(normalizeKeyword);
    const text = normalizeKeyword(r.text);
    // One row per merged group, named after a keyword that was asked for. Repeating the group under
    // every variant would count the same searches several times in the demand total.
    const name = want.has(text) ? text : variants.find((v) => want.has(v)) ?? text;
    out.set(name, {
      keyword: name,
      avgMonthly: num(m?.avgMonthlySearches),
      monthly,
      competition: comp === "LOW" || comp === "MEDIUM" || comp === "HIGH" ? comp : null,
      competitionIndex: num(m?.competitionIndex),
      lowBid: m?.lowTopOfPageBidMicros ? Number(m.lowTopOfPageBidMicros) / 1e6 : null,
      highBid: m?.highTopOfPageBidMicros ? Number(m.highTopOfPageBidMicros) / 1e6 : null,
      closeVariants: Array.from(new Set([text, ...variants])).filter((v) => v !== name),
    });
  }
  return Array.from(out.values());
}

/** Google's error text is written for developers. Say what to actually do. */
export function explainAdsError(status: number, raw: string): string {
  if (/DEVELOPER_TOKEN_NOT_APPROVED|not approved/i.test(raw)) {
    return "Google hasn't approved this Cloud project for keyword planning yet. Apply for Basic access on the Google Ads API page in Cloud Console. Until then, import a Keyword Planner file.";
  }
  if (/USER_PERMISSION_DENIED|login-customer-id/i.test(raw)) {
    return "The connected Google account can't open this Ads customer ID. Check GOOGLE_ADS_CUSTOMER_ID, and set GOOGLE_ADS_LOGIN_CUSTOMER_ID if access is through a manager account.";
  }
  if (/SERVICE_DISABLED|has not been used in project/i.test(raw)) return "Turn on the Google Ads API in the Google Cloud project Vyuh uses.";
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(raw)) return "Google is limiting requests. Wait a minute and try again.";
  if (status === 401) return "Google Ads sign-in expired. Connect it again.";
  return `Google Ads returned an error (${status}).`;
}

export async function fetchKeywordHistory(
  orgId: string,
  keywords: string[],
  opts: {
    geo: string;
    language: string;
    customerId?: string;
    loginCustomerId?: string;
  }
): Promise<{ rows: KeywordDemandRow[]; bucketed: boolean }> {
  const status = await getAdsStatus(orgId, opts.customerId);
  if (!status.ready) throw new Error(status.missing ?? "Google Ads isn't ready.");
  const conns = await prisma.sourceConnection.findMany({
    where: { orgId, provider: GOOGLE_ADS_PROVIDER, status: "CONNECTED" },
    orderBy: { updatedAt: "desc" },
  });
  if (conns.length === 0) throw new Error("Connect a Google Ads account.");

  const geo = DEMAND_GEOS[opts.geo] ?? DEMAND_GEOS.IN;
  const list = Array.from(new Set(keywords.map(normalizeKeyword)))
    .filter((k) => k && k.length <= 80 && k.split(" ").length <= 10)
    .slice(0, MAX_KEYWORDS);
  if (list.length === 0) throw new Error("There are no keywords to look up.");

  // Ask for 24 months so last year's same month is always there.
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 24, 1));
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const ym = (d: Date) => ({ year: d.getUTCFullYear(), month: MONTH_INDEX[d.getUTCMonth()] });

  let lastError: Error | null = null;
  for (const conn of conns) {
    const connCustomers = parseAdsCustomers(conn.metadataJson);
    const customerId =
      digits(opts.customerId) ||
      digits(process.env.GOOGLE_ADS_CUSTOMER_ID) ||
      connCustomers[0] ||
      status.activeCustomerId ||
      "";
    if (!customerId) continue;

    const loginId =
      digits(opts.loginCustomerId) ||
      digits(process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID);

    try {
      const accessToken = await getFreshGoogleAccessToken(conn.id);
      const res = await fetch(
        `https://googleads.googleapis.com/${API_VERSION}/customers/${customerId}:generateKeywordHistoricalMetrics`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
            ...(process.env.GOOGLE_ADS_DEVELOPER_TOKEN
              ? { "developer-token": process.env.GOOGLE_ADS_DEVELOPER_TOKEN }
              : {}),
            ...(loginId ? { "login-customer-id": loginId } : {}),
          },
          body: JSON.stringify({
            keywords: list,
            language: `languageConstants/${LANGUAGE_IDS[opts.language] ?? LANGUAGE_IDS.en}`,
            geoTargetConstants: [`geoTargetConstants/${geo.id}`],
            keywordPlanNetwork: "GOOGLE_SEARCH",
            historicalMetricsOptions: { yearMonthRange: { start: ym(from), end: ym(to) } },
          }),
          signal: AbortSignal.timeout(45_000),
        }
      );
      const text = await res.text();
      if (!res.ok) {
        if (res.status === 401) {
          await prisma.sourceConnection
            .update({ where: { id: conn.id }, data: { status: "NEEDS_RECONNECT" } })
            .catch(() => null);
        }
        lastError = new Error(explainAdsError(res.status, text));
        continue;
      }
      const rows = mapAdsResults(
        (JSON.parse(text) as { results?: AdsResult[] }).results ?? [],
        list
      );
      return { rows, bucketed: looksBucketed(rows) };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error("Google Ads request failed.");
    }
  }
  throw lastError ?? new Error("Google Ads isn't ready.");
}
