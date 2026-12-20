# VYUH — Proactive Insights, Alerts & Opportunity Intelligence PDR
**Document:** Product Design & Requirements Specification (`docs/PROACTIVE_INTELLIGENCE_PDR.md`)  
**Status:** Production Architecture Specification (aligned with VYUH v2)  
**Primary Principle:** `DATA → INSIGHTS / RADAR (Deterministic Detection) → AI (Evidence-Backed RCA & Explanation) → USER`

---

## 1. Purpose & Architectural Separation

SEO teams miss critical wins and silent regressions because they only check dashboards after a client notices a traffic drop. VYUH solves this by continuously scanning all connected data sources (**GSC**, **GA4**, **Bing Webmaster**, **Cloudflare**, **CrUX**) and surfacing **only verified, prioritized, non-duplicate findings**.

### Strict Ownership Boundary
| Layer | Owner | Responsibility |
|---|---|---|
| **Ingestion & Connectors** | `src/lib/connectors/*`, `src/lib/services/sync.ts` | Pulls raw data with multi-account failover, tags `isProvisional`, records `lastSyncAt` / `syncError`. |
| **Canonical Semantic Layer** | `src/lib/semantic/queries.ts`, `v4-client-data.ts` | Single source of truth for metrics, date windows, branded/intent/silo classification, and query coverage %. |
| **Deterministic Detection** | `multi-horizon-radar.ts`, `opportunity-engine.ts`, `rule-library.ts`, `intent-shift-detector.ts` | Runs scheduled & event-driven checks across `7d`, `28d`, and `90d` horizons, computes severity/priority, deduplicates, and emits structured `Alert` & `Opportunity` records. |
| **AI Investigation & RCA** | `metric-reasoning.ts`, `src/lib/ai/*`, MCP (`run_live_rca`) | Never runs a parallel anomaly detector. Consumes Radar/Insight findings, tests competing hypotheses against evidence, and outputs root causes + 14/28/56-day verification plans. |

---

## 2. What All We Check (Complete Detector Matrix)

### A. Multi-Horizon Anomaly Radar (`7d · 28d · 90d`)
Implemented in `src/lib/semantic/multi-horizon-radar.ts` and `src/lib/semantic/anomaly-engine.ts`:
- **7-Day Early Warning (`persistAlerts: true`)**: Catches sudden click drops, CTR compression, indexing shocks, or sync anomalies before they ruin a monthly report.
- **28-Day Momentum (`persistAlerts: true`)**: Tracks sustained click/impression/session shifts, content decay, and emerging query/page winners.
- **90-Day Structural**: Surfaces long-term brand-vs-non-brand shifts, topic silo erosion, and seasonal baseline normalization.

### B. Deterministic Rule Library (`R01–R13`) & Opportunity Engine
Implemented in `src/lib/semantic/rule-library.ts` and `src/lib/semantic/opportunity-engine.ts`, grouped into 5 priority buckets:

1. **Immediate Attention (`IMMEDIATE_ATTENTION` / `Protect`)**:
   - **Content Decay / Recovery (`R06-01`, `CONTENT_RECOVERY`)**: Pages losing ≥20% Google clicks compared to the prior period while retaining impressions or historical value.
   - **Technical & Crawl Risk (`TECHNICAL_RISK`)**: High-value URLs returning HTTP `4xx`/`5xx` to bots, `404` GA4 landing pages receiving active organic sessions, or unindexed commercial URLs.
   - **AI Bot Blocking (`R10-01`)**: Cloudflare edge logs showing `403` / `5xx` blocks against `OAI-SearchBot`, `GPTBot`, `ClaudeBot`, or `PerplexityBot`.
   - **High-Traffic Zero-Conversion Pages (`R07-03`)**: GA4 landing pages with ≥100 sessions and `0` key events (strictly gated on property-wide `keyEvents > 0` to prevent false positives).
   - **Platform Sync / Coverage Risk**: `syncStatus === "DEGRADED"`, stale sources (>48h), or baseline coverage `<60%`.

2. **Quick Wins (`QUICK_WINS` / `Grow`)**:
   - **Striking-Distance Queries (`R02-01`, `STRIKING_DISTANCE`)**: Queries ranking in **Positions 4–10** with high impressions, prioritized by commercial/transactional intent.
   - **Page-Two Opportunities (`R02-02`)**: Queries in **Positions 11–20** with ≥100 impressions ready for internal linking & heading optimization.
   - **High-Impression, Low-CTR (`LOW_CTR`)**: Queries/pages underperforming expected CTR for their position.
   - **Low-Traffic High-Conversion Pages (`R07-04`)**: Pages with `10–99` GA4 sessions and `≥2` key events (proven converters needing organic visibility).

3. **Growth Opportunities (`GROWTH`)**:
   - **Search Impression Expansion (`R01-01`)**: Non-branded & category-level impression surges.
   - **Commercial & Prompt Gaps (`COMMERCIAL_GAP`)**: High-impression search queries mapped to `PromptLibraryItem`s that lack a dedicated landing page (`mappedUrl === null`).
   - **Query & Topic Silo Shifts (`intent-shift-detector.ts`)**: Emerging informational, comparison, or commercial clusters gaining momentum across silos.

4. **Business & Cross-Source Opportunities (`BUSINESS`)**:
   - **GSC + GA4 Divergence (`CROSS_SOURCE`)**: Clicks rising while organic sessions fall (tracking/UX drop-off), or strong engagement without conversions.
   - **GSC + Bing Divergence (`R09-04`)**: Pages ranking or growing faster on Bing than Google (or vice versa).
   - **Local / Brand & Social SERP (`R08-01`, `R13-01`)**: GBP rating-sentiment mismatches and branded SERPs missing owned social profiles.

5. **AI Visibility & Crawler Intelligence (`AI-first`)**:
   - **Active AI Assistant Referrals (`R12-01`, `AI_VISIBILITY`)**: Paired Cloudflare AI bot reads → GA4 AI referral visits → conversions.
   - **AI Bot Crawl vs Google Click Discrepancies (`R12-11`)**: High-performing Google pages ignored by AI search bots, or pages heavily read by AI bots without referral yield.

6. **Recently Improved (`RECENTLY_IMPROVED` / `Done`)**:
   - Recovering pages, resolved technical errors, and positive post-implementation gains (`GROWTH_WIN`).

---

## 3. How We Check & How Often We Check

| Trigger | Cadence | What Runs |
|---|---|---|
| **Scheduled Cron (`vercel.json` → `/api/cron/sync`)** | Automated daily (`0 4 * * *`, `maxDuration = 300`, 4 sites in parallel) | Incremental 7d GSC + GA4 + Bing + Cloudflare + CrUX sync via multi-account failover + OAuth bookkeeping cleanup (>7d). |
| **On-Demand Background Auto-Sync (`/api/sync/auto`)** | Triggered silently on workspace open when `lastSyncAt > 4 hours` or empty (single-flight per site) | Syncs stale/missing sources (GSC 28–90d, GA4 28–60d, Bing, Cloudflare), then runs **Intent Shift Detector**, **Multi-Horizon Radar (`7d/28d/90d`)**, and **Opportunity Engine**. |
| **Post-Implementation Verification** | `14d`, `28d`, `56d` after an `Opportunity` is marked `IMPLEMENTED` | Automatically logs an `Annotation` (`SEO_TEST`) so before/after click, impression, CTR, position, and GA4 session impact is tracked. |

---

## 4. How We Verify That We Actually Checked (Auditability & Transparency)

Every check leaves an explicit, user-inspectable trail — never a silent black box:
1. **Closed "All Platform Checks & Anomaly Tests" Accordion (`Insights` tab)**: Lists **every** rule/check evaluated on the site (passed, flagged, or action-needed) with exact entity counts so teams see what was tested even when nothing triggered.
2. **Per-Site & Per-Source Sync Health (`/data-checks`, `Site.syncStatus` / `syncError`)**: Reports `HEALTHY` vs `DEGRADED` with exact failing source error strings and `lastSyncAt` timestamps.
3. **Query Coverage & Freshness Tagging (`ClientTopBar.periodLine`)**: Displays `GSC final (PT)` end date and `{queryCoveragePct}% query clicks covered` so teams know what share of total clicks is visible in query-level breakdowns.
4. **Immutable `AuditLog`**: Records every `SCHEDULED_SYNC`, `OPPORTUNITY_*`, `ANNOTATION_CREATED`, and MCP action with `orgId`, `userId`, `clientId`, and metadata.

---

## 5. How We Prevent False Positives & False Negatives

| Risk | Safeguard Implemented |
|---|---|
| **Mutable latest 48h GSC data causing fake "drop" alerts** | GSC rows within the last 2–3 days are tagged `isProvisional: true`. `getSiteOverview` keeps `current` strictly within `[currentStart, currentEnd]` (finalized window) and isolates provisional days into `preliminary` + hatched chart tail. |
| **Incomplete historical baseline making deltas look huge** | If baseline sync coverage `< 60%` (`verifications.gsc.baselineCoveragePct < 60`), comparison deltas are suppressed (`comparisonHidden = true`) and a backfill prompt is shown. |
| **Tiny sample sizes triggering noisy alerts** | Minimum volume cutoffs (`≥ 100` impressions for striking-distance / page-2, `≥ 100` sessions for CRO zero-conversion flags, `minClicks` cutoffs in live RCA). |
| **Unconfigured GA4 conversions flagging every page as "0 conversions"** | `R07-03` only fires when property-wide `fourTool.ga4.metrics.keyEvents > 0`. |
| **Same issue spamming 10 duplicate alerts** | Deterministic `dedupeKey` (`buildAlertDedupeKey`) increments `occurrenceCount` and updates `lastDetectedAt` on the existing alert instead of creating duplicates. |
| **One-sided / overconfident alerts** | Every alert carries **Two-Sided Reasoning**: `validReasoning` (supporting signals), `incorrectReasoning` (seasonality, canonical, sample size, sync caveats), and `validityAssessment` (`high` / `medium` / `low` confidence). |
| **Cross-contamination of missing data as `0`** | Disconnected or empty sources render `V4UnavailableCard` ("Connect" / "No data for these dates") — never `0`. |

---

## 6. Hypotheses Tested During Investigation & RCA

When an anomaly or metric shift is detected, VYUH's reasoning engine (`src/lib/semantic/metric-reasoning.ts` + MCP `run_live_rca`) tests **8 competing hypotheses** rather than guessing:
1. **Platform / Sync / Tracking Failure**: Did a connector fail, sync partially, or lose GA4 tracking (`trackingRatio` drop)?
2. **Search Demand / Impressions Effect**: Did overall search interest expand or contract (`(I2 - I1) * ((CTR1 + CTR2) / 2)`)?
3. **CTR Compression / SERP Crowding**: Did impressions hold steady or grow while CTR dropped (AI Overviews, Paid Ads, SERP feature shifts)?
4. **Ranking Position Shift**: Did average position move on core non-branded or branded terms?
5. **Branded vs Non-Branded Mix Shift**: Is movement driven by brand demand or category-level non-branded visibility?
6. **Technical / Crawl / Indexing Regression**: Did 4xx/5xx errors, canonical changes, or Bing/Googlebot crawl drops hit key URLs?
7. **External Events, Google Updates & Seasonality**: Does the inflection date align with `GOOGLE_SEARCH_UPDATES`, client `Annotation`s, or festive/seasonal baselines?
8. **Cross-Engine / Cross-Channel Corroboration**: Does GA4 organic traffic move in lockstep with GSC clicks, and do Google & Bing agree or diverge?

---

## 7. Exact Data Presented to Show Users *Where* Anomalies Are Happening

When a user clicks any KPI tile, Insight card, Alert, or Overview card, VYUH routes them to `/sites/[siteId]/detail/[cardId]?days=...`, `/sites/[siteId]/insights/[slug]`, or `/alerts/[alertId]`, presenting:
- **Exact Entity Breakdown**: Ranked affected **Queries**, **Pages (URLs)**, **Topic Silos**, **GA4 Channels**, **Search Engines (Google vs Bing)**, and **AI Bot Families** with `Before`, `Now`, `Delta`, `% Change`, and `NEW` / `LOST` / `Pos 4–10` tags.
- **Inflection Timeline**: Day-by-day `current` vs `previous` series with `◆` annotation markers and shaded provisional tail.
- **Source & Filter Provenance**: Exact report name, date range, applied filters, rows read, and external deep-link (`Open in Search Console` / `GA4` / `Bing`).
- **Actionable Next Steps & 14/28/56d Verification Plan**: Concrete execution checklist with one-click conversion into an `IMPLEMENTED` `SEO_TEST` annotation or a `TrackedGroup` report.
