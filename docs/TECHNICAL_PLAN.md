# O+ Technical Plan, Architecture, ERD & Feasibility Spike (Phase 0)

**Version:** 1.0 | **PRD Reference:** [PRD.md](./PRD.md) (v1.2 — MCP-First, API-Private)

---

## 1. System Architecture (MCP-First, API-Private)

O+ separates **data ingestion**, **canonical semantic querying**, **web presentation**, and **Remote MCP AI integration** while enforcing a single source of truth for metrics and permissions.

```mermaid
flowchart LR
    subgraph External["External Data Sources (Ingestion APIs)"]
        GSC["Google Search Console API<br/>(Search Analytics · Sitemaps · URL Inspection)"]
        GA4["GA4 Data API"]
        GBP["Google Business Profile APIs<br/>(Performance · Reviews)"]
        BING["Bing Webmaster API"]
        CRUX["CrUX API"]
        SERP["Compliant SERP Provider"]
    end

    subgraph Core["O+ Data Platform"]
        SYNC["Ingestion & Sync Orchestrator<br/>(Backfill · 4h Incremental · Reconciliation · DLQ)"]
        DB[("Operational + Analytical Store<br/>(PostgreSQL prod / SQLite dev · ClickHouse/BQ scale)")]
        RBAC["Auth & Permission Guard<br/>(User Identity · Client/Site Grants · OAuth 2.1)"]
        SEM["Internal Semantic & Query Layer<br/>(Canonical Metrics · Weighted Pos · Provisional Days · Insights)"]
        AIH["Targeted In-App AI Helpers<br/>(Setup Wizard · GBP Sentiment · Reply Drafts)"]
        AUDIT["Audit & Observability Log<br/>(Every UI write, Sync, AI helper & MCP call)"]
    end

    subgraph Surfaces["Product Surfaces & External AI"]
        UI["O+ Web App (Next.js App Router)<br/>(Portfolio · Site Overview · Insights · Alerts · Brand Presence · MCP Hub)"]
        MCP["O+ Remote MCP Server (HTTPS:443)<br/>(Streamable HTTP · Scoped Tools · 6 Prompts · Approval Queue)"]
        CLAUDE["Claude (Team/Enterprise)<br/>& Future MCP Clients"]
    end

    External --> SYNC --> DB
    DB --> SEM
    RBAC --> SEM
    SEM --> UI
    SEM --> MCP
    SEM --> AIH
    UI --> AUDIT
    MCP --> AUDIT
    MCP <-->|OAuth 2.1 Bearer + HTTPS:443| CLAUDE
```

### Architectural Invariants
1. **No standalone public REST API in MVP:** Internal TypeScript service functions (`src/lib/semantic/*`, `src/lib/services/*`) power both Next.js Server Components/Route Handlers and the O+ Remote MCP Server.
2. **One metric engine:** Every dashboard tile, chart, alert rule, report export, and MCP tool calls `src/lib/semantic/`—never computing CTR, weighted position, branded split, or decay independently.
3. **Strict user-scoped MCP:** No agency-wide shared MCP credential. Every MCP request authenticates an O+ user via OAuth Bearer token (`mcp_sessions`), verifies `user.status === 'ACTIVE'` and `session.revokedAt === null`, and enforces client/site grants server-side.
4. **Demo isolation:** Synthetic demo records carry `isDemo: true` and live under a dedicated demo workspace flag (`DEMO_WORKSPACE_ID`), never mixed with production client queries.

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    ORGANISATION ||--o{ USER : has
    ORGANISATION ||--o{ CLIENT : manages
    USER ||--o{ USER_CLIENT_ACCESS : granted
    CLIENT ||--o{ USER_CLIENT_ACCESS : scopes
    USER ||--o{ MCP_SESSION : authenticates
    CLIENT ||--o{ SITE : owns
    CLIENT ||--o{ GBP_LOCATION : owns
    CLIENT ||--o{ SOCIAL_PROFILE : tracks
    CLIENT ||--o{ KEYWORD_BUCKET : defines
    SITE ||--o{ SOURCE_CONNECTION : links
    SITE ||--o{ GSC_DAILY_TOTAL : stores
    SITE ||--o{ GSC_QUERY_FACT : stores
    SITE ||--o{ GSC_PAGE_FACT : stores
    SITE ||--o{ ALERT : triggers
    SITE ||--o{ ANNOTATION : records
    SITE ||--o{ URL_INSPECTION : tracks
    GBP_LOCATION ||--o{ GBP_REVIEW_SNAPSHOT : captures
    GBP_REVIEW_SNAPSHOT ||--o{ REVIEW_ANALYSIS : derives
    USER ||--o{ AUDIT_LOG : generates
    USER ||--o{ MCP_APPROVAL_REQUEST : submits

    ORGANISATION {
        string id PK
        string name
        string slug UK
    }
    USER {
        string id PK
        string orgId FK
        string email UK
        string name
        string role
        string status
        string permissionsJson
    }
    MCP_SESSION {
        string id PK
        string userId FK
        string clientApp
        string tokenHash UK
        string scopes
        datetime expiresAt
        datetime revokedAt
    }
    CLIENT {
        string id PK
        string orgId FK
        string name
        string slug UK
        string brandedTermsJson
        string brandBookJson
        string brandingJson
        boolean portalEnabled
        boolean isDemo
    }
    USER_CLIENT_ACCESS {
        string id PK
        string userId FK
        string clientId FK
        string accessLevel
    }
    SITE {
        string id PK
        string clientId FK
        string hostname
        string gscProperty
        string ga4Property
        string timezone
        string status
        datetime lastSyncAt
        string syncStatus
    }
    GSC_DAILY_TOTAL {
        string id PK
        string siteId FK
        string date
        string searchType
        int clicks
        int impressions
        float positionSum
        boolean isProvisional
    }
    GSC_QUERY_FACT {
        string id PK
        string siteId FK
        string date
        string query
        string searchType
        int clicks
        int impressions
        float positionSum
        boolean isBranded
        string bucketId
        boolean isProvisional
    }
    GSC_PAGE_FACT {
        string id PK
        string siteId FK
        string date
        string pageUrl
        string pageType
        int clicks
        int impressions
        float positionSum
        boolean isProvisional
    }
    ALERT {
        string id PK
        string siteId FK
        string type
        string category
        string severity
        string status
        string title
        string summary
        string evidenceJson
        datetime detectedAt
        datetime resolvedAt
    }
    AUDIT_LOG {
        string id PK
        string userId FK
        string clientId
        string channel
        string toolName
        string action
        string dateRange
        string metadataJson
        datetime createdAt
    }
    MCP_APPROVAL_REQUEST {
        string id PK
        string userId FK
        string clientId FK
        string siteId
        string actionType
        string payloadJson
        string status
        string reviewedBy
        datetime createdAt
        datetime reviewedAt
    }
```

---

## 3. Source API & Remote MCP Feasibility Spike

| Integration | Auth & Scopes | Quotas / Limits | Retention / Caveats | Mitigation in O+ |
| --- | --- | --- | --- | --- |
| **GSC Search Analytics API** | Google OAuth 2.0 (`webmasters.readonly`) | ~1,200 QPM per project; 25,000–50,000 rows per request | ~16 months API lookback; latest 2–3 days provisional; anonymised queries excluded from query grain | Store `GscDailyTotal` separately from `GscQueryFact`; expose hidden-term gap; mark latest 3 days `isProvisional=true`; re-pull mutable window on every sync; BigQuery Bulk Export optional for high-volume sites. |
| **GSC URL Inspection API** | Same OAuth (`webmasters.readonly`) | 2,000 queries/day per site, 600 QPM | Point-in-time snapshot only | Queue & throttle inspections prioritising traffic-bearing URLs; persist full inspection history. |
| **GA4 Data API** | Google OAuth (`analytics.readonly`) | Token-based quota per property/hour | 2–14 months event retention depending on GA4 property settings | Store daily normalized landing page / channel aggregates; show property freshness. |
| **GBP Performance & Reviews APIs** | Google OAuth (`business.manage`) — requires Google API access approval | Paginated reviews (50/page); verified locations only | Cannot reconstruct pre-connection deleted/edited reviews; performance history API-limited | Backfill all retrievable reviews at connect; persist immutable snapshots + `contentHash`; label pre-connection dates unavailable; sentiment is explicitly labeled O+ derived. |
| **Social SERP Intelligence** | Compliant SERP API key (e.g. DataForSEO / SerpApi) | Per-query credit cost | No social OAuth; observed SERP rank only | Configurable query budgets per client; store provider, market, device and timestamped evidence. |
| **O+ Remote MCP Server** | OAuth 2.1 + PKCE (`/.well-known/oauth-authorization-server`, `/api/oauth/authorize`, `/api/oauth/token`) | Hosted on HTTPS:443 reachable by Claude cloud | Claude Team/Enterprise supports per-member remote MCP auth | Individual OAuth tokens per user; server-side permission checks on every tool call; structured paginated responses (max 25–50 rows/page); approval queue for writes. |

---

## 4. Feature Flags

All post-Phase 1 modules are gated via typed feature flags (`src/lib/feature-flags.ts`, overridable via environment variables):

- `FEATURE_REMOTE_MCP` (enabled for Phase 1/2 Read-Only Alpha + Prompts)
- `FEATURE_GBP_INTELLIGENCE`
- `FEATURE_GBP_SENTIMENT`
- `FEATURE_SOCIAL_SERP`
- `FEATURE_GA4_BING_CRUX`
- `FEATURE_CRAWLER_LOGS`
- `FEATURE_CLIENT_PORTAL`
- `FEATURE_IN_APP_AI_HELPERS`

---

## 5. Supabase Common Platform Database & Deployment Runbook

- **Common Platform Store (Supabase PostgreSQL):** All ingested property facts (GSC, GA4, Bing, CrUX, Cloudflare/Server crawler logs, GBP, Social SERP) land in one common Supabase PostgreSQL database first—indexed by `orgId`, `clientId`, `siteId`, and `client.industry`.
  - **Collective Intelligence:** Powers `/industry-pulse` (Industry Cohort Benchmarks + Synchronized Multi-Client Event Detection across accounts) to catch unannounced Google updates or industry-wide shifts an individual project view might miss.
  - **Project & Tenant Isolation:** Every project workspace, export, and Remote MCP tool filters strictly by `user.authorizedClientIds` server-side (plus Supabase RLS policies in production) so raw client data never leaks across accounts.
- **Switching from Local SQLite to Supabase:** Set `provider = "postgresql"` and `directUrl = env("DIRECT_URL")` in `prisma/schema.prisma`, add your Supabase `DATABASE_URL` (pooler `:6543?pgbouncer=true`) and `DIRECT_URL` (`:5432`) in `.env`, then run `npx prisma db push`.
- **Seed demo workspace:** `npm run db:seed` populates a clearly labelled synthetic demo workspace (`[DEMO]` badge in UI, `isDemo: true`).
- **Verification:** `npm run test`, `npm run typecheck`, `npm run build`.
