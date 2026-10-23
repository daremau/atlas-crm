import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { listOrgMembers, getSignedInUserId } from "@/features/shared/session-data";
import { listRelatedTasks } from "./api";
import { canEditTask } from "./permissions";
import { TaskList } from "./task-list";
import type { Capability } from "@atlas/contracts";

/** How many tasks the company, contact and deal pages list before pointing at the full list. */
export const RELATED_TASKS_LIMIT = 10;

/**
 * The tasks of one company, contact or deal, on their detail pages: the first open tasks with
 * the optimistic complete toggle, plus an "Add task" link that preselects the link. A failed
 * fetch renders an inline message inside this section only, so the rest of the page still shows.
 */
export async function RelatedTasksSection({
  orgId,
  owner,
  canWrite,
  capabilities,
}: {
  orgId: string;
  owner: { kind: "company" | "contact" | "deal"; id: string };
  canWrite: boolean;
  capabilities: readonly Capability[];
}) {
  let items: Awaited<ReturnType<typeof listRelatedTasks>>["items"] | null = null;
  let requestId: string | undefined;
  const filter =
    owner.kind === "company"
      ? { companyId: owner.id }
      : owner.kind === "contact"
        ? { contactId: owner.id }
        : { dealId: owner.id };
  try {
    items = (await listRelatedTasks(orgId, filter, RELATED_TASKS_LIMIT)).items;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    requestId = error.requestId;
  }

  const param = `${owner.kind}Id=${encodeURIComponent(owner.id)}`;
  // "All open", not "My Tasks": the section lists every assignee's open tasks.
  const filteredHref = `/app/tasks?tab=open&${param}`;
  const newHref = `/app/tasks/new?${param}`;
  const headingId = `${owner.kind}-tasks-heading`;

  let assigneeNames: ReadonlyMap<string, string> = new Map();
  let editableIds: ReadonlySet<string> = new Set();
  if (items !== null) {
    try {
      const [members, userId] = await Promise.all([listOrgMembers(orgId), getSignedInUserId()]);
      assigneeNames = new Map(members.map((member) => [member.userId, member.displayName]));
      if (userId !== null) {
        editableIds = new Set(
          items
            .filter((task) => canEditTask(capabilities, task.assignedTo, userId))
            .map((task) => task.id),
        );
      }
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
    }
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="text-lg font-semibold">
          Tasks
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          {items !== null && items.length > 0 ? (
            <Link
              href={filteredHref}
              className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
            >
              View all
            </Link>
          ) : null}
          {canWrite ? (
            <Link href={newHref} className={buttonVariants({ variant: "outline", size: "lg" })}>
              Add task
            </Link>
          ) : null}
        </div>
      </div>

      {items === null ? (
        <p role="alert" className="rounded-xl border border-border p-4 text-sm text-destructive">
          We could not load the tasks for this {owner.kind}. Reload the page to try again.
          {requestId === undefined ? "" : ` (Reference: ${requestId})`}
        </p>
      ) : (
        // The list always renders (banner included): a failed toggle that empties the section
        // through the refresh behind it still explains itself.
        <TaskList
          orgId={orgId}
          tasks={items}
          assigneeNames={assigneeNames}
          editableIds={editableIds}
          now={new Date().toISOString()}
          empty={
            <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
              No open tasks for this {owner.kind} yet.
            </p>
          }
        />
      )}
    </section>
  );
}
