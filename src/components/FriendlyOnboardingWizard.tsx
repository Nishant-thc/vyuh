"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  bulkImportPropertiesAction,
  connectBingApiKeyAction,
  syncAllMySitesNowAction,
  syncSiteLiveSourceAction,
} from "@/app/connect/actions";
import { sendCloudflareAccessRequestAction } from "@/app/connect/cloudflare-request-actions";
import type {
  DiscoveredGa4Property,
  MatchedBingSite,
  MatchedGoogleProperty,
} from "@/lib/connectors/property-matcher";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Mail,
  RefreshCw,
  Send,
  Sparkles,
} from "lucide-react";

interface SiteSummary {
  id: string;
  clientName: string;
  hostname: string;
  gscProperty: string;
  ga4Property: string | null;
  bingProperty: string | null;
  isDemo: boolean;
}

interface PendingCfRequest {
  id: string;
  siteId: string;
  hostname: string;
  ownerEmail: string;
  status: string;
  clientSubmitUrl: string;
}

export function FriendlyOnboardingWizard({
  googleConnectedEmails,
  googleMatches,
  ga4Options,
  bingMatches,
  sites,
  pendingCfRequests,
  advancedChildren,
}: {
  googleConnectedEmails: string[];
  googleMatches: MatchedGoogleProperty[];
  ga4Options: DiscoveredGa4Property[];
  bingMatches: MatchedBingSite[];
  sites: SiteSummary[];
  pendingCfRequests: PendingCfRequest[];
  advancedChildren: React.ReactNode;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(
    sites.filter((s) => !s.isDemo).length > 0 && googleMatches.length === 0 ? 2 : 1
  );
  const [isPending, startTransition] = useTransition();
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Google + Bing selection
  const [selectedGsc, setSelectedGsc] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(googleMatches.map((m) => [m.gscSiteUrl, true]))
  );
  const [ga4Choice, setGa4Choice] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      googleMatches.map((m) => [m.gscSiteUrl, m.matchedGa4PropertyId ?? ""])
    )
  );
  const [bingKey, setBingKey] = useState("");
  const [selectedBing, setSelectedBing] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(bingMatches.map((b) => [b.bingUrl, true]))
  );

  // Step 2: Request Cloudflare Access via Email per property
  const [ownerEmails, setOwnerEmails] = useState<Record<string, string>>({});
  const [sentLinks, setSentLinks] = useState<
    Record<string, { url: string; mailtoHref: string; emailSent: boolean }>
  >({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Optional Advanced Server Logs drawer
  const [showAdvanced, setShowAdvanced] = useState(false);

  const selectedGscItems = googleMatches.filter((m) => selectedGsc[m.gscSiteUrl]);
  const selectedBingItems = bingMatches.filter((b) => selectedBing[b.bingUrl]);
  const realSites = sites.filter((s) => !s.isDemo);
  const targetSites = realSites.length > 0 ? realSites : sites;

  return (
    <div className="space-y-6">
      {/* Clean 3-Step Stepper */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            { n: 1, title: "1. Connect Google & Bing", sub: "Import all your properties" },
            {
              n: 2,
              title: "2. Request Cloudflare Access",
              sub: "Email property owners",
            },
            { n: 3, title: "3. Sync & Launch", sub: "Live SEO & AI Bot dashboard" },
          ] as const
        ).map((s) => {
          const active = step === s.n;
          const completed = step > s.n;
          return (
            <button
              key={s.n}
              type="button"
              onClick={() => setStep(s.n)}
              className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                active
                  ? "bg-teal-50/70 border-teal-500 ring-2 ring-teal-500/15"
                  : completed
                    ? "bg-white border-emerald-200"
                    : "bg-white border-slate-200 hover:border-slate-300"
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-xs font-semibold ${
                    active ? "text-teal-900" : "text-slate-800"
                  }`}
                >
                  {s.title}
                </span>
                {completed && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">{s.sub}</div>
            </button>
          );
        })}
      </div>

      {banner && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {banner}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* STEP 1: Connect Google (GSC + GA4) & Bing Webmaster */}
      {step === 1 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Google Card */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Google Search Console &amp; GA4
                  </h2>
                  {googleConnectedEmails.length > 0 && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                      {googleConnectedEmails.length} Connected
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  Connect your Google account once—every GSC property and GA4 stream
                  you have access to will be discovered and paired automatically. CrUX
                  Core Web Vitals runs automatically with zero setup.
                </p>
                {googleConnectedEmails.map((em) => (
                  <div
                    key={em}
                    className="flex items-center gap-1.5 text-xs text-emerald-800 bg-emerald-50/70 px-2.5 py-1.5 rounded-lg"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    {em}
                  </div>
                ))}
              </div>
              <a
                href="/api/auth/google"
                className="w-full text-center py-2.5 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
              >
                {googleConnectedEmails.length > 0
                  ? "+ Connect Another Google Account"
                  : "Connect Google Account (GSC + GA4)"}
              </a>
            </div>

            {/* Bing Card */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Bing Webmaster Tools
                  </h2>
                  {bingMatches.length > 0 && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                      {bingMatches.length} Sites Found
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  Connect via Bing OAuth or paste your Bing API key once (
                  <a
                    href="https://www.bing.com/webmasters/settings/apiaccess"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-teal-700 underline"
                  >
                    get API key
                  </a>
                  )—all verified Bing websites auto-link to your matching projects.
                </p>
              </div>
              <div className="space-y-2">
                <a
                  href="/api/auth/bing"
                  className="block w-full text-center py-2 px-4 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                >
                  Connect Bing Webmaster (1-Click OAuth)
                </a>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setError(null);
                    startTransition(async () => {
                      try {
                        const res = await connectBingApiKeyAction(bingKey);
                        setBingKey("");
                        setBanner(
                          `Bing connected! Found ${res.sites.length} verified website(s).`
                        );
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : "Bing API key failed"
                        );
                      }
                    });
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="password"
                    required
                    value={bingKey}
                    onChange={(e) => setBingKey(e.target.value)}
                    placeholder="Or paste Bing Webmaster API key..."
                    className="flex-1 text-xs border border-slate-200 rounded-lg px-3 py-1.5"
                  />
                  <button
                    type="submit"
                    disabled={isPending}
                    className="px-3.5 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 cursor-pointer"
                  >
                    Connect
                  </button>
                </form>
              </div>
            </div>
          </div>

          {/* Unified Discovered Properties Checklist */}
          {(googleMatches.length > 0 || bingMatches.length > 0) && (
            <div className="bg-white border border-teal-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Properties Ready to Import ({selectedGscItems.length + selectedBingItems.length} selected)
                  </h3>
                  <p className="text-xs text-slate-500">
                    All selected properties will be added into your workspace and paired
                    with their matching GA4 &amp; Bing accounts.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={
                    isPending ||
                    selectedGscItems.length + selectedBingItems.length === 0
                  }
                  onClick={() => {
                    setError(null);
                    startTransition(async () => {
                      const items = [
                        ...selectedGscItems.map((m) => ({
                          hostname: m.hostname,
                          clientName: m.suggestedClientName,
                          gscProperty: m.gscSiteUrl,
                          ga4Property: ga4Choice[m.gscSiteUrl] || null,
                        })),
                        ...selectedBingItems.map((b) => ({
                          hostname: b.hostname,
                          bingProperty: b.bingUrl,
                        })),
                      ];
                      const res = await bulkImportPropertiesAction(items);
                      setBanner(
                        `Imported ${res.createdCount} new & updated ${res.updatedCount} project(s) — and automatically synced live data (${res.syncedGscCount} GSC, ${res.syncedGa4Count} GA4, ${res.syncedCruxCount} CrUX)!`
                      );
                      setStep(2);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 cursor-pointer disabled:opacity-50"
                >
                  {isPending
                    ? "Importing..."
                    : "Import All Selected & Continue →"}
                </button>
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
                        <span className="font-semibold font-mono text-slate-900">{m.gscSiteUrl}</span>
                        <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          GSC
                        </span>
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
                      <option value="">No GA4 matched</option>
                      {ga4Options.map((g) => (
                        <option key={g.propertyId} value={g.propertyId}>
                          GA4: {g.accountName ? `${g.accountName} › ` : ""}{g.displayName} ({g.propertyId})
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                {bingMatches.map((b) => (
                  <label
                    key={b.bingUrl}
                    className="py-2.5 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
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
                      <span className="font-semibold text-slate-900">{b.hostname}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                        Bing
                      </span>
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {b.matchedExistingSiteId ? "Auto-links to existing" : "New site"}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Next: Request Cloudflare Access <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: Email Property Owner for Pre-Selected View-Only Cloudflare Access */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Cloud className="h-4 w-4 text-teal-600" />
                  Request View-Only Cloudflare Access from Property Owners
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
                  Enter the property owner&apos;s email for any project below. O+ sends
                  them a pre-selected <strong>Read-Only</strong> Cloudflare permission
                  template (zero write access) so we can track AI bots, crawlers, and
                  page requests automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer shrink-0"
              >
                Continue to Sync →
              </button>
            </div>

            {targetSites.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-lg">
                Connect Google or Bing in Step 1 to import your properties first.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {targetSites.map((s) => {
                  const existingReq = pendingCfRequests.find((r) => r.siteId === s.id);
                  const sent = sentLinks[s.id];

                  return (
                    <div
                      key={s.id}
                      className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">
                          {s.clientName}{" "}
                          <span className="font-normal text-slate-400">
                            ({s.hostname})
                          </span>
                        </div>
                        {existingReq && (
                          <div className="text-[11px] text-teal-700 mt-0.5">
                            {existingReq.status === "CONNECTED"
                              ? `✓ Connected via ${existingReq.ownerEmail}`
                              : `Request sent to ${existingReq.ownerEmail} (awaiting owner)`}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="email"
                          value={ownerEmails[s.id] ?? existingReq?.ownerEmail ?? ""}
                          onChange={(e) =>
                            setOwnerEmails((prev) => ({
                              ...prev,
                              [s.id]: e.target.value,
                            }))
                          }
                          placeholder="property-owner@client.com"
                          className="border border-slate-200 rounded-lg px-3 py-1.5 w-60 bg-white"
                        />
                        <button
                          type="button"
                          disabled={isPending || !(ownerEmails[s.id] ?? "").trim()}
                          onClick={() => {
                            setError(null);
                            startTransition(async () => {
                              try {
                                const res = await sendCloudflareAccessRequestAction({
                                  siteId: s.id,
                                  ownerEmail: ownerEmails[s.id] ?? "",
                                });
                                setSentLinks((prev) => ({
                                  ...prev,
                                  [s.id]: {
                                    url: res.clientSubmitUrl,
                                    mailtoHref: res.mailtoHref,
                                    emailSent: res.emailSentViaProvider,
                                  },
                                }));
                                if (res.blockedByCloudflareAccess) {
                                  setError(
                                    `Cloudflare Access blocked email dispatch: ${res.deliveryError ?? "Check docs/CLOUDFLARE_ACCESS_GUIDE.md"}`
                                  );
                                } else {
                                  setBanner(
                                    res.emailSentViaProvider
                                      ? `Email sent to ${ownerEmails[s.id]} with the pre-selected Cloudflare template!`
                                      : `Request link created for ${ownerEmails[s.id]}! Click "Send via Email App" or copy the direct client link.${res.deliveryError ? ` (${res.deliveryError})` : ""}`
                                  );
                                }
                              } catch (err) {
                                setError(
                                  err instanceof Error
                                    ? err.message
                                    : "Failed to create request"
                                );
                              }
                            });
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 text-white font-semibold hover:bg-teal-700 cursor-pointer disabled:opacity-50"
                        >
                          <Send className="h-3 w-3" /> Send Request
                        </button>

                        {(sent || existingReq) && (
                          <>
                            {sent && !sent.emailSent && (
                              <a
                                href={sent.mailtoHref}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium"
                              >
                                <Mail className="h-3 w-3" /> Send via Email App
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const url =
                                  sent?.url ?? existingReq?.clientSubmitUrl ?? "";
                                navigator.clipboard.writeText(url);
                                setCopiedId(s.id);
                                setTimeout(() => setCopiedId(null), 2000);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                            >
                              {copiedId === s.id ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-600" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" /> Copy Client Link
                                </>
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 3: Sync & Launch Dashboard */}
      {step === 3 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Sparkles className="h-5 w-5 text-teal-600" />
              Sync Your Properties &amp; Launch Dashboard
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setError(null);
                  startTransition(async () => {
                    try {
                      const res = await syncAllMySitesNowAction(28);
                      setBanner(
                        `Fast-Synced ${res.totalSites} live project(s) (28d): ${res.gscSynced} GSC, ${res.ga4Synced} GA4, ${res.cruxSynced} CrUX!`
                      );
                    } catch (err) {
                      setError(err instanceof Error ? err.message : "Sync all failed");
                    }
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {isPending ? "Syncing..." : "Fast Sync (28d)"}
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setError(null);
                  startTransition(async () => {
                    try {
                      const res = await syncAllMySitesNowAction(480);
                      setBanner(
                        `16-Month Full Backfill complete (${res.totalSites} projects, up to 25k+ rows/page): ${res.gscSynced} GSC, ${res.ga4Synced} GA4, ${res.cruxSynced} CrUX!`
                      );
                    } catch (err) {
                      setError(
                        err instanceof Error ? err.message : "16-month backfill failed"
                      );
                    }
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                16-Month Full Backfill
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Data syncs automatically every 4 hours into the common platform database.
            You can also trigger an immediate sync for any property right now:
          </p>

          <div className="divide-y divide-slate-100 text-xs">
            {targetSites.map((s) => (
              <div
                key={s.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="font-semibold text-slate-900">{s.clientName}</div>
                  <div className="text-[11px] text-slate-400">{s.hostname}</div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(["GSC", "GA4", "BING", "CRUX"] as const).map((src) => (
                    <button
                      key={src}
                      type="button"
                      disabled={isPending}
                      onClick={() => {
                        setError(null);
                        startTransition(async () => {
                          try {
                            const res = await syncSiteLiveSourceAction(s.id, src);
                            setBanner(`${s.hostname} (${src}) synced: ${JSON.stringify(res)}`);
                          } catch (err) {
                            setError(
                              err instanceof Error ? err.message : `${src} sync failed`
                            );
                          }
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 text-slate-700 hover:border-teal-500 hover:text-teal-700 font-medium cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" /> {src}
                    </button>
                  ))}
                  <Link
                    href={`/sites/${s.id}`}
                    className="px-3 py-1 rounded bg-teal-600 text-white font-semibold hover:bg-teal-700"
                  >
                    Open Project →
                  </Link>
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 flex justify-end">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              Go to Portfolio Overview →
            </Link>
          </div>
        </div>
      )}

      {/* Collapsible Advanced / Other Servers Section */}
      <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <span>
            Advanced Setup: Manual Site Add, Direct Cloudflare Token, Nginx/Apache .log
            Upload &amp; AWS CloudFront/Vercel Webhooks
          </span>
          {showAdvanced ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          )}
        </button>
        {showAdvanced && (
          <div className="p-5 border-t border-slate-200 bg-slate-50/40 space-y-5">
            {advancedChildren}
          </div>
        )}
      </div>
    </div>
  );
}
