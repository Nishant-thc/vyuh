# Cloudflare Zero Trust Access Configuration Guide (O+ SEO Hub)

When O+ SEO Hub (`NEXT_PUBLIC_APP_URL`) is fronted by **Cloudflare Zero Trust Access** with a catch-all interactive email OTP policy, Cloudflare Access intercepts:

1. **External client email links** (`/client-connect/*` and `/share/*`) — external property owners and client stakeholders are trapped behind the agency's Cloudflare Access email login screen.
2. **Automated server-to-server & connector requests** (`/api/cron/sync`, `/api/ingest/logs`, connectivity probes, and custom email relays) — receiving an HTTP `302` redirect to `*.cloudflareaccess.com` or an HTML login interstitial instead of JSON.
3. **Claude Remote MCP & OAuth callbacks** (`/api/mcp`, `/.well-known/oauth-authorization-server`, `/api/auth/google/callback`, `/api/auth/bing/callback`) — Claude Cloud cannot complete an interactive email OTP flow.

---

## 1. Create a Cloudflare Access Service Token (Server-to-Server Auth)

For automated requests (scheduled cron syncs, Cloudflare Worker log drains, and connectivity checks):

1. Open **Cloudflare Zero Trust Dashboard → Access → Service Auth → Service Tokens**.
2. Click **Create Service Token** (e.g., `O+ SEO Hub Backend & Workers`).
3. Copy the generated **Client ID** and **Client Secret** (shown once) and store them in your deployment secret manager / `.env`:

```env
CF_ACCESS_CLIENT_ID="<your-client-id>.access"
CF_ACCESS_CLIENT_SECRET="<your-client-secret>"
```

4. O+ automatically attaches `CF-Access-Client-Id` and `CF-Access-Client-Secret` headers on server-to-server requests (connectivity checks in `src/lib/connectivity.ts`, custom email relays in `src/lib/services/email.ts`, and the generated Cloudflare Worker log-drain snippets).

---

## 2. Recommended Cloudflare Access Application & Path Policies

Keep your primary agency dashboard protected by your interactive **Allow** policy (agency emails / Google Workspace SSO), and add scoped **Bypass** or **Service Auth** Self-Hosted Applications for the exact paths below — all of which enforce strong cryptographic/OAuth authentication at the O+ application layer:

| Path | Policy Action | Why it is safe & required |
| --- | --- | --- |
| `/client-connect/*` | **Bypass** (Everyone) | Used in client Cloudflare invite emails. Protected by single-use 36-char random hex token (`tokenEncryptedRef`) with 14-day expiry; no agency data is exposed. Also whitelisted in `src/middleware.ts`. |
| `/share/*` | **Bypass** (Everyone) | Read-only Client Portal links emailed to stakeholders. Protected by revocable, expiring `ShareLink` tokens scoped to one client snapshot; all views are audit-logged. |
| `/.well-known/oauth-authorization-server` | **Bypass** (Everyone) | Public RFC 8414 OAuth 2.1 metadata required by Claude Remote MCP Connectors before sign-in. |
| `/api/mcp` | **Bypass** (Everyone) or **Service Auth** | Enforces strict per-user OAuth 2.1 Bearer tokens (`McpSession`), per-client RBAC, and immediate `401` rejection for revoked users server-side. Must be reachable by Claude Cloud without an interactive email OTP. |
| `/api/auth/google/callback` & `/api/auth/bing/callback` | **Bypass** (Everyone) | OAuth 2.0 redirect callbacks verified by `httpOnly` CSRF `state` cookie. |
| `/api/cron/sync` | **Service Auth** (Service Token) | Automated 4-hour sync trigger. Protected by both Cloudflare Service Token and `Authorization: Bearer $CRON_SECRET`. |
| `/api/ingest/logs` | **Service Auth** (Service Token) | Cloudflare Worker / server log drain. Protected by both Cloudflare Service Token and `X-OPlus-Ingest-Key` / `X-OPlus-Org-Ingest-Key`. |

> **Alternative (Maximum Isolation):** If your Zero Trust policy prohibits path-level Bypass rules on the internal agency hostname, point a second public hostname (e.g., `portal.yourdomain.com`) to the same deployment without Cloudflare Access and set:
> ```env
> CLIENT_PORTAL_BASE_URL="https://portal.yourdomain.com"
> ```
> O+ will automatically use `CLIENT_PORTAL_BASE_URL` for all emailed `/client-connect/[token]` and `/share/[token]` links while keeping `NEXT_PUBLIC_APP_URL` strictly behind Cloudflare Access.

---

## 3. Transactional Email Provider Setup (Resend)

O+ dispatches client emails directly from `src/lib/services/email.ts` to `https://api.resend.com/emails` with **zero loopback HTTP calls** to `NEXT_PUBLIC_APP_URL`:

```env
RESEND_API_KEY="re_xxxxxxxxxxxxxxxxx"
EMAIL_FROM="O+ SEO Hub <reports@yourdomain.com>"
```

- Verify your sending domain (`yourdomain.com`) in **Resend → Domains** (SPF/DKIM DNS records in Cloudflare DNS). Note that Resend's sandbox `onboarding@resend.dev` sender can only deliver to your own Resend account email and returns HTTP `422` for external client recipients.
- Never proxy `api.resend.com` through a Cloudflare Access-protected hostname without attaching `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET`.

---

## 4. Verification Checklist

1. **Run the CLI connectivity check:**
   ```bash
   npm run check:connectivity
   ```
   Verify `Remote MCP & OAuth Metadata` reports `CONNECTED` (and does **not** report `Blocked by Cloudflare Access interactive email login`).

2. **Verify Bypass on public token & MCP endpoints (should NOT return `302` to `*.cloudflareaccess.com`):**
   ```bash
   curl -i https://seo.yourdomain.com/.well-known/oauth-authorization-server
   curl -i https://seo.yourdomain.com/api/mcp
   curl -i https://seo.yourdomain.com/client-connect/test-invalid-token
   ```
   - `/.well-known/oauth-authorization-server` and `/api/mcp` should return `HTTP 200` JSON.
   - `/client-connect/test-invalid-token` should return the O+ "Request Link Invalid or Expired" page (NOT a `302` redirect to `*.cloudflareaccess.com` or `/signup`).

3. **Verify Service Auth on automated endpoints:**
   ```bash
   curl -i -X POST https://seo.yourdomain.com/api/cron/sync \
     -H "Authorization: Bearer $CRON_SECRET" \
     -H "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \
     -H "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET"
   ```
