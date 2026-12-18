export function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return "0";
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(2)}K`;
  return Math.round(n).toLocaleString("en-US");
}

export function formatGscPropertyInfo(gscProperty?: string | null): {
  kind: "Domain property" | "URL property";
  isDomain: boolean;
  label: string;
} {
  const raw = (gscProperty ?? "").trim();
  const isDomain = raw.startsWith("sc-domain:");
  return {
    kind: isDomain ? "Domain property" : "URL property",
    isDomain,
    label: raw,
  };
}
