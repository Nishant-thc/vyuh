export function parseCustomReportConfig(modulesJson: string): {
  isCustomSheet: boolean;
  cadence: "Weekly" | "Monthly";
  columns: Array<{ id: string; label: string; start: string; end: string }>;
  metricKeys: string[];
  groupId: string | null;
  groupName: string | null;
} | null {
  try {
    const parsed = JSON.parse(modulesJson) as {
      type?: string;
      cadence?: "Weekly" | "Monthly";
      columns?: Array<{ id: string; label: string; start: string; end: string }>;
      metricKeys?: string[];
      groupId?: string | null;
      groupName?: string | null;
    };
    if (parsed.type !== "CUSTOM_SHEET") return null;
    return {
      isCustomSheet: true,
      cadence: parsed.cadence === "Weekly" ? "Weekly" : "Monthly",
      columns: Array.isArray(parsed.columns) ? parsed.columns : [],
      metricKeys: Array.isArray(parsed.metricKeys) ? parsed.metricKeys : [],
      groupId: parsed.groupId ?? null,
      groupName: parsed.groupName ?? null,
    };
  } catch {
    return null;
  }
}
