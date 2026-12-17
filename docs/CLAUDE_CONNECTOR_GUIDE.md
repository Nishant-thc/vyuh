# Connecting Claude to Vyuh Remote MCP

1. Open **Claude** (Web or Desktop) -> **Settings** -> **Connectors** -> **Add custom connector**.
2. Enter:
   - **Name:** `Vyuh`
   - **Remote MCP server URL:** `https://<your-vyuh-domain>/mcp`
3. Click **Connect**.
   - If you are already signed in to Vyuh in your browser, authorization completes automatically.
   - If you are signed out, sign in once on the Vyuh login screen and you will be redirected back to Claude.
4. Once connected, Claude can immediately query GSC, GA4, Bing, Cloudflare, Insights, and Radar across all properties authorized for your agency user — no separate Google, Bing, or Cloudflare OAuth prompts required.
