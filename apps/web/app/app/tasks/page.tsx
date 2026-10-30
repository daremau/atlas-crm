import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ListPagination } from "@/components/list-parts";
import { buttonVariants } from "@/components/ui/button";
import { getCompany } from "@/features/companies/api";
import { getContact } from "@/features/contacts/api";
import { getDeal } from "@/features/deals/api";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ownerName } from "@/features/shared/owner-name";
import { getSignedInUserId, listOrgMembers } from "@/features/shared/session-data";
import { listTasks } from "@/features/tasks/api";
import { canCreateTask, canEditTask } from "@/features/tasks/permissions";
import { TaskList } from "@/features/tasks/task-list";
import { TaskTabs } from "@/features/tasks/task-tabs";
import { TasksFilters } from "@/features/tasks/tasks-filters";
import {
  clearTaskFilters,
  hasActiveTaskFilters,
  parseTaskListParams,
  taskListHref,
  withTaskChange,
} from "@/features/tasks/list-params";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "Tasks · Atlas CRM" };

const TAB_EMPTY: Record<string, { heading: string; body: string }> = {
  my: {
    heading: "No tasks assigned to you",
    body: "Tasks assigned to you will appear here. Add your first one.",
  },
  overdue: {
    heading: "Nothing overdue",
    body: "Overdue open tasks will appear here.",
  },
  open: {
    heading: "No open tasks",
    body: "Open tasks for anyone in the organization will appear here.",
  },
  "due-soon": {
    heading: "Nothing due in the next seven days",
    body: "Open tasks due within seven days will appear here.",
  },
  completed: {
    heading: "No completed tasks yet",
    body: "Tasks show up here once they are completed.",
  },
};

/** The entity an entity filter names, for the context line; never fails the page. */
async function entityName(
  orgId: string,
  filter: { companyId: string } | { contactId: string } | { dealId: string } | null,
): Promise<string | null> {
  if (filter === null) return null;
  try {
    if ("companyId" in filter) return (await getCompany(orgId, filter.companyId)).name;
    if ("contactId" in filter) return (await getContact(orgId, filter.contactId)).fullName;
    return (await getDeal(orgId, filter.dealId)).name;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return null;
  }
}

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = parseTaskListParams(await searchParams);
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  const userId = await getSignedInUserId();
  if (userId === null) redirect("/sign-in");

  const entityFilter =
    params.companyId !== undefined
      ? { companyId: params.companyId }
      : params.contactId !== undefined
        ? { contactId: params.contactId }
        : params.dealId !== undefined
          ? { dealId: params.dealId }
          : null;

  let page: Awaited<ReturnType<typeof listTasks>>;
  let members: Awaited<ReturnType<typeof listOrgMembers>>;
  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  let linkedName: string | null;
  try {
    [page, members, membership, linkedName] = await Promise.all([
      listTasks(current.id, params, userId),
      listOrgMembers(current.id),
      getCurrentMembership(),
      entityName(current.id, entityFilter),
    ]);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    // A cursor from another sort or filter (or an edited URL) is rejected: start over.
    if (error.status === 400 && params.cursor !== undefined) {
      redirect(taskListHref(withTaskChange(params, { cursor: undefined })));
    }
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load the tasks. Please try again."
        retryHref={taskListHref(params)}
      />
    );
  }

  const capabilities = membership?.capabilities ?? [];
  const canWrite = canCreateTask(capabilities);
  const names = new Map(members.map((member) => [member.userId, member.displayName]));
  const editableIds = new Set(
    page.items
      .filter((task) => canEditTask(capabilities, task.assignedTo, userId))
      .map((task) => task.id),
  );
  const assigneeNames = new Map(
    members.map((member) => [member.userId, ownerName(member.userId, names)]),
  );
  const filtered = hasActiveTaskFilters(params);
  const firstPageHref = taskListHref(withTaskChange(params, { cursor: undefined }));
  const nextHref =
    page.nextCursor === null
      ? null
      : taskListHref(withTaskChange(params, { cursor: page.nextCursor }));
  const trulyEmpty = page.items.length === 0 && params.cursor === undefined && !filtered;
  const empty = TAB_EMPTY[params.tab] ?? TAB_EMPTY["my"];
  const createLink = (
    <Link href="/app/tasks/new" className={buttonVariants({ size: "lg" })}>
      Create task
    </Link>
  );

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-4 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1
          id="tasks-heading"
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight outline-none"
        >
          Tasks
        </h1>
        {canWrite && !trulyEmpty ? createLink : null}
      </div>

      <TaskTabs params={params} />
      <TasksFilters params={params} members={members} currentUserId={userId} />
      {members.length >= 100 ? (
        <p className="text-sm text-muted-foreground">
          The assignee filter lists the first 100 members of this organization.
        </p>
      ) : null}
      {entityFilter !== null ? (
        <p className="text-sm text-muted-foreground">
          Showing tasks linked to {linkedName ?? "a record that could not be loaded"}.
        </p>
      ) : null}

      {/* The list always renders (banner included): a failed toggle that empties the list
          through the refresh behind it still explains itself. */}
      {page.items.length === 0 ? null : (
        <p role="status" className="text-sm text-muted-foreground">
          Showing {page.items.length} {page.items.length === 1 ? "task" : "tasks"}
          {nextHref === null ? "" : "; more are available"}.
        </p>
      )}
      <TaskList
        orgId={current.id}
        tasks={page.items}
        assigneeNames={assigneeNames}
        editableIds={editableIds}
        now={new Date().toISOString()}
        empty={
          <div className="flex flex-col items-start gap-3 rounded-xl border border-border p-6">
            {params.cursor !== undefined ? (
              <>
                <h2 className="text-lg font-semibold">No more tasks</h2>
                <Link
                  href={firstPageHref}
                  className="text-sm font-medium underline underline-offset-4"
                >
                  Back to first page
                </Link>
              </>
            ) : filtered ? (
              <>
                <h2 className="text-lg font-semibold">No tasks match these filters</h2>
                <p className="text-sm text-muted-foreground">
                  Try a different search, or remove a filter.
                </p>
                <Link
                  href={taskListHref(clearTaskFilters(params))}
                  className={buttonVariants({ variant: "outline", size: "lg" })}
                >
                  Clear filters
                </Link>
              </>
            ) : (
              <>
                <h2 className="text-lg font-semibold">{empty?.heading}</h2>
                <p className="text-sm text-muted-foreground">
                  {canWrite ? empty?.body : "Tasks appear here once someone assigns one to you."}
                </p>
                {canWrite ? createLink : null}
              </>
            )}
          </div>
        }
      />
      {page.items.length === 0 ? null : (
        <ListPagination
          label="Tasks pagination"
          hint="Tasks load 25 at a time; there is no page count."
          firstHref={firstPageHref}
          nextHref={nextHref}
          onLaterPage={params.cursor !== undefined}
        />
      )}
    </main>
  );
}
