"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  connectBingApiKeyAction,
  createClientAndSiteAction,
  generateSiteLogTokenAction,
  syncSiteLiveSourceAction,
} from "@/app/connect/actions";
import {
  CheckCircle2,
  Cloud,
  FileText,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  Server,
  Upload,
  Zap,
} from "lucide-react";

interface SiteItem {
  id: string;
  clientName: string;
  hostname: string;
  gscProperty: string;
  ga4Property: string | null;
  bingProperty: string | null;
  logServerType: string | null;
  hasLogToken: boolean;
  isDemo: boolean;
}

interface ConnectionItem {
  id: string;
  provider: string;
  accountEmail: string;
  status: string;
  gscCount: number;
  ga4Count: number;
}

const SAMPLE_NGINX_LOG = `66.249.66.1 - - [02/Dec/2026:10:15:01 +0000] "GET / HTTP/1.1" 200 18420 "-" "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
66.249.66.2 - - [02/Dec/2026:10:16:12 +0000] "GET /pricing HTTP/1.1" 200 9240 "-" "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
23.98.142.10 - - [02/Dec/2026:10:18:45 +0000] "GET /blog/seo-guide HTTP/1.1" 200 15320 "-" "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot"
52.167.144.8 - - [02/Dec/2026:10:21:00 +0000] "GET /legacy/old-page HTTP/1.1" 404 512 "-" "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)"
18.205.11.4 - - [02/Dec/2026:10:25:33 +0000] "GET /features HTTP/1.1" 200 11200 "-" "Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)"`;

const SAMPLE_CLOUDFLARE_JSON = JSON.stringify(
  [
    {
      EdgeStartTimestamp: "2026-12-02T10:10:00Z",
      ClientRequestURI: "/",
      EdgeResponseStatus: 200,
      ClientRequestUserAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)",
    },
    {
      EdgeStartTimestamp: "2026-12-02T10:12:00Z",
      ClientRequestURI: "/solutions",
      EdgeResponseStatus: 200,
      ClientRequestUserAgent: "ChatGPT-User/1.0 (+https://openai.com/bot)",
    },
    {
      EdgeStartTimestamp: "2026-12-02T10:14:00Z",
      ClientRequestURI: "/docs/api",
      EdgeResponseStatus: 200,
      ClientRequestUserAgent: "PerplexityBot/1.0 (+https://perplexity.ai/perplexitybot)",
    },
  ],
  null,
  2
);

const SAMPLE_CLOUDFRONT_TSV = `#Version: 1.0
#Fields: date time x-edge-location sc-bytes c-ip cs-method cs(Host) cs-uri-stem sc-status cs(Referer) cs(User-Agent)
2026-12-02\t11:00:01\tBOM52\t14200\t66.249.66.5\tGET\texample.com\t/\t200\t-\tMozilla%2F5.0%20(compatible%3B%20Googlebot%2F2.1)
2026-12-02\t11:02:19\tBOM52\t9800\t3.88.12.4\tGET\texample.com\t/blog/guide\t200\t-\tClaudeBot%2F1.0`;

export function ConnectWizard({
  baseUrl,
  googleConfigured,
  cruxConfigured,
  sites,
  connections,
}: {
  baseUrl: string;
  googleConfigured: boolean;
  cruxConfigured: boolean;
  sites: SiteItem[];
  connections: ConnectionItem[];
}) {
  const [isPending, startTransition] = useTransition();
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Step 1: Add Site
  const [clientName, setClientName] = useState("");
  const [hostname, setHostname] = useState("");
  const [gscProperty, setGscProperty] = useState("");
  const [ga4Property, setGa4Property] = useState("");
  const [brandedTerms, setBrandedTerms] = useState("");

  // Active site for sync & logs
  const [selectedSiteId, setSelectedSiteId] = useState(sites[0]?.id ?? "");

  // Step 3: Bing API Key
  const [bingKey, setBingKey] = useState("");

  // Step 5: Server Logs (3 options)
  const [serverTab, setServerTab] = useState<
    "CLOUDFLARE" | "NGINX_APACHE" | "CLOUDFRONT_VERCEL"
  >("CLOUDFLARE");
  const [logToken, setLogToken] = useState<string | null>(null);
  const [rawLogs, setRawLogs] = useState("");
  const [ingestingLogs, setIngestingLogs] = useState(false);

  async function handleCreateSite(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    startTransition(async () => {
      try {
        const res = await createClientAndSiteAction({
          clientName,
          hostname,
          gscProperty,
          ga4Property,
          brandedTerms,
        });
        setSelectedSiteId(res.siteId);
        setLogToken(res.rawLogToken);
        setClientName("");
        setHostname("");
        setGscProperty("");
        setGa4Property("");
        setBrandedTerms("");
        setStatusMsg(
          `Website added! Your per-site Server Log Ingest Token has been generated below.`
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to add website");
      }
    });
  }

  async function handleBingConnect(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    startTransition(async () => {
      try {
        const res = await connectBingApiKeyAction(bingKey);
        setBingKey("");
        setStatusMsg(
          `Bing Webmaster connected! Verified ${res.sites.length} site(s) in your Bing account.`
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Bing connection failed");
      }
    });
  }

  async function handleSync(source: "GSC" | "GA4" | "BING" | "CRUX") {
    if (!selectedSiteId) {
      setErrorMsg("Add or select a website first.");
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    startTransition(async () => {
      try {
        const res = await syncSiteLiveSourceAction(selectedSiteId, source);
        setStatusMsg(`${source} sync complete: ${JSON.stringify(res)}`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : `${source} sync failed`);
      }
    });
  }

  async function handleLogUpload(payloadText: string, format: typeof serverTab) {
    if (!selectedSiteId) {
      setErrorMsg("Select a website first.");
      return;
    }
    setIngestingLogs(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(
        `/api/ingest/logs?siteId=${encodeURIComponent(selectedSiteId)}&format=${format}`,
        {
          method: "POST",
          headers: { "Content-Type": "text/plain" },
          body: payloadText,
        }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        totalLinesParsed?: number;
        botHitsIngested?: number;
        nonBotSkipped?: number;
        uniqueUrlsUpdated?: number;
      };
      if (!res.ok) throw new Error(json.error ?? "Log ingestion failed");
      setStatusMsg(
        `Parsed ${json.totalLinesParsed} lines → Ingested ${json.botHitsIngested} bot hits across ${json.uniqueUrlsUpdated} URLs (${json.nonBotSkipped} human requests skipped). View them in the site's Crawlers tab!`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Log upload failed");
    } finally {
      setIngestingLogs(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawLogs(text);
  }

  const cfWorkerSnippet = `// Cloudflare Worker — forwards verified/AI bot hits to O+ SEO Hub
export default {
  async fetch(request, env, ctx) {
    const response = await fetch(request);
    const ua = request.headers.get("user-agent") || "";
    if (/bot|crawler|spider|gptbot|chatgpt|claudebot|perplexity/i.test(ua)) {
      ctx.waitUntil(fetch("${baseUrl}/api/ingest/logs?siteId=${selectedSiteId || "<SITE_ID>"}&format=CLOUDFLARE", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-OPlus-Ingest-Key": "${logToken || "<CLICK_GENERATE_TOKEN>"}",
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
          ClientRequestURI: new URL(request.url).pathname,
          EdgeResponseStatus: response.status,
          ClientRequestUserAgent: ua,
        }]),
      }));
    }
    return response;
  },
};`;

  const webhookCurlSnippet = `curl -X POST "${baseUrl}/api/ingest/logs?siteId=${selectedSiteId || "<SITE_ID>"}&format=CLOUDFRONT_VERCEL" \\
  -H "X-OPlus-Ingest-Key: ${logToken || "<CLICK_GENERATE_TOKEN>"}" \\
  -H "Content-Type: application/json" \\
  -d '[{"timestamp":"2026-12-02T12:00:00Z","url":"/","status":200,"userAgent":"Googlebot/2.1"}]'`;

  return (
    <div className="space-y-6">
      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2">
          <span>{statusMsg}</span>
          {selectedSiteId && (
            <Link
              href={`/sites/${selectedSiteId}/crawlers`}
              className="font-semibold underline shrink-0"
            >
              Open Site Dashboard →
            </Link>
          )}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {errorMsg}
        </div>
      )}

      {/* Step 1: Add Client & Website */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Globe className="h-4 w-4 text-teal-600" />
            1. Add a Website (or Select Existing Site to Sync)
          </div>
          {sites.length > 0 && (
            <select
              value={selectedSiteId}
              onChange={(e) => setSelectedSiteId(e.target.value)}
              className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white font-medium"
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.clientName} ({s.hostname}){s.isDemo ? " [DEMO]" : ""}
                </option>
              ))}
            </select>
          )}
        </div>

        <form
          onSubmit={handleCreateSite}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs items-end"
        >
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Client Name</label>
            <input
              type="text"
              required
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Acme Corp"
              className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Hostname</label>
            <input
              type="text"
              required
              value={hostname}
              onChange={(e) => setHostname(e.target.value)}
              placeholder="example.com"
              className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              GSC Property (optional)
            </label>
            <input
              type="text"
              value={gscProperty}
              onChange={(e) => setGscProperty(e.target.value)}
              placeholder="sc-domain:example.com"
              className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              GA4 Property ID (optional)
            </label>
            <input
              type="text"
              value={ga4Property}
              onChange={(e) => setGa4Property(e.target.value)}
              placeholder="properties/123456789"
              className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">
              Branded Terms
            </label>
            <input
              type="text"
              value={brandedTerms}
              onChange={(e) => setBrandedTerms(e.target.value)}
              placeholder="acme, acme corp"
              className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
            />
          </div>
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Add Site
          </button>
        </form>
      </div>

      {/* Steps 2, 3, 4: Google (GSC + GA4), Bing Webmaster, CrUX */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Step 2: Google GSC + GA4 */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                2. Google (GSC + GA4)
              </h2>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                  googleConfigured
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-800"
                }`}
              >
                {googleConfigured ? "OAuth Ready" : "Needs .env Keys"}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              One OAuth flow grants read-only access to Search Console (
              <code>webmasters.readonly</code>) and GA4 (<code>analytics.readonly</code>).
            </p>
            {connections
              .filter((c) => c.provider === "GOOGLE")
              .map((c) => (
                <div
                  key={c.id}
                  className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-100 text-xs flex items-center gap-1.5"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate font-medium text-emerald-900">
                    {c.accountEmail} ({c.gscCount} GSC · {c.ga4Count} GA4)
                  </span>
                </div>
              ))}
          </div>

          <div className="space-y-2">
            <a
              href="/api/auth/google"
              className="block w-full text-center px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
            >
              Connect Google Account (GSC + GA4)
            </a>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleSync("GSC")}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" /> Sync GSC
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleSync("GA4")}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" /> Sync GA4
              </button>
            </div>
          </div>
        </div>

        {/* Step 3: Bing Webmaster */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">
              3. Bing Webmaster Tools
            </h2>
            <p className="text-xs text-slate-500">
              Paste your Bing Webmaster API key (Settings → API Access in Bing). Stored
              encrypted with AES-256-GCM.
            </p>
            <form onSubmit={handleBingConnect} className="flex gap-1.5 pt-1">
              <input
                type="password"
                required
                value={bingKey}
                onChange={(e) => setBingKey(e.target.value)}
                placeholder="Bing Webmaster API key..."
                className="flex-1 text-xs border border-slate-200 rounded-lg px-2.5 py-1.5"
              />
              <button
                type="submit"
                disabled={isPending}
                className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-medium hover:bg-teal-700 cursor-pointer"
              >
                Verify
              </button>
            </form>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={() => handleSync("BING")}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sync Live Bing Data
          </button>
        </div>

        {/* Step 4: CrUX Core Web Vitals */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                4. CrUX (Core Web Vitals)
              </h2>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                  cruxConfigured
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-800"
                }`}
              >
                {cruxConfigured ? "API Key Ready" : "Set CRUX_API_KEY"}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              <strong>Zero user login required.</strong> Pulls real Chrome field LCP, INP,
              and CLS for mobile & desktop directly for any connected hostname.
            </p>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={() => handleSync("CRUX")}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Zap className="h-3.5 w-3.5 text-teal-600" /> Fetch Live CrUX Metrics
          </button>
        </div>
      </div>

      {/* Step 5: Multi-Server Crawler Logs (3 Server Options!) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Server className="h-4 w-4 text-teal-600" />
              5. Server & CDN Crawler Logs (3 Server Options)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Stream or upload real server logs to track Googlebot, Bingbot, GPTBot,
              ChatGPT-User, ClaudeBot & PerplexityBot.
            </p>
          </div>

          <button
            type="button"
            disabled={isPending || !selectedSiteId}
            onClick={() =>
              startTransition(async () => {
                const res = await generateSiteLogTokenAction(selectedSiteId);
                setLogToken(res.rawLogToken);
                setStatusMsg("New per-site log ingest token generated (copy now).");
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5 text-teal-600" /> Generate Webhook Token
          </button>
        </div>

        {/* 3 Server Option Tabs */}
        <div className="px-5 pt-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap gap-2">
          {(
            [
              { key: "CLOUDFLARE", label: "Option 1: Cloudflare (Worker / Logpush)", icon: Cloud },
              { key: "NGINX_APACHE", label: "Option 2: Nginx / Apache / IIS (.log Upload)", icon: FileText },
              { key: "CLOUDFRONT_VERCEL", label: "Option 3: AWS CloudFront / Vercel / Webhook", icon: Server },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = serverTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setServerTab(tab.key)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border-b-2 -mb-px cursor-pointer transition-colors ${
                  active
                    ? "border-teal-600 text-teal-800 bg-white rounded-t-lg font-semibold"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="p-5 space-y-4 text-xs">
          {serverTab === "CLOUDFLARE" && (
            <div className="space-y-3">
              <p className="text-slate-600">
                Works on <strong>all Cloudflare plans (Free, Pro, Business, Enterprise)</strong>.
                Deploy this 20-line Cloudflare Worker on your zone route (or point
                Cloudflare Logpush NDJSON to the same endpoint):
              </p>
              <pre className="bg-slate-950 text-slate-100 p-3.5 rounded-lg overflow-x-auto text-[11px] font-mono">
                {cfWorkerSnippet}
              </pre>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={ingestingLogs}
                  onClick={() => handleLogUpload(SAMPLE_CLOUDFLARE_JSON, "CLOUDFLARE")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-700 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {ingestingLogs
                    ? "Ingesting..."
                    : "Test Cloudflare JSON Log Ingestion Now"}
                </button>
              </div>
            </div>
          )}

          {serverTab === "NGINX_APACHE" && (
            <div className="space-y-3">
              <p className="text-slate-600">
                Upload or paste standard <strong>Nginx, Apache, or IIS Combined Log Format</strong>{" "}
                (<code>access.log</code> / <code>.txt</code>). O+ automatically filters out
                human traffic and extracts bot hits (Googlebot, Bingbot, GPTBot, ClaudeBot,
                PerplexityBot, etc.).
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="file"
                  accept=".log,.txt,.ndjson,.json"
                  onChange={handleFileSelect}
                  className="text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-medium hover:file:bg-slate-200"
                />
                <button
                  type="button"
                  onClick={() => setRawLogs(SAMPLE_NGINX_LOG)}
                  className="text-teal-700 font-medium hover:underline cursor-pointer"
                >
                  Load sample Nginx access.log
                </button>
              </div>
              <textarea
                rows={5}
                value={rawLogs}
                onChange={(e) => setRawLogs(e.target.value)}
                placeholder='66.249.66.1 - - [02/Dec/2026:10:15:01 +0000] "GET / HTTP/1.1" 200 18420 "-" "Mozilla/5.0 (compatible; Googlebot/2.1)"'
                className="w-full border border-slate-200 rounded-lg p-3 font-mono text-[11px]"
              />
              <button
                type="button"
                disabled={ingestingLogs || !rawLogs.trim()}
                onClick={() => handleLogUpload(rawLogs, "NGINX_APACHE")}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-700 cursor-pointer disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {ingestingLogs ? "Parsing & Ingesting..." : "Parse & Ingest Access Log"}
              </button>
            </div>
          )}

          {serverTab === "CLOUDFRONT_VERCEL" && (
            <div className="space-y-3">
              <p className="text-slate-600">
                Supports <strong>AWS CloudFront W3C tab-separated logs</strong> (upload
                from S3) or <strong>Vercel Log Drains / Fastly / Custom Server JSON webhook</strong>:
              </p>
              <pre className="bg-slate-950 text-slate-100 p-3.5 rounded-lg overflow-x-auto text-[11px] font-mono">
                {webhookCurlSnippet}
              </pre>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <input
                  type="file"
                  accept=".log,.txt,.tsv,.json"
                  onChange={handleFileSelect}
                  className="text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-medium hover:file:bg-slate-200"
                />
                <button
                  type="button"
                  disabled={ingestingLogs}
                  onClick={() =>
                    handleLogUpload(
                      rawLogs.trim() || SAMPLE_CLOUDFRONT_TSV,
                      "CLOUDFRONT_VERCEL"
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-700 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {rawLogs.trim()
                    ? "Ingest Uploaded CloudFront / Webhook Log"
                    : "Test Sample AWS CloudFront Log Ingestion"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
