"use client";

import { useState, useTransition } from "react";
import { submitClientCloudflareTokenAction } from "@/app/connect/cloudflare-request-actions";
import {
  buildCloudflareReadOnlyTemplateUrl,
  CLOUDFLARE_READONLY_PERMISSION_GROUPS,
} from "@/lib/connectors/cloudflare-template";
import { CheckCircle2, ExternalLink, ShieldCheck } from "lucide-react";

export function ClientCloudflareSubmitForm({
  requestToken,
  hostname,
  clientName,
}: {
  requestToken: string;
  hostname: string;
  clientName: string;
}) {
  const [token, setToken] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const cfTemplateUrl = buildCloudflareReadOnlyTemplateUrl(clientName);

  if (done) {
    return (
      <div className="p-6 rounded-xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
        <CheckCircle2 className="h-9 w-9 text-emerald-600 mx-auto" />
        <h2 className="text-lg font-semibold text-emerald-950">
          Cloudflare View-Only Access Connected!
        </h2>
        <p className="text-xs text-emerald-800">
          Thank you! Your read-only Cloudflare token for <strong>{hostname}</strong> is
          encrypted and verified. Your SEO team can now analyze AI bots, crawlers, and
          page requests.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
        <div className="font-semibold text-slate-900">
          Step 1: Create your strictly View-Only Cloudflare Token (30 seconds)
        </div>
        <p className="text-slate-600 leading-relaxed">
          Click the button below to open Cloudflare with{" "}
          <strong>Read-Only permissions pre-selected</strong> (zero write access to DNS,
          SSL, firewall, or settings). Select <strong>{hostname}</strong> under Zone
          Resources and click <em>Continue to summary → Create Token</em>.
        </p>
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
        <div className="pt-1">
          <a
            href={cfTemplateUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold hover:bg-slate-800"
          >
            Open Pre-Selected Cloudflare Template <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          startTransition(async () => {
            try {
              await submitClientCloudflareTokenAction(requestToken, token);
              setDone(true);
            } catch (err) {
              setError(
                err instanceof Error ? err.message : "Could not verify Cloudflare token."
              );
            }
          });
        }}
        className="space-y-3 text-xs"
      >
        <div className="font-semibold text-slate-900">
          Step 2: Paste your generated View-Only Token below
        </div>
        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800">
            {error}
          </div>
        )}
        <input
          type="password"
          required
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Paste Cloudflare API Token..."
          className="w-full border border-slate-200 rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
        />
        <button
          type="submit"
          disabled={isPending || !token.trim()}
          className="w-full py-2.5 rounded-lg bg-teal-600 text-white font-semibold hover:bg-teal-700 cursor-pointer disabled:opacity-50"
        >
          {isPending ? "Verifying with Cloudflare..." : "Verify & Connect View-Only Access"}
        </button>
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
          Encrypted with AES-256-GCM · Strictly read-only · Revocable anytime in Cloudflare
        </div>
      </form>
    </div>
  );
}
