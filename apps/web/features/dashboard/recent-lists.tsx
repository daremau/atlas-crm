import Link from "next/link";
import type { DashboardDeal, DashboardTask } from "@atlas/contracts";
import { RelativeTime } from "@/components/list-parts";
import { formatMoney } from "@/features/deals/money";

/**
 * The two dashboard lists (server-rendered): five recently updated deals and five tasks due
 * soon, each linking to its detail page. Empty states guide toward creating records.
 */
export function RecentDeals({ deals, canCreate }: { deals: DashboardDeal[]; canCreate: boolean }) {
  return (
    <section aria-label="Recently updated deals" className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">Recently updated deals</h2>
        <Link
          href="/app/deals"
          className="text-sm font-medium underline underline-offset-4 outline-none hover:opacity-80 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          View all
        </Link>
      </div>
      {deals.length === 0 ? (
        <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
          No deals yet.{" "}
          {canCreate ? (
            <>
              <Link
                href="/app/deals/new"
                className="font-medium underline underline-offset-4 outline-none hover:opacity-80 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                Create one
              </Link>{" "}
              to see it here.
            </>
          ) : (
            "Deals you can see will appear here."
          )}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {deals.map((deal) => (
            <li key={deal.id} className="flex min-w-0 items-center justify-between gap-3 p-3">
              <div className="flex min-w-0 flex-col">
                <Link
                  href={`/app/deals/${deal.id}`}
                  className="truncate text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {deal.name}
                </Link>
                <span className="text-xs text-muted-foreground">
                  {deal.stageName} · <RelativeTime value={deal.updatedAt} />
                </span>
              </div>
              <span className="shrink-0 text-sm font-medium">
                {formatMoney(deal.value, deal.currency)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function DueSoonTasks({ tasks, canCreate }: { tasks: DashboardTask[]; canCreate: boolean }) {
  return (
    <section aria-label="Tasks due soon" className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">Tasks due soon</h2>
        <Link
          href="/app/tasks?tab=due-soon"
          className="text-sm font-medium underline underline-offset-4 outline-none hover:opacity-80 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          View all
        </Link>
      </div>
      {tasks.length === 0 ? (
        <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
          Nothing due in the next seven days.{" "}
          {canCreate ? (
            <Link
              href="/app/tasks/new"
              className="font-medium underline underline-offset-4 outline-none hover:opacity-80 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              Create a task
            </Link>
          ) : null}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {tasks.map((task) => (
            <li key={task.id} className="flex min-w-0 items-center justify-between gap-3 p-3">
              <div className="flex min-w-0 flex-col">
                <Link
                  href={`/app/tasks/${task.id}`}
                  className="truncate text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {task.title}
                </Link>
                <span className="text-xs text-muted-foreground">
                  Due <RelativeTime value={task.dueAt} />
                  {task.assigneeName === null ? "" : ` · ${task.assigneeName}`}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
