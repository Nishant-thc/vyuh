# Search demand from Google Keyword Planner

There are three ways to bring volumes in. All three feed the same **Search demand** tab.

## 1. Import a file (works today)
1. In Google Ads, open Keyword Planner and choose **Get search volume and forecasts**.
2. Paste the keywords and set the location to the client's market.
3. Download historical metrics as `.csv`.
4. In Vyuh, open the report, go to **Search demand**, pick the market and choose **Import file**.

Files with a "Searches: Nov 2026" column for each month give the full comparison. Files with only an average still show volumes.

## 2. From Claude
`report_manage` with `action: "demand_import"`, a `reportId` or `siteId`, and
`keywords: [{ keyword, avgMonthly, monthly: { "2026-11": 201000 } }]`.

## 3. Google Ads API (automatic)
1. In the Google Cloud project Vyuh signs in with, enable the **Google Ads API**.
2. On its Overview page in Cloud Console, apply for **Explorer**, then **Basic** access. Google blocks keyword planning below Basic. Brand verification of the project has to be finished before applying for Basic. ([Access levels](https://developers.google.com/google-ads/api/docs/access-levels))
3. Add `https://www.googleapis.com/auth/adwords` to the OAuth consent screen's scopes.
4. Set `GOOGLE_ADS_CUSTOMER_ID` (and `GOOGLE_ADS_LOGIN_CUSTOMER_ID` for a manager account) and redeploy.
5. In a report's Search demand tab choose **Connect Google Ads** and sign in with the account that has Ads access. It can be a different Google account from the Search Console one.

Developer tokens are not needed. Google retired them in September 2026 and access now belongs to the Cloud project.

## Reading it
- **Winning / losing share**: clicks moved at least 10 points better or worse than demand.
- **Market dip / riding demand**: clicks moved with demand.
- Google merges close variants and rounds volumes. Accounts with little ad spend get coarse buckets (50, 500, 5,000), and Vyuh says so when it sees them.
