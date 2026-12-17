# Vyuh OAuth 2.1 Remote MCP & Multi-Account Failover Build Report

## 1. Delivered Capabilities
- **OAuth 2.1 Authorization Server & Remote `/mcp` (`src/lib/mcp/oauth21.ts`, `src/lib/mcp/handler.ts`, `src/app/mcp/route.ts`):**
  - RFC 8414 (`/.well-known/oauth-authorization-server`) and RFC 9728 (`/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/mcp`) discovery metadata.
  - RFC 7591 Dynamic Client Registration (`/api/oauth/register`).
  - PKCE S256 authorization code flow (`/api/oauth/authorize`, `/api/oauth/token`) with silent refresh token rotation and RFC 7009 revocation (`/api/oauth/revoke`).
  - Single-authorization UX: already-signed-in users authorize immediately; signed-out users complete one standard Vyuh login (`/login?next=...`). Zero URL-embedded keys and zero upstream Google/Bing/Cloudflare OAuth prompts.
- **Multi-Account Agency Credential Resolver & Failover (`src/lib/connectors/credential-resolver.ts`):**
  - Ranks Google Search Console candidates by permission level (`siteOwner > siteFullUser > siteRestrictedUser > siteUnverifiedUser`), fails over on `401`/`403`/`429`, and marks invalid credentials `NEEDS_RECONNECT`.
  - Supports multi-account Bing (OAuth + API key) and Cloudflare API token resolution.
- **Official API Parity MCP Tools (`src/lib/mcp/live-tools.ts`, `src/lib/mcp/registry.ts`):**
  - `gsc_live_query`, `gsc_inspect_url`, `gsc_sitemaps`, `ga4_live_report`, `cloudflare_zone_analytics`, `bing_submit_url`, and `manage_annotations` with SSRF host validation (`assertUrlMatchesSite`) and `AuditEvent` logging.

## 2. Verification Results
- `npm run typecheck` (`tsc --noEmit`): Passed (exit code 0).
- `npm run build` (`prisma generate && next build`): Passed (exit code 0, all 39 static/dynamic routes compiled).
- `npx vitest run tests/vyuh-oauth-and-failover.test.ts tests/mcp-security.test.ts`: Passed (2 test files, 9 tests passing).
