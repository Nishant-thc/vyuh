# VYUH MCP Token Optimization Plan (Zero Capability Loss)

> **Baseline Measured in Repo:**
> - `src/lib/mcp/registry.ts`: **97,076 bytes**, **84** registered tool/prompt entries (~12,000–20,000+ tokens injected into Claude's context on Turn 1 before any user prompt).
> - `src/lib/mcp/handler.ts`: Pretty-prints every response with `JSON.stringify(data, null, 2)` (adding ~25–40% whitespace/indentation tokens to every tool response).

**Objective:** Cut upfront context tax by **55–65%** and per-call response tokens by **50–75%** while keeping **100% of VYUH's read, write, live passthrough, silo, snapshot, parity, and approval capabilities** intact.

---

## Layer 1 — Zero-Loss Wire Serialization (Quick Win: 25–40% Immediate Savings)

| Optimization | Where | Impact |
|---|---|---|
| **1. Minified JSON responses** | `src/lib/mcp/handler.ts` (`tools/call`) | Replace `JSON.stringify(data, null, 2)` with `JSON.stringify(data)`. Removes thousands of indentation spaces and newlines per call with zero data loss. |
| **2. Strip empty/null fields** | `src/lib/mcp/registry.ts` (`sanitizeMcpPayload`) | Omit keys whose value is `null`, `undefined`, or `""` (and empty `[]` unless semantically required like `rejected: []`). |
| **3. Columnar `compact: true` by default** | `live-tools.ts`, `silos.ts`, `impact.ts` | Return `{ headers: ["query","clicks","impr","pos"], rows: [["mg hector", 1200, 15000, 1.4], ...] }` instead of repeating key names on every row. Saves **40–60%** on any multi-row response. Keep `compact: false` as opt-in. |
| **4. Compact `_meta` envelope** | All MCP responses | Replace verbose nested `provenance` + `authorizedUser` + full `GOOGLE_SEARCH_UPDATES` arrays with a 1-line `_meta: { src: "live" | "cache", range: "YYYY-MM-DD..YYYY-MM-DD", rows: N, more: bool }`. Offer `verbose: true` when full audit provenance is needed. |

---

## Layer 2 — Tool Schema Consolidation (`tools/list`: 55–65% Upfront Context Savings)

Every tool definition in `tools/list` is re-sent in Claude's system prompt on **every turn** of a conversation. Consolidating related CRUD tools into action-dispatched tools reduces **~70+ tools down to ~24 crisp tools** without removing a single parameter or capability:

| Consolidated Tool | Replaces (Individual Tools) | Actions Supported |
|---|---|---|
| `workspace_manage` | `list_available_properties`, `create_client`, `update_client`, `delete_client`, `add_site`, `remove_site`, `link_property`, `unlink_property`, `resync_site`, `get_connection_health` | `list_properties`, `create_client`, `update_client`, `delete_client`, `add_site`, `remove_site`, `link_property`, `unlink_property`, `resync`, `health` |
| `silo_manage` | `list_silos`, `get_silo`, `create_silo`, `update_silo`, `delete_silo`, `add_silo_items`, `update_silo_items`, `remove_silo_items`, `find_item` | `list`, `get`, `create`, `update`, `delete`, `add_items`, `update_items`, `remove_items`, `find_item` |
| `snapshot_manage` | `take_snapshot`, `list_snapshots`, `diff_snapshots`, `detect_changes`, `add_change_log`, `list_change_log` | `take`, `list`, `diff`, `detect_changes`, `add_log`, `list_log` |
| `client_settings` | `manage_client_rules`, `get_client_settings`, `set_client_settings`, `test_branded_regex` | `get`, `set`, `test_regex` |
| `parity_check` | `verify_property_mapping`, `run_parity_check`, `get_data_coverage` | `verify_mapping`, `run_parity`, `coverage` |
| `approval_manage` | `list_approval_requests`, `approve_request`, `undo_write` | `list`, `approve`, `reject`, `undo` |

**Backward-Compatibility Rule:**
- Keep **all individual tool names** working inside `executeMcpTool()` (`switch (toolName)`) for 30+ days so existing skills/prompts never break, while `tools/list` advertises the consolidated set (with an optional `?schema=full` query param if any client explicitly wants the expanded list).
- Shorten every tool `description` to **≤ 12 words** (`[Tier] Action summary`) and remove repetitive parameter descriptions on standard fields (`siteId`, `startDate`, `endDate`, `dryRun`).

---

## Layer 3 — Field Projection, Smart Defaults & Snapshot Trimming

1. **`fields?: string[]` & `summaryOnly` defaults:**
   - `list_authorized_clients`: default to `{ siteId, clientName, hostname, syncStatus, clicks }` unless `includeProperties: true` or `search` is passed.
   - `list_available_properties`: accept `source?: "gsc" | "ga4" | "bing" | "cloudflare"` and `unlinkedOnly?: boolean` so Claude doesn't pull all 4 providers' full lists when it only needs unlinked Bing sites.
2. **Never return raw `mainBodyText` inline in snapshots:**
   - `PageSnapshot.mainBodyText` (up to 12,000 chars per URL) stays in Postgres for `diff_snapshots` and `detect_changes`; `take_snapshot` and `list_snapshots` return only `{ url, statusCode, title, wordCount, contentHash, snapshotId }`.
3. **Strict default `limit: 25–50` with `nextOffset` / `nextCursor`:**
   - `gsc_live_query` defaults to `rowLimit: 1` (totals only) when `dimensions` is empty, and `rowLimit: 50` when dimensions are provided.
   - `get_impact` defaults to returning silo totals + top 15 movers + `itemsSummary` unless `includeAllItems: true` or `export` is requested.

---

## Layer 4 — Composite "1-Call" Batch Workflows (Cut Multi-Turn Overhead)

Each extra tool-call round-trip re-sends the entire conversation context. High-frequency workflows should complete in **1 call**:

1. **Multi-Site Batch `get_weekly_sep_summary`:**
   - Extend `siteId` → `siteIds?: string[]` so Claude can pull MG Motors, MG Select, JK Tyre, and Nayara in **one call** as a single compact matrix instead of 4–12 separate calls.
2. **Saved Filter Aliases Everywhere:**
   - `gsc_live_query` and `ga4_live_report` resolve `segment: "branded" | "non_branded" | "blog" | "landing" | "<siloId>"` server-side from `ClientMcpRules`—never sending 3,000-char regexes over the wire.
3. **Unified `get_silo_brief`:**
   - Combines `get_silo` + `get_impact` + `list_change_log` + `detect_changes` in 1 call for monthly/weekly silo reporting.

---

## Layer 5 — Large-Result File Offloading (`export_to_file`)

For queries that exceed **100 rows** (e.g., 12,885 GSC queries for RCA, 500-URL impact tables, or full Bing/Cloudflare logs):
- Add `outputMode?: "inline" | "summary_and_export"` on `gsc_live_query`, `ga4_live_report`, `bing_live_query`, `get_silo`, and `get_impact`.
- In `summary_and_export` mode, Vyuh writes the full CSV/JSON to an authenticated export endpoint (`/api/export?token=...`) and returns **only**:
  - `totals`
  - `top10Gainers` & `top10Losers`
  - `exportUrl` + `rowCount`
- Result: 12,000+ rows (~500,000 tokens) never enter the LLM context window.

---

## Recommended Implementation Order

| Phase | Changes | Expected Token Reduction | Effort |
|---|---|---|---|
| **Phase 1 (Immediate)** | Minify JSON in `handler.ts`, strip `null`/`""` in `sanitizeMcpPayload`, default `compact: true` + compact `_meta` | **-35% to -50% per response** | ~2 hours |
| **Phase 2 (High Impact)** | Consolidate `tools/list` from ~70+ tools to ~24 action-dispatched tools + trim descriptions (keep legacy names in `executeMcpTool`) | **-55% to -65% upfront context** | ~4 hours |
| **Phase 3 (Workflows)** | Add `fields[]` projection, `unlinkedOnly` filter on `list_available_properties`, and multi-site batching on `get_weekly_sep_summary` | **-40% fewer round-trips** | ~3 hours |
| **Phase 4 (Scale)** | `summary_and_export` mode for >100-row query/page/impact results | **-90% on large RCA/exports** | ~3 hours |
