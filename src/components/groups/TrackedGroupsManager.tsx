"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { TrackedGroupSummary } from "@/lib/semantic/tracked-groups";
import { createTrackedGroupAction, deleteTrackedGroupAction } from "@/app/actions";
import { MiniSparkline } from "@/components/insights/InsightVisuals";
import { formatDeltaPercent, formatNumber, formatPercent, formatPosition } from "@/lib/utils";
import {
  AlertTriangle,
  ArrowRight,
  FileText,
  FolderKanban,
  KeyRound,
  Plus,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";

export function TrackedGroupsManager({
  siteId,
  groups,
  dateRange,
}: {
  siteId: string;
  groups: TrackedGroupSummary[];
  dateRange: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [showForm, setShowForm] = useState(groups.length === 0);
  const [filterType, setFilterType] = useState<"ALL" | "KEYWORD_GROUP" | "PAGE_GROUP">("ALL");

  const [name, setName] = useState("");
  const [groupType, setGroupType] = useState<"KEYWORD_GROUP" | "PAGE_GROUP">("KEYWORD_GROUP");
  const [description, setDescription] = useState("");
  const [itemsRaw, setItemsRaw] = useState("");
  const [matchMode, setMatchMode] = useState<"CONTAINS" | "EXACT">("CONTAINS");
  const [tagsRaw, setTagsRaw] = useState("Agency Effort");
  const [launchDate, setLaunchDate] = useState("");
  const [alertDropPct, setAlertDropPct] = useState("15");
  const [primaryMetric, setPrimaryMetric] = useState<"clicks" | "impressions" | "position" | "ctr">("clicks");
  const [targetCountry, setTargetCountry] = useState("ALL");
  const [targetDevice, setTargetDevice] = useState("ALL");
  const [error, setError] = useState<string | null>(null);

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Please name your group (e.g. 'MG Windsor' or 'Agency Published Blogs').");
      return;
    }
    if (!itemsRaw.trim()) {
      setError("Paste at least one keyword or page URL (one per line or comma-separated).");
      return;
    }
    startTransition(async () => {
      try {
        await createTrackedGroupAction({
          siteId,
          name,
          groupType,
          description,
          itemsRaw,
          matchMode,
          tagsRaw,
          launchDate,
          alertDropPct: Number(alertDropPct) || 15,
          primaryMetric,
          targetCountry,
          targetDevice,
        });
        setName("");
        setDescription("");
        setItemsRaw("");
        setLaunchDate("");
        setShowForm(false);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to create tracked group.");
      }
    });
  }

  function handleDelete(groupId: string, groupName: string) {
    if (!confirm(`Delete tracked silo "${groupName}"?`)) return;
    startTransition(async () => {
      await deleteTrackedGroupAction(groupId, siteId);
      router.refresh();
    });
  }

  const visibleGroups = groups.filter(
    (g) => filterType === "ALL" || g.groupType === filterType
  );

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
          {(
            [
              { id: "ALL", label: `All Silos (${groups.length})` },
              {
                id: "KEYWORD_GROUP",
                label: `Keyword Groups (${groups.filter((g) => g.groupType === "KEYWORD_GROUP").length})`,
              },
              {
                id: "PAGE_GROUP",
                label: `Page Groups (${groups.filter((g) => g.groupType === "PAGE_GROUP").length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterType(tab.id)}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                filterType === tab.id
                  ? "bg-teal-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-500">Window: {dateRange}</span>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            {showForm ? "Close builder" : "New Tracked Group"}
          </button>
        </div>
      </div>

      {/* Silo Creation Form */}
      {showForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-teal-200 rounded-xl p-5 shadow-2xs space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FolderKanban className="h-4 w-4 text-teal-600" />
              Create Custom Tracked Silo (Keywords or Pages)
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setGroupType("KEYWORD_GROUP")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-medium cursor-pointer ${
                  groupType === "KEYWORD_GROUP"
                    ? "bg-white text-teal-800 shadow-2xs border border-slate-200"
                    : "text-slate-600"
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" /> Keyword Group
              </button>
              <button
                type="button"
                onClick={() => setGroupType("PAGE_GROUP")}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-medium cursor-pointer ${
                  groupType === "PAGE_GROUP"
                    ? "bg-white text-teal-800 shadow-2xs border border-slate-200"
                    : "text-slate-600"
                }`}
              >
                <FileText className="h-3.5 w-3.5" /> Page Group
              </button>
            </div>
          </div>

          {error && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="sm:col-span-2 block">
              <span className="font-medium text-slate-700">Group name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  groupType === "KEYWORD_GROUP"
                    ? "e.g. MG Windsor (50 launch keywords)"
                    : "e.g. Agency Published Blogs — Q4"
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Match mode</span>
              <select
                value={matchMode}
                onChange={(e) => setMatchMode(e.target.value as "CONTAINS" | "EXACT")}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white focus:border-teal-500 focus:outline-none"
              >
                <option value="CONTAINS">Contains (captures close variants)</option>
                <option value="EXACT">Exact match only</option>
              </select>
            </label>
          </div>

          <label className="block text-xs">
            <span className="font-medium text-slate-700">
              {groupType === "KEYWORD_GROUP"
                ? "Keywords to track (paste up to hundreds — one per line or comma-separated)"
                : "Page URLs or paths to track (one per line or comma-separated)"}
            </span>
            <textarea
              rows={5}
              value={itemsRaw}
              onChange={(e) => setItemsRaw(e.target.value)}
              placeholder={
                groupType === "KEYWORD_GROUP"
                  ? "mg windsor ev\nmg windsor price\nmg windsor range\nmg windsor interior"
                  : "/blog/ai-visibility-guide\n/blog/technical-seo-checklist\nhttps://example.com/blog/content-decay"
              }
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono focus:border-teal-500 focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="block">
              <span className="font-medium text-slate-700">Primary reporting KPI</span>
              <select
                value={primaryMetric}
                onChange={(e) =>
                  setPrimaryMetric(e.target.value as "clicks" | "impressions" | "position" | "ctr")
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white focus:border-teal-500 focus:outline-none"
              >
                <option value="clicks">Clicks (Traffic Growth)</option>
                <option value="position">Weighted Position (Rankings)</option>
                <option value="impressions">Impressions (Visibility)</option>
                <option value="ctr">CTR (Snippet Appeal)</option>
              </select>
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Focus Country</span>
              <select
                value={targetCountry}
                onChange={(e) => setTargetCountry(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white focus:border-teal-500 focus:outline-none"
              >
                <option value="ALL">All Countries</option>
                <option value="IN">India (IN)</option>
                <option value="US">United States (US)</option>
                <option value="GB">United Kingdom (GB)</option>
                <option value="AE">UAE (AE)</option>
                <option value="AU">Australia (AU)</option>
                <option value="CA">Canada (CA)</option>
                <option value="DE">Germany (DE)</option>
              </select>
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Focus Device</span>
              <select
                value={targetDevice}
                onChange={(e) => setTargetDevice(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white focus:border-teal-500 focus:outline-none"
              >
                <option value="ALL">All Devices</option>
                <option value="MOBILE">Mobile</option>
                <option value="DESKTOP">Desktop</option>
                <option value="TABLET">Tablet</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="block">
              <span className="font-medium text-slate-700">Launch / publish date (optional ROI baseline)</span>
              <input
                type="date"
                value={launchDate}
                onChange={(e) => setLaunchDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Early-alert drop threshold (%)</span>
              <input
                type="number"
                min={5}
                max={80}
                value={alertDropPct}
                onChange={(e) => setAlertDropPct(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="font-medium text-slate-700">Tags (comma-separated)</span>
              <input
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="Agency Effort, Q4 Launch"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none"
              />
            </label>
          </div>

          <label className="block text-xs">
            <span className="font-medium text-slate-700">Notes / agency objective (optional)</span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Track impact of agency-recommended blog cluster and highlight quick wins for client review"
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isPending}
              className="px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              {isPending ? "Creating silo..." : "Create Tracked Silo"}
            </button>
          </div>
        </form>
      )}

      {/* Silo Cards Grid */}
      {visibleGroups.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500 space-y-2">
          <FolderKanban className="h-7 w-7 text-slate-300 mx-auto" />
          <p className="font-medium text-slate-700">No custom tracked silos yet for this project.</p>
          <p>
            Create a Keyword Group (e.g. &ldquo;MG Windsor&rdquo;) or a Page Group (e.g. &ldquo;Agency Published Blogs&rdquo;) to monitor quick wins, early alerts, and agency impact in isolation.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visibleGroups.map((g) => (
            <div
              key={g.id}
              className="bg-white border border-slate-200 rounded-xl p-5 shadow-2xs hover:border-teal-500 transition-all flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          g.groupType === "KEYWORD_GROUP"
                            ? "bg-teal-50 text-teal-800 border border-teal-200"
                            : "bg-indigo-50 text-indigo-800 border border-indigo-200"
                        }`}
                      >
                        {g.groupType === "KEYWORD_GROUP" ? (
                          <KeyRound className="h-3 w-3" />
                        ) : (
                          <FileText className="h-3 w-3" />
                        )}
                        {g.groupType === "KEYWORD_GROUP" ? "Keyword Silo" : "Page Silo"}
                      </span>
                      {g.tags.map((tag) => (
                        <span
                          key={tag}
                          className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-medium"
                        >
                          {tag}
                        </span>
                      ))}
                      {(g.targetCountry !== "ALL" || g.targetDevice !== "ALL") && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
                          {g.targetCountry} · {g.targetDevice}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-medium">
                        KPI: {g.primaryMetric}
                      </span>
                    </div>
                    <Link
                      href={`/sites/${siteId}/groups/${g.id}`}
                      className="text-base font-semibold text-slate-900 hover:text-teal-700 mt-1.5 block truncate"
                    >
                      {g.name}
                    </Link>
                    {g.description && (
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{g.description}</p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDelete(g.id, g.name)}
                    disabled={isPending}
                    className="p-1.5 rounded border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-300 cursor-pointer shrink-0"
                    title="Delete silo"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Silo KPIs */}
                <div className="grid grid-cols-4 gap-2 pt-1 text-xs">
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-[10px] uppercase text-slate-500">Clicks</div>
                    <div className="text-sm font-semibold tabular-nums text-slate-900 mt-0.5">
                      {formatNumber(g.current.clicks)}
                    </div>
                    <div
                      className={`text-[10px] font-semibold tabular-nums ${
                        g.deltas.clicksPct >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatDeltaPercent(g.deltas.clicksPct)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-[10px] uppercase text-slate-500">Impr.</div>
                    <div className="text-sm font-semibold tabular-nums text-slate-900 mt-0.5">
                      {formatNumber(g.current.impressions)}
                    </div>
                    <div className="text-[10px] text-slate-500 tabular-nums">
                      CTR {formatPercent(g.current.ctr, 1)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-[10px] uppercase text-slate-500">Wtd. Pos</div>
                    <div className="text-sm font-semibold tabular-nums text-slate-900 mt-0.5">
                      {g.current.weightedPosition > 0
                        ? formatPosition(g.current.weightedPosition)
                        : "—"}
                    </div>
                    <div className="text-[10px] text-slate-500 tabular-nums">
                      {g.matchedCount}/{g.configuredCount} ranking
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 flex flex-col justify-between items-center">
                    <div className="text-[10px] uppercase text-slate-500">Trend</div>
                    <MiniSparkline
                      values={g.sparkline}
                      color={g.deltas.clicksPct >= 0 ? "#0D9488" : "#E11D48"}
                    />
                  </div>
                </div>

                {/* Early Alerts & Quick Wins */}
                {g.earlyAlerts.length > 0 && (
                  <div className="space-y-1.5">
                    {g.earlyAlerts.slice(0, 2).map((a, idx) => (
                      <div
                        key={idx}
                        className={`px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-2 ${
                          a.severity === "HIGH"
                            ? "bg-rose-50 text-rose-800 border border-rose-200"
                            : a.severity === "GOOD_NEWS"
                              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                              : "bg-amber-50 text-amber-800 border border-amber-200"
                        }`}
                      >
                        {a.severity === "GOOD_NEWS" ? (
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span className="font-medium truncate">{a.title}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-3 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                    <Zap className="h-3.5 w-3.5" /> {g.quickWinsCount} quick wins
                  </span>
                  {g.launchDate && <span>Launch: {g.launchDate}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/sites/${siteId}/reports?groupId=${g.id}&preset=wow`}
                    className="px-2.5 py-1 rounded-full border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    WoW Sheet
                  </Link>
                  <Link
                    href={`/sites/${siteId}/reports?groupId=${g.id}&preset=mom`}
                    className="px-2.5 py-1 rounded-full border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    MoM Sheet
                  </Link>
                  <Link
                    href={`/sites/${siteId}/groups/${g.id}`}
                    className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-800"
                  >
                    Open Silo <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
