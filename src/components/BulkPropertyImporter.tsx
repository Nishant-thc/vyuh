"use client";

import { useState, useTransition } from "react";
import {
  bulkImportPropertiesAction,
  connectCloudflareApiTokenAction,
  generateOrgMultiDomainLogTokenAction,
  syncCloudflareZoneForSiteAction,
} from "@/app/connect/actions";
import type {
  DiscoveredGa4Property,
  MatchedBingSite,
  MatchedGoogleProperty,
} from "@/lib/connectors/property-matcher";
import {
  buildClientCloudflareInviteMessage,
  buildCloudflareReadOnlyTemplateUrl,
  CLOUDFLARE_READONLY_PERMISSION_GROUPS,
} from "@/lib/connectors/cloudflare-template";
import type { MatchedCloudflareZone } from "@/lib/connectors/cloudflare";
import { Check, CheckSquare, Cloud, Copy, ExternalLink, Layers, RefreshCw, Server } from "lucide-react";

export function BulkPropertyImporter({
  baseUrl,
  googleMatches,
  ga4Options,
  bingMatches,
  cloudflareMatches,
}: {
  baseUrl: string;
  googleMatches: MatchedGoogleProperty[];
  ga4Options: DiscoveredGa4Property[];
  bingMatches: MatchedBingSite[];
  cloudflareMatches: MatchedCloudflareZone[];
}) {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [cfError, setCfError] = useState<string | null>(null);
  const [cfTokenInput, setCfTokenInput] = useState("");
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [orgLogToken, setOrgLogToken] = useState<string | null>(null);

  const cfTemplateUrl = buildCloudflareReadOnlyTemplateUrl();
  const cfInviteMessage = buildClientCloudflareInviteMessage();

  const [selectedGsc, setSelectedGsc] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(googleMatches.map((m) => [m.gscSiteUrl, true]))
  );
  const [ga4Choice, setGa4Choice] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      googleMatches.map((m) => [m.gscSiteUrl, m.matchedGa4PropertyId ?? ""])
    )
  );

  const [selectedBing, setSelectedBing] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(bingMatches.map((b) => [b.bingUrl, true]))
  );

  const selectedGscList = googleMatches.filter((m) => selectedGsc[m.gscSiteUrl]);
  const selectedBingList = bingMatches.filter((b) => selectedBing[b.bingUrl]);

  const multiDomainCfWorker = `// ONE Cloudflare Worker for ALL domains on your Cloudflare account
export default {
  async fetch(request, env, ctx) {
    const response = await fetch(request);
    const ua = request.headers.get("user-agent") || "";
    if (/bot|crawler|spider|gptbot|chatgpt|claudebot|perplexity/i.test(ua)) {
      const u = new URL(request.url);
      ctx.waitUntil(fetch("${baseUrl}/api/ingest/logs?siteId=auto&format=CLOUDFLARE", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-OPlus-Org-Ingest-Key": "${orgLogToken || "<GENERATE_MULTI_DOMAIN_KEY>"}",
          // If O+ is fronted by Cloudflare Access, bind these secrets in Worker Settings -> Variables:
          ...(env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET
            ? {
                "CF-Access-Client-Id": env.CF_ACCESS_CLIENT_ID,
                "CF-Access-Client-Secret": env.CF_ACCESS_CLIENT_SECRET,
              }
            : {}),
        },
        body: JSON.stringify([{
          EdgeStartTimestamp: new Date().toISOString(),
          ClientRequestHost: u.hostname,
          ClientRequestURI: u.pathname,
          EdgeResponseStatus: response.status,
          ClientRequestUserAgent: ua,
        }]),
      }));
    }
    return response;
  },
};`;

  const continuousNginxCron = `# Run every 15 min via crontab -e (ships bot hits from Nginx/Apache automatically)
*/15 * * * * tail -n 2000 /var/log/nginx/access.log | grep -iE "bot|crawler|spider|gptbot|claudebot|perplexity" | curl -sS -X POST "${baseUrl}/api/ingest/logs?siteId=auto&format=NGINX_APACHE" -H "X-OPlus-Org-Ingest-Key: ${orgLogToken || "<GENERATE_MULTI_DOMAIN_KEY>"}" --data-binary @- >/dev/null 2>&1`;

  return (
    <div className="space-y-4">
      {message && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {message}
        </div>
      )}

      {/* Multi-Property Google Bulk Picker */}
      {googleMatches.length > 0 && (
        <div className="bg-white border border-teal-200 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <CheckSquare className="h-4 w-4 text-teal-600" />
              Discovered Google Properties ({googleMatches.length} GSC · auto-matched
              with GA4)
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  setSelectedGsc(
                    Object.fromEntries(googleMatches.map((m) => [m.gscSiteUrl, true]))
                  )
                }
                className="text-teal-700 font-medium hover:underline cursor-pointer"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => setSelectedGsc({})}
                className="text-slate-500 hover:underline cursor-pointer"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={isPending || selectedGscList.length === 0}
                onClick={() =>
                  startTransition(async () => {
                    const res = await bulkImportPropertiesAction(
                      selectedGscList.map((m) => ({
                        hostname: m.hostname,
                        clientName: m.suggestedClientName,
                        gscProperty: m.gscSiteUrl,
                        ga4Property: ga4Choice[m.gscSiteUrl] || null,
                      }))
                    );
                    setMessage(
                      `Bulk imported ${res.createdCount} new site(s) and updated ${res.updatedCount} existing site(s) from Google!`
                    );
                  })
                }
                className="px-3.5 py-1.5 rounded-lg bg-teal-600 text-white font-semibold hover:bg-teal-700 cursor-pointer disabled:opacity-50"
              >
                {isPending
                  ? "Importing..."
                  : `Import Selected (${selectedGscList.length})`}
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 text-xs max-h-72 overflow-y-auto">
            {googleMatches.map((m) => (
              <div
                key={m.gscSiteUrl}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedGsc[m.gscSiteUrl])}
                    onChange={(e) =>
                      setSelectedGsc((prev) => ({
                        ...prev,
                        [m.gscSiteUrl]: e.target.checked,
                      }))
                    }
                    className="accent-teal-600"
                  />
                  <div>
                    <div className="font-semibold font-mono text-slate-900">{m.gscSiteUrl}</div>
                    <div className="text-[11px] text-slate-400">
                      Domain: {m.hostname}
                    </div>
                  </div>
                </label>

                <select
                  value={ga4Choice[m.gscSiteUrl] ?? ""}
                  onChange={(e) =>
                    setGa4Choice((prev) => ({
                      ...prev,
                      [m.gscSiteUrl]: e.target.value,
                    }))
                  }
                  className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-white"
                >
                  <option value="">No GA4 property matched</option>
                  {ga4Options.map((g) => (
                    <option key={g.propertyId} value={g.propertyId}>
                      GA4: {g.displayName} ({g.propertyId})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Multi-Property Bing Bulk Picker */}
      {bingMatches.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Layers className="h-4 w-4 text-teal-600" />
              Verified Bing Webmaster Sites ({bingMatches.length})
            </div>
            <button
              type="button"
              disabled={isPending || selectedBingList.length === 0}
              onClick={() =>
                startTransition(async () => {
                  const res = await bulkImportPropertiesAction(
                    selectedBingList.map((b) => ({
                      hostname: b.hostname,
                      bingProperty: b.bingUrl,
                    }))
                  );
                  setMessage(
                    `Bing bulk sync ready: created ${res.createdCount} new site(s) and linked ${res.updatedCount} existing site(s)!`
                  );
                })
              }
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              Import / Link Selected ({selectedBingList.length})
            </button>
          </div>
          <div className="divide-y divide-slate-100 text-xs max-h-56 overflow-y-auto">
            {bingMatches.map((b) => (
              <label
                key={b.bingUrl}
                className="py-2 flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedBing[b.bingUrl])}
                    onChange={(e) =>
                      setSelectedBing((prev) => ({
                        ...prev,
                        [b.bingUrl]: e.target.checked,
                      }))
                    }
                    className="accent-teal-600"
                  />
                  <span className="font-medium text-slate-800">{b.hostname}</span>
                  <span className="text-[11px] text-slate-400 font-mono">{b.bingUrl}</span>
                </span>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                    b.matchedExistingSiteId
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {b.matchedExistingSiteId ? "Auto-matched existing site" : "Will add as new"}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Cloudflare API Token & Multi-Zone Discovery */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Cloud className="h-4 w-4 text-teal-600" />
              Cloudflare API — Multi-Zone Auto-Discovery &amp; Analytics (
              {cloudflareMatches.length} zones)
            </div>
            <p className="text-slate-500 mt-0.5">
              Paste a scoped Cloudflare API Token (<code>Zone:Read</code>,{" "}
              <code>Analytics:Read</code>) to discover all domains in your Cloudflare
              account and link them to matching O+ projects.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setCfError(null);
              startTransition(async () => {
                try {
                  const res = await connectCloudflareApiTokenAction(cfTokenInput);
                  setCfTokenInput("");
                  setMessage(
                    `Cloudflare API connected! Discovered ${res.zones.length} active zone(s).`
                  );
                } catch (err) {
                  setCfError(
                    err instanceof Error ? err.message : "Cloudflare API verification failed"
                  );
                }
              });
            }}
            className="flex gap-1.5"
          >
            <input
              type="password"
              required
              value={cfTokenInput}
              onChange={(e) => setCfTokenInput(e.target.value)}
              placeholder="Cloudflare API Token..."
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 w-56"
            />
            <button
              type="submit"
              disabled={isPending}
              className="px-3 py-1.5 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-700 cursor-pointer"
            >
              Verify Token
            </button>
          </form>
        </div>

        {cfError && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">
            {cfError}
          </div>
        )}

        {/* Pre-Selected View-Only Permission Template for Clients */}
        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-slate-900">
                Client Pre-Selected View-Only Permission Template (AI Bots &amp; Server Logs)
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Send this 1-click template to clients—pre-selects strictly{" "}
                <strong>Read-Only</strong> permissions (zero DNS/settings write access) to
                analyze AI bots, crawlers, and page requests.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={cfTemplateUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-800 font-medium hover:border-teal-500 hover:text-teal-700"
              >
                Open Cloudflare Template <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(cfInviteMessage);
                  setCopiedInvite(true);
                  setTimeout(() => setCopiedInvite(false), 2000);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-medium hover:bg-slate-800 cursor-pointer"
              >
                {copiedInvite ? (
                  <>
                    <Check className="h-3 w-3" /> Invite Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> Copy Client Invite Message
                  </>
                )}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CLOUDFLARE_READONLY_PERMISSION_GROUPS.map((p) => (
              <span
                key={p.key}
                className="text-[10px] px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-100 font-medium"
              >
                {p.label}
              </span>
            ))}
          </div>
        </div>

        {cloudflareMatches.length > 0 && (
          <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto pt-1">
            {cloudflareMatches.map((z) => (
              <div
                key={z.zoneId}
                className="py-2 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <span className="font-semibold text-slate-900">{z.name}</span>{" "}
                  <span className="text-slate-400">
                    ({z.planName} · Zone {z.zoneId.slice(0, 8)}…)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {z.matchedExistingSiteId ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() =>
                        startTransition(async () => {
                          try {
                            const res = await syncCloudflareZoneForSiteAction(
                              z.matchedExistingSiteId!,
                              z.zoneId
                            );
                            setMessage(
                              `Synced ${res.upsertedDays} days of Cloudflare HTTP/status analytics for ${z.name}.`
                            );
                          } catch (err) {
                            setCfError(
                              err instanceof Error ? err.message : "Cloudflare sync failed"
                            );
                          }
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 text-white font-medium hover:bg-slate-800 cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" /> Sync Cloudflare Analytics
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() =>
                        startTransition(async () => {
                          await bulkImportPropertiesAction([{ hostname: z.name }]);
                          setMessage(`Added ${z.name} to O+ from Cloudflare!`);
                        })
                      }
                      className="px-2.5 py-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                    >
                      + Add Site
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Multi-Domain Continuous Server Log Streaming (1 Server -> All Sites!) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Server className="h-4 w-4 text-teal-600" />
              Multi-Domain Continuous Server Streaming (1 Server → All Hosted Websites)
            </div>
            <p className="text-slate-500 mt-0.5">
              Hosting multiple websites on one Cloudflare account or one Nginx/Apache VPS?
              Use <code>siteId=auto</code> with an org-level key—O+ automatically routes
              every bot hit to the matching site by hostname.
            </p>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={() =>
              startTransition(async () => {
                const res = await generateOrgMultiDomainLogTokenAction();
                setOrgLogToken(res.rawOrgToken);
                setMessage(
                  "Org-level Multi-Domain Log Key generated! Copy it into your Cloudflare Worker or Nginx cron below."
                );
              })
            }
            className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-medium hover:bg-slate-800 cursor-pointer"
          >
            Generate Multi-Domain Key
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-700">
              Cloudflare Multi-Domain Worker (All Zones)
            </div>
            <pre className="bg-slate-950 text-slate-100 p-3 rounded-lg overflow-x-auto text-[11px] font-mono">
              {multiDomainCfWorker}
            </pre>
          </div>
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-700">
              Nginx / Apache Continuous 15-Min Shipper (1-Line Cron)
            </div>
            <pre className="bg-slate-950 text-slate-100 p-3 rounded-lg overflow-x-auto text-[11px] font-mono whitespace-pre-wrap">
              {continuousNginxCron}
            </pre>
            <p className="text-[11px] text-slate-400">
              Continuous 4-hour sync for GSC, GA4, Bing &amp; CrUX runs automatically via{" "}
              <code>POST /api/cron/sync</code> (configured in <code>vercel.json</code>).
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
