import { TASK_SORTS, defaultTaskDirection, taskListQuerySchema } from "@atlas/contracts";
import type { TaskSort } from "@atlas/contracts";
import { ME, PAGE_SIZE, collectValid } from "@/features/shared/list-params";
import type { ArchivedFilter, RawSearchParams } from "@/features/shared/list-params";

/** The tabs of the tasks list. Each tab is a fixed filter preset over the tasks API. */
export const TASK_TABS = ["my", "open", "overdue", "due-soon", "completed"] as const;
export type TaskTab = (typeof TASK_TABS)[number];

export const DEFAULT_TAB: TaskTab = "my";

/** "Due soon" means due within the next seven days (D-070). */
export const DUE_SOON_DAYS = 7;

/** The list state that lives in the URL. `assignee` is a user id or the literal `me`. */
export interface TaskListParams {
  tab: TaskTab;
  q: string | undefined;
  sort: TaskSort;
  dir: "asc" | "desc";
  /** Anyone when undefined. Ignored on the `my` tab, which always shows the caller's tasks. */
  assignee: string | undefined;
  archived: ArchivedFilter;
  /** Set by the "View all" links on company, contact and deal pages; at most one is set. */
  companyId: string | undefined;
  contactId: string | undefined;
  dealId: string | undefined;
  cursor: string | undefined;
}

const KEYS = [
  "tab",
  "q",
  "sort",
  "dir",
  "assignee",
  "archived",
  "companyId",
  "contactId",
  "dealId",
  "cursor",
] as const;
type Key = (typeof KEYS)[number];

export function isTaskTab(value: string): value is TaskTab {
  return TASK_TABS.some((tab) => tab === value);
}

export function isTaskSort(value: string): value is TaskSort {
  return TASK_SORTS.some((sort) => sort === value);
}

/** Validates one key on its own against the API's query schema; `assignee` is checked here. */
function isValid(key: Key, value: string, accepted: Record<string, string>): boolean {
  switch (key) {
    case "tab":
      return isTaskTab(value);
    case "assignee":
      return value === ME || taskListQuerySchema.safeParse({ assignedTo: value }).success;
    case "sort":
      return isTaskSort(value);
    default:
      return taskListQuerySchema.safeParse({ ...accepted, [key]: value }).success;
  }
}

/**
 * Reads `searchParams` into list state. Every value is validated on its own: a bad value falls
 * back to its default and never causes a 500 (D-047).
 */
export function parseTaskListParams(raw: RawSearchParams): TaskListParams {
  const accepted = collectValid(raw, KEYS, isValid);
  const { q, sort, dir, archived } = taskListQuerySchema.parse({
    q: accepted["q"],
    sort: accepted["sort"],
    dir: accepted["dir"],
    archived: accepted["archived"],
  });
  return {
    tab: isTaskTab(accepted["tab"] ?? "") ? (accepted["tab"] as TaskTab) : DEFAULT_TAB,
    q,
    sort,
    dir,
    assignee: accepted["assignee"],
    archived,
    companyId: accepted["companyId"],
    contactId: accepted["contactId"],
    dealId: accepted["dealId"],
    cursor: accepted["cursor"],
  };
}

export const DEFAULT_PARAMS: TaskListParams = parseTaskListParams({});

/** Builds the query string; defaults are omitted so URLs stay short and canonical. */
export function serializeTaskListParams(params: TaskListParams): string {
  const query = new URLSearchParams();
  if (params.tab !== DEFAULT_TAB) query.set("tab", params.tab);
  if (params.q !== undefined) query.set("q", params.q);
  if (params.sort !== defaultSortForTab(params.tab)) query.set("sort", params.sort);
  if (params.dir !== defaultTaskDirection(params.sort)) query.set("dir", params.dir);
  if (params.assignee !== undefined) query.set("assignee", params.assignee);
  if (params.archived !== "active") query.set("archived", params.archived);
  if (params.companyId !== undefined) query.set("companyId", params.companyId);
  if (params.contactId !== undefined) query.set("contactId", params.contactId);
  if (params.dealId !== undefined) query.set("dealId", params.dealId);
  if (params.cursor !== undefined) query.set("cursor", params.cursor);
  return query.toString();
}

/** The default sort of a tab: due date first for open work, recently updated for completed. */
export function defaultSortForTab(tab: TaskTab): TaskSort {
  return tab === "completed" ? "updatedAt" : "dueAt";
}

export function hasActiveTaskFilters(params: TaskListParams): boolean {
  return (
    params.q !== undefined ||
    (params.tab !== "my" && params.assignee !== undefined) ||
    params.archived !== "active" ||
    params.companyId !== undefined ||
    params.contactId !== undefined ||
    params.dealId !== undefined
  );
}

/** Same tab and sort, no filters. */
export function clearTaskFilters(params: TaskListParams): TaskListParams {
  return {
    ...params,
    q: undefined,
    assignee: undefined,
    archived: "active",
    companyId: undefined,
    contactId: undefined,
    dealId: undefined,
    cursor: undefined,
  };
}

/**
 * Applies a change to the list state. A cursor only means something for the sort, direction and
 * filters it was minted for, so any change other than `cursor` itself drops it. Changing the tab
 * resets the sort to that tab's default; changing the sort column resets the direction.
 */
export function withTaskChange(
  params: TaskListParams,
  change: Partial<TaskListParams>,
): TaskListParams {
  const next: TaskListParams = { ...params, ...change };
  const sort =
    change.tab !== undefined && change.sort === undefined
      ? defaultSortForTab(change.tab)
      : next.sort;
  const dir =
    change.sort !== undefined || change.tab !== undefined
      ? (change.dir ?? defaultTaskDirection(sort))
      : next.dir;
  return { ...next, sort, dir, cursor: "cursor" in change ? next.cursor : undefined };
}

/** Click on a sortable header: same column flips the direction, a new column starts at its default. */
export function toggleTaskSort(params: TaskListParams, sort: TaskSort): TaskListParams {
  if (params.sort === sort) {
    return withTaskChange(params, { dir: params.dir === "asc" ? "desc" : "asc" });
  }
  return withTaskChange(params, { sort });
}

export function taskListHref(params: TaskListParams): string {
  const query = serializeTaskListParams(params);
  return query === "" ? "/app/tasks" : `/app/tasks?${query}`;
}

/**
 * The query sent to the API. `me` is resolved to the caller's user id; the `my` tab always
 * filters to the caller and `open` lists every open task (D-070). `overdue` keeps open tasks due before now; `due-soon` keeps open tasks
 * due from now up to seven days out (D-070); `completed` keeps completed tasks, newest first.
 */
export function toApiQuery(
  params: TaskListParams,
  userId: string,
  limit: number = PAGE_SIZE,
  now: Date = new Date(),
): URLSearchParams {
  const query = new URLSearchParams({
    limit: String(limit),
    sort: params.sort,
    dir: params.dir,
    archived: params.archived,
  });
  if (params.q !== undefined) query.set("q", params.q);
  if (params.cursor !== undefined) query.set("cursor", params.cursor);
  if (params.companyId !== undefined) query.set("companyId", params.companyId);
  if (params.contactId !== undefined) query.set("contactId", params.contactId);
  if (params.dealId !== undefined) query.set("dealId", params.dealId);
  switch (params.tab) {
    case "my":
      query.set("assignedTo", userId);
      query.set("status", "open");
      break;
    case "open":
      query.set("status", "open");
      if (params.assignee !== undefined) {
        query.set("assignedTo", params.assignee === ME ? userId : params.assignee);
      }
      break;
    case "overdue":
      query.set("status", "open");
      query.set("overdue", "true");
      if (params.assignee !== undefined) {
        query.set("assignedTo", params.assignee === ME ? userId : params.assignee);
      }
      break;
    case "due-soon": {
      query.set("status", "open");
      query.set("dueAfter", now.toISOString());
      query.set(
        "dueBefore",
        new Date(now.getTime() + DUE_SOON_DAYS * 24 * 60 * 60 * 1000).toISOString(),
      );
      if (params.assignee !== undefined) {
        query.set("assignedTo", params.assignee === ME ? userId : params.assignee);
      }
      break;
    }
    case "completed":
      query.set("status", "completed");
      if (params.assignee !== undefined) {
        query.set("assignedTo", params.assignee === ME ? userId : params.assignee);
      }
      break;
  }
  return query;
}
