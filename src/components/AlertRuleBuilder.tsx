"use client";

import { useState, useTransition } from "react";
import {
  createAlertRuleAction,
  deleteAlertRuleAction,
  toggleAlertRuleAction,
} from "@/app/actions";
import { BellPlus, Pause, Play, Trash2 } from "lucide-react";

interface SiteOption {
  siteId: string;
  label: string;
}

interface RuleItem {
  id: string;
  siteId: string;
  siteName: string;
  name: string;
  metricKey: string;
  direction: string;
  thresholdPct: number;
  windowDays: number;
  deliveryChannel: string;
  enabled: boolean;
}

export function AlertRuleBuilder({
  sites,
  rules,
  canManage,
}: {
  sites: SiteOption[];
  rules: RuleItem[];
  canManage: boolean;
}) {
  const [siteId, setSiteId] = useState(sites[0]?.siteId ?? "");
  const [name, setName] = useState("");
  const [metricKey, setMetricKey] = useState("clicks");
  const [direction, setDirection] = useState("DROP");
  const [thresholdPct, setThresholdPct] = useState("15");
  const [windowDays, setWindowDays] = useState("28");
  const [deliveryChannel, setDeliveryChannel] = useState("EMAIL_AND_SLACK");
  const [isPending, startTransition] = useTransition();

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!siteId) return;
    startTransition(async () => {
      await createAlertRuleAction({
        siteId,
        name,
        metricKey,
        direction,
        thresholdPct: Number(thresholdPct) || 15,
        windowDays: Number(windowDays) || 28,
        deliveryChannel,
      });
      setName("");
    });
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
      <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <BellPlus className="h-4 w-4 text-teal-600" />
          Custom Alert Builder & Routing Rules ({rules.length})
        </div>
        <span className="text-[11px] text-slate-500">
          Evaluates finalised data only · Per-client delivery routing
        </span>
      </div>

      {canManage && sites.length > 0 && (
        <form
          onSubmit={handleCreate}
          className="p-4 bg-slate-50/70 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 text-xs items-end"
        >
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Site & Rule Name
            </label>
            <div className="flex gap-1.5">
              <select
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                className="w-1/2 border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
              >
                {sites.map((s) => (
                  <option key={s.siteId} value={s.siteId}>
                    {s.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Rule label (optional)"
                className="w-1/2 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Metric
            </label>
            <select
              value={metricKey}
              onChange={(e) => setMetricKey(e.target.value)}
              className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
            >
              <option value="clicks">Clicks</option>
              <option value="impressions">Impressions</option>
              <option value="ctr">CTR</option>
              <option value="weightedPosition">Weighted Pos</option>
              <option value="indexed_urls">Indexed URLs</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Condition
            </label>
            <div className="flex gap-1">
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                className="w-1/2 border border-slate-200 rounded-lg px-1.5 py-1.5 bg-white"
              >
                <option value="DROP">Drops &gt;</option>
                <option value="SPIKE">Spikes &gt;</option>
              </select>
              <input
                type="number"
                min={1}
                max={95}
                value={thresholdPct}
                onChange={(e) => setThresholdPct(e.target.value)}
                className="w-1/2 border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Window
            </label>
            <select
              value={windowDays}
              onChange={(e) => setWindowDays(e.target.value)}
              className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
            >
              <option value="7">7 days</option>
              <option value="28">28 days</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Delivery
            </label>
            <select
              value={deliveryChannel}
              onChange={(e) => setDeliveryChannel(e.target.value)}
              className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
            >
              <option value="IN_APP">In-App Only</option>
              <option value="EMAIL">Email</option>
              <option value="SLACK">Slack</option>
              <option value="EMAIL_AND_SLACK">Email + Slack</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="px-3 py-1.5 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-700 cursor-pointer"
          >
            {isPending ? "Saving..." : "+ Add Rule"}
          </button>
        </form>
      )}

      <div className="divide-y divide-slate-100 text-xs">
        {rules.length === 0 ? (
          <div className="p-5 text-center text-slate-400">
            No custom alert rules configured for your authorized sites.
          </div>
        ) : (
          rules.map((r) => (
            <div
              key={r.id}
              className="px-5 py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      r.enabled
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {r.enabled ? "ACTIVE" : "PAUSED"}
                  </span>
                  <span className="font-semibold text-slate-900">{r.name}</span>
                  <span className="text-slate-400">· {r.siteName}</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  Trigger when <code>{r.metricKey}</code>{" "}
                  {r.direction === "DROP" ? "drops" : "spikes"} &gt;{" "}
                  <strong>{r.thresholdPct}%</strong> ({r.windowDays}d finalised) →{" "}
                  <strong>{r.deliveryChannel.replaceAll("_", " ")}</strong>
                </div>
              </div>

              {canManage && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() =>
                      startTransition(async () => {
                        await toggleAlertRuleAction(r.id, !r.enabled);
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    {r.enabled ? (
                      <>
                        <Pause className="h-3 w-3" /> Pause
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" /> Enable
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() =>
                      startTransition(async () => {
                        await deleteAlertRuleAction(r.id);
                      })
                    }
                    className="p-1.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    aria-label="Delete rule"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
