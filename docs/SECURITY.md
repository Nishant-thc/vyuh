# Vyuh Security & Tenant Isolation

## 1. Authentication & OAuth 2.1 (`/mcp`)
- **PKCE S256 Only:** Plain PKCE is rejected; all OAuth authorization requests require `code_challenge_method=S256` and verified SHA-256 code verifiers (`src/lib/mcp/oauth21.ts`).
- **Single-Use Authorization Codes:** Codes expire in 5 minutes and are atomically consumed on first exchange.
- **Rotating Refresh Tokens:** Every refresh rotation revokes the prior refresh token and issues a new pair.
- **Redirect URI Allowlist:** Restricted to official Claude callbacks (`https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback`) and local loopback (`http://localhost`, `http://127.0.0.1`).
- **Zero URL Secrets:** No API keys or connector tokens appear in MCP URLs.

## 2. Upstream Credential Isolation
- Google, Bing, and Cloudflare credentials are encrypted at rest with AES-256-GCM (`APP_ENCRYPTION_KEY`) in `SourceConnection`.
- Upstream OAuth tokens are never returned to MCP clients or client-side React bundles.

## 3. Server-Side RBAC & SSRF Protection
- Every MCP tool call enforces `assertActiveUser`, `assertSiteAccess`, and `assertClientAccess` (`src/lib/auth/rbac.ts`).
- `gsc_inspect_url` and `bing_submit_url` enforce `assertUrlMatchesSite` (`src/lib/mcp/live-tools.ts`), rejecting cross-domain URLs and private/metadata IPs (`169.254.169.254`, etc.).
- Every live tool execution writes an `AuditEvent` record.
