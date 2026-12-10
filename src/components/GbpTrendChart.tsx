"use client";

import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";

export interface GbpMonthlyPoint {
  month: string;
  newReviews: number;
  avgRating: number;
  positiveCount: number;
  mixedCount: number;
  neutralCount: number;
  negativeCount: number;
  responseCoveragePct: number;
}

export function GbpTrendChart({ data }: { data: GbpMonthlyPoint[] }) {
  if (data.length === 0) return null;

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis
            dataKey="month"
            tick={{ fontSize: 11, fill: "#64748b" }}
            axisLine={{ stroke: "#cbd5e1" }}
            tickLine={false}
          />
          <YAxis
            yAxisId="left"
            tick={{ fontSize: 11, fill: "#64748b" }}
            axisLine={false}
            tickLine={false}
            width={36}
          />
          <YAxis
            yAxisId="right"
            orientation="right"
            domain={[3.5, 5]}
            tick={{ fontSize: 11, fill: "#0f766e" }}
            axisLine={false}
            tickLine={false}
            width={36}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "#ffffff",
              borderColor: "#cbd5e1",
              borderRadius: "8px",
              fontSize: "12px",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "11px" }} />
          <Bar
            yAxisId="left"
            dataKey="positiveCount"
            stackId="sent"
            name="Positive"
            fill="#10b981"
          />
          <Bar
            yAxisId="left"
            dataKey="mixedCount"
            stackId="sent"
            name="Mixed"
            fill="#f59e0b"
          />
          <Bar
            yAxisId="left"
            dataKey="neutralCount"
            stackId="sent"
            name="Neutral"
            fill="#94a3b8"
          />
          <Bar
            yAxisId="left"
            dataKey="negativeCount"
            stackId="sent"
            name="Negative"
            fill="#f43f5e"
            radius={[3, 3, 0, 0]}
          />
          <Line
            yAxisId="right"
            type="monotone"
            dataKey="avgRating"
            name="Avg Rating ★"
            stroke="#0f766e"
            strokeWidth={2}
            dot={{ r: 3 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
