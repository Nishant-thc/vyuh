"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";

interface SidebarNavProps {
  openAlertCount: number;
  criticalAlertOpen: boolean;
  needsReconnectCount: number;
  pendingApprovals: number;
  userEmail: string;
  userRole: string;
  authorizedClientCount: number;
  signOutAction: () => Promise<void>;
}

export function SidebarNav({
  openAlertCount,
  criticalAlertOpen,
  needsReconnectCount,
  pendingApprovals,
  userEmail,
  userRole,
  authorizedClientCount,
  signOutAction,
}: SidebarNavProps) {
  const pathname = usePathname();

  const agencyItems = [
    {
      href: "/clients",
      label: "Clients",
      num: "01",
      matchPaths: ["/", "/clients", "/sites"],
    },
    { href: "/insights", label: "Insights", num: "02" },
    {
      href: "/alerts",
      label: "Alerts",
      num: "03",
      count: openAlertCount,
      dot: criticalAlertOpen ? "bg-[#D9442B]" : null,
    },
    { href: "/reports", label: "Reports", num: "04" },
  ];

  const setupItems = [
    {
      href: "/connect",
      label: "Sources",
      num: "05",
      dot: needsReconnectCount > 0 ? "bg-[#C98A12]" : null,
    },
    { href: "/admin", label: "Team", num: "06" },
    { href: "/mcp-hub", label: "MCP", num: "07", count: pendingApprovals },
    { href: "/data-checks", label: "Data checks", num: "08" },
  ];

  const isActive = (href: string, matchPaths?: string[]) => {
    if (matchPaths) {
      return matchPaths.some((p) =>
        p === "/" ? pathname === "/" : pathname === p || pathname.startsWith(`${p}/`)
      );
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const initials = userEmail.slice(0, 2).toUpperCase();

  return (
    <aside className="w-[194px] bg-[#141413] text-[#F5F3EE] flex flex-col shrink-0 min-h-screen sticky top-0 max-h-screen overflow-y-auto border-r border-[#2C2B28]">
      {/* Wordmark with V-shaped Dotted Vyuh Logo */}
      <div className="px-5 pt-5 pb-4 flex items-center justify-between">
        <Link href="/clients" className="flex items-center gap-2.5">
          <svg
            viewBox="0 0 24 22"
            className="h-5 w-5 shrink-0"
            aria-label="Vyuh logo"
          >
            {/* Left arm of V */}
            <circle cx="3" cy="3" r="2" fill="#F5F3EE" />
            <circle cx="6" cy="8.5" r="2" fill="#F5F3EE" />
            <circle cx="9" cy="14" r="2" fill="#F5F3EE" />
            {/* Right arm of V */}
            <circle cx="21" cy="3" r="2" fill="#F5F3EE" />
            <circle cx="18" cy="8.5" r="2" fill="#F5F3EE" />
            <circle cx="15" cy="14" r="2" fill="#F5F3EE" />
            {/* Center-top accent dots + terracotta bottom vertex */}
            <circle cx="12" cy="4.5" r="1.5" fill="#A8A69E" />
            <circle cx="12" cy="10" r="1.5" fill="#A8A69E" />
            <circle cx="12" cy="19" r="2.3" fill="#D97757" />
          </svg>
          <span className="font-serif-display text-[24px] leading-none text-[#F5F3EE] tracking-[-0.01em]">
            Vyuh
          </span>
        </Link>
        <span className="font-mono-label text-[10px] uppercase tracking-[0.12em] text-[#A8A69E]">
          v2
        </span>
      </div>

      {/* AGENCY */}
      <div className="px-3 py-2">
        <div className="px-2.5 pb-1.5 font-mono-label text-[10px] uppercase tracking-[0.12em] text-[#A8A69E]">
          AGENCY
        </div>
        <nav className="space-y-0.5">
          {agencyItems.map((item) => {
            const active = isActive(item.href, item.matchPaths);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors ${
                  active
                    ? "bg-[#2C2B28] text-white font-medium"
                    : "text-[#D4D1C7] hover:text-white hover:bg-[#2C2B28]/60"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="font-mono-label text-[10px] text-[#6B6A64] w-4 shrink-0">
                    {item.num}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {item.dot && <span className={`h-1.5 w-1.5 rounded-full ${item.dot}`} />}
                  {typeof item.count === "number" && item.count > 0 && (
                    <span className="font-mono-label text-[10px] px-1.5 py-0.5 rounded-full bg-[#2C2B28] text-[#F5F3EE] border border-[#3D3C38] tabular-nums">
                      {item.count}
                    </span>
                  )}
                </span>
              </Link>
            );
          })}
        </nav>
      </div>

      {/* SETUP */}
      <div className="px-3 py-2 flex-1">
        <div className="px-2.5 pb-1.5 font-mono-label text-[10px] uppercase tracking-[0.12em] text-[#A8A69E]">
          SETUP
        </div>
        <nav className="space-y-0.5">
          {setupItems.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors ${
                  active
                    ? "bg-[#2C2B28] text-white font-medium"
                    : "text-[#D4D1C7] hover:text-white hover:bg-[#2C2B28]/60"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="font-mono-label text-[10px] text-[#6B6A64] w-4 shrink-0">
                    {item.num}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {item.dot && <span className={`h-1.5 w-1.5 rounded-full ${item.dot}`} />}
                  {typeof item.count === "number" && item.count > 0 && (
                    <span className="font-mono-label text-[10px] px-1.5 py-0.5 rounded-full bg-[#C98A12]/20 text-[#E8A33A] border border-[#C98A12]/40 tabular-nums">
                      {item.count}
                    </span>
                  )}
                </span>
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Workspace Footer */}
      <div className="mt-auto p-3 border-t border-[#2C2B28]">
        <div className="flex items-center justify-between gap-2 px-2 py-2 rounded-xl bg-[#1E1E1C] border border-[#2C2B28]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-7 w-7 rounded-lg bg-[#2C2B28] text-[#F5F3EE] font-mono-label text-[11px] font-semibold flex items-center justify-center shrink-0">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-[#F5F3EE] truncate">
                {userEmail}
              </div>
              <div className="text-[10px] text-[#A8A69E] truncate">
                {authorizedClientCount} clients · {userRole}
              </div>
            </div>
          </div>
          <form action={signOutAction}>
            <button
              type="submit"
              title="Sign out"
              className="p-1.5 rounded-md text-[#A8A69E] hover:text-white hover:bg-[#2C2B28] transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}
