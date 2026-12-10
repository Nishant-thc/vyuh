"use client";

import { useState } from "react";
import { CheckCircle2, MailPlus, Users } from "lucide-react";

export interface ConnectedAccountCard {
  id: string;
  email: string;
  gscCount: number;
  ga4Count: number;
  status: string;
  gscProperties: string[];
  ga4Properties: string[];
}

export function UnifiedAgencyAccountsBar({
  accounts,
  googleConfigured,
}: {
  accounts: ConnectedAccountCard[];
  googleConfigured: boolean;
}) {
  const [selectedEmail, setSelectedEmail] = useState<string>("ALL");

  const visibleAccounts =
    selectedEmail === "ALL"
      ? accounts
      : accounts.filter((a) => a.email === selectedEmail);

  return (
    <div className="bg-white border border-teal-200 rounded-xl p-5 shadow-2xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Users className="h-4 w-4 text-teal-600" />
            Unified Agency Workspace — All Connected Google Emails ({accounts.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Connect multiple Google email IDs into this single O+ agency account. All GSC &amp; GA4 properties pool together so your team can align any property into any client project without switching accounts.
          </p>
        </div>

        {googleConfigured && (
          <a
            href="/api/auth/google?mode=connect"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 transition-colors"
          >
            <MailPlus className="h-3.5 w-3.5" />
            + Add Another Google Email
          </a>
        )}
      </div>

      {accounts.length > 0 && (
        <>
          {/* Account-Wise View Filter */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setSelectedEmail("ALL")}
              className={`px-2.5 py-1 rounded-md font-medium border cursor-pointer ${
                selectedEmail === "ALL"
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-600 border-slate-200 hover:border-teal-400"
              }`}
            >
              All Connected Emails ({accounts.length})
            </button>
            {accounts.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => setSelectedEmail(acc.email)}
                className={`px-2.5 py-1 rounded-md font-medium border cursor-pointer ${
                  selectedEmail === acc.email
                    ? "bg-teal-600 text-white border-teal-600"
                    : "bg-white text-slate-600 border-slate-200 hover:border-teal-400"
                }`}
              >
                {acc.email} ({acc.gscCount} GSC · {acc.ga4Count} GA4)
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleAccounts.map((acc) => (
              <div
                key={acc.id}
                className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 truncate">{acc.email}</span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full shrink-0">
                    <CheckCircle2 className="h-3 w-3" /> {acc.status}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600">
                  <strong>{acc.gscCount}</strong> GSC properties · <strong>{acc.ga4Count}</strong> GA4 properties pooled into this agency workspace
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
