import { prisma } from "@/lib/db";

/**
 * Live Chrome UX Report (CrUX) API Connector (PRD §4.8)
 * Zero user OAuth required — uses a single Google Cloud CRUX_API_KEY.
 */

export async function fetchAndStoreLiveCrux(params: {
  siteId: string;
  hostname: string;
  apiKey?: string;
}): Promise<{
  stored: Array<{ formFactor: string; lcpMs: number; inpMs: number; cls: number }>;
  note?: string;
}> {
  const key = params.apiKey || process.env.CRUX_API_KEY;
  if (!key) {
    throw new Error(
      "CRUX_API_KEY is not configured in .env. Add a Google Cloud API key with Chrome UX Report API enabled."
    );
  }

  const origin = params.hostname.startsWith("http")
    ? params.hostname.replace(/\/$/, "")
    : `https://${params.hostname}`;
  const today = new Date().toISOString().slice(0, 10);

  const stored: Array<{ formFactor: string; lcpMs: number; inpMs: number; cls: number }> =
    [];

  for (const formFactor of ["PHONE", "DESKTOP"] as const) {
    const res = await fetch(
      `https://chromeuxreport.googleapis.com/v1/records:queryRecord?key=${encodeURIComponent(
        key
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ origin, formFactor }),
      }
    );

    if (res.status === 404) {
      continue; // Origin does not have sufficient CrUX field data yet
    }
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`CrUX API error (${res.status}): ${txt.slice(0, 180)}`);
    }

    const json = (await res.json()) as {
      record?: {
        metrics?: {
          largest_contentful_paint?: { percentiles?: { p75?: number } };
          interaction_to_next_paint?: { percentiles?: { p75?: number } };
          cumulative_layout_shift?: { percentiles?: { p75?: string | number } };
        };
      };
    };

    const m = json.record?.metrics;
    const lcpMs = Math.round(Number(m?.largest_contentful_paint?.percentiles?.p75 ?? 0));
    const inpMs = Math.round(Number(m?.interaction_to_next_paint?.percentiles?.p75 ?? 0));
    const cls = Number(m?.cumulative_layout_shift?.percentiles?.p75 ?? 0);

    await prisma.cruxMetricFact.upsert({
      where: {
        siteId_date_formFactor: {
          siteId: params.siteId,
          date: today,
          formFactor,
        },
      },
      update: { lcpMs, inpMs, cls, originFallback: true, collectedAt: new Date() },
      create: {
        siteId: params.siteId,
        date: today,
        formFactor,
        lcpMs,
        inpMs,
        cls,
        originFallback: true,
      },
    });

    stored.push({ formFactor, lcpMs, inpMs, cls });
  }

  return {
    stored,
    note:
      stored.length === 0
        ? `No CrUX field data available yet for ${origin} (low-traffic origin).`
        : undefined,
  };
}
