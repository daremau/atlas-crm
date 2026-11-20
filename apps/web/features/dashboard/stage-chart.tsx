import type { DashboardStage } from "@atlas/contracts";

export function StageChart({ groups }: { groups: DashboardStage[] }) {
  const maxCount = Math.max(1, ...groups.map((group) => group.count));

  return (
    <section aria-label="Deals by stage" className="surface min-w-0 p-4 sm:p-5">
      <h2 className="text-base font-semibold tracking-tight">Deals by stage</h2>
      <table className="mt-3 w-full table-fixed border-separate border-spacing-y-2 text-sm">
        <caption className="sr-only">Deals by stage</caption>
        <colgroup>
          <col className="w-28" />
          <col />
          <col className="w-12" />
        </colgroup>
        <tbody>
          {groups.map((group) => (
            <tr key={group.stageId}>
              <th
                scope="row"
                className="pr-3 text-left font-medium break-words text-muted-foreground"
              >
                {group.stageName}
              </th>
              <td>
                <div aria-hidden className="h-2.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-chart-1"
                    style={{ width: `${String((group.count / maxCount) * 100)}%` }}
                  />
                </div>
              </td>
              <td className="pl-2 text-right text-xs font-semibold tabular-nums">{group.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
