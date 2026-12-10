"use client";

import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceArea,
} from "recharts";
import { formatDateShort, formatNumber } from "@/lib/utils";

export interface DailyPoint {
  date: string;
  clicks: number;
  impressions: number;
  weightedPosition: number;
  isProvisional: boolean;
  previousClicks: number | null;
}

export function TrendChart({ data }: { data: DailyPoint[] }) {
  const firstProvisional = data.find((d) => d.isProvisional)?.date;
  const lastDate = data[data.length - 1]?.date;

  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="clicksGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#0d9488" stopOpacity={0.22} />
              <stop offset="95%" stopColor="#0d9488" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatDateShort}
            tick={{ fontSize: 11, fill: "#64748b" }}
            axisLine={{ stroke: "#cbd5e1" }}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis
            tickFormatter={(v) => formatNumber(Number(v))}
            tick={{ fontSize: 11, fill: "#64748b" }}
            axisLine={false}
            tickLine={false}
            width={52}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#ffffff",
              borderColor: "#cbd5e1",
              borderRadius: "8px",
              fontSize: "12px",
            }}
            labelFormatter={(label) => {
              const pt = data.find((d) => d.date === label);
              return `${formatDateShort(String(label))}${pt?.isProvisional ? " (Provisional GSC day)" : ""}`;
            }}
            formatter={(value, name) => [
              formatNumber(Number(value)),
              name === "clicks" ? "Current Clicks" : "Previous Period Clicks",
            ]}
          />
          {firstProvisional && lastDate && (
            <ReferenceArea
              x1={firstProvisional}
              x2={lastDate}
              fill="#fef3c7"
              fillOpacity={0.55}
              label={{
                value: "Provisional",
                position: "insideTopRight",
                fill: "#92400e",
                fontSize: 10,
              }}
            />
          )}
          <Line
            type="monotone"
            dataKey="previousClicks"
            stroke="#94a3b8"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            dot={false}
            name="previousClicks"
          />
          <Area
            type="monotone"
            dataKey="clicks"
            stroke="#0d9488"
            strokeWidth={2}
            fill="url(#clicksGrad)"
            name="clicks"
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
