"use client";

import { useState, useTransition } from "react";
import { createClientReportAction } from "@/app/actions";
import { FilePlus2 } from "lucide-react";

const ALL_MODULES = [
  { key: "gsc_kpis", label: "Executive GSC KPIs" },
  { key: "branded_split", label: "Branded vs Non-Branded & Hidden Gap" },
  { key: "striking_distance", label: "Striking Distance Opportunities" },
  { key: "content_decay", label: "Content Decay" },
  { key: "indexing", label: "Technical Indexing" },
  { key: "alerts", label: "Open SEO Alerts" },
];

export function ReportBuilderForm({
  sites,
}: {
  sites: Array<{ siteId: string; label: string }>;
}) {
  const [siteId, setSiteId] = useState(sites[0]?.siteId ?? "");
  const [title, setTitle] = useState("");
  const [days, setDays] = useState("28");
  const [modules, setModules] = useState<string[]>([
    "gsc_kpis",
    "branded_split",
    "striking_distance",
    "content_decay",
    "indexing",
    "alerts",
  ]);
  const [narrative, setNarrative] = useState("");
  const [isPending, startTransition] = useTransition();

  function toggleModule(key: string) {
    setModules((prev) =>
      prev.includes(key) ? prev.filter((m) => m !== key) : [...prev, key]
    );
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!siteId) return;
    startTransition(async () => {
      await createClientReportAction({
        siteId,
        title,
        dateRangeDays: Number(days) || 28,
        modules,
        narrative,
      });
      setTitle("");
      setNarrative("");
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 text-xs"
    >
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <FilePlus2 className="h-4 w-4 text-teal-600" />
        Create Client-Branded Report
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Client / Site
          </label>
          <select
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            className="w-full border border-slate-200 rounded-lg px-2.5 py-2 bg-white"
          >
            {sites.map((s) => (
              <option key={s.siteId} value={s.siteId}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Report Title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. December 2026 Executive SEO Summary"
            className="w-full border border-slate-200 rounded-lg px-2.5 py-2"
          />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-500 mb-1">
            Date Window
          </label>
          <select
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className="w-full border border-slate-200 rounded-lg px-2.5 py-2 bg-white"
          >
            <option value="7">Last 7 days (finalised)</option>
            <option value="28">Last 28 days (finalised)</option>
            <option value="60">Last 60 days (finalised)</option>
          </select>
        </div>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-500 mb-1.5">
          Included Modules
        </label>
        <div className="flex flex-wrap gap-2">
          {ALL_MODULES.map((m) => (
            <label
              key={m.key}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                modules.includes(m.key)
                  ? "bg-teal-50 border-teal-300 text-teal-900 font-medium"
                  : "bg-white border-slate-200 text-slate-600"
              }`}
            >
              <input
                type="checkbox"
                checked={modules.includes(m.key)}
                onChange={() => toggleModule(m.key)}
                className="accent-teal-600"
              />
              {m.label}
            </label>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-500 mb-1">
          Executive Narrative / Recommendations (optional)
        </label>
        <textarea
          rows={2}
          value={narrative}
          onChange={(e) => setNarrative(e.target.value)}
          placeholder="Key wins, root-cause diagnosis, and next-month SEO priorities..."
          className="w-full border border-slate-200 rounded-lg px-3 py-2"
        />
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={isPending}
          className="px-4 py-2 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-700 cursor-pointer"
        >
          {isPending ? "Generating..." : "Create Report Snapshot"}
        </button>
      </div>
    </form>
  );
}
