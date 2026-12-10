"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";

export interface ControlSelect {
  type: "select";
  param: string;
  label: string;
  value: string;
  options: Array<{ label: string; value: string }>;
}

export interface ControlToggle {
  type: "toggle";
  param: string;
  label: string;
  checked: boolean;
}

export type ControlItem = ControlSelect | ControlToggle;

export function InsightControlsBar({ controls }: { controls: ControlItem[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function updateParam(key: string, value: string) {
    const next = new URLSearchParams(searchParams.toString());
    if (!value || value === "ALL" || value === "false") {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-2xs flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-700">
      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-500 uppercase tracking-wide text-[11px]">
        <SlidersHorizontal className="h-3.5 w-3.5 text-teal-600" />
        Report settings
      </span>

      {controls.map((c) => {
        if (c.type === "select") {
          return (
            <label key={c.param} className="inline-flex items-center gap-1.5">
              <span className="text-slate-500">{c.label}</span>
              <select
                value={c.value}
                onChange={(e) => updateParam(c.param, e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 focus:border-teal-500 focus:outline-none cursor-pointer"
              >
                {c.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          );
        }

        return (
          <label
            key={c.param}
            className="inline-flex items-center gap-1.5 cursor-pointer select-none"
          >
            <input
              type="checkbox"
              checked={c.checked}
              onChange={(e) => updateParam(c.param, e.target.checked ? "true" : "false")}
              className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
            />
            <span className="text-slate-700 font-medium">{c.label}</span>
          </label>
        );
      })}
    </div>
  );
}
