/** Shared by server and browser: how recorded work is grouped on the timeline. */
export type WorkLane = "Content" | "On-page" | "Technical" | "Links & PR" | "Other";
export const LANE_ORDER: WorkLane[] = ["Content", "On-page", "Technical", "Links & PR", "Other"];

export const WORK_CATEGORIES: Array<{ id: string; label: string; lane: WorkLane }> = [
  { id: "NEW_CONTENT", label: "New page or blog", lane: "Content" },
  { id: "CONTENT_UPDATE", label: "Content update", lane: "Content" },
  { id: "META_UPDATE", label: "Title and description", lane: "On-page" },
  { id: "SCHEMA", label: "Schema", lane: "On-page" },
  { id: "INTERNAL_LINKING", label: "Internal links", lane: "On-page" },
  { id: "TECHNICAL_FIX", label: "Technical fix", lane: "Technical" },
  { id: "LINKS", label: "Backlinks or PR", lane: "Links & PR" },
  { id: "OTHER", label: "Something else", lane: "Other" },
];

/** Names used by the change log (snapshot_manage add_log). */
const ALIASES: Record<string, string> = {
  "RE-OPTIMISATION": "CONTENT_UPDATE",
  NEW_FAQ: "CONTENT_UPDATE",
  TITLE_TEST: "META_UPDATE",
  INTERLINKING: "INTERNAL_LINKING",
  TECHNICAL: "TECHNICAL_FIX",
};

function find(category: string) {
  const c = category.toUpperCase();
  return WORK_CATEGORIES.find((w) => w.id === (ALIASES[c] ?? c));
}
export const laneFor = (category: string): WorkLane => find(category)?.lane ?? "Other";
export const categoryLabel = (category: string): string => find(category)?.label ?? "Something else";
