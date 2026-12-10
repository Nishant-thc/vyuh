export interface FeatureFlags {
  remoteMcp: boolean;
  gbpIntelligence: boolean;
  gbpSentiment: boolean;
  socialSerp: boolean;
  ga4BingCrux: boolean;
  crawlerLogs: boolean;
  clientPortal: boolean;
  inAppAiHelpers: boolean;
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value.toLowerCase() === "true" || value === "1";
}

export function getFeatureFlags(): FeatureFlags {
  return {
    remoteMcp: parseBool(process.env.FEATURE_REMOTE_MCP, true),
    gbpIntelligence: parseBool(process.env.FEATURE_GBP_INTELLIGENCE, true),
    gbpSentiment: parseBool(process.env.FEATURE_GBP_SENTIMENT, true),
    socialSerp: parseBool(process.env.FEATURE_SOCIAL_SERP, true),
    ga4BingCrux: parseBool(process.env.FEATURE_GA4_BING_CRUX, false),
    crawlerLogs: parseBool(process.env.FEATURE_CRAWLER_LOGS, false),
    clientPortal: parseBool(process.env.FEATURE_CLIENT_PORTAL, true),
    inAppAiHelpers: parseBool(process.env.FEATURE_IN_APP_AI_HELPERS, true),
  };
}
