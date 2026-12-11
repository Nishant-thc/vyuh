"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

const syncedInSession = new Set<string>();

/**
 * Invisible background freshness watcher mounted in SiteSubNav.
 * Automatically syncs GSC, GA4, and Bing in the background if missing or >4h old,
 * without blocking page rendering or requiring any manual "Sync" button click!
 */
export function AutoSyncWatcher({ siteId }: { siteId: string }) {
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (syncedInSession.has(siteId)) return;
    syncedInSession.add(siteId);

    let cancelled = false;
    setSyncing(true);
    fetch("/api/sync/auto", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ siteId }),
    })
      .then((r) => r.json())
      .then((json: { synced?: boolean }) => {
        if (!cancelled && json.synced) {
          router.refresh();
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSyncing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [siteId, router]);

  if (!syncing) return null;

  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-teal-50 border border-teal-200 text-[10px] font-medium text-teal-700">
      <Loader2 className="h-2.5 w-2.5 animate-spin" /> Updating live data…
    </span>
  );
}
