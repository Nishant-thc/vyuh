# O+ Phase 0 & Phase 1 QA Report

**Date:** 30 November 2026 | **PRD Baseline:** [PRD.md](./PRD.md) (v1.2 — MCP-First, API-Private)

---

## 1. Delivered Vertical Slices
- **Phase 0 Foundation:** Technical Plan & ERD ([TECHNICAL_PLAN.md](./TECHNICAL_PLAN.md)), Requirement-to-Implementation Matrix ([IMPLEMENTATION_MATRIX.md](./IMPLEMENTATION_MATRIX.md)), Next.js 15 + TypeScript + Tailwind + Prisma schema (`prisma/schema.prisma`), RBAC permission guard (`src/lib/auth/rbac.ts`), feature flags (`src/lib/feature-flags.ts`), and audit logging (`src/lib/audit.ts`).
- **Canonical Semantic & Metric Layer (`src/lib/semantic/`):**
  - Impression-weighted average position (`positionSum / impressions`), CTR, period deltas.
  - Authoritative GSC totals stored separately from query rows with explicit hidden/anonymised query gap.
  - Latest 3 days marked `isProvisional: true`, visually shaded on daily trend charts, and excluded from headline totals and alerts by default.
  - Branded/non-branded classification and first-match-wins keyword buckets.
  - Striking Distance & Content Decay detection engines.
  - Release Gate 1 reconciliation check (`reconcileTotals`, 1% tolerance) and idempotent sync service (`src/lib/services/sync.ts`).
- **O+ Web Application Surfaces:**
  - Portfolio Overview (`/`) with attention sorting, pinned sites, sync health, and open alerts.
  - Site Workspace (`/sites/[siteId]`) with daily Recharts trend + provisional shading, branded split, hidden-term gap, keyword buckets, top queries, top pages, URL inspections, and annotations.
  - Insights (`/insights`) with Striking Distance and Content Decay reports.
  - Alerts (`/alerts`) with Open/Resolve/Dismiss lifecycle actions.
  - Brand Presence (`/brand-presence`, feature-flagged) with GBP locations, coverage start date, versioned O+ sentiment & rating–sentiment disagreement flags, and SERP-only Social Intelligence with candidate verification.
  - MCP & AI Hub (`/mcp-hub`) with personal OAuth token issuance/revocation, live JSON-RPC tool tester, Pending Approval Queue, 10 tool groups, 6 predefined prompts, and MCP audit log.
  - Admin & Access Control (`/admin`) with user/client permission matrix, one-click `Revoke User + MCP`, source connections, and feature flags.
- **O+ Remote MCP Server (`/api/mcp` & `/.well-known/oauth-authorization-server`):**
  - Streamable HTTP JSON-RPC 2.0 endpoint invoking the internal authorised semantic layer directly (no public REST API wrapper).
  - Individual per-user OAuth Bearer token authentication, strict client/site isolation, instant revocation on user deactivation, 10 scoped tools (9 read-only + 1 approval-gated `propose_action`), 6 predefined prompts, and mandatory audit logging.

---

## 2. Verification Results
- **Automated Tests (`npm run test`):** 2 test suites, **11/11 tests passing**:
  - `tests/metrics.test.ts` (7 tests): weighted position, provisional-day exclusion, hidden-term gap, branded + first-match-wins buckets, striking distance, content decay, Release Gate 1 reconciliation.
  - `tests/mcp-security.test.ts` (4 tests): Account Manager Priya isolated to Nayara Energy only (403 on other clients), revoked user rejected (401), Owner full portfolio access, approval-gated `propose_action` leaves live records untouched and logs `AuditLog`.
- **Typecheck & Production Build:** Verified with `npm run typecheck` and `npm run build`.

---

## 3. Known Gaps, Source Limitations & Next Decisions
1. **Live Google OAuth & Scheduled Ingestion:** Demo workspace runs on clearly-labelled synthetic data (`isDemo: true`). Connecting live Google Search Console, GA4, and GBP properties requires configuring `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, Google API verification (especially `business.manage` for GBP), and deploying a background job runner (Trigger.dev / Inngest) on a 4-hour schedule.
2. **Production Database & Analytical Warehouse:** Local development uses SQLite (`file:./prisma/dev.db`) for zero-friction setup. Before onboarding production client volumes, switch Prisma to PostgreSQL (Supabase/Neon) and benchmark ClickHouse Cloud or BigQuery for high-volume `GscQueryFact` / `GscPageFact` storage.
3. **Interactive OAuth 2.1 Authorization Code UI:** `/.well-known/oauth-authorization-server` metadata and per-user Bearer token sessions are live; before connecting Claude Team/Enterprise in production, add the interactive OAuth 2.1 PKCE consent screen (`/api/oauth/authorize` & `/api/oauth/token`) behind an HTTPS:443 domain.
4. **Phase 2 Scope:** Remaining 10 insight reports (cannibalisation, low CTR, Google update impact, SEO tests, trending/flat pages, monthly XLSX audit, 404/AI landing URLs, CWV, heatmap), GA4/Bing/CrUX live connectors, and Slack/email alert delivery.
