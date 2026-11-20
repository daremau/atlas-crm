"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DashboardRevenueMonth } from "@atlas/contracts";

const monthFormatter = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" });
const axisFormatter = new Intl.NumberFormat("en-US", { notation: "compact" });

function monthLabel(month: string) {
  return monthFormatter.format(new Date(`${month}-01T00:00:00Z`));
}

/**
 * Won revenue per UTC calendar month for the last six months (client component). The line's
 * positions need numbers, but every figure shown as text comes from the raw decimal strings
 * (D-053: no float formatting of money anywhere).
 */
export function RevenueChart({ months }: { months: DashboardRevenueMonth[] }) {
  const data = months.map((bucket) => ({ month: bucket.month, revenue: Number(bucket.revenue) }));
  return (
    <section
      aria-label="Revenue by month"
      className="surface flex min-w-0 flex-col gap-4 p-4 sm:p-5"
    >
      <h2 className="text-base font-semibold tracking-tight">Revenue by month</h2>
      <div className="h-48 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 6, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="month"
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickFormatter={monthLabel}
              axisLine={false}
              tickLine={false}
              tickMargin={8}
            />
            <YAxis
              width={40}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickFormatter={(value: number) => axisFormatter.format(value)}
              axisLine={false}
              tickLine={false}
              tickMargin={8}
            />
            <Tooltip content={<RevenueTooltip months={months} />} />
            <Area
              type="monotone"
              dataKey="revenue"
              name="Revenue"
              stroke="var(--chart-2)"
              strokeWidth={2.5}
              fill="var(--chart-2)"
              fillOpacity={0.12}
              dot={{ r: 3, fill: "var(--card)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Revenue by month</caption>
        <tbody>
          {months.map((bucket) => (
            <tr key={bucket.month}>
              <th scope="row">{bucket.month}</th>
              <td>{bucket.revenue}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function RevenueTooltip({
  active,
  label,
  months,
}: {
  active?: boolean;
  label?: string;
  months: DashboardRevenueMonth[];
}) {
  if (active !== true) return null;
  const raw = months.find((bucket) => bucket.month === label)?.revenue;
  if (raw === undefined) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-1.5 text-sm text-popover-foreground shadow-lg">
      {label}: {raw}
    </div>
  );
}
