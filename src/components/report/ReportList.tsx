import Link from "next/link";
import { fmtDay } from "./fmt";

export interface ReportListItem {
  id: string;
  siteId: string;
  title: string;
  covers: string;
  workCount: number;
  lastWork: { date: string; title: string } | null;
  createdAt: string;
}

const listLength = (v: unknown) => (Array.isArray(v) ? v.length : 0);

/** Says what a report covers in words instead of its internal type code. */
export function describeScope(scopeJson: string, groupName: string | null): string {
  if (groupName) return groupName;
  let s: Record<string, unknown> = {};
  try {
    s = JSON.parse(scopeJson) as Record<string, unknown>;
  } catch {
    // treated as whole site
  }
  const q = listLength(s.queries);
  const u = listLength(s.urls);
  if (q) return `${q} quer${q === 1 ? "y" : "ies"}`;
  if (s.queryRegex) return "Matching queries";
  if (u) return `${u} page${u === 1 ? "" : "s"}`;
  if (s.urlRegex) return "Matching pages";
  return "Whole site";
}

export function ReportList({ items }: { items: ReportListItem[] }) {
  return (
    <ul className="overflow-hidden rounded-[18px] border border-[#E7E3DA] bg-white">
      {items.map((r) => (
        <li key={r.id} className="border-b border-[#EFECE4] last:border-b-0">
          <Link href={`/sites/${r.siteId}/reports/${r.id}`} className="grid grid-cols-1 gap-x-6 gap-y-1 px-5 py-3.5 hover:bg-[#FAF8F4] sm:grid-cols-[minmax(0,5fr)_minmax(0,2fr)_minmax(0,4fr)] sm:items-center">
            <span className="text-[15px] font-medium text-[#141413]">{r.title}</span>
            <span className="text-[13px] text-[#5C5B55]">{r.covers}</span>
            <span className="truncate text-[13px] text-[#5C5B55]">
              {r.lastWork ? `${fmtDay(r.lastWork.date)}: ${r.lastWork.title}${r.workCount > 1 ? ` and ${r.workCount - 1} more` : ""}` : `No work added yet. Created ${fmtDay(r.createdAt, true)}`}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
