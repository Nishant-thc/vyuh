"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2 } from "lucide-react";

export function OpportunityWorkflowBar({
  opportunityId,
  initialStatus,
  initialNotes,
}: {
  opportunityId: string;
  initialStatus: string;
  initialNotes: string | null;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [notes, setNotes] = useState(initialNotes ?? "");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  async function updateStatus(nextStatus: string, dismissReason?: string) {
    setSaving(true);
    setSavedMsg(null);
    try {
      const res = await fetch(`/api/opportunities/${opportunityId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          notes: notes.trim() || undefined,
          dismissReason,
        }),
      });
      if (res.ok) {
        setStatus(nextStatus);
        setSavedMsg(`Updated status to ${nextStatus.replace("_", " ")}`);
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-slate-900">
          Action Workflow &amp; Verification Tracking
        </div>
        <span className="px-2.5 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 font-semibold text-[11px]">
          Current Status: {status.replace("_", " ")}
        </span>
      </div>

      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        rows={2}
        placeholder="Add implementation notes, owner handoff details, or verification observations..."
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {["REVIEWED", "ACCEPTED", "IN_PROGRESS", "IMPLEMENTED", "VALIDATED"].map((st) => (
            <button
              key={st}
              type="button"
              disabled={saving}
              onClick={() => updateStatus(st)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                status === st
                  ? "bg-teal-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-teal-50 hover:text-teal-800"
              }`}
            >
              {st.replace("_", " ")}
            </button>
          ))}
          <button
            type="button"
            disabled={saving}
            onClick={() => updateStatus("DISMISSED", notes || "Dismissed by team")}
            className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>

        {savedMsg && (
          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium text-[11px]">
            <CheckCircle2 className="h-3.5 w-3.5" /> {savedMsg}
          </span>
        )}
      </div>
    </div>
  );
}
