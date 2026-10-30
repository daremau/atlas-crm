"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DashboardRevenueMonth } from "@atlas/contracts";

/**
 * Won revenue per UTC calendar month for the last six months (client component). The line's
 * positions need numbers, but every figure shown as text comes from the raw decimal strings
 * (D-053: no float formatting of money anywhere).
 */
export function RevenueChart({ months }: { months: DashboardRevenueMonth[] }) {
  const data = months.map((bucket) => ({ month: bucket.month, revenue: Number(bucket.revenue) }));
  return (
    <section aria-label="Revenue by month" className="flex min-w-0 flex-col gap-2">
      <h2 className="text-lg font-semibold tracking-tight">Revenue by month</h2>
      <div className="h-64 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 8, bottom: 24, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 12 }} interval={0} angle={-20} dy={8} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip content={<RevenueTooltip months={months} />} />
            <Line type="monotone" dataKey="revenue" name="Revenue" stroke="var(--primary)" dot />
          </LineChart>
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
