"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  connectBingApiKeyAction,
  connectCloudflareApiTokenAction,
} from "@/app/connect/actions";
import { sendCloudflareAccessRequestAction } from "@/app/connect/cloudflare-request-actions";
import { buildCloudflareReadOnlyTemplateUrl } from "@/lib/connectors/cloudflare-template";
import type { ConnectedAccountCard } from "@/components/UnifiedAgencyAccountsBar";
import type { AdsAccountCard } from "@/lib/connectors/google-ads";
import {
  BarChart3,
  CheckCircle2,
  Cloud,
  ExternalLink,
  Globe,
  KeyRound,
  Mail,
  MailPlus,
  Send,
} from "lucide-react";

export function ConnectAccountsStrip({
  googleAccounts,
  googleAdsAccounts = [],
  googleConfigured,
  bingSiteCount,
  cloudflareZoneCount,
  sites,
  autoOpenBing = false,
  autoOpenCloudflare = false,
}: {
  googleAccounts: ConnectedAccountCard[];
  googleAdsAccounts?: AdsAccountCard[];
  googleConfigured: boolean;
  bingSiteCount: number;
  cloudflareZoneCount: number;
  sites: Array<{ id: string; clientName: string; gscProperty: string }>;
  autoOpenBing?: boolean;
  autoOpenCloudflare?: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showBingKey, setShowBingKey] = useState(autoOpenBing && bingSiteCount === 0);
  const [bingKey, setBingKey] = useState("");

  const [cfMode, setCfMode] = useState<"closed" | "token" | "invite">(
    autoOpenCloudflare && cloudflareZoneCount === 0 ? "token" : "closed"
  );
  const [cfToken, setCfToken] = useState("");
  const [inviteSiteId, setInviteSiteId] = useState(sites[0]?.id ?? "");
  const [inviteEmail, setInviteEmail] = useState("");

  const cfTemplateUrl = buildCloudflareReadOnlyTemplateUrl();

  const needsReconnectAccounts = googleAccounts.filter(
    (a) => a.needsReauth ?? a.status !== "CONNECTED"
  );

  return (
    <div className="space-y-3">
      {needsReconnectAccounts.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong>Google Reconnect Needed:</strong>{" "}
            {needsReconnectAccounts.map((a) => a.email).join(", ")} token expired or was revoked.
            Sign in again to restore live syncs &amp; MCP access.
          </div>
          {googleConfigured && (
            <a
              href={`/api/auth/google?mode=connect&login_hint=${encodeURIComponent(needsReconnectAccounts[0].email)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-900 text-white text-[11px] font-semibold hover:bg-amber-800"
            >
              Sign in again ({needsReconnectAccounts[0].email})
            </a>
          )}
        </div>
      )}
      {banner && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          {banner}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. Google (GSC + GA4) */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Globe className="h-4 w-4 text-teal-600" />
                Google (GSC &amp; GA4)
              </div>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                {googleAccounts.length} Email{googleAccounts.length === 1 ? "" : "s"}
              </span>
            </div>

            {googleAccounts.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Connect one or more Google emails to pool all GSC &amp; GA4 properties into the table below.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-0.5">
                {googleAccounts.map((acc) => {
                  const needsReauth = acc.needsReauth ?? acc.status !== "CONNECTED";
                  return (
                    <details
                      key={acc.id}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                        needsReauth
                          ? "border-amber-300 bg-amber-50/70"
                          : "border-slate-200 bg-slate-50/70"
                      }`}
                    >
                      <summary className="flex items-center justify-between gap-2 cursor-pointer select-none">
                        <span className="font-medium text-slate-800 truncate">{acc.email}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {needsReauth ? (
                            <span className="rounded-full bg-amber-200/80 px-1.5 py-0.5 text-[9px] font-semibold text-amber-900">
                              Needs Sign-in
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-500">
                              {acc.gscCount} GSC · {acc.ga4Count} GA4
                            </span>
                          )}
                          {googleConfigured && needsReauth && (
                            <a
                              href={`/api/auth/google?mode=connect&login_hint=${encodeURIComponent(acc.email)}`}
                              onClick={(e) => e.stopPropagation()}
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-amber-900 text-white hover:bg-amber-800"
                            >
                              Sign in again
                            </a>
                          )}
                          {!needsReauth && (
                            <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-800">
                              Healthy
                            </span>
                          )}
                        </div>
                      </summary>
                      <div className="mt-1.5 pt-1.5 border-t border-slate-200 space-y-1 max-h-28 overflow-y-auto text-[10px] font-mono text-slate-600">
                        {acc.gscProperties.map((p, i) => (
                          <div key={`${p}-${i}`} className="truncate" title={p}>
                            {p}
                          </div>
                        ))}
                      </div>
                    </details>
                  );
                })}
              </div>
            )}
          </div>

          {googleConfigured && (
            <a
              href="/api/auth/google?mode=connect"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
            >
              <MailPlus className="h-3.5 w-3.5" />
              {googleAccounts.length > 0 ? "+ Add Another Google Email" : "Connect Google Account"}
            </a>
          )}
        </div>

        {/* 1b. Google Ads (Keyword Planner) */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <BarChart3 className="h-4 w-4 text-amber-600" />
                Google Ads (Keyword Planner)
              </div>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800">
                {googleAdsAccounts.length} Account{googleAdsAccounts.length === 1 ? "" : "s"}
              </span>
            </div>

            {googleAdsAccounts.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Connect one or more Google Ads accounts to pull search volume &amp; competitor demand trends directly.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-0.5">
                {googleAdsAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                      acc.needsReauth
                        ? "border-amber-300 bg-amber-50/70"
                        : "border-slate-200 bg-slate-50/70"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-800 truncate">{acc.email}</span>
                      {acc.needsReauth ? (
                        <a
                          href={`/api/auth/google?product=ads&login_hint=${encodeURIComponent(acc.email)}`}
                          className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-amber-900 text-white hover:bg-amber-800 shrink-0"
                        >
                          Sign in again
                        </a>
                      ) : (
                        <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-800 shrink-0">
                          Healthy
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 mt-0.5 truncate">
                      {acc.customerIds.length > 0
                        ? `IDs: ${acc.customerIds.join(", ")}`
                        : "Connected (set Customer ID in report if needed)"}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {googleConfigured && (
            <a
              href="/api/auth/google?product=ads"
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
            >
              <MailPlus className="h-3.5 w-3.5" />
              {googleAdsAccounts.length > 0 ? "+ Add Another Ads Account" : "Connect Google Ads"}
            </a>
          )}
        </div>

        {/* 2. Bing Webmaster */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Globe className="h-4 w-4 text-indigo-600" />
                Bing Webmaster Tools
              </div>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                  bingSiteCount > 0
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {bingSiteCount} Site{bingSiteCount === 1 ? "" : "s"}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Connect via 1-click Bing OAuth or API key to populate the Bing column dropdown below.
            </p>

            {showBingKey && (
              <div className="space-y-1.5 pt-1">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setError(null);
                    setBanner(null);
                    startTransition(async () => {
                      try {
                        const res = await connectBingApiKeyAction(bingKey);
                        setBingKey("");
                        setShowBingKey(false);
                        setBanner(`Bing connected! Found ${res.sites.length} site(s).`);
                        router.refresh();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : "Bing API key failed");
                      }
                    });
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    type="password"
                    required
                    value={bingKey}
                    onChange={(e) => setBingKey(e.target.value)}
                    placeholder="Paste Bing Webmaster API key..."
                    className="flex-1 text-xs border border-slate-200 rounded-lg px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    disabled={isPending}
                    className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 cursor-pointer disabled:opacity-50"
                  >
                    Save
                  </button>
                </form>
                <a
                  href="https://www.bing.com/webmasters/settings/apiaccess"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[10px] text-teal-700 hover:underline"
                >
                  Copy your Bing Webmaster API key in 1 click <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/api/auth/bing"
              className="flex-1 text-center px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition-colors"
            >
              Connect Bing OAuth
            </a>
            <button
              type="button"
              onClick={() => setShowBingKey((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-teal-500 cursor-pointer"
              title="Or connect with Bing API Key"
            >
              <KeyRound className="h-3.5 w-3.5" />
              API Key
            </button>
          </div>
        </div>

        {/* 3. Cloudflare / Server Logs */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Cloud className="h-4 w-4 text-amber-600" />
                Cloudflare &amp; AI Crawler Logs
              </div>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                  cloudflareZoneCount > 0
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {cloudflareZoneCount} Zone{cloudflareZoneCount === 1 ? "" : "s"}
              </span>
            </div>
            <p className="text-[11px] text-slate-500">
              Connect a read-only Cloudflare API token or email a pre-selected view-only invite to the client.
            </p>

            {cfMode === "token" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setError(null);
                  setBanner(null);
                  startTransition(async () => {
                    try {
                      const res = await connectCloudflareApiTokenAction(cfToken);
                      setCfToken("");
                      setCfMode("closed");
                      setBanner(`Cloudflare connected! Found ${res.zones.length} zone(s).`);
                      router.refresh();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : "Cloudflare token failed");
                    }
                  });
                }}
                className="space-y-1.5 pt-1"
              >
                <div className="flex gap-1.5">
                  <input
                    type="password"
                    required
                    value={cfToken}
                    onChange={(e) => setCfToken(e.target.value)}
                    placeholder="Paste view-only Cloudflare token..."
                    className="flex-1 text-xs border border-slate-200 rounded-lg px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    disabled={isPending}
                    className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 cursor-pointer disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>
                <a
                  href={cfTemplateUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[10px] text-teal-700 hover:underline"
                >
                  Open pre-selected Read-Only Cloudflare template <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </form>
            )}

            {cfMode === "invite" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!inviteSiteId || !inviteEmail) return;
                  setError(null);
                  setBanner(null);
                  startTransition(async () => {
                    try {
                      const res = await sendCloudflareAccessRequestAction({
                        siteId: inviteSiteId,
                        ownerEmail: inviteEmail,
                      });
                      setInviteEmail("");
                      setCfMode("closed");
                      if (res.blockedByCloudflareAccess) {
                        setError(
                          `Email dispatch blocked by Cloudflare Access: ${res.deliveryError ?? "Interactive email login intercepted request."}`
                        );
                      } else if (res.emailSentViaProvider) {
                        setBanner(`Cloudflare access invite emailed to ${inviteEmail}.`);
                      } else {
                        setBanner(
                          `Invite link generated for ${inviteEmail}: ${res.clientSubmitUrl}${res.deliveryError ? ` (${res.deliveryError})` : ""}`
                        );
                      }
                    } catch (err) {
                      setError(err instanceof Error ? err.message : "Invite failed");
                    }
                  });
                }}
                className="space-y-1.5 pt-1"
              >
                <select
                  value={inviteSiteId}
                  onChange={(e) => setInviteSiteId(e.target.value)}
                  className="w-full text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white font-mono"
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.clientName} — {s.gscProperty}
                    </option>
                  ))}
                </select>
                <div className="flex gap-1.5">
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="Client owner email..."
                    className="flex-1 text-xs border border-slate-200 rounded-lg px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    disabled={isPending}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="h-3 w-3" /> Send
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCfMode((m) => (m === "token" ? "closed" : "token"))}
              className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              API Token
            </button>
            <button
              type="button"
              onClick={() => setCfMode((m) => (m === "invite" ? "closed" : "invite"))}
              className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-teal-500 cursor-pointer"
            >
              <Mail className="h-3.5 w-3.5" />
              Email Client
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
