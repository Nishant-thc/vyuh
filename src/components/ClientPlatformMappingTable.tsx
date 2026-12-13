"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  refreshAllConnectedPropertiesAction,
  saveClientPlatformMappingsAction,
} from "@/app/connect/actions";
import {
  deriveClientNameFromHostname,
  normalizeHostname,
  type DiscoveredGa4Property,
  type DiscoveredGscProperty,
} from "@/lib/connectors/property-matcher";
import type { DiscoveredCloudflareZone } from "@/lib/connectors/cloudflare";
import {
  CheckCircle2,
  ExternalLink,
  Plus,
  RefreshCw,
  Save,
  Search,
  Table2,
  Trash2,
} from "lucide-react";

export interface ClientMappingRow {
  rowKey: string;
  siteId?: string;
  clientName: string;
  gscProperty: string;
  ga4Property: string;
  bingProperty: string;
  cloudflareZoneId: string;
  isDemo?: boolean;
}

export interface DiscoveredBingOption {
  url: string;
  isVerified: boolean;
}

export function ClientPlatformMappingTable({
  initialRows,
  gscOptions,
  ga4Options,
  bingOptions,
  cloudflareOptions,
}: {
  initialRows: ClientMappingRow[];
  gscOptions: DiscoveredGscProperty[];
  ga4Options: DiscoveredGa4Property[];
  bingOptions: DiscoveredBingOption[];
  cloudflareOptions: DiscoveredCloudflareZone[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState<ClientMappingRow[]>(initialRows);
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Keep table rows synchronized after Save or Refresh Properties triggers router.refresh()
  useEffect(() => {
    setRows(initialRows);
  }, [initialRows]);

  // Deduplicate discovered options by their exact complete identifier (never by stripped domain!)
  const uniqueGsc = useMemo(() => {
    const map = new Map<string, DiscoveredGscProperty>();
    for (const g of gscOptions) {
      if (!map.has(g.siteUrl)) map.set(g.siteUrl, g);
    }
    return Array.from(map.values()).sort((a, b) => a.siteUrl.localeCompare(b.siteUrl));
  }, [gscOptions]);

  const uniqueGa4 = useMemo(() => {
    const map = new Map<string, DiscoveredGa4Property>();
    for (const p of ga4Options) {
      if (!map.has(p.propertyId)) map.set(p.propertyId, p);
    }
    return Array.from(map.values()).sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [ga4Options]);

  const uniqueBing = useMemo(() => {
    const map = new Map<string, DiscoveredBingOption>();
    for (const b of bingOptions) {
      if (!map.has(b.url)) map.set(b.url, b);
    }
    return Array.from(map.values()).sort((a, b) => a.url.localeCompare(b.url));
  }, [bingOptions]);

  const uniqueCf = useMemo(() => {
    const map = new Map<string, DiscoveredCloudflareZone>();
    for (const z of cloudflareOptions) {
      if (!map.has(z.zoneId)) map.set(z.zoneId, z);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [cloudflareOptions]);

  // Identify discovered GSC properties not yet assigned to any client row
  const mappedGscSet = useMemo(
    () => new Set(rows.map((r) => r.gscProperty).filter(Boolean)),
    [rows]
  );
  const unmappedGsc = useMemo(
    () => uniqueGsc.filter((g) => !mappedGscSet.has(g.siteUrl)),
    [uniqueGsc, mappedGscSet]
  );

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.clientName.toLowerCase().includes(q) ||
        r.gscProperty.toLowerCase().includes(q) ||
        r.ga4Property.toLowerCase().includes(q) ||
        r.bingProperty.toLowerCase().includes(q)
    );
  }, [rows, search]);

  function updateRow(rowKey: string, patch: Partial<ClientMappingRow>) {
    setRows((prev) =>
      prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r))
    );
  }

  function autoSuggestGa4ForGsc(gscSiteUrl: string): string {
    const host = normalizeHostname(gscSiteUrl);
    const compact = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    const hostBase = compact(host.split(".")[0] ?? host);
    const match = uniqueGa4.find((p) => {
      const nameNorm = normalizeHostname(p.displayName);
      const nameCompact = compact(p.displayName);
      return (
        nameNorm.includes(host) ||
        host.includes(nameNorm) ||
        (hostBase.length >= 3 && nameCompact.includes(hostBase))
      );
    });
    return match?.propertyId ?? "";
  }

  function autoSuggestBingForGsc(gscSiteUrl: string): string {
    const host = normalizeHostname(gscSiteUrl);
    const match = uniqueBing.find((b) => normalizeHostname(b.url) === host);
    return match?.url ?? "";
  }

  function autoSuggestCfForGsc(gscSiteUrl: string): string {
    const host = normalizeHostname(gscSiteUrl);
    const match = uniqueCf.find(
      (z) => normalizeHostname(z.name) === host || host.endsWith(`.${normalizeHostname(z.name)}`)
    );
    return match?.zoneId ?? "";
  }

  function addRowForGsc(gscSiteUrl?: string) {
    const gsc = gscSiteUrl ?? "";
    const host = gsc ? normalizeHostname(gsc) : "";
    const newRow: ClientMappingRow = {
      rowKey: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      clientName: host ? deriveClientNameFromHostname(host) : "",
      gscProperty: gsc,
      ga4Property: gsc ? autoSuggestGa4ForGsc(gsc) : "",
      bingProperty: gsc ? autoSuggestBingForGsc(gsc) : "",
      cloudflareZoneId: gsc ? autoSuggestCfForGsc(gsc) : "",
    };
    setRows((prev) => [newRow, ...prev]);
  }

  function addAllUnmappedGsc() {
    if (unmappedGsc.length === 0) return;
    const newRows: ClientMappingRow[] = unmappedGsc.map((g, idx) => {
      const host = normalizeHostname(g.siteUrl);
      return {
        rowKey: `new-bulk-${Date.now()}-${idx}`,
        clientName: deriveClientNameFromHostname(host),
        gscProperty: g.siteUrl,
        ga4Property: autoSuggestGa4ForGsc(g.siteUrl),
        bingProperty: autoSuggestBingForGsc(g.siteUrl),
        cloudflareZoneId: autoSuggestCfForGsc(g.siteUrl),
      };
    });
    setRows((prev) => [...newRows, ...prev]);
    setStatusMsg(`Added ${newRows.length} unmapped GSC property row(s) — review dropdowns and click "Save All & Sync".`);
  }

  function removeUnsavedRow(rowKey: string) {
    setRows((prev) => prev.filter((r) => r.rowKey !== rowKey));
  }

  function handleSaveRows(targetRows: ClientMappingRow[]) {
    setErrorMsg(null);
    setStatusMsg(null);
    startTransition(async () => {
      try {
        const res = await saveClientPlatformMappingsAction(
          targetRows.map((r) => ({
            siteId: r.siteId,
            clientName: r.clientName,
            gscProperty: r.gscProperty,
            ga4Property: r.ga4Property || null,
            bingProperty: r.bingProperty || null,
            cloudflareZoneId: r.cloudflareZoneId || null,
          })),
          true
        );
        setStatusMsg(
          `Saved ${res.createdCount} new client(s) & updated ${res.updatedCount} existing client(s) · live synced ${res.syncedCount} property(ies).`
        );
        router.refresh();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to save mappings");
      }
    });
  }

  function handleRefreshGoogle() {
    setErrorMsg(null);
    setStatusMsg(null);
    startTransition(async () => {
      try {
        const res = await refreshAllConnectedPropertiesAction();
        setStatusMsg(
          `Refreshed ${res.refreshedAccounts} Google account(s): found ${res.totalGsc} complete GSC properties & ${res.totalGa4} GA4 properties.${
            res.errors.length > 0 ? ` Warnings: ${res.errors.join(" | ")}` : ""
          }`
        );
        router.refresh();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to refresh properties");
      }
    });
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
      {/* Header & Controls */}
      <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Table2 className="h-4 w-4 text-teal-600" />
            Client-to-Platform Property Mapping Table
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Select the exact complete property for each client across Google Search Console, GA4, Bing Webmaster, and Cloudflare.
            Pooled across all connected emails: <strong>{uniqueGsc.length} GSC</strong> ·{" "}
            <strong>{uniqueGa4.length} GA4</strong> · <strong>{uniqueBing.length} Bing</strong> ·{" "}
            <strong>{uniqueCf.length} Cloudflare</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isPending}
            onClick={handleRefreshGoogle}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:border-teal-500 hover:text-teal-700 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isPending ? "animate-spin" : ""}`} />
            Refresh Properties
          </button>

          <button
            type="button"
            onClick={() => addRowForGsc()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Client Row
          </button>

          <button
            type="button"
            disabled={isPending || rows.length === 0}
            onClick={() => handleSaveRows(rows)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 cursor-pointer disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {isPending ? "Saving & Syncing..." : "Save All & Sync"}
          </button>
        </div>
      </div>

      {/* Feedback banners */}
      {statusMsg && (
        <div className="mx-5 mt-3 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="mx-5 mt-3 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {errorMsg}
        </div>
      )}

      {/* Unmapped Discovered GSC Properties Strip */}
      {unmappedGsc.length > 0 && (
        <div className="mx-5 mt-3 p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-amber-950">
              {unmappedGsc.length} Discovered GSC Property(ies) Not Yet Assigned to a Client
            </div>
            <button
              type="button"
              onClick={addAllUnmappedGsc}
              className="px-2.5 py-1 rounded-md bg-amber-600 text-white text-[11px] font-semibold hover:bg-amber-700 cursor-pointer"
            >
              + Add All {unmappedGsc.length} to Table
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-60 overflow-y-auto">
            {unmappedGsc.map((g) => (
              <button
                key={g.siteUrl}
                type="button"
                onClick={() => addRowForGsc(g.siteUrl)}
                title={`Permission: ${g.permissionLevel}${g.accountEmail ? ` · Account: ${g.accountEmail}` : ""}`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-amber-300 text-[11px] font-mono text-slate-800 hover:border-teal-500 hover:bg-teal-50 cursor-pointer"
              >
                <Plus className="h-3 w-3 text-teal-600 shrink-0" />
                <span>{g.siteUrl}</span>
                {g.accountEmail && (
                  <span className="text-[10px] text-slate-400 font-sans">
                    ({g.accountEmail.split("@")[0]})
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search Bar */}
      <div className="px-5 pt-3 pb-2 flex items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter clients or complete property URLs..."
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-teal-500"
          />
        </div>
        <div className="text-[11px] text-slate-500 whitespace-nowrap">
          Showing <strong>{visibleRows.length}</strong> of <strong>{rows.length}</strong> client(s)
        </div>
      </div>

      {/* Multi-Platform Mapping Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-y border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <th className="py-2.5 px-4 min-w-[180px]">Client / Project</th>
              <th className="py-2.5 px-3 min-w-[260px]">Google Search Console (GSC)</th>
              <th className="py-2.5 px-3 min-w-[240px]">Google Analytics 4 (GA4)</th>
              <th className="py-2.5 px-3 min-w-[210px]">Bing Webmaster</th>
              <th className="py-2.5 px-3 min-w-[200px]">Cloudflare / Logs</th>
              <th className="py-2.5 px-3 text-right min-w-[100px]">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                  No client rows yet. Connect Google/Bing above or click{" "}
                  <strong>+ Add Client Row</strong> to map your properties.
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => {
                const gscNotInList =
                  Boolean(row.gscProperty) &&
                  !uniqueGsc.some((g) => g.siteUrl === row.gscProperty);
                const ga4NotInList =
                  Boolean(row.ga4Property) &&
                  !uniqueGa4.some((p) => p.propertyId === row.ga4Property);
                const bingNotInList =
                  Boolean(row.bingProperty) &&
                  !uniqueBing.some((b) => b.url === row.bingProperty);

                return (
                  <tr
                    key={row.rowKey}
                    className={`hover:bg-slate-50/70 transition-colors ${
                      !row.siteId ? "bg-teal-50/30" : ""
                    }`}
                  >
                    {/* Column 1: Client / Project */}
                    <td className="py-2.5 px-4 align-top">
                      <div className="space-y-1">
                        <input
                          type="text"
                          value={row.clientName}
                          onChange={(e) =>
                            updateRow(row.rowKey, { clientName: e.target.value })
                          }
                          placeholder="Client name..."
                          className="w-full text-xs font-semibold text-slate-900 border border-slate-200 rounded-md px-2 py-1 bg-white focus:outline-none focus:border-teal-500"
                        />
                        <div className="flex items-center gap-2 text-[10px]">
                          {row.siteId ? (
                            <Link
                              href={`/sites/${row.siteId}`}
                              className="inline-flex items-center gap-0.5 text-teal-700 hover:underline font-medium"
                            >
                              Open workspace <ExternalLink className="h-2.5 w-2.5" />
                            </Link>
                          ) : (
                            <span className="text-teal-700 font-semibold">New unsaved row</span>
                          )}
                          {row.isDemo && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                              Demo
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Column 2: GSC Complete Property Dropdown */}
                    <td className="py-2.5 px-3 align-top">
                      <select
                        value={row.gscProperty}
                        onChange={(e) => {
                          const val = e.target.value;
                          const patch: Partial<ClientMappingRow> = { gscProperty: val };
                          if (!row.clientName && val) {
                            patch.clientName = deriveClientNameFromHostname(
                              normalizeHostname(val)
                            );
                          }
                          if (!row.ga4Property && val) {
                            patch.ga4Property = autoSuggestGa4ForGsc(val);
                          }
                          if (!row.bingProperty && val) {
                            patch.bingProperty = autoSuggestBingForGsc(val);
                          }
                          updateRow(row.rowKey, patch);
                        }}
                        className="w-full text-xs font-mono border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-800 focus:outline-none focus:border-teal-500"
                      >
                        <option value="">— Select GSC Property —</option>
                        {gscNotInList && (
                          <option value={row.gscProperty}>
                            {row.gscProperty} (currently saved)
                          </option>
                        )}
                        {uniqueGsc.map((g) => (
                          <option key={g.siteUrl} value={g.siteUrl}>
                            {g.siteUrl}
                            {g.accountEmail ? ` · ${g.accountEmail}` : ""}
                            {g.permissionLevel ? ` [${g.permissionLevel.replace("site", "")}]` : ""}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* Column 3: GA4 Complete Property Dropdown */}
                    <td className="py-2.5 px-3 align-top">
                      <select
                        value={row.ga4Property}
                        onChange={(e) =>
                          updateRow(row.rowKey, { ga4Property: e.target.value })
                        }
                        className="w-full text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-800 focus:outline-none focus:border-teal-500"
                      >
                        <option value="">— None / Not Mapped —</option>
                        {ga4NotInList && (
                          <option value={row.ga4Property}>
                            {row.ga4Property} (currently saved)
                          </option>
                        )}
                        {uniqueGa4.map((p) => (
                          <option key={p.propertyId} value={p.propertyId}>
                            {p.accountName ? `${p.accountName} › ` : ""}
                            {p.displayName} ({p.propertyId})
                            {p.accountEmail ? ` · ${p.accountEmail}` : ""}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* Column 4: Bing Complete Property Dropdown */}
                    <td className="py-2.5 px-3 align-top">
                      <select
                        value={row.bingProperty}
                        onChange={(e) =>
                          updateRow(row.rowKey, { bingProperty: e.target.value })
                        }
                        className="w-full text-xs font-mono border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-800 focus:outline-none focus:border-teal-500"
                      >
                        <option value="">— None / Not Mapped —</option>
                        {bingNotInList && (
                          <option value={row.bingProperty}>
                            {row.bingProperty} (currently saved)
                          </option>
                        )}
                        {uniqueBing.map((b) => (
                          <option key={b.url} value={b.url}>
                            {b.url} {b.isVerified ? "✓" : "(unverified)"}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* Column 5: Cloudflare Zone Dropdown */}
                    <td className="py-2.5 px-3 align-top">
                      <select
                        value={row.cloudflareZoneId}
                        onChange={(e) =>
                          updateRow(row.rowKey, { cloudflareZoneId: e.target.value })
                        }
                        className="w-full text-xs border border-slate-200 rounded-md px-2 py-1.5 bg-white text-slate-800 focus:outline-none focus:border-teal-500"
                      >
                        <option value="">— None / Client Invite —</option>
                        {uniqueCf.map((z) => (
                          <option key={z.zoneId} value={z.zoneId}>
                            {z.name} ({z.zoneId.slice(0, 8)}…) · {z.status}
                          </option>
                        ))}
                      </select>
                    </td>

                    {/* Column 6: Row Action */}
                    <td className="py-2.5 px-3 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleSaveRows([row])}
                          className="px-2.5 py-1 rounded-md bg-slate-900 text-white text-[11px] font-semibold hover:bg-teal-700 cursor-pointer disabled:opacity-50"
                        >
                          Save
                        </button>
                        {!row.siteId && (
                          <button
                            type="button"
                            onClick={() => removeUnsavedRow(row.rowKey)}
                            className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Remove unsaved row"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
