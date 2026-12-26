# Architecture & Implementation Decisions

## 1. Zero-Migration OAuth 2.1 Storage in `SourceConnection` & `McpSession`
- **Decision:** Store OAuth 2.1 dynamic clients (`VYUH_OAUTH_CLIENT`), short-lived single-use authorization codes (`VYUH_OAUTH_CODE`), and rotating refresh tokens (`VYUH_OAUTH_REFRESH`) inside the existing `SourceConnection` table using SHA-256 `tokenEncryptedRef` hashes and AES-256-GCM `encryptedCredentials`, paired with `McpSession` for bearer access tokens.
- **Why:** Avoids requiring a live `prisma db push` migration on production Supabase prior to deploying to Vercel, while preserving full encryption at rest and SHA-256 token lookup.

## 2. Single-Authorization Remote MCP (`/mcp`)
- **Decision:** Expose `/mcp` (and `/api/mcp` alias) using Streamable HTTP JSON-RPC 2.0 with standard OAuth 2.1 (`PKCE S256`, RFC 7591 Dynamic Client Registration, RFC 8414 Authorization Server Metadata, RFC 9728 Protected Resource Metadata).
- **Why:** Claude Desktop, Claude Web, and Claude Code natively authenticate against `/mcp` via OAuth 2.1 discovery. Users already signed in to Vyuh experience zero extra consent screens, and signed-out users see one standard Vyuh login screen. Upstream Google, Bing, and Cloudflare OAuth tokens never leave Vyuh.

## 3. Property-First Multi-Account Credential Resolver & Failover
- **Decision:** Group stored authorizations by agency (`orgId`) and resolve credentials at call time in `src/lib/connectors/credential-resolver.ts`.
- **Ranking:** Google Search Console candidates rank `siteOwner > siteFullUser > siteRestrictedUser > siteUnverifiedUser`, falling back across other healthy agency connections on `401`, `403`, or `429` quota errors and marking expired tokens `NEEDS_RECONNECT`.

## 4. Known Deferred / Unimplemented Items
- **Warehouse / Queue / KMS:** Analytics data remains in PostgreSQL via Prisma (no separate ClickHouse/BigQuery warehouse or BullMQ worker queue yet), and encryption uses `APP_ENCRYPTION_KEY` AES-256-GCM rather than an external KMS.
- **GSC Sitemaps Submit Scope:** Currently Google OAuth requests `webmasters.readonly`; submitting sitemaps via `gsc_sitemaps(action="submit")` requires upgrading the Google OAuth scope to `https://www.googleapis.com/auth/webmasters` in `src/lib/connectors/google.ts`.

## 5. Project timeline: live history, not longer storage
- **Decision:** Reports read their daily series live from Search Console (up to 16 months, cached for an hour) through `src/lib/connectors/gsc-history.ts`, and fall back to stored rows when Google can't be reached.
- **Why:** Stored query and page rows are pruned after 45 days, so any longer scoped report was showing missing days as zeros. One scoped API call returns the whole history, so nothing needs to be stored for longer.

## 6. Impact is measured against untouched pages
- **Decision:** `src/lib/semantic/impact-model.ts` compares changed pages with pages no recorded work touched, over equal whole-week windows, and needs the gap to exceed the pages' usual weekly wobble. It replaces the raw before/after verdict everywhere, including `report_manage get_insights`.
- **Why:** A raw before/after blamed the work for seasonality, demand and Google updates. This is still a comparison, not proof of cause, and the wording says so.
- **Limits:** Work logged without pages or queries on a whole-site report can only get a plain before/after.

## 7. Keyword demand without a migration
- **Decision:** One JSON document per site in `SourceConnection` (`VYUH_KEYWORD_DEMAND`), like client rules. The Ads login is its own `GOOGLE_ADS` connection.
- **Why:** No `prisma db push` before deploying, and nobody sharing only Search Console is asked for Ads access.

## 8. Google updates list
- **Decision:** `src/lib/semantic/google-updates.ts` holds rollout start and end dates from the Search Status Dashboard. Check it monthly. Google now pre-announces core updates, so a dashboard row's date can be the announcement, not the rollout.
