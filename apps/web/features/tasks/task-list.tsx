"use client";

import Link from "next/link";
import { startTransition, useEffect, useOptimistic, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Task } from "@atlas/contracts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RelativeTime } from "@/components/list-parts";
import { toggleTaskStatus } from "./actions";
import { DueAt, DueBadge, useDueClock } from "./due";

const PRIORITY_LABELS = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" } as const;

function priorityVariant(priority: Task["priority"]): "default" | "secondary" | "destructive" {
  if (priority === "HIGH") return "destructive";
  if (priority === "LOW") return "secondary";
  return "default";
}

export interface TaskToggle {
  taskId: string;
  to: "complete" | "reopen";
}

function applyToggle(tasks: Task[], toggle: TaskToggle): Task[] {
  return tasks.map((task) => {
    if (task.id !== toggle.taskId) return task;
    if (toggle.to === "complete") {
      if (task.status === "COMPLETED") return task;
      return { ...task, status: "COMPLETED" as const, completedAt: new Date().toISOString() };
    }
    if (task.status === "OPEN") return task;
    return { ...task, status: "OPEN" as const, completedAt: null };
  });
}

interface Problem {
  taskId: string;
  taskTitle: string;
  message: string;
}

interface TaskListProps {
  orgId: string;
  tasks: Task[];
  /** Display names by user id; unknown ids render as "A former member". */
  assigneeNames: ReadonlyMap<string, string>;
  /** Task ids the caller may complete, reopen, edit or archive (rep: their own only). */
  editableIds: ReadonlySet<string>;
  /**
   * Shown when no rows are listed. The list always renders (banner included) so a failed toggle
   * that empties the list through the refresh behind it still explains itself.
   */
  empty: ReactNode;
  /** Server clock (ISO): due states and times render in UTC against it until hydration (D-066). */
  now: string;
}

/**
 * The task rows with the optimistic complete/reopen toggle (CRM-029): the row flips instantly,
 * then the Server Action confirms it; a failure rolls the row back and shows a banner with
 * Dismiss (the board pattern, D-059). Focus returns to the row's toggle after a failure is
 * dismissed, or to the list heading when the row is gone.
 */
export function TaskList({ orgId, tasks, assigneeNames, editableIds, empty, now }: TaskListProps) {
  const clock = useDueClock(now);
  const [optimistic, applyOptimistic] = useOptimistic(tasks, applyToggle);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const banner = useRef<HTMLDivElement>(null);

  // A failed toggle: put focus on the banner that names the task, not on <body>.
  useEffect(() => {
    if (problem !== null) banner.current?.focus();
  }, [problem]);

  function dismissProblem() {
    const taskId = problem?.taskId;
    setProblem(null);
    // Back to the row's toggle while the row is still listed, else the list heading.
    const button =
      taskId !== undefined && optimistic.some((task) => task.id === taskId)
        ? document.querySelector<HTMLElement>(`[data-task-toggle="${taskId}"]`)
        : null;
    (button ?? document.getElementById("tasks-heading"))?.focus();
  }

  function toggle(task: Task) {
    const current = optimistic.find((candidate) => candidate.id === task.id) ?? task;
    if (pendingIds.has(task.id)) return;
    const to = current.status === "COMPLETED" ? "reopen" : "complete";
    setPendingIds((previous) => new Set(previous).add(task.id));
    setProblem(null);
    setStatus("");
    startTransition(async () => {
      applyOptimistic({ taskId: task.id, to });
      let outcome: Awaited<ReturnType<typeof toggleTaskStatus>>;
      try {
        outcome = await toggleTaskStatus(orgId, task.id, to, task.version);
      } finally {
        setPendingIds((previous) => {
          const next = new Set(previous);
          next.delete(task.id);
          return next;
        });
      }
      if (outcome.ok) {
        setStatus(to === "complete" ? `Completed ${task.title}` : `Reopened ${task.title}`);
      } else {
        setProblem({ taskId: task.id, taskTitle: task.title, message: outcome.message });
      }
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p role="status" className="sr-only">
        {status}
      </p>
      {problem === null ? null : (
        <div
          ref={banner}
          role="alert"
          tabIndex={-1}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <p className="min-w-0 [overflow-wrap:anywhere]">
            <strong className="font-semibold">{problem.taskTitle}</strong> was not changed.{" "}
            {problem.message}
          </p>
          <Button type="button" variant="outline" className="min-h-11" onClick={dismissProblem}>
            Dismiss
          </Button>
        </div>
      )}
      {optimistic.length === 0 ? (
        empty
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {optimistic.map((task) => {
            const completed = task.status === "COMPLETED";
            const editable = editableIds.has(task.id);
            const pending = pendingIds.has(task.id);
            const assignee =
              task.assignedTo === null
                ? "Unassigned"
                : (assigneeNames.get(task.assignedTo) ?? "A former member");
            return (
              <li key={task.id} className="flex items-start gap-3 p-4">
                {editable ? (
                  <button
                    type="button"
                    data-task-toggle={task.id}
                    disabled={pending}
                    aria-pressed={completed}
                    aria-label={`${completed ? "Reopen" : "Complete"} ${task.title}`}
                    onClick={() => {
                      toggle(task);
                    }}
                    className="mt-0.5 inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-border outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                  >
                    <span
                      aria-hidden
                      className={
                        completed
                          ? "inline-flex size-5 items-center justify-center rounded-md bg-primary text-primary-foreground"
                          : "inline-block size-5 rounded-md border-2 border-muted-foreground"
                      }
                    >
                      {completed ? "✓" : null}
                    </span>
                  </button>
                ) : null}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <Link
                      href={`/app/tasks/${task.id}`}
                      className="font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 [overflow-wrap:anywhere]"
                    >
                      {task.title}
                    </Link>
                    {task.archivedAt !== null ? <Badge variant="secondary">Archived</Badge> : null}
                    {completed ? <Badge variant="secondary">Completed</Badge> : null}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge variant={priorityVariant(task.priority)}>
                      {PRIORITY_LABELS[task.priority]}
                    </Badge>
                    {completed ? null : <DueBadge dueAt={task.dueAt} clock={clock} />}
                  </span>
                  <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                    {assignee}
                    {task.dueAt === null ? null : (
                      <>
                        {" · Due "}
                        <DueAt dueAt={task.dueAt} clock={clock} />
                      </>
                    )}
                    {" · Updated "}
                    <RelativeTime value={task.updatedAt} />
                  </p>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    {task.company === null ? null : (
                      <Link
                        href={`/app/companies/${task.company.id}`}
                        className="underline underline-offset-4 [overflow-wrap:anywhere]"
                      >
                        {task.company.name}
                      </Link>
                    )}
                    {task.contact === null ? null : (
                      <Link
                        href={`/app/contacts/${task.contact.id}`}
                        className="underline underline-offset-4 [overflow-wrap:anywhere]"
                      >
                        {task.contact.fullName}
                      </Link>
                    )}
                    {task.deal === null ? null : (
                      <Link
                        href={`/app/deals/${task.deal.id}`}
                        className="underline underline-offset-4 [overflow-wrap:anywhere]"
                      >
                        {task.deal.name}
                      </Link>
                    )}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
