export const INSIGHT_SLUGS = [
  "striking-distance",
  "low-ctr",
  "cannibalization",
  "content-decay",
  "google-updates",
  "core-web-vitals",
  "trending-pages",
  "flat-traffic",
  "heatmap",
  "performance-audit",
  "not-found-pages",
  "seo-tests",
  "seasonal-festive",
] as const;

export type InsightSlug = (typeof INSIGHT_SLUGS)[number];

export interface InsightMeta {
  slug: InsightSlug;
  title: string;
  shortTitle: string;
  subtitle: string;
  description: string;
  exportDataset:
    | "striking_distance"
    | "low_ctr"
    | "cannibalization"
    | "content_decay"
    | "google_updates"
    | "cwv"
    | "trending_pages"
    | "flat_traffic"
    | "heatmap"
    | "pages_by_month"
    | "not_found_pages"
    | "seo_tests"
    | "seasonal_festive";
}

export const INSIGHT_META: Record<InsightSlug, InsightMeta> = {
  "striking-distance": {
    slug: "striking-distance",
    title: "Striking distance",
    shortTitle: "Striking distance",
    subtitle: "Keywords close to the top (pos 4–20)",
    description:
      "Queries ranking just below the top spots where a small climb unlocks meaningful incremental clicks.",
    exportDataset: "striking_distance",
  },
  "low-ctr": {
    slug: "low-ctr",
    title: "Low CTR for position",
    shortTitle: "Low CTR",
    subtitle: "Fewer clicks than the position earns",
    description:
      "Queries ranking on page one whose click-through rate trails the expected curve for their position.",
    exportDataset: "low_ctr",
  },
  cannibalization: {
    slug: "cannibalization",
    title: "Cannibalization",
    shortTitle: "Cannibalization",
    subtitle: "Pages splitting one keyword intent",
    description:
      "Canonical mismatches and overlapping pages competing for the same search demand.",
    exportDataset: "cannibalization",
  },
  "content-decay": {
    slug: "content-decay",
    title: "Content decay",
    shortTitle: "Content decay",
    subtitle: "Pages losing clicks over time",
    description:
      "Pages whose recent search clicks have fallen materially below their prior peak performance.",
    exportDataset: "content_decay",
  },
  "google-updates": {
    slug: "google-updates",
    title: "Google update impact",
    shortTitle: "Google updates",
    subtitle: "What each core update changed",
    description:
      "Before-and-after performance around logged Google algorithm rollouts plus the unified site changes feed.",
    exportDataset: "google_updates",
  },
  "core-web-vitals": {
    slug: "core-web-vitals",
    title: "Core Web Vitals",
    shortTitle: "Core Web Vitals",
    subtitle: "Speed and stability from real users",
    description:
      "Field LCP, INP, and CLS from the Chrome UX Report (CrUX) with transparent origin-fallback labeling.",
    exportDataset: "cwv",
  },
  "trending-pages": {
    slug: "trending-pages",
    title: "Trending pages",
    shortTitle: "Trending pages",
    subtitle: "Pages gaining on the days before",
    description:
      "Landing pages with meaningful click growth vs the prior comparison window, with inline trend sparklines.",
    exportDataset: "trending_pages",
  },
  "flat-traffic": {
    slug: "flat-traffic",
    title: "Flat traffic",
    shortTitle: "Flat traffic",
    subtitle: "Pages holding steady within a tight band",
    description:
      "Stable earners and stalled pages whose clicks stayed within a narrow variance band period over period.",
    exportDataset: "flat_traffic",
  },
  heatmap: {
    slug: "heatmap",
    title: "Performance heatmap",
    shortTitle: "Heatmap",
    subtitle: "Every day at a glance & weekday patterns",
    description:
      "Daily calendar intensity, weekday demand distribution, and top-performing single days.",
    exportDataset: "heatmap",
  },
  "performance-audit": {
    slug: "performance-audit",
    title: "Pages by month",
    shortTitle: "Pages by month",
    subtitle: "Every page, month by month",
    description:
      "Multi-month reverse-chronological performance matrix combining GSC clicks/impressions with GA4 sessions.",
    exportDataset: "pages_by_month",
  },
  "not-found-pages": {
    slug: "not-found-pages",
    title: "404 & AI-referred URLs",
    shortTitle: "404 & AI URLs",
    subtitle: "Broken links & AI assistant referrals",
    description:
      "404 landing pages from GA4, failed URL inspections from GSC, Bing 404s, and AI assistant referral traffic.",
    exportDataset: "not_found_pages",
  },
  "seo-tests": {
    slug: "seo-tests",
    title: "SEO tests",
    shortTitle: "SEO tests",
    subtitle: "Did a change actually work?",
    description:
      "Log SEO experiments with tested URL cohorts and measure before-vs-after GSC and GA4 impact.",
    exportDataset: "seo_tests",
  },
  "seasonal-festive": {
    slug: "seasonal-festive",
    title: "Seasonal & festive impact",
    shortTitle: "Seasonal & festive",
    subtitle: "Separate festive surges & seasonal lulls from SEO drops",
    description:
      "Historical seasonality index and India + Global festive window impact (Diwali, Holi, Navratri, BFCM, Year-End) with AI-ready interpretation.",
    exportDataset: "seasonal_festive",
  },
};

export function isValidInsightSlug(slug: string): slug is InsightSlug {
  return (INSIGHT_SLUGS as readonly string[]).includes(slug);
}
