# Google OAuth Setup (GSC & GA4)

## Required Environment Variables
- `GOOGLE_CLIENT_ID`: OAuth 2.0 Web Application Client ID from Google Cloud Console.
- `GOOGLE_CLIENT_SECRET`: OAuth 2.0 Client Secret.
- `GOOGLE_REDIRECT_URI` (optional): Defaults to `${NEXT_PUBLIC_APP_URL}/api/auth/google/callback`.

## Scopes Requested (`src/lib/connectors/google.ts`)
- `openid`, `email`, `profile`
- `https://www.googleapis.com/auth/webmasters.readonly` (GSC Search Analytics, URL Inspection, Sitemaps list)
- `https://www.googleapis.com/auth/analytics.readonly` (GA4 Admin & Data API `runReport`)
- `https://www.googleapis.com/auth/drive.file`, `https://www.googleapis.com/auth/spreadsheets` (Google Sheets export)

## Multi-Account Agency Support
- Any team member can connect multiple Google accounts in **Connect Sources** (`/connect`).
- Each connection stores encrypted OAuth refresh tokens in `SourceConnection`.
- At query time, `withGoogleFailover` selects the highest-permission healthy connection (`siteOwner > siteFullUser > siteRestrictedUser`) for the requested GSC/GA4 property and automatically fails over to another healthy connection if one returns `401`/`403`/`429`.
