import Link from "next/link";
import { cn } from "cn";
import { taskListHref, withTaskChange } from "./list-params";
import type { TaskListParams, TaskTab } from "./list-params";

const TABS: readonly { value: TaskTab; label: string }[] = [
  { value: "my", label: "My Tasks" },
  { value: "open", label: "All Open" },
  { value: "overdue", label: "Overdue" },
  { value: "due-soon", label: "Due Soon" },
  { value: "completed", label: "Completed" },
];

/** The task views (CRM-029, plus "All Open", D-070). Each tab is a link so the view lives in the URL (D-047). */
export function TaskTabs({ params }: { params: TaskListParams }) {
  return (
    <nav
      aria-label="Task views"
      className="flex flex-wrap gap-1 rounded-xl border border-border p-1"
    >
      {TABS.map((tab) => {
        const active = params.tab === tab.value;
        return (
          <Link
            key={tab.value}
            href={taskListHref(withTaskChange(params, { tab: tab.value }))}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
              active ? "bg-muted" : "text-muted-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
