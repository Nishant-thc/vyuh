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
