# Vyuh Remote MCP Tools Reference (`/mcp`)

All tools execute under the authenticated agency user's `AuthContext` with server-side RBAC (`assertSiteAccess` / `assertClientAccess`) and full audit logging.

## Core Portfolio & Intelligence Tools
- `list_authorized_clients` — Lists all clients and sites accessible to the authenticated user.
- `get_search_performance` — Stored GSC + Bing search performance summary and top queries/pages.
- `get_ga4_performance` — Stored GA4 sessions, channels, landing pages, and key events.
- `get_ai_and_crawler_visibility` — AI citation, referral, and Cloudflare AI crawler matrix.
- `list_client_insights` / `get_insight_details` / `get_insight_evidence` / `get_related_insights` — Insights engine access.
- `get_radar_alerts` / `get_radar_alert_details` / `get_detection_evidence` / `get_platform_health_findings` — Radar anomaly & health access.

## Live Official API Parity Tools (`src/lib/mcp/live-tools.ts`)
- `gsc_live_query` (`readOnlyHint: true`) — Live GSC `searchanalytics/query` with dimensions, `dataState`, `searchType`, and `dimensionFilterGroups`.
- `gsc_inspect_url` (`readOnlyHint: true`) — Live GSC URL Inspection API (`urlInspection/index:inspect`) with strict same-domain SSRF guard.
- `gsc_sitemaps` — Lists (or submits, when write scope is enabled) sitemaps via GSC Sitemaps API.
- `ga4_live_report` (`readOnlyHint: true`) — Live GA4 Data API `runReport` with custom dimensions, metrics, and sampling/thresholding caveats.
- `cloudflare_zone_analytics` (`readOnlyHint: true`) — Live Cloudflare GraphQL `httpRequests1dGroups` / zone analytics.
- `bing_submit_url` (`destructiveHint: true`) — Submits an owned URL to Bing Webmaster `SubmitUrl` with strict same-domain SSRF guard.
- `manage_annotations` — Lists or creates timeline annotations (`GOOGLE_UPDATE`, `SITE_CHANGE`, `CAMPAIGN`, `SEO_TEST`, `NOTE`) on a site.
