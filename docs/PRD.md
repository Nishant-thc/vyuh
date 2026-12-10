# PRODUCT BUILD REQUIREMENTS DOCUMENT
## Agency-Grade SEO Intelligence & Brand Presence Platform (O+)

**Implementation brief for Antigravity**
- **Rebuild baseline:** `Onsite.so Teardown & Build Plan.pdf`
- **Product owner:** O Positive (O+)
- **Version:** 1.2 *(Revised: MCP-First, API-Private; Claude for Open-Ended AI; Single-Agency Multi-Client Tenancy)*
- **Date:** 30 November 2026

| Document purpose | Non-negotiable product direction |
| --- | --- |
| Give Antigravity one authoritative specification for product scope, UX, data model, workflows, architecture, integrations, acceptance criteria and phased delivery. | Build a reliable, multi-client operating system for SEO teams—not a superficial dashboard clone. Preserve the proven Onsite capability map while creating original O+ product design, extending it with Google Business Profile intelligence and SERP-only social visibility, and making **O+ an MCP-native data platform** for white-label agency teams working in Claude. |

> **Decision rule:** Correctness of data, transparent provenance, strict user-level access control and repeatable workflows take priority over visual novelty or feature count.

---

## Contents
1. [Product vision and principles](#1-product-vision-and-principles)
2. [Source baseline and rebuild scope](#2-source-baseline-and-rebuild-scope)
3. [Information architecture and navigation](#3-information-architecture-and-navigation)
4. [Core modules and functional requirements](#4-core-modules-and-functional-requirements)
5. [Google Business Profile: historical trends & sentiment](#5-google-business-profile-historical-trends--sentiment)
6. [Social SERP Intelligence (SERP-only)](#6-social-serp-intelligence-serp-only)
7. [Data model and metric definitions](#7-data-model-and-metric-definitions)
8. [Architecture and engineering requirements](#8-architecture-and-engineering-requirements)
9. [User journeys and permissions](#9-user-journeys-and-permissions)
10. [Reporting, AI, Remote MCP and automation](#10-reporting-ai-remote-mcp-and-automation)
11. [Non-functional requirements, security and risks](#11-non-functional-requirements-security-and-risks)
12. [Phased roadmap and release gates](#12-phased-roadmap-and-release-gates)
13. [Acceptance criteria and QA plan](#13-acceptance-criteria-and-qa-plan)
14. [Antigravity build instructions](#14-antigravity-build-instructions)
15. [Research and source references](#15-research-and-source-references)

---

## 1. Product vision and principles

Build a central SEO and brand-presence intelligence workspace for **O Positive (a single agency managing many client websites, locations and teams)**, supporting client-branded reports and an optional isolated read-only client portal. It must turn fragmented Google/Bing/analytics data into a consistent operating loop:

`connect → configure → sync → detect → investigate → act → verify → report`

### Operating model: O+ as data platform, Claude as intelligence interface
- **O+ remains the system of record:** it connects to Google and other supported properties, ingests and stores historical data, computes insights, manages clients, permissions, alerts, client-branded reports and targeted in-app AI helpers (setup wizard, sentiment classification, reply drafting).
- **Claude becomes the conversational AI workspace:** agency teams connect O+ to Claude for all open-ended analysis, ad-hoc investigation, multi-step reasoning and client-ready narrative generation on top of authorised client data—eliminating the need to build and maintain a duplicate general-purpose chat interface inside O+.
- **Remote MCP becomes the primary external integration layer:** O+ exposes carefully scoped tools, resources and predefined prompts through a secure remote MCP server—removing the need to build and maintain a separate public REST API product in MVP, while keeping an internal service/query layer powering both the O+ web platform and MCP.
- **Tenancy scope:** Designed for a **single agency managing many clients** (with client-branded reports/exports and an optional read-only client portal). `org_id` is retained in the relational schema for clean future extensibility, without adding multi-agency SaaS white-labelling, custom-domain routing or billing overhead to MVP.

### Primary users

| Persona | Primary job to be done |
| --- | --- |
| Agency owner / Head of SEO | Portfolio health, account risk, resource prioritisation, cross-client reporting and governance. |
| Account manager | Daily client pulse, issue triage, timelines, evidence-backed updates, Claude-assisted analysis and stakeholder-ready reports. |
| SEO specialist | Query/page analysis, technical indexing checks, opportunity discovery, content performance and experiments. |
| Local SEO specialist | Location-level GBP performance, reviews, sentiment, reputation changes and response coverage. |
| Client / stakeholder viewer | Read-only, clearly explained performance and progress for authorised properties. |

### Product principles
- **One source of truth:** Every dashboard, report, alert, internal service, in-app AI answer and MCP tool reads from the same governed semantic/query layer.
- **Data before AI:** AI may explain, classify or recommend; it must never invent metrics or silently alter source data.
- **Provenance always visible:** Show source, property/location, date range, last sync, freshness, estimation and confidence.
- **Multi-tenant & user-scoped by design:** Client data isolation and individual user permissions are enforced at the database, internal service and MCP server layers—not only by UI filters, and never via a shared agency-wide credential.
- **Read-first, approval-gated writes:** Analytical surfaces and MCP tools are read-only by default. External writes (GBP review replies, settings changes, notes/tasks, notifications, sharing) require explicit permission and user confirmation.
- **Historical continuity:** Persist snapshots so trends remain available beyond the source platform's own retention limits.
- **Original product:** Do not copy Onsite's wording, UI assets, brand or proprietary design. Reimplement capabilities with O+ design language.

---

## 2. Source baseline and rebuild scope

The uploaded 20-page Onsite teardown is the functional baseline. It describes a multi-site monitoring dashboard combining GSC, GA4, Bing Webmaster, CDN/server crawler logs and CrUX; a 4-hour refresh pattern; long-term data storage; 12 insight reports; alerts; indexing; crawler analytics; AI chat; API and MCP. Its proposed implementation sequence is data pipeline first, then portfolio/overview/alerts/striking distance/content decay, then indexing/GA4/Bing and remaining reports, with crawler logs, AI and MCP later.

### Baseline capability inventory to preserve

| Domain | Required capabilities |
| --- | --- |
| Sources & sync | GSC, GA4, Bing Webmaster, CrUX, server/CDN logs; scheduled refresh; backfill; provisional data; multiple Google accounts; reconnect handling. |
| Portfolio | All-sites overview, groups, pins/stars, attention sorting, site lifecycle, migration comparison, multi-client organisation. |
| Site analytics | Date presets/custom ranges, previous-period and YoY comparison, charts, keyword/page/bucket/page-type tables, geography/device/search-type views, branded split, changes feed. |
| Organisation | Brand book, branded terms, competitor list, keyword buckets, URL/page types, rule previews, saved views and filters. |
| SEO insights | Striking distance, content decay, cannibalisation, low CTR, Google update impact, SEO tests, trending pages, monthly performance audit, 404/AI URLs, Core Web Vitals, flat traffic, heatmap. |
| Operations | Built-in/custom alerts, severity and lifecycle, email/Slack digests, indexing queue and URL history, exports, sharing, team roles. |
| AI & MCP extensibility | Secure remote MCP server (primary conversational AI integration for Claude and other MCP clients) plus targeted in-app AI helpers (setup wizard, GBP sentiment classification, review reply drafting); all tools share the same internal semantic/query layer. |

### Architectural revision summary (v1.0 → v1.2)

| Existing direction (v1.0) | Revised direction (v1.2) |
| --- | --- |
| Build REST API as an external product | **Remove from MVP scope** |
| MCP as a wrapper around REST endpoints | **MCP directly invokes internal authorised services** |
| API-first integration strategy | **MCP-first, API-private integration strategy** |
| API keys for external consumers | **OAuth-based user identity and scoped permissions** |
| Separate AI integration logic | **Shared O+ internal service/query layer** |
| Full in-app AI chat assistant | **Narrowed to targeted in-app AI helpers (setup wizard, sentiment, reply drafts); open-ended conversational AI handled via Claude + Remote MCP** |
| Ambiguous multi-tenant SaaS scope | **Single agency managing many clients (client-branded reports & optional read-only client portal; `org_id` retained for future expansion)** |

> **Important nuance:** MCP is not a replacement for Google's or Bing's APIs. O+ still uses official external APIs and connectors to ingest data. MCP replaces the need to build and maintain a separate public REST API for external consumers and AI clients.

### Rebuild choices
- Keep the data model and reliable pipeline as the foundation; do not begin with dashboard mockups and bolt data on later.
- Adopt an **MCP-first, API-private** architecture: retain an internal service/query layer powering both the O+ web interface and the O+ Remote MCP Server; remove the standalone public REST API product from MVP scope.
- Treat GSC average position as Search Console average position—not a live SERP rank. A separate SERP observation module is required for actual observed result positions.
- Preserve the baseline's data caveats: anonymised queries, API row limits, provisional latest days and totals that do not equal the sum of visible query rows.
- Replace unofficial consumer-account scraping/login hacks with official remote MCP integration (for teams using Claude) and official model APIs (for in-app AI features). Do not reproduce a credit gimmick; meter usage/cost internally.
- Build the first release around portfolio, overview, data pipeline, core alerts, striking distance and content decay. Extend only after reconciliation gates pass.

---

## 3. Information architecture and navigation

| Primary navigation | Subsections / key screens |
| --- | --- |
| Portfolio | All sites; client groups; needs attention; site health; data connection status. |
| Site workspace | Overview; Search Console; GA4; Bing; Keywords; Pages; Indexing; CWV; Insights; SEO tests; Crawlers; Changes & Notes. |
| Brand Presence | Unified brand/entity view; Google Business Profile locations; Reviews & Sentiment; Social SERP Intelligence; branded search footprint. |
| Insights | 12 insight reports; saved report configurations; opportunity queues. |
| Alerts | Open; Watch; Resolved; Dismissed; rules; delivery settings; notification history. |
| Reports | Client report builder; scheduled digests; exports; share links; report history. |
| MCP & AI Hub | Claude Remote MCP connection status & setup guide; predefined prompt library; pending approval queue for MCP-drafted actions; AI helper usage & audit log. |
| Administration | Clients/sites; users/roles; source connections; **MCP & OAuth connections** (active sessions, revocation); integrations; audit log; usage; settings. |

Navigation must support both portfolio-first work and client-first work. A user should be able to open a client, then switch between its website, GBP locations and brand SERP presence without reconnecting or losing date/filter context.

---

## 4. Core modules and functional requirements

### 4.1 Onboarding & connection management
- Google OAuth connection lists GSC properties the authenticated account can access. Allow multiple Google accounts and map each property to a client/site.
- Connect GA4 properties and auto-suggest hostname matches; require confirmation where multiple properties match.
- Connect Bing Webmaster through its supported authentication/API-key flow.
- Connect GBP accounts/locations separately using the official Business Profile APIs and approved OAuth scopes. Show eligible/verified locations and permission status.
- Optional server/CDN log ingestion must be explicitly configured per host; include test event and source health. For **Cloudflare**, send clients a **pre-selected strictly View-Only API Token template** (`Zone:Read`, `Analytics:Read`, `Logs:Read`) so O+ can track AI bots (`GPTBot`, `ChatGPT-User`, `ClaudeBot`, `PerplexityBot`), search crawlers, and page requests to deliver first-hand primary AI-search performance data with zero write permissions. Also support Nginx/Apache/IIS `.log` ingestion and AWS CloudFront/Vercel log drains.
- Initial load prioritises the most recent 6 months, then backfills available history. Show progress, row counts, failures and last successful sync.
- Provide a setup wizard to propose brand book, branded terms, competitors, buckets and page types. All AI-generated suggestions are editable and require approval before becoming active.

### 4.2 Portfolio and site overview
- Portfolio tiles/table: clicks, impressions, CTR, GSC average position, sessions/key events where connected, trend sparkline, data freshness and highest-severity open alert.
- Sort by absolute/percentage decline, rising opportunity, alert severity, client group and custom priority. Never rank sites using a metric that is unavailable without showing that limitation.
- Site overview: metric tiles, interactive daily/weekly/monthly trend, previous period and YoY overlays, weekday-matched comparisons, Google update markers, notes and annotations.
- Tables: queries, pages, keyword buckets, page types, devices, countries, subdomains and language folders; each row supports trend, rising/falling filters and drill-down.
- Branded/non-branded split is driven by editable rules and a preview, with brand variants, misspellings and product names supported.
- Domain migration comparison overlays old/new properties and flags migration milestones.

### 4.3 Filtering and organisation
- Advanced query/page filters support contains, excludes, exact, starts/ends, regex and not-regex; allow up to five composable conditions.
- Add filters for bucket, page type, country, device, search type, branded split and position range.
- Saved views may be private or team-wide; shared views use stable links and retain filter definitions.
- Keyword buckets and page types use ordered rules with any/all conditions, exclusions, preview counts and first-match-wins to prevent double counting.
- Brand book fields: brand summary, audience, positioning, offerings, topics, competitors, markets and tone/claims guardrails.

### 4.4 Search performance & tracked keyword views
GSC supplies search analytics and average position. Tracked keyword views must clearly label their source and calculation. Provide 7/28/90-day windows, daily history, position bands (1–3, 4–10, 11–20, 21+), best observed GSC average position and days with impressions. Do not label this as live rank tracking.

### 4.5 Insight reports

| Report | Required detection / output |
| --- | --- |
| Striking distance | Queries close to target positions; impressions threshold; bucket and branded filters; estimated incremental clicks using the site's own CTR curve where sufficient data exists. |
| Content decay | Pages losing clicks vs their own prior peak; seasonal comparison with equivalent prior-year period; lost clicks and affected queries; gained view. |
| Cannibalisation | Multiple URLs materially sharing impressions for one query; per-URL share and trend; avoid false positives from trivial impressions. |
| Low CTR for position | Observed CTR materially below expected CTR curve; statistical threshold; clicks potentially recoverable. |
| Google update impact | Pre/post comparison against trend and seasonality; likely helped/hurt/no clear effect; drilldown by URL, page type and query. |
| SEO tests | Annotation + test URL cohort + 14/28/56-day windows; compare with baseline/control; too early/helped/hurt/no clear effect. |
| Trending pages | Pages with meaningful click/impression growth over 7/28/90 days. |
| Monthly page audit | Page-by-month pivot up to configurable URL count; GSC and optional GA4; XLSX export. |
| 404 & AI landing URLs | GA4 landing pages with 404/not-found titles; identify AI referral sources where referrer data exists. |
| Core Web Vitals | CrUX field LCP, INP, CLS by page/origin; mobile/desktop; mark origin fallback clearly. |
| Flat traffic | Pages with traffic constrained within a configurable band; distinguish stable earners from stalled pages. |
| Performance heatmap | Calendar view of clicks/impressions/CTR/position against site average; weekday patterns. |

### 4.6 Indexing
- Discover URLs from sitemaps and configured URL lists; queue URL Inspection checks within quota and prioritise important/traffic-bearing URLs.
- Store verdict, robots/fetch blockers, Google-selected canonical vs declared canonical, rich-result status, first-seen/last-checked and full status history.
- Indexing dashboard shows indexed/not-indexed trends, reason breakdown, URL filters and traffic context.
- Request indexing should open Google's supported Search Console flow; do not imply that the platform can force indexing.
- Respect per-property API quotas; queue and throttle inspections, never run unbounded bulk checks.

### 4.7 Alerts and change management
- Built-in alerts: clicks/impressions drops, CTR/position anomalies, lost top-10 queries, newly indexed/unindexed URLs, index coverage decline, content decay, notable growth and sync failures.
- Custom alert builder: metric × direction × threshold × scope × comparison window × delivery channel.
- Alert lifecycle: Needs attention / Watch / Good news; Open / Resolve / Dismiss. Dismissed alerts remain suppressed until condition clears and recurs.
- Each alert includes evidence chart, affected URLs/queries, baseline/current values, source freshness, severity, explanation and deep link.
- Only finalised data can trigger standard performance alerts. Provisional latest days are visibly marked and excluded unless a user explicitly opts in.
- Delivery: in-app, email and Slack; per-client routing, test sends, delivery log and weekly digest.

### 4.8 GA4, Bing, CWV and crawler logs
- **GA4 module:** sessions, users, views, engagement, key events, revenue (where configured), channel/source-medium, AI referral sources, landing pages, devices and countries.
- **Bing module:** clicks, impressions, CTR, average position, keyword/page trends, backlinks and crawl health where the connected API supports them.
- **CrUX module:** field LCP/INP/CLS.
- **Crawler module:** ingest server/CDN request logs, verify bot identity using published IP ranges where available, classify verified/unverified/unknown, report requests/status codes/URLs and sitemap pages not crawled. Keep crawler log retention configurable (baseline proposes 180 days).

---

## 5. Google Business Profile: historical trends & sentiment

GBP is a first-class data source inside Brand Presence, but it remains analytically distinct from GSC and social SERP observations. Each business location must be linked to its client/brand, and multi-location brands need both location-level and roll-up views.

### 5.1 Connection and data capture
- Use official Business Profile APIs and the `business.manage` OAuth scope as required. Only display locations accessible to the connected account; show verified/unverified and permission status.
- **Performance API:** fetch supported daily time-series metrics and monthly search-keyword impressions. Metric availability is API-version/eligibility dependent; store the metric name and source response, and render only returned metrics.
- **Review API:** retrieve paginated reviews for verified locations. Store review ID, rating, comment, `createTime`, `updateTime`, reply text/state and available media metadata. API returns average rating and total review count with pagination.
- Backfill all reviews currently retrievable at initial connection. Then poll for new/updated reviews on a schedule and persist immutable snapshots/deltas.
- **Historical boundary:** the API provides existing review records and their creation/update timestamps, but the product cannot reconstruct review text, rating, sentiment or business metrics for dates before it first captured them if the historical version is no longer available. Label pre-connection periods as unavailable/partial rather than fabricating a trend.
- Store performance metric history from the earliest date the API actually returns; do not assume unlimited historical retention. Record exact requested and returned date ranges.

### 5.2 GBP dashboard and trend analysis

| Dashboard area | Required metrics / behaviour |
| --- | --- |
| Location overview | Current rating, total review count, new reviews in period, rating distribution, performance trend, unanswered reviews, last sync and location status. |
| Performance trends | Daily/monthly supported metrics such as profile views/search appearances, website clicks, calls, direction requests, bookings/messages where exposed by the API. Metric names must match API semantics; do not relabel views as impressions or infer unavailable values. |
| Review volume trend | Reviews received by day/week/month, with selectable 7/28/90-day, quarter, year and custom windows; compare previous period and YoY only when captured history supports it. |
| Rating trend | Average star rating and rating distribution over time; calculate weighted averages from review-level data when valid, and preserve Google's returned aggregate as a separate reference value. |
| Response operations | Response coverage %, unanswered count, median/average response time, response delay distribution, and reply-state errors. Measure response time from review `createTime` to reply `updateTime`, clearly documenting edge cases. |
| Location comparison | Compare locations using per-location trends and normalised rates where denominator exists; allow region/cluster roll-ups without hiding location outliers. |
| Event annotations | Annotate campaigns, store openings/closures, service changes, outages and major operational events to aid interpretation. |

### 5.3 Review sentiment analysis
- Sentiment is an O+ derived analysis of review text—not a Google-provided metric. Use a controlled NLP classifier with confidence and explainability. Preserve the original review and rating separately from model outputs.
- Classify each text-bearing review as `Positive` / `Neutral` / `Negative` / `Mixed` / `Unclear`. A star rating is a separate signal and must not automatically determine text sentiment.
- Detect aspect/topic tags relevant to the business category (e.g. staff/service, product quality, pricing/value, delivery/wait time, cleanliness, facilities, support, booking, location/access). Allow per-client custom themes.
- Extract recurring praise, complaints, emerging issues, named service/product themes and actionable operational signals. Do not infer personal or sensitive attributes about reviewers.
- Store model/version, prompt/ruleset version, confidence, language, processing timestamp and evidence spans/short snippets. Low-confidence or ambiguous reviews go to manual review.
- Show aggregate sentiment mix and sentiment trend by week/month, location, aspect/topic and star rating. Include volume alongside percentages to prevent a small number of reviews appearing disproportionately important.
- Detect statistically meaningful sentiment shifts and spikes in negative review volume; compare against a rolling baseline and seasonality where history allows.
- Track rating-sentiment disagreement (e.g. 5-star review with negative textual content) as a review-quality flag, not an error.
- Provide representative review examples for every theme and sentiment category, with direct source link where available. Access controls must prevent unnecessary exposure of reviewer information.

### 5.4 Historical sentiment and trend rules

| Requirement | Implementation rule |
| --- | --- |
| Historical baseline | At connect, backfill retrievable reviews using `createTime`; calculate retrospective sentiment for those review texts now, and label it as retrospectively analysed—not a historical model output. |
| Ongoing continuity | Persist every review snapshot and analysis result. If review text/rating/reply changes, retain prior version and timestamp the change. |
| Trend granularity | Daily for event monitoring; weekly/monthly for executive trends. Suppress or visually qualify low-volume periods. |
| Comparability | Use consistent topic taxonomy and model version for trend comparisons; when classifier changes, reprocess historical stored text or mark a methodology break. |
| Missing history | Show coverage start date and missing periods. Never backfill a synthetic rating/sentiment series from current averages. |
| Sentiment index | If a single index is used, document formula, scale, weighting and sample size; default dashboard should prioritise positive/neutral/negative share and trend over opaque composite scores. |

### 5.5 Review response workflow
- Queue new/unanswered/negative/high-impact reviews; filter by location, rating, sentiment, theme, age and reply status.
- AI (in-app or via Claude MCP draft tool) may draft a suggested response using brand tone, business context and review content. It must not auto-publish by default.
- User reviews and edits the draft; explicit confirmation is required before publishing through the official API.
- Store author, approval timestamp, sent payload, API response, reply state and any failure. Support retry without duplicate replies.
- Never incentivise reviews, generate fake reviews, selectively suppress legitimate negative reviews or promise policy-violating outcomes.

---

## 6. Social SERP Intelligence (SERP-only)

This is a Google Search visibility intelligence module—not social media management, social analytics or social account integration.

### 6.1 Scope boundary

| IN SCOPE | OUT OF SCOPE |
| --- | --- |
| Discover public brand-owned social profile URLs from Google SERPs/Knowledge Panels and public website identity signals; verify candidates; monitor their appearance and position for tracked queries; trend visibility over time. | No Instagram/Facebook/LinkedIn/YouTube/TikTok/X OAuth; no social platform APIs; no post scheduling, publishing, inbox, follower, engagement, reach or social listening analytics. |

Do not ask users to connect social media accounts. The only account connections are the relevant Google properties and other explicitly supported sources. GSC does not provide a universal directory of every social profile associated with a website. Where Google Search Console exposes a social-channel experiment or report, use it only if a documented, supported API/data export is available; do not reverse-engineer a private UI or assume the data is API-accessible.

### 6.2 Discovery and verification
- Discover candidates from observed brand-name SERPs, Knowledge Panel social links where present, brand website `sameAs` links, and targeted platform-domain search queries.
- Use a compliant SERP data provider/API or approved collection method; do not build brittle direct Google HTML scraping or bypass access controls.
- Store candidate URL, platform, handle, discovery query, SERP feature, source, first/last seen, confidence and verification state.
- Verification states: `Candidate` / `Confirmed official` / `Rejected` / `Needs review` / `Inactive`. Agency users can confirm, reject, mark primary, merge duplicates and manually add a URL.
- Use domain and brand/entity matching, official-site cross-links and repeated SERP evidence to calculate confidence. A ranking social result alone does not prove official ownership.
- Re-check periodically and alert on newly discovered profiles, profile URL changes, disappearance or conflicting candidates.

### 6.3 SERP monitoring
- Track branded and selected non-branded queries by market, language, device and location where supported.
- Capture each observation: query, timestamp, market/device, result URL, result type/feature, observed position, title/snippet, profile identity, provider/source and capture metadata.
- Report profile appearances, share of tracked queries with an owned profile present, average observed position, top-3/top-10 presence, query coverage and historical visibility.
- Show which social platforms occupy the brand SERP, which queries trigger them, and whether the website, Knowledge Panel, local pack or other brand assets co-appear.
- Correlate changes with GSC branded/non-branded performance and GBP metrics where appropriate, but explicitly label correlation—not causation.
- Clicks/impressions are displayed only when a supported source genuinely supplies them for that specific social URL/property. Otherwise, use observed SERP frequency and rank; never manufacture GSC metrics.

### 6.4 Module outputs

| View | Contents |
| --- | --- |
| Social profiles | Platform, handle, URL, official status, source, confidence, last seen and verification controls. |
| SERP footprint | Queries triggering owned profiles; result features; position distribution; platform share; top-3/top-10 coverage. |
| Trend timeline | Weekly/monthly profile visibility, new/lost appearances, ranking movement and SERP feature changes. |
| Brand SERP map | Website, Knowledge Panel, GBP/local pack and confirmed social profiles appearing for tracked brand queries. |
| Opportunities | Important branded queries with no owned social result; incorrect/outdated profile; competitor asset crowding; profile no longer appearing. |
| Evidence log | Timestamped SERP snapshot/structured observation, provider, market/device and raw evidence retention policy. |

---

## 7. Data model and metric definitions

Use relational entities for configuration and access control, plus a columnar/warehouse store for high-volume time-series facts. Keep raw source payloads, normalized facts and derived analytics separate.

| Entity / fact group | Key fields (illustrative) |
| --- | --- |
| Organisation / Team / User | `org_id` (single agency in MVP; retained for future extensibility), `team_id`, `user_id`, `role`, `status`, site/location access grants, permission flags. |
| OAuth / MCP Session | `session_id`, `user_id`, `org_id`, `client_app`, `scopes`, token hash/reference, `issued_at`, `expires_at`, `revoked_at`. |
| Client / Brand | `client_id`, brand name, aliases, domains, markets, brand book, branded terms, competitors, branding (`logo_url`, `primary_color`, report header/footer), `portal_enabled`. |
| Site / Property | `site_id`, `client_id`, hostname, GSC property, GA4 property, Bing property, status, timezone. |
| SourceConnection | provider, Google account, encrypted token reference, scopes, status, last success, expiry/error metadata. |
| GSC facts | date, property, `search_type`, country, device, query/page grain, clicks, impressions, `position_sum`, `row_count`, `provisional` flag. |
| GA4 / Bing / CrUX facts | source-native dimensions/metrics, date, property/page, event/channel or CWV field, provenance. |
| GBP location / performance | `location_id`, `client_id`, account, `metric_name`, date, value, dimensions, API version, sync status. |
| GBP review snapshot | `review_id`, `location_id`, create/update times, rating, comment, reply, `snapshot_at`, `content_hash`, deleted/changed state. |
| Review analysis | `review_id`, model/version, sentiment, confidence, topics/aspects, language, evidence, `processed_at`. |
| Social profile / SERP observation | `profile_id`, platform, URL, verification, discovery source/confidence; query, timestamp, market/device, feature, rank, result evidence. |
| Rules / Alerts / Notes / Tests | rule config, scope, thresholds, state, lifecycle timestamps, annotation/test cohorts. |
| Audit / Export / MCP & AI tool run | `actor_user_id`, `client_id`, `channel` (UI/MCP/AI), `tool_name`, `date_range`, `action`, `target`, `timestamp`, request/result summary, `approval_state`, cost and `trace_id`. |

### Metric integrity rules
- Persist GSC totals separately from query rows because anonymised queries and row limits mean visible query sums may not equal totals. Expose hidden/unattributed terms.
- Store position as `position_sum` and `impressions`; calculate impression-weighted average position for any aggregate. Never average already-averaged averages.
- Mark the latest three days provisional by default; re-pull them on every sync and exclude them from standard alerts until finalised.
- Store search types separately (`Web`, `Image`, `Video`, `News`, `Discover` and `Google News` where available).
- Every derived metric carries formula/version, source facts, date range and caveats.
- Use UTC timestamps for ingestion and preserve property/location timezone for business-day aggregation.

---

## 8. Architecture and engineering requirements

### 8.1 Logical architecture (MCP-first, API-private)

```mermaid
flowchart TD
    Sources["External Data Sources<br/>(GSC · GA4 · GBP · Bing · CrUX · SERP Provider · Logs)"]
    Ingest["Ingestion & Orchestration<br/>(Scheduled syncs · Backfills · Retries · Quotas · Reconciliation)"]
    Storage["Storage Layer<br/>(PostgreSQL + ClickHouse/BigQuery + Object Storage)"]
    Semantic["Internal Service & Semantic Query Layer<br/>(Canonical Metrics · Filters · Insights · User Permission Enforcement · Audit)"]
    WebApp["O+ Web Platform<br/>(Dashboards · Reports · Alerts · Brand Presence · Admin)"]
    MCP["O+ Remote MCP Server (HTTPS:443)<br/>(OAuth 2.1 · Scoped Tools · Resources · Predefined Prompts · Approval Gates)"]
    Claude["Claude (Primary AI Workspace)<br/>& Other MCP-Compatible Clients"]

    Sources --> Ingest
    Ingest --> Storage
    Storage --> Semantic
    Semantic --> WebApp
    Semantic --> MCP
    MCP --> Claude
```

| Layer | Responsibilities |
| --- | --- |
| 1. Source connectors | Google OAuth; GSC API/Bulk Export; GA4 Data API; GBP APIs; Bing Webmaster; CrUX; approved SERP provider; optional CDN/log ingestion. |
| 2. Ingestion & orchestration | Scheduled jobs, backfills, queues, rate limits, retries/backoff, idempotency, dead-letter queue, source health and sync logs. |
| 3. Storage | PostgreSQL for tenancy/configuration/reviews/snapshots/rules/OAuth sessions/audit; ClickHouse or BigQuery for large analytical facts; object storage for exports/evidence/raw payloads. |
| 4. Internal service & semantic query layer | Canonical metric definitions, dimensions, filters, period comparisons, aggregation logic, user-level permission enforcement and audit logging. **Single internal service layer powering both the O+ web app and the O+ Remote MCP Server.** |
| 5. Product surfaces & MCP server | Next.js web app (dashboards, client-branded reports, alerts, targeted AI helpers, optional read-only client portal), **O+ Remote MCP Server** (primary external AI integration over HTTPS:443 with OAuth), exports and notification channels. *No standalone public REST API product or general-purpose in-app AI chat in MVP.* |

### 8.2 Suggested implementation stack

| Concern | Suggested default | Notes |
| --- | --- | --- |
| Application | Next.js + TypeScript | One coherent TypeScript codebase for UI, internal services and server actions/handlers. |
| Auth | Clerk or Better Auth + Google OAuth | Separate O+ user identity from external Google source credentials; supports OAuth 2.1 / OIDC for Remote MCP. |
| Remote MCP Server | TypeScript MCP SDK (Streamable HTTP over HTTPS:443) | Directly invokes the internal authorised service layer; OAuth user authentication, scoped tools, resources and prompts. |
| Operational DB | PostgreSQL (Supabase/Neon) | Tenancy, metadata, token references, rules, review snapshots, OAuth/MCP sessions and audit logs. |
| Analytical store | ClickHouse Cloud; BigQuery where GSC bulk export is used | Benchmark on realistic client volumes before locking choice. |
| Jobs | Trigger.dev or Inngest | Backfills, 4-hour syncs, review polling, SERP checks, alerts and exports. |
| Charts | ECharts or Recharts | Accessible, responsive charts; consistent axis semantics. |
| In-app AI helpers | Official Anthropic/OpenAI API | Scoped strictly to structured helpers (onboarding setup suggestions, GBP review sentiment/topic classification, GBP reply drafting) with JSON schema validation, budget caps and audit logs. |
| Notifications | Resend/SES + Slack app | Per-client routing and delivery log. |
| Deployment | Vercel / Cloud Run + managed DB/warehouse | Public HTTPS:443 reachability for Remote MCP; environment separation, secrets manager, CI/CD and observability. |

### 8.3 Pipeline and data reliability
- Backfill GSC API history up to the currently available window; enable BigQuery Bulk Data Export for eligible properties where access and ownership permit. Bulk export begins from enablement and does not recreate earlier warehouse history.
- Pull daily by property/search type and store multiple grains: totals, page, query, page×query and country×device. Avoid storing page×query for every inactive site forever; apply configurable retention/partitioning.
- Use incremental sync with idempotent upserts and re-fetch mutable recent days. Record per-source cursor/watermark and completion state.
- Respect API quotas and row limits. Paginate correctly, use exponential backoff, jitter, concurrency caps and per-tenant fairness.
- Build reconciliation jobs comparing stored totals to source totals. **Release Gate 1:** totals reconcile within approximately 1% for test properties, with explainable exceptions.
- Keep raw source payloads or auditable normalized records for debugging. Never silently replace source data with model-generated values.

---

## 9. User journeys and permissions

### Core journeys
1. **New client onboarding:** create client → connect Google account → select GSC property → map GA4/Bing/GBP locations → configure brand profile → review AI setup suggestions → start sync.
2. **Agency Claude + O+ workflow (MCP):**
   - Agency connects its authorised Google accounts and properties to O+.
   - O+ imports and continuously maintains client data.
   - Agency admin enables the O+ Remote MCP connector in Claude.
   - Each team member connects their own Claude account to O+ via OAuth.
   - O+ authenticates the individual and enforces their client/site permissions server-side.
   - Example: Account Manager asks Claude: *"Analyse the Nayara Energy SEO performance for the last 28 days. Identify the biggest declines, compare branded and non-branded traffic, check indexing issues and tell me what needs immediate attention."* Claude calls O+ MCP tools (GSC performance, queries/pages/buckets, indexing/alerts, historical trends/annotations) and delivers a performance summary, key declines, evidence-backed diagnosis, priority recommendations and a client-ready summary—without spreadsheets or individual Google logins.
3. **Daily portfolio check:** open portfolio → see largest changes and sync issues → filter client group → open site → diagnose query/page/bucket driver → create note or action.
4. **Alert triage:** receive alert → inspect chart and affected entities → assign owner/add note → resolve or dismiss → verify on next finalised sync.
5. **GBP reputation:** open Brand Presence → select location → inspect review and rating trend → review sentiment shift/theme → draft response → approve/publish → measure response coverage.
6. **Social SERP review:** open Social SERP Intelligence → inspect discovered candidates → confirm official profile → review query coverage and rank trend → add tracked query or opportunity.
7. **Client reporting:** choose client/date range → select modules → preview with provenance and caveats → export/share → audit link access.

### Critical access control design decision
> **Never use one shared agency-wide credential that gives every Claude user access to every client.**

- Every O+ user has their own identity.
- Every user has explicit client/site/location permissions.
- Claude authenticates against O+ via OAuth on behalf of that specific user.
- Every MCP tool call checks the user's permissions server-side before querying data or executing an action.
- All MCP calls are logged against the user, client, date range and action.
- Revoking or deactivating a user's O+ access immediately revokes their MCP access.

### Roles and access

| Role | Default permissions |
| --- | --- |
| Owner | Full organisation access, billing/configuration, users, integrations, exports, MCP/OAuth configuration and audit. |
| Admin | Manage clients/sites, source connections, team members, rules, reports and permitted write actions. |
| Contributor | Access assigned clients/sites (in O+ UI and via MCP); analyse data; manage assigned notes/tests/alerts; draft reports and GBP replies; no token/admin management. |
| Viewer | Read-only access to explicitly assigned clients/sites and approved reports (read-only MCP scope if permitted). |
| Client viewer (optional) | Isolated, client-branded read-only portal with only explicitly shared client data; no cross-client access; no agency MCP access. |

Implement permission flags at resource/action level (`view_analytics`, `manage_sources`, `edit_rules`, `manage_gbp`, `publish_replies`, `manage_alerts`, `share_export`, `use_ai_mcp`, `manage_users`). Enforce in server middleware, internal services, data queries and MCP tool handlers. UI hiding is not a security control.

---

## 10. Reporting, AI, Remote MCP and automation

### 10.1 Reporting and exports
- Report builder supports client/site selection, date range, comparison, modules, notes, narrative and **client-branded / white-label theming** (client/agency logo, brand palette, custom header/footer).
- Exports: CSV/XLSX for tabular data; PDF for client reports; PNG/SVG for charts where appropriate. Large exports run asynchronously with progress and expiry.
- Share links are read-only, scoped, revocable and optionally password protected/expiring. Public links must not expose raw data outside the selected snapshot.
- Every report includes source, date range, sync freshness, definitions, provisional-data note and estimated/inferred labels.

### 10.2 Targeted In-App AI Helpers
Open-ended conversational Q&A, ad-hoc investigation and multi-step narrative analysis are intentionally handled through **Claude + O+ Remote MCP** rather than duplicating a chat interface inside O+. In-app AI is narrowly scoped to structured, repeatable workflows:
- **Onboarding setup wizard:** proposes brand book, branded terms, competitors, keyword buckets and page-type rules from site data; all suggestions are editable and require explicit approval before activation.
- **GBP review sentiment & topic classification:** runs versioned, confidence-scored NLP classification on review text (independent of star rating) with evidence snippets and low-confidence manual review flags.
- **GBP review reply drafting:** drafts brand-tone-aware suggested replies using business context and review content; never auto-publishes—requires explicit user review and confirmation.
- **Governance:** uses official model APIs with organisation-level key management, strict JSON schema validation, budget caps, usage logs and data-retention controls.

### 10.3 O+ Remote MCP Server (Primary External Integration)
The **O+ Remote MCP Server** is a core product component and the primary external integration surface. The standalone public REST API is removed from MVP scope; MCP invokes internal authorised O+ services directly rather than wrapping a public REST API.

#### Exposed MCP tool groups

| Tool group | Example capabilities | Access mode |
| --- | --- | --- |
| Account & portfolio | List authorised clients, sites, properties and GBP locations; check sync health. | Read-only |
| Search performance | Get clicks, impressions, CTR, weighted average position, period/YoY comparisons and trends. | Read-only |
| Keyword intelligence | Query analysis, branded/non-branded split, keyword buckets, striking distance opportunities. | Read-only |
| Page intelligence | Page performance, content decay, cannibalisation, low CTR, trending/flat pages. | Read-only |
| Technical SEO | Indexing status, URL inspection history, canonical mismatches, Core Web Vitals (CrUX). | Read-only |
| GBP intelligence | Location performance time series, review volume/rating trends, historical sentiment & themes. | Read-only |
| Social SERP | Discovered/confirmed brand social profiles, query coverage, observed rankings and SERP features. | Read-only |
| Alerts & changes | Open/watch/resolved alerts, historical changes, annotations and SEO test results. | Read-only |
| Reporting | Retrieve structured report data and generate provenance-backed performance summaries. | Read-only |
| Actions | Create notes/annotations, assign tasks, acknowledge/resolve alerts, draft GBP review replies. | **Approval-gated** |

#### Predefined MCP prompts
Expose reusable prompt templates so Claude has a structured starting point without restricting independent reasoning:
- **SEO Performance Review**
- **Monthly Client Reporting**
- **Technical SEO Investigation**
- **Content Decay Analysis**
- **GBP Reputation Analysis**
- **Brand SERP Visibility Analysis**

#### Mandatory technical requirements for Remote MCP
1. **Remote HTTPS endpoint:** Host O+ MCP on a secure HTTPS endpoint (port 443) publicly reachable by Claude's cloud infrastructure.
2. **User-level OAuth:** Use OAuth 2.1 / OIDC user authentication and scoped authorisation—never a hardcoded or shared agency API key.
3. **Read-first rollout:** Expose analytical tools as read-only first; enable action tools only with strict permission checks and approval workflows.
4. **Approval-based actions:** Writing notes, changing alert settings, publishing GBP replies or sending reports must require explicit user confirmation/approval before execution.
5. **Efficient context payloads:** Return concise, structured summaries, provenance metadata and paginated results—never unbounded dumps of thousands of raw rows.
6. **Full auditability:** Log every MCP tool invocation with `user_id`, `client_id`, `tool_name`, `date_range`, parameters summary, approval state and outcome.
7. **Provider independence:** Build MCP cleanly over the internal O+ service layer so Claude is the first supported AI client, not the only possible one.

### 10.4 Automations
Support scheduled syncs, alerts, weekly digests, review escalation and report generation. Automation configuration is client/site/location scoped, has an owner, delivery route, execution history and pause/disable control.

---

## 11. Non-functional requirements, security and risks

| Area | Requirement |
| --- | --- |
| Security | Encrypt source tokens at rest with KMS/secret manager; never expose tokens to browser; OAuth 2.1 with PKCE and scoped tokens for Remote MCP; HTTPS:443; least-privilege scopes; immediate MCP token revocation on user deactivation; secure cookies; CSRF protection; secrets redaction. |
| Tenant & user isolation | Organisation/client/site/location access enforced in every query, export, job, AI tool and MCP tool call. No shared agency-wide MCP credentials. Automated cross-tenant and cross-user leakage tests required. |
| Privacy | Data minimisation; configurable retention; reviewer identity not used for profiling; access logs; deletion workflows; privacy notice and data processing terms. |
| Reliability | Idempotent ingestion; retry/backoff; dead-letter queue; sync observability; alert deduplication; backup/restore tests. |
| Performance | Portfolio initial view fast for typical agency scale; paginated tables; async heavy reports; cached aggregates with explicit freshness; bounded/paginated MCP responses. |
| Accessibility | Keyboard navigation, contrast, semantic labels, chart text alternatives and responsive layouts. |
| Auditability | Log source connection changes, role changes, exports, **every MCP tool call (user, client, date range, action)**, in-app AI calls, GBP replies, settings edits and share-link access. |
| Compliance | Google API terms/policies; SERP provider terms; platform restrictions; data retention/deletion obligations; no unauthorised scraping or social account access. |

### Key risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Shared MCP credentials / cross-client leakage in Claude | Enforce individual OAuth user authentication per team member; validate client/site permissions server-side on every MCP tool call; revoke MCP tokens immediately when O+ access is revoked. |
| MCP context bloat / slow AI responses | Design MCP tools to return structured summaries, top-N aggregates and cursor-paginated slices rather than raw multi-thousand-row tables. |
| Google OAuth verification / API access | Start in week 1; validate scopes, quotas, API enablement and verification requirements. Keep internal-only and public-launch plans distinct. |
| GSC row limits / anonymised queries | Store totals separately; expose hidden terms; use Bulk Data Export where eligible. |
| Lost access when employee leaves | Use controlled agency-owned/shared Google access where client authorises it; show Needs reconnecting; never assume a departing employee's access persists. |
| High data volume | Columnar store, monthly partitions, lifecycle/retention policies and selective page×query storage. |
| Alert fatigue | Final-data-only, minimum-volume thresholds, severity, dedupe, quiet hours and weekly threshold tuning. |
| GBP review history gaps | Backfill available reviews at connection; preserve every subsequent snapshot; show coverage start and missing-history warnings. |
| Sentiment model drift | Version classifiers, monitor confidence, reprocess stored history on taxonomy/model changes and disclose methodology breaks. |
| False social profile discovery | Evidence-based candidate states, confidence, manual approval and duplicate/false-positive handling. |
| SERP provider variability | Store provider/market/device; monitor coverage; avoid comparing incompatible data sources without normalisation. |
| AI hallucination or unsafe action | Tool-grounded answers, citations, schema validation, permission checks and explicit confirmation before any write/publish action. |

---

## 12. Phased roadmap and release gates

The source teardown estimates an 8–10 week MVP and roughly 5–6 months for broad feature parity with one strong full-stack developer plus an AI coding agent; its detailed module estimate totals approximately 35 developer-weeks. Treat these as planning estimates, not commitments. Removing the standalone public REST API reduces external API surface overhead, while the GBP sentiment, Social SERP and Remote MCP OAuth/security scope should be sized after a Phase 0 technical spike.

| Phase | Build scope | Exit gate |
| --- | --- | --- |
| 0. Foundation & feasibility | Product design system; tenancy/auth; user-level OAuth design for Remote MCP; Google OAuth; API quota/access validation; architecture; data model; CI/CD; security review. | OAuth flow works in test; access model passes tenant- and user-isolation tests; source API feasibility and Remote MCP HTTPS/OAuth spike documented. |
| 1. Data foundation + MVP | GSC pipeline and reconciliation; internal semantic/query layer; portfolio; site overview; brand setup; branded split; buckets/page types; core alerts; striking distance; content decay; export. | Totals reconcile within ~1% on agreed test properties; sync is idempotent; provisional days excluded; core reports match source test cases. |
| 2. Analytics parity + Read-Only MCP Alpha | GA4, Bing, CrUX, indexing, remaining insight reports, SEO tests, saved views, Slack/email digests, notes and sharing; **initial read-only Remote MCP tools** (portfolio, search performance, keywords, pages, indexing, alerts) behind feature flag. | Each module has documented metric definitions and test fixtures; quota/latency tests pass; Claude connects via individual OAuth and passes cross-client isolation tests. |
| 3. Brand Presence | GBP connection, location dashboard, performance time series, review backfill/snapshots, sentiment/topic trends, response workflow; Social SERP discovery/verification/tracking; extend MCP with GBP & Social SERP read tools. | GBP metrics map to supported API fields; historical coverage shown; sentiment is versioned; social candidates carry evidence and verification state. |
| 4. Intelligence, Full MCP & scale | Crawler logs; full **O+ Remote MCP Server** (all 10 tool groups, 6 predefined prompts, approval-gated actions, MCP approval queue, audit logs); scheduled client-branded reports; optional read-only client portal; advanced permissions and scale hardening. | MCP tools use the same internal service/query layer as the UI; writes require explicit approval; user revocation kills MCP immediately; client portal enforces strict single-client isolation; load/security/restore tests pass. |
| 5. External product readiness (optional) | OAuth verification, client portal hardening, billing/usage, onboarding polish, support and compliance documentation. | External security review, Google verification and operational support plan complete. |

---

## 13. Acceptance criteria and QA plan

### Must-pass product acceptance
1. One client can have multiple GSC properties, GA4 properties, GBP locations and social profile candidates, each with explicit ownership and status.
2. Portfolio dashboards, site dashboards and MCP tools display the exact same value for the same metric/date/filter because they use one internal semantic/query layer.
3. GSC totals remain authoritative; visible query totals can differ and hidden-term gap is visible.
4. Weighted average position is correct across all aggregations and period comparisons.
5. Provisional days are marked and excluded from default alerts and executive reports.
6. GBP dashboard shows review volume, rating trend, sentiment mix, aspect trends, response coverage and historical coverage start date.
7. Sentiment classification is independent of star rating, versioned, confidence-scored and auditable.
8. GBP review response cannot be published without permission and explicit confirmation.
9. Social module does not request social OAuth or show follower/engagement/post analytics; every observed ranking has query, date, market/device, provider and evidence.
10. **Remote MCP security & parity:**
    - Hosted on HTTPS port 443 and reachable by Claude's remote connector infrastructure.
    - Every team member authenticates with their own O+ OAuth identity (no shared agency credential).
    - Server-side permission checks block any unauthorised client/site access in Claude.
    - Revoking a user's O+ access immediately revokes their MCP access.
    - Analytical tools are read-only and return concise, paginated summaries with provenance; write/action tools require explicit approval.
    - Every MCP tool call is logged with user, client, date range and action.
11. Every source has last sync, connection status, failure reason and retry/reconnect path.

### Test coverage

| Test type | Examples |
| --- | --- |
| Unit | Metric formulas, weighted position, sentiment aggregation, date bucketing, rule engine, alert thresholds, MCP response pagination/truncation. |
| Integration | Google OAuth, GSC pagination/quotas, GA4, GBP reviews/performance, SERP provider, Slack/email, Remote MCP OAuth 2.1 handshake & tool execution. |
| Data QA | Source-to-store reconciliation, duplicate detection, backfill completeness, provisional-day handling, review snapshot changes. |
| Security | Tenant isolation, user-level MCP client scoping, immediate MCP revocation on user deactivation, role/action matrix, token secrecy, share-link access, AI/MCP prompt injection boundaries. |
| UX | Onboarding, empty/error/loading states, filter persistence, accessible charts, review triage and report preview. |
| Load/recovery | Large portfolios, high-volume properties, backfill retries, queue recovery, DB restore and provider outage behaviour. |

---

## 14. Antigravity build instructions

Treat this document as the product contract. Before implementing screens, produce a technical plan and confirm the data-source feasibility and data model. Build in vertical slices that include UI, internal services, persistence, permissions, tests and observability.

1. First inspect the existing repository and identify reusable components, routes, schema, auth and deployment setup. Do not overwrite working infrastructure without documenting the reason.
2. Create an **implementation matrix** mapping every requirement in this document to: route/component, internal service/MCP tool, table/entity, permission, test and phase.
3. Produce **architecture diagrams and ERD** before building the ingestion pipeline. Identify source-specific rate limits, scopes, API enablement, retention limits and Remote MCP OAuth/HTTPS requirements.
4. Build the design system and responsive application shell. Use original O+ visual identity; clean enterprise SaaS, dense but legible tables, calm charts, clear severity and data-freshness states.
5. Implement the **internal semantic/query layer** before individual dashboards or MCP tools. No report, alert, in-app AI tool or MCP tool may implement its own independent metric logic.
6. Build the **O+ Remote MCP Server** directly over the internal authorised service layer (do not build a standalone public REST API product for MVP).
7. Use feature flags for GBP, sentiment, Social SERP, crawler logs, in-app AI and Remote MCP so modules can be released independently.
8. Seed a demo workspace with synthetic clearly-labelled data. Never mix demo data with production client records.
9. Keep all generated code typed, documented and covered by tests. Include migrations, environment variable examples, local setup and deployment runbook.
10. At each phase, deliver working software and a short QA report with known gaps, source limitations and next decisions. Do not mark a feature complete if it is only a static UI.
11. Escalate any API capability assumption before coding. If an API does not expose a metric or historical range, implement a transparent fallback or mark unavailable—never fabricate it.

### Definition of done
A module is done only when its data source, permissions, schema, sync/refresh behaviour, metric definitions, loading/empty/error states, audit trail, tests, MCP exposure (where applicable) and user workflow are implemented—not merely when its screen renders.

---

## 15. Research and source references

### Primary product baseline
- `Onsite.so Teardown & Build Plan.pdf`, 20 pages, uploaded in this conversation (30 Nov 2026). Used for the feature inventory, workflows, pipeline approach, module sequencing, risk register and proposed stack.

### Official Google & Claude documentation references
- **Search Console API reference:** https://developers.google.com/webmaster-tools/v1/api_reference_index — Defines Search Analytics, Sitemaps, Sites and URL Inspection API surface.
- **Business Profile Performance API:** https://developers.google.com/my-business/reference/performance/rest — Defines available daily/monthly performance reporting endpoints and keyword impression reporting.
- **Business Profile review resource:** https://developers.google.com/my-business/reference/rest/v4/accounts.locations.reviews — Defines review fields including `starRating`, `comment`, `createTime`, `updateTime` and reply details.
- **Reviews list method:** https://developers.google.com/my-business/reference/rest/v4/accounts.locations.reviews/list — Defines paginated review retrieval, verified-location requirement, maximum page size and aggregate rating/count response.
- **Work with review data:** https://developers.google.com/my-business/content/review-data — Documents listing/retrieving reviews and replying/deleting replies.
- **Review reply method:** https://developers.google.com/my-business/reference/rest/v4/accounts.locations.reviews/updateReply — Documents update/reply method and required authorization scopes.
- **Business Performance API change log:** https://developers.google.com/my-business/content/performance/change-log — Tracks API changes, including recent metric additions/deprecations.
- **Claude Remote MCP Connectors:** https://support.claude.com — Defines requirements for custom remote MCP connectors (HTTPS port 443 reachability, individual OAuth member connections in Team/Enterprise plans, avoiding shared credentials).

> **Capability note:** GBP review and performance APIs expose source data; sentiment/topic analysis in this product is a derived O+ feature. Review API timestamps permit historical grouping of retrievable reviews, but the platform must not claim to reconstruct versions or metrics that were not captured. Social SERP visibility is based on observed search results and is not a social-network analytics feed.

*End of specification.*
