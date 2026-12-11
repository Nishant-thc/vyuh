/**
 * Pre-Made Template Parser & Auto-Filler for O+ AI Analyst
 * Supports CSV, TSV, Markdown tables, and text templates uploaded directly in the chat.
 * Reverse-engineers requested columns and populates them strictly with verified platform data.
 */

export interface UploadedTemplate {
  name: string;
  content: string;
}

export interface PopulatedTemplateTable {
  title: string;
  columns: string[];
  rows: string[][];
  matchedColumns: string[];
  notes: string;
}

export interface TemplateDataPool {
  clientName: string;
  hostname: string;
  dateRange: string;
  headline: {
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
    clicksDeltaPct: number;
  };
  queries: Array<{
    query: string;
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    clicksDeltaPct: number;
  }>;
  pages: Array<{
    pageUrl: string;
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    clicksDeltaPct: number;
  }>;
  ga4Channels: Array<{
    channel: string;
    sourceMedium: string;
    sessions: number;
    keyEvents: number;
    deltaPct: number;
  }>;
  ga4LandingPages: Array<{
    pagePath: string;
    pageTitle: string;
    sessions: number;
    keyEvents: number;
  }>;
  bingSummary?: {
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
    inIndex: number;
  };
  decayPages: Array<{
    pageUrl: string;
    peakClicks: number;
    recentClicks: number;
    lostClicks: number;
    decayPct: number;
  }>;
  strikingQueries: Array<{
    query: string;
    position: number;
    impressions: number;
    clicks: number;
    estGain: number;
  }>;
}

function parseTemplateHeaders(content: string): string[] {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));

  if (lines.length === 0) return [];

  // Markdown pipe table header: | Col A | Col B |
  const mdRow = lines.find((l) => l.includes("|") && !/^\|?[\s:-]+\|/.test(l));
  if (mdRow) {
    return mdRow
      .split("|")
      .map((c) => c.trim())
      .filter(Boolean);
  }

  // TSV or CSV header
  const first = lines[0];
  const delimiter = first.includes("\t") ? "\t" : ",";
  return first
    .split(delimiter)
    .map((c) => c.replace(/^"|"$/g, "").trim())
    .filter(Boolean);
}

export function populateUploadedTemplate(
  template: UploadedTemplate,
  pool: TemplateDataPool
): PopulatedTemplateTable {
  const rawCols = parseTemplateHeaders(template.content);
  const columns =
    rawCols.length >= 2
      ? rawCols
      : ["Metric / Item", "Clicks", "Impressions", "CTR", "Position", "Change (%)"];

  const lowerCols = columns.map((c) => c.toLowerCase());
  const isPageTemplate = lowerCols.some((c) =>
    /page|url|landing|path/.test(c)
  );
  const isChannelTemplate = lowerCols.some((c) =>
    /channel|source|medium|ga4|session/.test(c)
  ) && !isPageTemplate;
  const isDecayTemplate = lowerCols.some((c) =>
    /decay|lost|peak|drop/.test(c)
  );
  const isStrikingTemplate = lowerCols.some((c) =>
    /striking|opportunity|potential|incremental/.test(c)
  );

  // Lookup GA4 sessions by path for cross-source enrichment
  const ga4ByPath = new Map<string, { sessions: number; keyEvents: number; title: string }>();
  for (const lp of pool.ga4LandingPages) {
    const existing = ga4ByPath.get(lp.pagePath) ?? { sessions: 0, keyEvents: 0, title: lp.pageTitle };
    existing.sessions += lp.sessions;
    existing.keyEvents += lp.keyEvents;
    ga4ByPath.set(lp.pagePath, existing);
  }

  const rows: string[][] = [];
  let sourceUsed = "GSC Top Queries";

  if (isDecayTemplate && pool.decayPages.length > 0) {
    sourceUsed = "Content Decay Report";
    for (const d of pool.decayPages.slice(0, 50)) {
      rows.push(
        columns.map((col) => {
          const c = col.toLowerCase();
          if (/page|url|path|item/.test(c)) return d.pageUrl;
          if (/peak|prev|baseline/.test(c)) return String(d.peakClicks);
          if (/recent|current|click/.test(c)) return String(d.recentClicks);
          if (/lost|drop/.test(c)) return String(d.lostClicks);
          if (/change|delta|decay|%/.test(c)) return `-${d.decayPct.toFixed(1)}%`;
          if (/action|recommend|note|rca/.test(c)) return "Refresh content, internal links & title/meta";
          return "—";
        })
      );
    }
  } else if (isStrikingTemplate && pool.strikingQueries.length > 0) {
    sourceUsed = "Striking Distance Opportunities";
    for (const s of pool.strikingQueries.slice(0, 50)) {
      rows.push(
        columns.map((col) => {
          const c = col.toLowerCase();
          if (/query|keyword|term|item/.test(c)) return s.query;
          if (/pos|rank/.test(c)) return s.position.toFixed(1);
          if (/impr/.test(c)) return String(s.impressions);
          if (/potential|gain|inc|est/.test(c)) return `+${s.estGain}`;
          if (/click/.test(c)) return String(s.clicks);
          if (/action|recommend|priority|note/.test(c)) return "Optimize on-page relevance to push into Top 3";
          return "—";
        })
      );
    }
  } else if (isChannelTemplate && pool.ga4Channels.length > 0) {
    sourceUsed = "GA4 Traffic Acquisition";
    for (const ch of pool.ga4Channels.slice(0, 50)) {
      rows.push(
        columns.map((col) => {
          const c = col.toLowerCase();
          if (/source|medium/.test(c)) return ch.sourceMedium;
          if (/channel|group|item/.test(c)) return ch.channel;
          if (/session|visit|traffic/.test(c)) return String(ch.sessions);
          if (/event|conv|goal/.test(c)) return String(ch.keyEvents);
          if (/change|delta|%/.test(c)) return `${ch.deltaPct >= 0 ? "+" : ""}${ch.deltaPct.toFixed(1)}%`;
          if (/client|site/.test(c)) return pool.clientName;
          if (/date|period/.test(c)) return pool.dateRange;
          return "—";
        })
      );
    }
  } else if (isPageTemplate && pool.pages.length > 0) {
    sourceUsed = "GSC Top Pages + GA4 Landing Pages";
    for (const p of pool.pages.slice(0, 50)) {
      const path = p.pageUrl.replace(/^https?:\/\/[^/]+/, "") || "/";
      const ga = ga4ByPath.get(path);
      rows.push(
        columns.map((col) => {
          const c = col.toLowerCase();
          if (/title/.test(c)) return ga?.title ?? "—";
          if (/page|url|path|landing|item/.test(c)) return p.pageUrl;
          if (/session/.test(c)) return String(ga?.sessions ?? 0);
          if (/event|conv/.test(c)) return String(ga?.keyEvents ?? 0);
          if (/click/.test(c)) return String(p.clicks);
          if (/impr/.test(c)) return String(p.impressions);
          if (/ctr/.test(c)) return `${(p.ctr * 100).toFixed(2)}%`;
          if (/pos|rank/.test(c)) return p.position.toFixed(1);
          if (/change|delta|%/.test(c)) return `${p.clicksDeltaPct >= 0 ? "+" : ""}${p.clicksDeltaPct.toFixed(1)}%`;
          if (/bing/.test(c)) return String(pool.bingSummary?.clicks ?? 0);
          if (/date|period/.test(c)) return pool.dateRange;
          if (/client|site/.test(c)) return pool.clientName;
          if (/status|priority|action|note/.test(c)) {
            return p.clicksDeltaPct < -15 ? "Investigate decline" : p.clicksDeltaPct > 15 ? "Growing" : "Stable";
          }
          return "—";
        })
      );
    }
  } else {
    // Default: Top Queries or Executive Summary rows
    sourceUsed = "GSC Top Queries";
    for (const q of pool.queries.slice(0, 50)) {
      rows.push(
        columns.map((col) => {
          const c = col.toLowerCase();
          if (/query|keyword|term|metric|item/.test(c)) return q.query;
          if (/click/.test(c)) return String(q.clicks);
          if (/impr/.test(c)) return String(q.impressions);
          if (/ctr/.test(c)) return `${(q.ctr * 100).toFixed(2)}%`;
          if (/pos|rank/.test(c)) return q.position.toFixed(1);
          if (/change|delta|%/.test(c)) return `${q.clicksDeltaPct >= 0 ? "+" : ""}${q.clicksDeltaPct.toFixed(1)}%`;
          if (/bing/.test(c)) return String(pool.bingSummary?.clicks ?? 0);
          if (/date|period/.test(c)) return pool.dateRange;
          if (/client|site/.test(c)) return pool.clientName;
          if (/action|recommend|note|status/.test(c)) {
            return q.position >= 4 && q.position <= 15
              ? "Striking distance — optimize for Top 3"
              : q.clicksDeltaPct < -15
                ? "Declining — check SERP & content"
                : "Monitor";
          }
          return "—";
        })
      );
    }
  }

  return {
    title: `${template.name.replace(/\.[^.]+$/, "")} — Filled (${pool.clientName})`,
    columns,
    rows,
    matchedColumns: columns,
    notes: `Auto-mapped ${columns.length} columns from "${template.name}" using live ${sourceUsed} (${pool.dateRange}).`,
  };
}
