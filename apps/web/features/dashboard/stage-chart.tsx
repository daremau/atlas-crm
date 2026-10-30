"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DashboardStage } from "@atlas/contracts";

/**
 * Open deals per stage of the default pipeline (client component: Recharts renders SVG in the
 * browser). The data table is duplicated screen-reader-only so the chart is not the only way to
 * read the figures.
 */
export function StageChart({ groups }: { groups: DashboardStage[] }) {
  return (
    <section aria-label="Deals by stage" className="flex min-w-0 flex-col gap-2">
      <h2 className="text-lg font-semibold tracking-tight">Deals by stage</h2>
      <div className="h-64 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={groups} margin={{ top: 4, right: 8, bottom: 24, left: -16 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="stageName" tick={{ fontSize: 12 }} interval={0} angle={-20} dy={8} />
            <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
            <Tooltip />
            <Bar dataKey="count" name="Deals" fill="var(--primary)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>Deals by stage</caption>
        <tbody>
          {groups.map((group) => (
            <tr key={group.stageId}>
              <th scope="row">{group.stageName}</th>
              <td>{group.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
