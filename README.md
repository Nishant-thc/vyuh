# O+ SEO Hub — Agency SEO Intelligence & MCP-Native Data Platform

Built per [docs/PRD.md](./docs/PRD.md) (v1.2 — MCP-First, API-Private), [docs/TECHNICAL_PLAN.md](./docs/TECHNICAL_PLAN.md), and [docs/IMPLEMENTATION_MATRIX.md](./docs/IMPLEMENTATION_MATRIX.md).

## Architecture Overview
- **O+ as System of Record:** Connects to Google/Bing/SERP APIs, stores historical snapshots, computes canonical metrics, manages clients, RBAC permissions, alerts and reports.
- **Claude as Conversational Intelligence Interface:** Agency teams connect Claude to O+ via the **O+ Remote MCP Server** (`/api/mcp`) using individual per-user OAuth tokens (never shared agency credentials).
- **MCP-First, API-Private:** No standalone public REST API in MVP. Both the O+ Next.js web app and the Remote MCP Server invoke the exact same internal semantic/query layer (`src/lib/semantic/`).

## Local Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure environment (SQLite default for local dev)
cp .env.example .env

# 3. Generate Prisma client, push schema, and seed the clearly-labelled Demo Workspace
npm run db:generate
npm run db:push
npm run db:seed

# 4. Run automated tests (metrics, reconciliation, RBAC & MCP isolation)
npm run test

# 5. Start local dev server
npm run dev
```

Open `http://localhost:3005`. Use the **Active Identity** switcher in the top bar to test real server-side RBAC across:
- **Aarav Mehta (OWNER)** — Access to all 4 demo clients
- **Priya Nair (CONTRIBUTOR)** — Scoped strictly to **Nayara Energy (Demo)**
- **Rohan Kulkarni (CONTRIBUTOR)** — Scoped to **Aurelia Diagnostics** & **Veda Retail**
- **Vikram Rao (REVOKED)** — Demonstrates immediate UI & Remote MCP revocation

## Testing O+ Remote MCP Locally

Demo personal Bearer tokens (stored as SHA-256 hashes in `McpSession`):
- Owner (all clients): `oplus_mcp_demo_owner_aarav`
- Account Manager (Nayara Energy only): `oplus_mcp_demo_priya_nayara`
- Revoked user (401 rejected): `oplus_mcp_demo_revoked`

Example JSON-RPC call:
```bash
curl -X POST http://localhost:3005/api/mcp \
  -H "Authorization: Bearer oplus_mcp_demo_priya_nayara" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_authorized_clients","arguments":{"days":28}}}'
```

Or test interactively inside the UI at **`/mcp-hub`**.

## Production Deployment Notes
1. Switch `prisma/schema.prisma` datasource provider to `postgresql` and configure `DATABASE_URL` (Supabase/Neon).
2. Host behind HTTPS port 443 (`NEXT_PUBLIC_APP_URL="https://seo.yourdomain.com"`) so Claude's remote MCP connector infrastructure can reach `/api/mcp` and `/.well-known/oauth-authorization-server`.
3. Configure Google OAuth credentials (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) and KMS encryption key (`TOKEN_ENCRYPTION_KEY`) before enabling live source sync.
