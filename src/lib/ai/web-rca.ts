/**
 * Live Internet RCA Module for O+ Ollama AI Analyst
 * Fetches real-time external signals to explain traffic drops & anomalies:
 * 1. Official Google Search Status Dashboard (Core Updates, Spam Updates, Crawling/Indexing/Ranking incidents)
 * 2. Live Web Search snippets (DuckDuckGo Instant Answer API + Wikipedia OpenSearch) for competitor/industry RCA
 */

export interface GoogleSearchIncident {
  id: string;
  title: string;
  begin: string;
  end: string | null;
  statusImpact: string;
  summary: string;
  url: string;
}

export interface WebRcaSnippet {
  source: string;
  title: string;
  snippet: string;
  url: string;
}

export interface InternetRcaResult {
  fetchedAt: string;
  googleIncidents: GoogleSearchIncident[];
  webSnippets: WebRcaSnippet[];
  error?: string;
}

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "OPlusSEOHub-RCA/1.0 (+https://vyuh-sigma.vercel.app)",
        Accept: "application/json",
      },
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchGoogleSearchIncidents(
  lookbackDays = 90
): Promise<GoogleSearchIncident[]> {
  try {
    const res = await fetchWithTimeout(
      "https://status.search.google.com/incidents.json",
      4500
    );
    if (!res.ok) return [];
    const raw = (await res.json()) as Array<{
      id?: string;
      external_desc?: string;
      begin?: string;
      end?: string | null;
      status_impact?: string;
      uri?: string;
      most_recent_update?: { text?: string };
    }>;

    const cutoffMs = Date.now() - lookbackDays * 86_400_000;
    return raw
      .filter((item) => {
        const beginMs = item.begin ? Date.parse(item.begin) : 0;
        const endMs = item.end ? Date.parse(item.end) : Date.now();
        return beginMs >= cutoffMs || endMs >= cutoffMs;
      })
      .slice(0, 8)
      .map((item) => ({
        id: item.id ?? "incident",
        title: item.external_desc ?? "Google Search incident / update",
        begin: (item.begin ?? "").slice(0, 10),
        end: item.end ? item.end.slice(0, 10) : null,
        statusImpact: item.status_impact ?? "SERVICE_INFORMATION",
        summary: (item.most_recent_update?.text ?? "").slice(0, 260),
        url: item.uri
          ? `https://status.search.google.com/${item.uri.replace(/^\//, "")}`
          : "https://status.search.google.com/",
      }));
  } catch {
    return [];
  }
}

export async function searchWebForRca(query: string): Promise<WebRcaSnippet[]> {
  const snippets: WebRcaSnippet[] = [];
  const cleanQuery = query.trim().slice(0, 140);
  if (!cleanQuery) return snippets;

  // 1. DuckDuckGo Instant Answer API (fast, free, no API key required)
  try {
    const ddgRes = await fetchWithTimeout(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanQuery)}&format=json&no_html=1&skip_disambig=1`,
      4000
    );
    if (ddgRes.ok) {
      const ddg = (await ddgRes.json()) as {
        Heading?: string;
        AbstractText?: string;
        AbstractURL?: string;
        RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
      };
      if (ddg.AbstractText) {
        snippets.push({
          source: "DuckDuckGo Web",
          title: ddg.Heading || cleanQuery,
          snippet: ddg.AbstractText.slice(0, 300),
          url: ddg.AbstractURL || "https://duckduckgo.com",
        });
      }
      for (const topic of (ddg.RelatedTopics ?? []).slice(0, 3)) {
        if (topic.Text && topic.FirstURL) {
          snippets.push({
            source: "DuckDuckGo Web",
            title: topic.Text.split(" - ")[0]?.slice(0, 80) || cleanQuery,
            snippet: topic.Text.slice(0, 240),
            url: topic.FirstURL,
          });
        }
      }
    }
  } catch {
    // non-fatal
  }

  // 2. Wikipedia OpenSearch for entity/industry context if DDG returned sparse results
  if (snippets.length < 2) {
    try {
      const wikiRes = await fetchWithTimeout(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(
          cleanQuery
        )}&limit=3&namespace=0&format=json`,
        3500
      );
      if (wikiRes.ok) {
        const parsed = (await wikiRes.json()) as [string, string[], string[], string[]];
        const titles = parsed[1] ?? [];
        const descs = parsed[2] ?? [];
        const urls = parsed[3] ?? [];
        for (let i = 0; i < titles.length; i++) {
          if (titles[i] && urls[i]) {
            snippets.push({
              source: "Wikipedia",
              title: titles[i],
              snippet: descs[i] || `Reference article for ${titles[i]}`,
              url: urls[i],
            });
          }
        }
      }
    } catch {
      // non-fatal
    }
  }

  return snippets.slice(0, 5);
}

export async function fetchInternetRcaEvidence(params: {
  question: string;
  hostname: string;
  clientName: string;
  days: number;
}): Promise<InternetRcaResult> {
  const searchQuery =
    /update|algorithm|core|spam|drop|crash|decline|outage/i.test(params.question)
      ? `Google Search core update ranking volatility ${new Date().getUTCFullYear()}`
      : `${params.clientName} ${params.hostname} SEO search news`;

  const [googleIncidents, webSnippets] = await Promise.all([
    fetchGoogleSearchIncidents(Math.max(params.days, 90)),
    searchWebForRca(searchQuery),
  ]);

  return {
    fetchedAt: new Date().toISOString(),
    googleIncidents,
    webSnippets,
  };
}
