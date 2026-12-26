export const fmtInt = (v: number) => Math.round(v).toLocaleString("en-IN");
export const fmtPct = (v: number) => `${Math.abs(v) >= 10 ? Math.round(Math.abs(v)) : Number(Math.abs(v).toFixed(1))}%`;
export const fmtDay = (d: string, year = false) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
export const fmtMonth = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
