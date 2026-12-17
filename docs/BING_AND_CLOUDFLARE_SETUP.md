# Bing Webmaster Tools & Cloudflare Setup

## Bing Webmaster Tools
Vyuh supports both **1-Click OAuth 2.0** and **API Key** connections in `/connect`:
- **OAuth Env Vars:** `BING_CLIENT_ID`, `BING_CLIENT_SECRET`, `BING_REDIRECT_URI` (defaults to `${NEXT_PUBLIC_APP_URL}/api/auth/bing/callback`).
- **Scope:** `webmaster.manage` (supports `GetUserSites`, `GetRankAndTrafficStats`, `GetCrawlStats`, and `SubmitUrl`).
- **Failover:** `withBingFailover` in `src/lib/connectors/credential-resolver.ts` prioritizes connections whose metadata matches the target property hostname and fails over across all healthy agency Bing connections.

## Cloudflare Zone & AI Crawler Analytics
- Users can connect a Cloudflare API Token (with Zone Read + Analytics Read permissions) in `/connect`, or request access via email delegation.
- Tokens are encrypted with AES-256-GCM (`APP_ENCRYPTION_KEY`) in `SourceConnection` (`provider: "CLOUDFLARE"`).
- `resolveCloudflareTokenForSite` resolves the matching zone ID and API token for live GraphQL analytics via `cloudflare_zone_analytics`.
