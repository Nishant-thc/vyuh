"use client";

import { useMemo, useState } from "react";
import {
  applyComposableTextFilters,
  MAX_COMPOSABLE_CONDITIONS,
  type FilterOperator,
  type TextFilterCondition,
} from "@/lib/semantic/filters";
import {
  formatDeltaPercent,
  formatNumber,
  formatPercent,
  formatPosition,
} from "@/lib/utils";
import { Filter, Plus, X } from "lucide-react";

export interface KeywordRowItem {
  query: string;
  clicks: number;
  previousClicks: number;
  clicksDelta: number;
  clicksDeltaPct: number;
  impressions: number;
  ctr: number;
  weightedPosition: number;
  isBranded: boolean;
  bucketName: string | null;
}

const OPERATORS: Array<{ value: FilterOperator; label: string }> = [
  { value: "contains", label: "Contains" },
  { value: "excludes", label: "Excludes" },
  { value: "exact", label: "Exact match" },
  { value: "starts_with", label: "Starts with" },
  { value: "ends_with", label: "Ends with" },
  { value: "regex", label: "Regex" },
  { value: "not_regex", label: "Not regex" },
];

export function KeywordFilterTable({ rows }: { rows: KeywordRowItem[] }) {
  const [conditions, setConditions] = useState<TextFilterCondition[]>([
    { id: "c1", operator: "contains", value: "" },
  ]);
  const [combinator, setCombinator] = useState<"AND" | "OR">("AND");
  const [brandedFilter, setBrandedFilter] = useState<"ALL" | "BRANDED" | "NON_BRANDED">(
    "ALL"
  );
  const [posBand, setPosBand] = useState<"ALL" | "TOP3" | "P4_10" | "P11_20" | "P21">(
    "ALL"
  );

  const filtered = useMemo(() => {
    let list = applyComposableTextFilters(
      rows,
      (r) => r.query,
      conditions,
      combinator
    );
    if (brandedFilter === "BRANDED") list = list.filter((r) => r.isBranded);
    if (brandedFilter === "NON_BRANDED") list = list.filter((r) => !r.isBranded);
    if (posBand === "TOP3") list = list.filter((r) => r.weightedPosition <= 3.5);
    if (posBand === "P4_10")
      list = list.filter((r) => r.weightedPosition > 3.5 && r.weightedPosition <= 10.5);
    if (posBand === "P11_20")
      list = list.filter((r) => r.weightedPosition > 10.5 && r.weightedPosition <= 20.5);
    if (posBand === "P21") list = list.filter((r) => r.weightedPosition > 20.5);
    return list;
  }, [rows, conditions, combinator, brandedFilter, posBand]);

  return (
    <div className="space-y-4">
      {/* Composable 5-Condition Filter Bar (PRD §4.3) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <Filter className="h-3.5 w-3.5 text-teal-600" />
            Composable Query Filters (up to {MAX_COMPOSABLE_CONDITIONS} conditions)
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={combinator}
              onChange={(e) => setCombinator(e.target.value as "AND" | "OR")}
              className="border border-slate-200 rounded-md px-2 py-1 bg-white"
            >
              <option value="AND">Match ALL (AND)</option>
              <option value="OR">Match ANY (OR)</option>
            </select>
            <select
              value={brandedFilter}
              onChange={(e) =>
                setBrandedFilter(e.target.value as "ALL" | "BRANDED" | "NON_BRANDED")
              }
              className="border border-slate-200 rounded-md px-2 py-1 bg-white"
            >
              <option value="ALL">All Queries</option>
              <option value="BRANDED">Branded Only</option>
              <option value="NON_BRANDED">Non-Branded Only</option>
            </select>
            <select
              value={posBand}
              onChange={(e) =>
                setPosBand(
                  e.target.value as "ALL" | "TOP3" | "P4_10" | "P11_20" | "P21"
                )
              }
              className="border border-slate-200 rounded-md px-2 py-1 bg-white"
            >
              <option value="ALL">All Positions</option>
              <option value="TOP3">Top 3</option>
              <option value="P4_10">Pos 4–10</option>
              <option value="P11_20">Pos 11–20</option>
              <option value="P21">Pos 21+</option>
            </select>
          </div>
        </div>

        <div className="space-y-2">
          {conditions.map((cond, idx) => (
            <div key={cond.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-400 w-8">
                {idx === 0 ? "Where" : combinator}
              </span>
              <select
                value={cond.operator}
                onChange={(e) => {
                  const op = e.target.value as FilterOperator;
                  setConditions((prev) =>
                    prev.map((c) => (c.id === cond.id ? { ...c, operator: op } : c))
                  );
                }}
                className="border border-slate-200 rounded-md px-2.5 py-1.5 bg-white"
              >
                {OPERATORS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={cond.value}
                onChange={(e) => {
                  const val = e.target.value;
                  setConditions((prev) =>
                    prev.map((c) => (c.id === cond.id ? { ...c, value: val } : c))
                  );
                }}
                placeholder={
                  cond.operator.includes("regex")
                    ? "e.g. ^petrol|franchise$"
                    : "Filter keyword text..."
                }
                className="flex-1 min-w-[200px] border border-slate-200 rounded-md px-2.5 py-1.5"
              />
              {conditions.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setConditions((prev) => prev.filter((c) => c.id !== cond.id))
                  }
                  className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  aria-label="Remove condition"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between pt-1">
          {conditions.length < MAX_COMPOSABLE_CONDITIONS ? (
            <button
              type="button"
              onClick={() =>
                setConditions((prev) => [
                  ...prev,
                  { id: `c_${Date.now()}`, operator: "contains", value: "" },
                ])
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Add condition
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">
              Max {MAX_COMPOSABLE_CONDITIONS} conditions reached
            </span>
          )}
          <span className="text-xs text-slate-500">
            Showing <strong>{filtered.length}</strong> of {rows.length} queries
          </span>
        </div>
      </div>

      {/* Filtered Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 uppercase">
                <th className="py-2.5 px-4">Keyword</th>
                <th className="py-2.5 px-3">Segment / Bucket</th>
                <th className="py-2.5 px-3 text-right">Wtd. Position</th>
                <th className="py-2.5 px-3 text-right">Clicks</th>
                <th className="py-2.5 px-3 text-right">Delta</th>
                <th className="py-2.5 px-3 text-right">Impressions</th>
                <th className="py-2.5 px-4 text-right">CTR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No keywords match your active filter conditions.
                  </td>
                </tr>
              ) : (
                filtered.map((k) => (
                  <tr key={k.query} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {k.query}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          k.isBranded
                            ? "bg-teal-50 text-teal-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {k.isBranded ? "Branded" : k.bucketName ?? "Non-Branded"}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-slate-800">
                      {formatPosition(k.weightedPosition)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                      {formatNumber(k.clicks)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                        k.clicksDeltaPct >= 0 ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {formatDeltaPercent(k.clicksDeltaPct)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-500">
                      {formatNumber(k.impressions)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-slate-600">
                      {formatPercent(k.ctr)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
