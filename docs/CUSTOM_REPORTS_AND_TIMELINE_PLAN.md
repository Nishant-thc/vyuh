imp# VYUH Custom Reports, Interactive Timeline & Impact Insights — Implementation Plan

> **Goal:** Make **Custom Reports + Event Timeline + Post-Change Impact Insights** a flagship capability of VYUH across both **Claude MCP** and the **VYUH UI**, sharing one unified data model so anything created or marked in Claude appears immediately in VYUH (and vice versa).

---

## 1. Core Product Architecture

### Single Source of Truth (Claude MCP ↔ VYUH UI)
Every custom report lives in `ClientReport` and every timeline event lives in `ReportEvent` (linked to `PageSnapshot` and `PageChangeLog` where URLs are provided):
- **Create in Claude → View & explore in VYUH:** Claude creates a report (e.g., *"MG Dec Blog Queries — GSC + GA4"*) via MCP; it immediately appears in `/sites/[siteId]/reports` and `/reports` with a `Claude MCP` badge.
- **Plot events in Claude or VYUH:** Saying *"Mark that MG Motors meta tags were updated on Dec 10"* in Claude (or clicking `+ Plot Event` in VYUH) drops an event pin onto the report's **Timeline**, optionally captures a `PageSnapshot`, and triggers **Before vs After Impact Evaluation** in the **Insights** tab.
- **Fetch later in Claude:** In any future chat, Claude can call `report_manage(action="list")` / `report_manage(action="get")` to pull updated GSC, GA4, Bing, and Cloudflare numbers, timeline series, and impact verdicts without rebuilding the query or URL list.

---

## 2. Database Schema Extensions (`prisma/schema.prisma`)

### A. Extend `ClientReport`
Add fields (with safe defaults for backward compatibility with existing `CUSTOM_SHEET` rows):
- `reportType String @default("CUSTOM_SHEET")` — `CUSTOM_SHEET` | `SILO_TRACKER` | `QUERY_COHORT` | `PAGE_COHORT`
- `siloId String?` — optional link to `TrackedGroup` so silo reports stay live as items are added
- `scopeJson String @default("{}")` — `{ queries?: string[], urls?: string[], urlRegex?: string, queryRegex?: string, filters?: Record<string, unknown> }`
- `createdVia String @default("UI")` — `UI` | `MCP`
- `updatedAt DateTime @updatedAt`
- `deletedAt DateTime?`

### B. New `ReportEvent` Model
```prisma
model ReportEvent {
  id                  String   @id @default(cuid())
  siteId              String
  reportId            String?  // If null, applies site-wide across all reports for this site
  date                String   // YYYY-MM-DD in site timezone
  title               String   // e.g. "MG Motors Meta Tags Updated"
  category            String   // META_UPDATE | CONTENT_UPDATE | TECHNICAL_FIX | NEW_CONTENT | SCHEMA | INTERNAL_LINKING | ALGORITHM_UPDATE | OTHER
  note                String   @default("")
  affectedUrlsJson    String   @default("[]")
  affectedQueriesJson String   @default("[]")
  trackedMetricsJson  String   @default("[]") // e.g. ["gsc_ctr", "gsc_clicks", "gsc_position", "ga4_sessions"]
  beforeSnapshotId    String?
  afterSnapshotId     String?
  source              String   @default("UI") // UI | MCP
  createdByUserId     String?
  createdAt           DateTime @default(now())

  site   Site          @relation(fields: [siteId], references: [id], onDelete: Cascade)
  report ClientReport? @relation(fields: [reportId], references: [id], onDelete: Cascade)

  @@index([siteId, date])
  @@index([reportId, date])
}
```

---

## 3. Backend Engine (`src/lib/semantic/report-timeline.ts`)

### A. Scoped Multi-Source Time Series (`buildReportTimeline`)
Given a `reportId` and date range (`startDate`..`endDate`, default 60–90 days so before/after windows are visible):
1. Resolves the report's **scope**:
   - `siloId` → reads `TrackedGroup.itemsJson`
   - `scopeJson.queries[]` / `scopeJson.urls[]` / regexes → filters facts to exact cohort
   - Unscoped → site-wide daily totals
2. Aggregates daily series across **GSC + GA4 + Bing + Cloudflare**:
   - **GSC:** `clicks`, `impressions`, `ctr` (`clicks / impressions * 100`), weighted `position` (`positionSum / impressions`), `isProvisional`
   - **GA4:** `sessions`, `organicSessions`, `keyEvents`, `revenue`, `aiReferralSessions`
   - **Bing:** `bingClicks`, `bingImpressions` (if connected)
3. Attaches all `ReportEvent`s matching `reportId` or `reportId === null` on that `siteId`, plus `GOOGLE_SEARCH_UPDATES` as muted reference markers.

### B. Automated Event Impact Evaluator (`evaluateReportEvents`)
For each `ReportEvent` on the report:
1. **Window Selection:** Default `windowDays = 14` (configurable `7 | 14 | 28`):
   - **Before:** `[event.date - windowDays, event.date - 1]`
   - **After:** `[event.date, min(event.date + windowDays - 1, latestFinalGscDate)]`
2. **Scope Narrowing:** If `event.affectedUrlsJson` or `event.affectedQueriesJson` is non-empty, computes impact specifically on those URLs/queries *first*, plus the overall report cohort!
3. **Truthfulness & Confidence Guards:**
   - **Too Early:** `< 3` final GSC days after `event.date` → `verdict: "TOO_EARLY"` (never claims positive/negative prematurely).
   - **Low Volume:** `< 20` clicks and `< 200` impressions in Before+After → `confidence: "LOW"`.
   - **Unconfigured GA4:** If site has `0` `keyEvents` globally, suppresses conversion deltas and notes `"GA4 keyEvents not configured"`.
   - **Confounder Check:** Flags if a `GOOGLE_SEARCH_UPDATES` rollout or another `ReportEvent` falls inside the Before/After window.
4. **Verdict Classification (`POSITIVE` | `NEGATIVE` | `MIXED` | `NEUTRAL` | `TOO_EARLY`):**
   - Evaluates `event.trackedMetricsJson` (default: `gsc_clicks`, `gsc_impressions`, `gsc_ctr`, `gsc_position`, `ga4_sessions`, `ga4_keyEvents` where configured).
   - Surfaces **Top Gaining** and **Top Declining** queries/URLs inside the cohort after the event date, plus any `PageSnapshot` diff (`title` / `metaDescription` / `wordCount` / `headings` before vs after).

---

## 4. MCP Tools (`report_manage` Consolidated Tool + Legacy Aliases)

To preserve token efficiency (`MCP_COMPACT_TOOLS`), add **1 consolidated tool** `report_manage` (plus individual aliases in `executeMcpTool`):

| Action | Tier | Parameters | Behaviour |
|---|---|---|---|
| `create` | `WRITE` | `siteId`, `title`, `reportType`, `siloId?`, `queries[]?`, `urls[]?`, `metricKeys[]`, `cadence`, `columns?`, `dryRun?` | Creates a `ClientReport` visible in VYUH UI immediately; returns `reportId` + `undoToken`. |
| `list` | `READ_ONLY` | `siteId?`, `reportType?` | Lists saved reports (UI + MCP) with event count & latest impact verdict. |
| `get` | `READ_ONLY` | `reportId`, `startDate?`, `endDate?`, `includeTimeline?`, `includeInsights?`, `compact?` | Fetches report metrics across GSC, GA4, Bing, CF, plus timeline events and impact insights. |
| `update` | `WRITE` | `reportId`, `title?`, `metricKeys?`, `queries[]?`, `urls[]?`, `dryRun?` | Updates report config; returns `undoToken`. |
| `delete` | `APPROVAL_GATED` | `reportId`, `autoApprove?`, `dryRun?` | Soft-deletes report (OWNER/ADMIN can `autoApprove: true`). |
| `plot_event` | `WRITE` | `siteId`, `reportId?`, `date`, `title`, `category`, `trackedMetrics[]?`, `urls[]?`, `queries[]?`, `note?`, `captureSnapshot?`, `dryRun?` | Plots an event pin on the report/project timeline, optionally captures `PageSnapshot`, and returns `eventId` + `undoToken`. |
| `get_insights` | `READ_ONLY` | `reportId`, `eventId?`, `windowDays?` | Returns Before vs After impact verdicts (`POSITIVE` / `NEGATIVE` / `MIXED` / `TOO_EARLY`), metric deltas, and top movers. |

---

## 5. VYUH UI Redesign — Reports, Flagship Timeline & Insights

### A. Reports Index (`/sites/[siteId]/reports` and Agency `/reports`)
- Show **all reports** (UI-created + Claude-created) in a clean unified list/grid with:
  - Source badge (`Claude MCP` vs `Vyuh UI`), cadence (`Weekly` / `Monthly`), cohort scope (e.g., `Blog Queries · 42 items`).
  - Plotted events count (e.g., `3 timeline events`) and latest impact pill (`+22% Clicks after Meta Update`).
  - Clicking any report opens `/sites/[siteId]/reports/[reportId]`.

### B. Dedicated Report Workspace (`/sites/[siteId]/reports/[reportId]`) — 3 Tabs
1. **Tab 1 — Timeline (Default Flagship View):**
   - **Interactive Multi-Metric Timeline Chart** (`Recharts` / `V4` Swiss design):
     - Metric toggles (GSC Clicks, Impressions, CTR, Position, GA4 Sessions, Organic Sessions, Key Events, Bing Clicks) — compatible scales only, never mixing `%` with raw counts on the same axis.
     - **Plotted Event Pins** directly on the X-axis with category color coding (`META_UPDATE`, `CONTENT_UPDATE`, `TECHNICAL_FIX`, `ALGORITHM_UPDATE`).
     - **Click-to-Inspect Event Interaction:** Clicking any event pin highlights the **Before** (shaded neutral) vs **After** (shaded green/red based on verdict) comparison window on the chart and opens an inline **Event Impact Summary Bar** showing exact deltas for that event's `trackedMetrics`.
     - **`+ Plot Event` Modal:** Allows team members to mark any change directly on the timeline (title, date, category, affected URLs/queries, tracked metrics) and immediately see it reflected.
2. **Tab 2 — Insights (Post-Change Impact Analysis):**
   - **Overall Impact Banner:** Summarizes whether tracked changes in this report produced net positive, negative, or mixed outcomes.
   - **Per-Event Impact Cards:**
     - Verdict badge (`Positive Impact` / `Negative Impact` / `Mixed` / `Too Early` / `Low Confidence`), window dates (`14d before vs 14d after`), and confounder alerts (e.g., Google Core Update overlap).
     - Side-by-side **Before → After Metric Strip** (Clicks, Impressions, CTR, Avg Position, GA4 Organic Sessions, Key Events).
     - **Where It Moved:** Top gaining & declining queries/URLs in the report cohort after the event.
     - **Snapshot Diff Drawer:** If `PageSnapshot` exists before/after the event, shows exact Title / Meta Description / H1 / Word Count changes.
3. **Tab 3 — Spreadsheet / Data:**
   - The existing `V4CustomReports` multi-period spreadsheet table (auto-populated from GSC, GA4, Bing, Cloudflare, green/red deltas, CSV/Google Sheet export).

---

## 6. Phased Delivery Checklist

| Phase | Scope | Key Files |
|---|---|---|
| **Phase 1: Schema & Semantic Engine** | Extend `ClientReport`, add `ReportEvent`, run `prisma db push`; build `buildReportTimeline` & `evaluateReportEvents` | `prisma/schema.prisma`, `src/lib/semantic/report-timeline.ts` |
| **Phase 2: API Routes** | Create `/api/reports/[reportId]` (`GET`/`PATCH`/`DELETE`), `/api/reports/[reportId]/events` (`POST`/`DELETE`), and extend `/api/reports/custom` | `src/app/api/reports/[reportId]/route.ts`, `src/app/api/reports/[reportId]/events/route.ts` |
| **Phase 3: MCP Integration** | Add `report_manage` to `MCP_COMPACT_TOOLS` & `MCP_TOOLS` with `create`, `list`, `get`, `update`, `delete`, `plot_event`, `get_insights` | `src/lib/mcp/reports.ts`, `src/lib/mcp/registry.ts` |
| **Phase 4: Flagship Timeline & Insights UI** | Build `/sites/[siteId]/reports/[reportId]` with **Timeline**, **Insights**, and **Spreadsheet** tabs + update `/sites/[siteId]/reports` & `/reports` | `src/app/sites/[siteId]/reports/[reportId]/page.tsx`, `src/components/v4/ReportTimelineWorkspace.tsx` |
| **Phase 5: Verification** | Unit + live DB tests (`Mgmotor Final` custom report + plotted meta-tag event + Before/After verdict), `typecheck`, `next build` | `tests/report-timeline.test.ts` |
