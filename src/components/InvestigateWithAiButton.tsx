"use client";

import { Sparkles } from "lucide-react";

export function InvestigateWithAiButton({
  siteId,
  question,
  label = "Investigate with AI",
  alertId,
  opportunityId,
  moduleContext,
}: {
  siteId: string;
  question: string;
  label?: string;
  alertId?: string;
  opportunityId?: string;
  moduleContext?: string;
}) {
  function handleClick() {
    window.dispatchEvent(
      new CustomEvent("vyuh:open-ai", {
        detail: { siteId, question, alertId, opportunityId, moduleContext },
      })
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100 transition-colors cursor-pointer"
    >
      <Sparkles className="h-3.5 w-3.5 text-teal-600" />
      {label}
    </button>
  );
}
