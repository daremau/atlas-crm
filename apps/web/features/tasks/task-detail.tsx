"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { Member, Task } from "@atlas/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DetailField as Field, DetailTime as When } from "@/components/detail-parts";
import { EntityActions } from "@/components/entity-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RelativeTime } from "@/components/list-parts";
import { setTaskArchived, toggleTaskStatus } from "./actions";
import { TaskForm } from "./task-form";
import { DueAt, DueBadge, useDueClock } from "./due";

interface TaskDetailProps {
  orgId: string;
  task: Task;
  assigneeName: string;
  members: Member[];
  currentUserId: string;
  /** The caller may edit and archive this task (manager, or a rep assigned to it). */
  canEdit: boolean;
  /** The caller may assign the task to anyone (`tasks.write.all`). */
  canChooseAssignee: boolean;
  /** Set by the redirect after creating, e.g. "Task created". */
  initialNotice: string;
  /** Server clock (ISO), for the UTC pass of the due date (D-066). */
  now: string;
}

/** Shown when a toggle loses a race (409): the action already refreshed the page behind it. */
export const TASK_TOGGLE_CONFLICT_MESSAGE =
  "This task changed since you opened it. The page now shows the latest version.";

const LINK = "underline underline-offset-4";

const PRIORITY_LABELS = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" } as const;

/** The task header and fields, with inline edit, complete/reopen and archive/unarchive. */
export function TaskDetail({
  orgId,
  task,
  assigneeName,
  members,
  currentUserId,
  canEdit,
  canChooseAssignee,
  initialNotice,
  now,
}: TaskDetailProps) {
  const clock = useDueClock(now);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState(initialNotice);
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const [toggling, startToggle] = useTransition();
  const archived = task.archivedAt !== null;
  const completed = task.status === "COMPLETED";

  // The notice comes from the URL after a redirect; drop it from the address bar so a reload
  // does not repeat it.
  useEffect(() => {
    if (initialNotice !== "") window.history.replaceState(null, "", `/app/tasks/${task.id}`);
  }, [initialNotice, task.id]);

  function toggleArchive() {
    setActionError(undefined);
    startTransition(async () => {
      const result = await setTaskArchived(orgId, task.id, !archived, task.version);
      setConfirming(false);
      if (result.ok) {
        setNotice(archived ? "Task unarchived" : "Task archived");
      } else {
        setNotice("");
        setActionError(result.formError ?? "Something went wrong. Please try again.");
      }
    });
  }

  function toggleStatus() {
    setActionError(undefined);
    setNotice("");
    startToggle(async () => {
      const result = await toggleTaskStatus(
        orgId,
        task.id,
        completed ? "reopen" : "complete",
        task.version,
      );
      if (result.ok) {
        setNotice(completed ? "Task reopened" : "Task completed");
      } else {
        setActionError(result.conflict === true ? TASK_TOGGLE_CONFLICT_MESSAGE : result.message);
      }
    });
  }

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col gap-4 px-4 py-8">
      <Link
        href="/app/tasks"
        className="inline-flex min-h-10 w-fit items-center text-sm font-medium underline underline-offset-4"
      >
        Back to tasks
      </Link>

      <p
        role="status"
        className="rounded-lg border border-border bg-muted px-3 py-2 text-sm empty:hidden"
      >
        {notice}
      </p>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h1 className="min-w-0 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
              {task.title}
            </h1>
            {archived ? <Badge variant="secondary">Archived</Badge> : null}
            {completed ? <Badge variant="secondary">Completed</Badge> : null}
          </div>
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant={task.priority === "HIGH" ? "destructive" : "default"}>
              {PRIORITY_LABELS[task.priority]}
            </Badge>
            {completed ? null : <DueBadge dueAt={task.dueAt} clock={clock} />}
          </p>
        </div>
        {canEdit && !editing ? (
          <div className="flex flex-wrap items-center gap-2">
            {!archived ? (
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={toggling}
                aria-label={`${completed ? "Reopen" : "Complete"} ${task.title}`}
                onClick={toggleStatus}
              >
                {toggling ? "Working…" : completed ? "Reopen" : "Complete"}
              </Button>
            ) : null}
            <EntityActions
              archived={archived}
              onEdit={() => {
                setNotice("");
                setActionError(undefined);
                setEditing(true);
              }}
              onArchive={() => {
                setActionError(undefined);
                setConfirming(true);
              }}
            />
          </div>
        ) : null}
      </div>

      {canEdit ? null : (
        <p className="text-sm text-muted-foreground">
          Only the assignee or a manager can edit this task.
        </p>
      )}

      <div role="alert" className="text-sm text-destructive empty:hidden">
        {actionError}
      </div>

      {editing ? (
        <section aria-labelledby="edit-heading" className="rounded-xl border border-border p-4">
          <h2 id="edit-heading" className="mb-4 text-lg font-semibold">
            Edit task
          </h2>
          <TaskForm
            mode="edit"
            orgId={orgId}
            task={task}
            members={members}
            currentUserId={currentUserId}
            canChooseAssignee={canChooseAssignee}
            announce={setNotice}
            onCancel={() => {
              setEditing(false);
            }}
            onDone={() => {
              setEditing(false);
              setNotice("Changes saved");
            }}
          />
        </section>
      ) : (
        <dl className="grid grid-cols-1 gap-4 rounded-xl border border-border p-4 sm:grid-cols-2">
          <Field label="Assignee">{assigneeName}</Field>
          <Field label="Due">
            {task.dueAt === null ? "Not set" : <DueAt dueAt={task.dueAt} clock={clock} />}
          </Field>
          <Field label="Company">
            {task.company === null ? (
              "None"
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <Link href={`/app/companies/${task.company.id}`} className={LINK}>
                  {task.company.name}
                </Link>
                {task.company.archived ? <Badge variant="secondary">Archived</Badge> : null}
              </span>
            )}
          </Field>
          <Field label="Contact">
            {task.contact === null ? (
              "None"
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <Link href={`/app/contacts/${task.contact.id}`} className={LINK}>
                  {task.contact.fullName}
                </Link>
                {task.contact.archived ? <Badge variant="secondary">Archived</Badge> : null}
              </span>
            )}
          </Field>
          <Field label="Deal">
            {task.deal === null ? (
              "None"
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <Link href={`/app/deals/${task.deal.id}`} className={LINK}>
                  {task.deal.name}
                </Link>
                {task.deal.archived ? <Badge variant="secondary">Archived</Badge> : null}
              </span>
            )}
          </Field>
          <Field label="Completed">
            {task.completedAt === null ? "Not yet" : <When value={task.completedAt} />}
          </Field>
          <Field label="Created">
            <When value={task.createdAt} />
          </Field>
          <Field label="Last updated">
            <RelativeTime value={task.updatedAt} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <span className="whitespace-pre-wrap">{task.description ?? "Not set"}</span>
          </Field>
        </dl>
      )}

      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open && !pending) setConfirming(false);
        }}
        title={archived ? `Unarchive ${task.title}?` : `Archive ${task.title}?`}
        description={
          archived
            ? "It will appear in the active tasks list again."
            : "Archiving cancels the task. It will be hidden from the active tasks list. You can unarchive it later from the Archive filter."
        }
        confirmLabel={archived ? "Unarchive task" : "Archive task"}
        destructive={!archived}
        pending={pending}
        onConfirm={toggleArchive}
      />
    </main>
  );
}
