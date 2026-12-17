"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";

export interface SegmentBarOptions {
  devices?: string[];
  countries?: string[];
  intents?: string[];
  archetypes?: string[];
  pageGroups?: string[];
  trackedGroups?: Array<{ id: string; name: string }>;
  showSearchType?: boolean;
}

export function SegmentBar({
  devices = ["DESKTOP", "MOBILE", "TABLET"],
  countries = [],
  intents = ["Informational", "Commercial", "Transactional", "Navigational"],
  archetypes = ["Best-of", "Comparison", "Pricing", "How-to", "Definition", "Location"],
  pageGroups = [],
  trackedGroups = [],
  showSearchType = true,
}: SegmentBarOptions) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const updateFilter = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (!value || value === "all") {
      params.delete(key);
    } else {
      params.set(key, value);
    }
    const qs = params.toString();
    router.push(`${pathname}${qs ? `?${qs}` : ""}`);
  };

  const activeFilters = [
    "device",
    "country",
    "brand",
    "intent",
    "archetype",
    "silo",
    "group",
    "searchType",
  ].filter((k) => searchParams.get(k));

  return (
    <div className="bg-white border border-[#E7E3DA] rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center gap-2 text-[12px]">
      <span className="font-mono-label text-[10px] uppercase tracking-[0.06em] text-[#6B6A64] mr-1">
        Segments
      </span>

      <select
        aria-label="Filter by device"
        value={searchParams.get("device") ?? "all"}
        onChange={(e) => updateFilter("device", e.target.value)}
        className="px-2.5 py-1 rounded-full bg-[#FAF9F5] border border-[#E7E3DA] text-[#141413]"
      >
        <option value="all">All devices</option>
        {devices.map((d) => (
          <option key={d} value={d}>
            {d}
          </option>
        ))}
      </select>

      {countries.length > 0 && (
        <select
          aria-label="Filter by country"
          value={searchParams.get("country") ?? "all"}
          onChange={(e) => updateFilter("country", e.target.value)}
          className="px-2.5 py-1 rounded-full bg-[#FAF9F5] border border-[#E7E3DA] text-[#141413]"
        >
          <option value="all">All countries</option>
          {countries.slice(0, 12).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      )}

      <select
        aria-label="Filter by brand"
        value={searchParams.get("brand") ?? "all"}
        onChange={(e) => updateFilter("brand", e.target.value)}
        className="px-2.5 py-1 rounded-full bg-[#FAF9F5] border border-[#E7E3DA] text-[#141413]"
      >
        <option value="all">Brand + Non-brand</option>
        <option value="branded">Branded only</option>
        <option value="non-branded">Non-branded only</option>
      </select>

      <select
        aria-label="Filter by intent"
        value={searchParams.get("intent") ?? "all"}
        onChange={(e) => updateFilter("intent", e.target.value)}
        className="px-2.5 py-1 rounded-full bg-[#FAF9F5] border border-[#E7E3DA] text-[#141413]"
      >
        <option value="all">All intents</option>
        {intents.map((i) => (
          <option key={i} value={i}>
            {i}
          </option>
        ))}
      </select>

      <select
        aria-label="Filter by archetype"
        value={searchParams.get("archetype") ?? "all"}
        onChange={(e) => updateFilter("archetype", e.target.value)}
        className="px-2.5 py-1 rounded-full bg-[#FAF9F5] border border-[#E7E3DA] text-[#141413]"
      >
        <option value="all">All archetypes</option>
        {archetypes.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>

      {pageGroups.length > 0 && (
        <select
          aria-label="Filter by page group"
          value={searchParams.get("silo") ?? "all"}
          onChange={(e) => updateFilter("silo", e.target.value)}
          className="px-2.5 py-1 rounded-full bg-[#FAF9F5] border border-[#E7E3DA] text-[#141413]"
        >
          <option value="all">All page groups</option>
          {pageGroups.map((pg) => (
            <option key={pg} value={pg}>
              {pg}
            </option>
          ))}
        </select>
      )}

      {trackedGroups.length > 0 && (
        <select
          aria-label="Filter by tracked group"
          value={searchParams.get("group") ?? "all"}
          onChange={(e) => updateFilter("group", e.target.value)}
          className="px-2.5 py-1 rounded-full bg-[#FAF9F5] border border-[#E7E3DA] text-[#141413]"
        >
          <option value="all">All tracked groups</option>
          {trackedGroups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      )}

      {showSearchType && (
        <select
          aria-label="Filter by search type"
          value={searchParams.get("searchType") ?? "WEB"}
          onChange={(e) => updateFilter("searchType", e.target.value)}
          className="px-2.5 py-1 rounded-full bg-[#FAF9F5] border border-[#E7E3DA] text-[#141413]"
        >
          <option value="WEB">Web search</option>
          <option value="IMAGE">Image search</option>
          <option value="VIDEO">Video search</option>
          <option value="NEWS">News search</option>
        </select>
      )}

      {activeFilters.length > 0 && (
        <button
          type="button"
          onClick={() => {
            const params = new URLSearchParams(searchParams.toString());
            activeFilters.forEach((k) => params.delete(k));
            const qs = params.toString();
            router.push(`${pathname}${qs ? `?${qs}` : ""}`);
          }}
          className="ml-auto text-[11px] font-mono-label text-[#D9442B] hover:underline cursor-pointer"
        >
          Clear ({activeFilters.length})
        </button>
      )}
    </div>
  );
}
