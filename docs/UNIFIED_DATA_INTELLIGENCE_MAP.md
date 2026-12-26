creee# VYUH Unified Data & Cross-Source Intelligence Map
**Sources:** Google Analytics 4 (GA4) · Google Search Console (GSC) · Bing Webmaster Tools · Cloudflare

> **Purpose:** This document catalogues every signal VYUH can collect and present from **GA4**, **GSC**, **Bing Webmaster**, and **Cloudflare**—both **individually** and **combined in one place**—along with the exact database models, cross-source joins, diagnostic use cases, and metric-hygiene rules.

---

## Executive Summary: Why "All 4 in One Place" Matters

Each platform sees only one slice of the truth:

| Platform | What It Sees | Blind Spot on Its Own |
|---|---|---|
| **GSC** | What users searched on Google, where you ranked, and whether they clicked | Doesn't know what happened *after* the click (engagement, leads, revenue) or if Googlebot hit edge errors |
| **GA4** | What visitors did on-site, which channel/AI assistant sent them, and what converted | Doesn't know search impressions, missed CTR, keyword intent, or why organic traffic dropped before reaching the site |
| **Bing Webmaster** | Bing search demand, Bing crawl/index counts, inbound links, broken URLs, & Bing AI citations | Smaller share than Google alone; no post-click conversion or real-time edge telemetry |
| **Cloudflare** | Every HTTP request at the edge: latency, cache hit rate, `2xx/3xx/4xx/5xx`, WAF blocks, & exact AI/Search bot crawls | Doesn't know which crawled pages actually rank, get search clicks, or make money |

**When VYUH combines all four in one place**, teams move from isolated charts to an **end-to-end causal chain**:
`Edge & Bot Access (Cloudflare) → Crawl & Indexation (GSC + Bing) → Search & AI Visibility (GSC + Bing AI) → Traffic, Engagement & Revenue (GA4)`

---

## Part 1 — Individual Source Capabilities

### 1.1 Google Search Console (GSC)
**Stored in VYUH:** `GscDailyTotal`, `GscQueryFact`, `GscPageFact`, `GscQueryPageFact`, `GscDimensionFact`, `UrlInspection`, `GscGenerativeAiDailyFact`, `QueryClassification`

| Category | Metrics & Dimensions Available | What Users Can See & Decide |
|---|---|---|
| **Overall Search Performance** | `clicks`, `impressions`, weighted `avgPosition` (`positionSum / impressions`), `CTR`, `isProvisional` flag | Daily/weekly/monthly search demand vs click capture; provisional-data awareness on recent 2–3 days |
| **Search Types** | `WEB`, `IMAGE`, `VIDEO`, `NEWS`, `DISCOVER` (`GscDailyTotal` / `GscDimensionFact`) | Separate core web SEO drops from Discover, News, Image, or Video volatility |
| **Query Intelligence** | `query`, `clicks`, `impressions`, `CTR`, `position`, `isBranded`, `bucketName`, plus `QueryClassification` (intent, topic cluster, funnel stage, commercial priority) | Branded vs non-branded demand, striking-distance keywords (pos 4–20), low-CTR high-impression queries, intent mix |
| **Page Performance** | `pageUrl`, `pageType`, `clicks`, `impressions`, `CTR`, `position` | Top winners/losers by landing page, page-type contribution (blogs vs product/service vs category) |
| **Query × Page Matrix** | `GscQueryPageFact` (`query` + `pageUrl` + `country` + `device`) | Keyword cannibalisation (multiple URLs competing for one query), exact query-level drivers behind a page's drop |
| **Device & Geo** | `GscDimensionFact` (`MOBILE`, `DESKTOP`, `TABLET`; `country` ISO codes) | Mobile-first ranking gaps, country-specific demand surges or drops |
| **URL Inspection** | `verdict` (`PASS`/`NEUTRAL`/`FAIL`), `coverageState`, `declaredCanonical` vs `googleCanonical`, `robotsTxtState`, `lastCheckedAt` | Indexing blockers, canonical overrides by Google, `robots.txt` blocks on critical pages |
| **Generative AI / AI Mode** | `GscGenerativeAiDailyFact` (`clicks`, `impressions`, `ctr` by `pageUrl`, `country`, `device`) | Google AI search-appearance visibility where property/API exposes it |

---

### 1.2 Google Analytics 4 (GA4)
**Stored in VYUH:** `Ga4DailyFact`, `Ga4ChannelFact`, `Ga4LandingPageFact`, `Ga4LandingPageChannelFact`

| Category | Metrics & Dimensions Available | What Users Can See & Decide |
|---|---|---|
| **Site-Wide Engagement & Outcomes** | `sessions`, `users`, `views`, `engagementRate`, `avgSessionSec`, `keyEvents`, `revenue` | Overall site health, traffic quality (engaged vs bounced), and true business outcomes (leads/purchases/revenue) |
| **Channel & Source/Medium** | `channel` (`Organic Search`, `Direct`, `Paid Search`, `Organic Social`, `Referral`, `Email`, `AI Referral`), `sourceMedium`, `sessions`, `keyEvents`, `revenue` | Channel mix shifts, whether organic drops are isolated to SEO or site-wide (e.g., tracking outage / seasonality) |
| **AI Assistant Referral Tracking** | `isAiReferral` flag on `Ga4ChannelFact` (e.g. `chatgpt.com / referral`, `perplexity.ai / referral`, `claude.ai`, `gemini.google.com`, `copilot.microsoft.com`) | Real human sessions, key events, and revenue arriving from LLM answer engines |
| **Landing Page Outcomes** | `pagePath`, `pageTitle`, `sessions`, `keyEvents`, `is404` flag | Which pages actually convert, which high-traffic pages produce zero conversions, and 404 landing-page leaks |
| **Landing Page × Channel × Device × Geo** | `Ga4LandingPageChannelFact` (`engagedSessions`, `keyEvents`, `purchases`, `revenue` by `landingPage`, `sourceMedium`, `device`, `country`) | True Organic-only conversion rate per landing page, segmented by Mobile vs Desktop and Country |

---

### 1.3 Bing Webmaster Tools
**Stored in VYUH:** `BingDailyFact`, `BingQueryFact`, `BingPageFact`, `BingIssueFact`, plus Bing AI imports (`BingAiCitationDailyFact`, `BingAiGroundingQueryFact`, `BingAiPageCitationFact`)

| Category | Metrics & Dimensions Available | What Users Can See & Decide |
|---|---|---|
| **Bing Search Performance** | `clicks`, `impressions`, weighted `avgPosition`, `BingQueryFact`, `BingPageFact` | Non-Google search demand, query-level & page-level rankings on Bing/Yahoo/DuckDuckGo ecosystem |
| **Indexation & Crawl Health** | `inIndex`, `pagesCrawled`, `crawlErrors`, `inboundLinks` (`BingDailyFact`) | Daily crawl volume, index size expansion/contraction, and external link growth |
| **Technical Crawl Issues** | `BingIssueFact` (`url`, `issueType`: `Client Error (404)` / `Moved (301)` / `Blocked by robots.txt` / `Server Error (5xx)`, `statusCode`, `inboundLinks`) | Prioritised technical fixes weighted by `inboundLinks` (broken URLs that still carry backlink equity) |
| **Bing AI Performance (GEO)** | `citationCount`, `citedPagesCount`, `averageCitedPages`, `groundingQuery`, `intent`, `topic`, `citationShare`, `mappedPageUrl` | How often Bing/Copilot cites the site, which grounding queries trigger citations, and which URLs are cited |

---

### 1.4 Cloudflare
**Stored in VYUH:** `CloudflareEdgeDailyFact`, `CrawlerLogSummary`, `CrawlerUrlStat`, `CrawlerUrlDailyFact`

| Category | Metrics & Dimensions Available | What Users Can See & Decide |
|---|---|---|
| **Edge Traffic & Performance** | `totalRequests`, `cachedRequests`, cache hit ratio, `bandwidthBytes`, `cachedBytes`, `avgEdgeResponseMs` | Origin load vs CDN offload, TTFB/edge speed regressions, bandwidth cost savings |
| **HTTP Status & Reliability** | `status2xx`, `status3xx`, `status4xx`, `status5xx`, `threats` | Real-time `5xx` server errors, `4xx` spikes, redirect bloat (`3xx`), and WAF/security threat surges |
| **Bot & Crawler Activity** | `CrawlerLogSummary` (`botFamily`, `botCategory`: `SEARCH` / `AI_ASSISTANT` / `AI_TRAINING` / `SEO_TOOL`, `verified`, `requests`, `urlsCrawled`, status codes) | Exact crawl share across `Googlebot`, `Bingbot`, `GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, `PerplexityBot`, `Applebot`, `AhrefsBot` |
| **Per-URL Bot & AI Crawl Matrix** | `CrawlerUrlDailyFact` & `CrawlerUrlStat` (`url`, `botProvider`, `botName`, `botPurpose`, `verificationStatus`, `totalRequests`, `2xx/3xx/4xx/5xx`, `aiViews`, `changePct`) | Which exact URLs AI bots vs Search bots are crawling, which bots are getting `403/404/5xx`, and whether crawlers are verified or spoofed |

---

## Part 2 — Cross-Source Combinations (What VYUH Unlocks at One Place)

Combining these 4 sources on shared keys (`siteId`, `date`, normalized `pageUrl` / `pagePath`, `device`, `country`) unlocks intelligence that **no single tool can produce alone**:

### 2.1 GSC + GA4: Search Demand → Business Outcome Funnel
*Join key: `siteId` + `date` + normalized `pageUrl ↔ landingPage` (filtered to Organic Search)*

1. **True SEO ROI by Landing Page**
   - **Combined View:** `GSC Impressions → GSC Clicks → CTR → Avg Position → GA4 Organic Sessions → Engaged Sessions → Key Events → Revenue`.
   - **Decision Unlocked:** Distinguishes "vanity traffic" pages (high clicks, low engagement/0 conversions) from "revenue engines" (moderate clicks, high conversion rate).
2. **High-Traffic / Zero-Conversion Leak Detection**
   - **Logic:** Pages with strong GSC clicks + GA4 Organic Sessions but `0` `keyEvents` (only fired when `siteHasKeyEvents = true` so unconfigured GA4 properties don't trigger false positives).
   - **Decision Unlocked:** Surfaces CRO, CTA, or search-intent mismatch issues on already-ranking pages.
3. **404 & Broken Landing Page Revenue Leak**
   - **Logic:** GSC `GscPageFact` still sending `clicks > 0` to URLs flagged `is404 = true` in `Ga4LandingPageFact`.
   - **Decision Unlocked:** Immediate redirect (`301`) or page-restoration priority ranked by lost search clicks.
4. **Device & Country Conversion Gap**
   - **Logic:** Compare GSC `MOBILE` vs `DESKTOP` click share & CTR against GA4 `MOBILE` vs `DESKTOP` engagement rate & conversion rate.
   - **Decision Unlocked:** Pinpoints when Google sends mobile traffic to a page with a broken mobile UX/checkout.
5. **Tracking & Reporting Sanity Check**
   - **Logic:** Track the ratio of `GSC Clicks` vs `GA4 Organic Google Sessions` over time.
   - **Decision Unlocked:** If GSC clicks stay flat while GA4 Organic Sessions drop sharply, VYUH flags a **GA4 tag / consent-banner / tracking issue** rather than an SEO ranking drop.

---

### 2.2 GSC + Bing: Dual-Engine Search & Indexation Parity
*Join key: `siteId` + `date` + normalized `query` / `pageUrl`*

1. **Search Engine Dependency & Diversification**
   - **Combined View:** Google (`GscDailyTotal`) vs Bing (`BingDailyFact`) clicks, impressions, CTR, and trend direction side by side.
   - **Decision Unlocked:** Shows whether a drop is a **Google-specific algorithm/SERP shift** (Bing stays flat/up) or a **site-wide/brand-demand issue** (both Google and Bing drop together).
2. **Cross-Engine Query & Page Opportunity Gap**
   - **Logic:** Queries/pages ranking Top 5 with strong CTR on Bing (`BingQueryFact`/`BingPageFact`) that rank Position 11–30 or have low CTR on Google (`GscQueryFact`/`GscPageFact`), and vice versa.
   - **Decision Unlocked:** Proven high-converting topics on one engine become immediate optimisation targets on the other.
3. **Indexation & Backlink-Weighted Technical Triage**
   - **Logic:** Pair `BingIssueFact` (`404`, `301`, `5xx`, `robots.txt` + `inboundLinks`) with GSC `UrlInspection` (`verdict`, `googleCanonical`, `coverageState`).
   - **Decision Unlocked:** Catch canonical/robots/404 problems on URLs with real external backlinks before Google de-indexes them.

---

### 2.3 Cloudflare + GSC + Bing: Edge Reliability, Crawl Budget & Bot Economics
*Join key: `siteId` + `date` + normalized `url`*

1. **Technical Root Cause of Traffic Drops (Edge → Crawl → Rank)**
   - **Logic:** Correlate day-by-day `CloudflareEdgeDailyFact` (`status5xx`, `status4xx`, `avgEdgeResponseMs`, `threats`) with `GscDailyTotal` / `BingDailyFact` impressions and clicks.
   - **Decision Unlocked:** Proves whether a ranking/click drop was caused by an origin outage, slow edge TTFB, or an aggressive WAF rule rather than content quality.
2. **Crawl Budget Waste vs High-Value Neglect**
   - **Logic:** Join `CrawlerUrlDailyFact` (`Googlebot` / `Bingbot` hit count + HTTP status) with `GscPageFact` (`clicks`, `impressions`) and `UrlInspection` (`verdict`).
   - **Decision Unlocked:**
     - **Crawl Waste:** Bots hitting `404`/`301`/non-indexed parameter URLs thousands of times.
     - **Crawl Starvation:** Money/ranking pages receiving `0` or declining `Googlebot` hits.
3. **WAF / Bot-Management False Positives**
   - **Logic:** Cloudflare `CrawlerLogSummary` showing `status4xx` (`403`/`429`) or `threats` on `verified = true` `Googlebot`, `Bingbot`, or `OAI-SearchBot`.
   - **Decision Unlocked:** Alerts engineering immediately if Cloudflare Bot Fight Mode / WAF is accidentally blocking search or AI crawlers.

---

### 2.4 Cloudflare + Bing AI + GSC + GA4: The Complete AI / GEO Attribution Loop
*This is VYUH's signature 4-source capability—connecting AI bot crawling all the way to AI referral revenue.*

| Stage | Source | Signal in VYUH | Question Answered |
|---|---|---|---|
| **1. AI Discovery & Retrieval** | **Cloudflare** (`CrawlerUrlDailyFact`, `CrawlerLogSummary`) | `GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, `Claude-SearchBot`, `PerplexityBot` requests & `2xx/4xx/5xx` per URL | *Can AI crawlers actually reach our key pages cleanly, and what are they fetching?* |
| **2. AI Citation & Grounding** | **Bing AI** (`BingAiCitationDailyFact`, `BingAiGroundingQueryFact`, `BingAiPageCitationFact`) + **GSC GenAI** (`GscGenerativeAiDailyFact`) | Cited pages, citation share, grounding queries, AI search impressions/clicks | *Which topics and URLs are LLMs citing and grounding answers on?* |
| **3. AI Referral Traffic** | **GA4** (`Ga4ChannelFact` where `isAiReferral = true`, `Ga4LandingPageChannelFact`) | Sessions from `chatgpt.com`, `perplexity.ai`, `claude.ai`, `gemini.google.com`, `copilot.microsoft.com` by landing page | *Are those AI citations turning into real human visits?* |
| **4. Business Outcome** | **GA4** (`keyEvents`, `purchases`, `revenue`) | Conversions & revenue from `AI Referral` sessions | *Which AI-cited pages generate actual leads and revenue?* |

**High-Value Combined AI Insights:**
- **AI Crawler Blind Spots:** Pages with high GA4 conversions or GSC clicks where `OAI-SearchBot` / `PerplexityBot` either never crawl or hit `403/404/5xx`.
- **Training vs Search vs Live User Fetch Split:** Compare `AI_TRAINING` (`GPTBot`, `ClaudeBot`) vs `AI_SEARCH_DISCOVERY` (`OAI-SearchBot`, `PerplexityBot`) vs `AI_USER_RETRIEVAL` (`ChatGPT-User`, `Perplexity-User`) on Cloudflare against GA4 `AI Referral` sessions.
- **Citation-to-Click Gap:** Pages with high Bing AI citations or GSC GenAI impressions but near-zero GA4 AI Referral sessions (users getting zero-click answers vs clicking through).

---

### 2.5 All 4 Together: The 360° Single-URL Diagnostic View
For any important URL on a client site, VYUH can display one unified row/drawer:

- **Cloudflare:** Edge status (`200/301/404/5xx`), `avgEdgeResponseMs`, `Googlebot` hits, `Bingbot` hits, `AI Bot` hits (`GPTBot`/`PerplexityBot`/`ClaudeBot`).
- **GSC:** Index verdict (`PASS`/`FAIL`), canonical match (`declared` vs `google`), Impressions, Clicks, CTR, Avg Position, top driving queries.
- **Bing:** Bing Clicks, Impressions, Position, Bing technical issues (`404`/`301`/`5xx`), `inboundLinks`, Bing AI citations.
- **GA4:** Organic Sessions, Engaged Sessions, AI Referral Sessions, Key Events, Revenue, `is404` status.

---

## Part 3 — Metric Hygiene & Integrity Rules

To ensure executive and client-facing accuracy, VYUH enforces strict boundaries when combining sources:

1. **Never Merge Incompatible Metrics:**
   - Never sum `GSC Clicks + Bing Clicks` with `GA4 Sessions` into one blended "traffic" number.
   - Always label each metric with its source (`GSC`, `GA4`, `Bing`, `CF`) and unit.
2. **Never Treat Missing / Unconfigured Data as Zero:**
   - If GA4 `keyEvents` are globally `0` (not configured), display *"GA4 keyEvents not configured"*—never flag pages as *"0 conversions"* opportunities.
   - If Cloudflare or Bing is not connected, explicitly state the source is not connected rather than rendering `0` bot hits or `0` crawl errors.
3. **Respect Provisional & Sampled Data:**
   - Flag recent GSC rows (`isProvisional = true`) and sampled Bing AI / thresholded GA4 reports transparently.
4. **Verify Bot Identity:**
   - Distinguish `verified = true` crawlers (reverse-DNS / ASN verified via Cloudflare) from unverified user-agent strings (`VERIFICATION_UNAVAILABLE` / `UNVERIFIED`).
5. **Normalize URLs & Timezones Before Joining:**
   - Strip tracking query parameters, normalize trailing slashes/hosts (`www` vs apex) when matching `GscPageFact.pageUrl` ↔ `Ga4LandingPageFact.pagePath` ↔ `CrawlerUrlStat.url`, and align date windows to the site's reporting timezone.

---

## Part 4 — What VYUH Already Has vs Future Expansion

| Capability | Current VYUH Status | Source / Model |
|---|---|---|
| GSC daily, queries, pages, query×page, device/country, URL inspection | **Live in DB & UI** | `GscDailyTotal`, `GscQueryFact`, `GscPageFact`, `GscQueryPageFact`, `GscDimensionFact`, `UrlInspection` |
| GA4 daily, channels, AI referrals, landing pages, LP×channel×device×geo | **Live in DB & UI** | `Ga4DailyFact`, `Ga4ChannelFact`, `Ga4LandingPageFact`, `Ga4LandingPageChannelFact` |
| Bing daily, queries, pages, technical issues (`404/301/5xx/robots`) | **Live in DB & UI** | `BingDailyFact`, `BingQueryFact`, `BingPageFact`, `BingIssueFact` |
| Bing AI citations & grounding queries | **Live via CSV/import batch** | `BingAiCitationDailyFact`, `BingAiGroundingQueryFact`, `BingAiPageCitationFact` |
| Cloudflare edge analytics + bot/AI crawler logs per URL | **Live in DB & UI** (requires CF token / Logpush) | `CloudflareEdgeDailyFact`, `CrawlerLogSummary`, `CrawlerUrlStat`, `CrawlerUrlDailyFact` |
| Cross-source RCA (`explainMetricChange`), Multi-Horizon Radar, Opportunity Engine | **Live in semantic layer** | `src/lib/semantic/*` |
| *Optional Next Expansions* | **Available via existing APIs if needed** | GSC `searchAppearance` & Sitemaps status; GA4 custom dimensions/events & funnel steps; Bing PageSpeed/backlink anchor text; Cloudflare Core Web Vitals (RUM) & ASN/country bot breakdown |
