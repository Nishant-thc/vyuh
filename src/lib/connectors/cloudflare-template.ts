/**
 * Pure, browser-safe Cloudflare Pre-Selected View-Only API Token Template helpers.
 * Strictly Read-Only permissions: Zone:Read, Analytics:Read, Logs:Read.
 */

export const CLOUDFLARE_READONLY_PERMISSION_GROUPS = [
  { key: "zone", type: "read", label: "Zone — Read (list domain & status)" },
  {
    key: "analytics",
    type: "read",
    label: "Analytics — Read (HTTP requests, status codes & bot metrics)",
  },
  {
    key: "logs",
    type: "read",
    label: "Logs — Read (view-only server & crawler logs)",
  },
] as const;

export function buildCloudflareReadOnlyTemplateUrl(clientName?: string): string {
  const tokenName = clientName
    ? `O+ SEO Hub (View-Only Logs) — ${clientName}`
    : "O+ SEO Hub (View-Only Logs & AI Bot Analytics)";

  const permissionGroups = JSON.stringify(
    CLOUDFLARE_READONLY_PERMISSION_GROUPS.map(({ key, type }) => ({ key, type }))
  );

  const params = new URLSearchParams({
    permissionGroupKeys: permissionGroups,
    name: tokenName,
  });

  return `https://dash.cloudflare.com/profile/api-tokens?${params.toString()}`;
}

export function buildClientCloudflareInviteMessage(
  clientName = "your website"
): string {
  const link = buildCloudflareReadOnlyTemplateUrl(clientName);
  return [
    `Hi team,`,
    ``,
    `To give you first-hand, primary data on how ${clientName} is performing across AI search & crawlers (Googlebot, GPTBot, ChatGPT-User, ClaudeBot, PerplexityBot, Bingbot) and page-level requests, we need strictly View-Only access to your Cloudflare analytics & server logs.`,
    ``,
    `We have prepared a pre-selected Read-Only Cloudflare permission template for you (zero write access to DNS, SSL, or settings):`,
    link,
    ``,
    `Steps (takes ~30 seconds):`,
    `1. Open the link above while signed in to Cloudflare.`,
    `2. Select your domain under "Zone Resources" (all permissions are pre-set to Read-Only).`,
    `3. Click "Continue to summary" -> "Create Token" and share the generated token with us.`,
    ``,
    `Thank you!`,
  ].join("\n");
}
