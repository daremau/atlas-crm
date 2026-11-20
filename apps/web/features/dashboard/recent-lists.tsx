import { ArrowRight, CalendarClock, Handshake } from "lucide-react";
import Link from "next/link";
import type { DashboardDeal, DashboardTask } from "@atlas/contracts";
import { RelativeTime } from "@/components/list-parts";
import { formatMoney } from "@/features/deals/money";

function ListHeader({
  title,
  href,
  icon: Icon,
}: {
  title: string;
  href: string;
  icon: typeof Handshake;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border px-4 py-3 sm:px-5">
      <h2 className="flex items-center gap-2.5 text-base font-semibold tracking-tight">
        <Icon aria-hidden className="size-4 shrink-0 text-primary" />
        {title}
      </h2>
      <Link
        href={href}
        className="inline-flex min-h-8 items-center gap-1.5 rounded text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        View all <ArrowRight aria-hidden className="size-3.5" />
      </Link>
    </div>
  );
}

/**
 * The two dashboard lists (server-rendered): five recently updated deals and five tasks due
 * soon, each linking to its detail page. Empty states guide toward creating records.
 */
export function RecentDeals({ deals, canCreate }: { deals: DashboardDeal[]; canCreate: boolean }) {
  return (
    <section aria-label="Recently updated deals" className="surface min-w-0">
      <ListHeader title="Recently updated deals" href="/app/deals" icon={Handshake} />
      {deals.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground sm:px-5">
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
        <ul className="divide-y divide-border">
          {deals.map((deal) => (
            <li
              key={deal.id}
              className="flex min-w-0 items-center justify-between gap-3 px-4 py-3 sm:px-5"
            >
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
              <span className="text-right text-sm font-semibold [overflow-wrap:anywhere] tabular-nums">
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
    <section aria-label="Tasks due soon" className="surface min-w-0">
      <ListHeader title="Tasks due soon" href="/app/tasks?tab=due-soon" icon={CalendarClock} />
      {tasks.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground sm:px-5">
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
        <ul className="divide-y divide-border">
          {tasks.map((task) => (
            <li key={task.id} className="flex min-w-0 items-center px-4 py-3 sm:px-5">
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
