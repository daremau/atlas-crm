import "server-only";
import { taskPageSchema, taskSchema } from "@atlas/contracts";
import type {
  CreateTaskRequest,
  Task,
  TaskVersionRequest,
  UpdateTaskRequest,
} from "@atlas/contracts";
import { apiFetch } from "@/lib/api/server";
import { toApiQuery } from "./list-params";
import type { TaskListParams } from "./list-params";

const tasksPath = (orgId: string) => `/api/v1/organizations/${encodeURIComponent(orgId)}/tasks`;

export async function listTasks(orgId: string, params: TaskListParams, userId: string) {
  const query = toApiQuery(params, userId);
  return apiFetch(`${tasksPath(orgId)}?${query.toString()}`, { schema: taskPageSchema });
}

/**
 * The first `limit` open tasks of one company, contact or deal, newest due first (the "Tasks"
 * section on their detail pages).
 */
export async function listRelatedTasks(
  orgId: string,
  filter: { companyId: string } | { contactId: string } | { dealId: string },
  limit: number,
) {
  const query = new URLSearchParams({
    limit: String(limit),
    sort: "dueAt",
    status: "open",
    archived: "active",
  });
  if ("companyId" in filter) query.set("companyId", filter.companyId);
  else if ("contactId" in filter) query.set("contactId", filter.contactId);
  else query.set("dealId", filter.dealId);
  return apiFetch(`${tasksPath(orgId)}?${query.toString()}`, { schema: taskPageSchema });
}

export async function getTask(orgId: string, taskId: string): Promise<Task> {
  return apiFetch(`${tasksPath(orgId)}/${encodeURIComponent(taskId)}`, { schema: taskSchema });
}

export async function createTaskRequest(orgId: string, body: CreateTaskRequest): Promise<Task> {
  return apiFetch(tasksPath(orgId), { method: "POST", body, schema: taskSchema });
}

export async function updateTaskRequest(
  orgId: string,
  taskId: string,
  body: UpdateTaskRequest,
): Promise<Task> {
  return apiFetch(`${tasksPath(orgId)}/${encodeURIComponent(taskId)}`, {
    method: "PATCH",
    body,
    schema: taskSchema,
  });
}

export async function completeTaskRequest(
  orgId: string,
  taskId: string,
  body: TaskVersionRequest,
): Promise<Task> {
  return apiFetch(`${tasksPath(orgId)}/${encodeURIComponent(taskId)}/complete`, {
    method: "POST",
    body,
    schema: taskSchema,
  });
}

export async function reopenTaskRequest(
  orgId: string,
  taskId: string,
  body: TaskVersionRequest,
): Promise<Task> {
  return apiFetch(`${tasksPath(orgId)}/${encodeURIComponent(taskId)}/reopen`, {
    method: "POST",
    body,
    schema: taskSchema,
  });
}

export async function setTaskArchivedRequest(
  orgId: string,
  taskId: string,
  archived: boolean,
  body: TaskVersionRequest,
): Promise<Task> {
  return apiFetch(
    `${tasksPath(orgId)}/${encodeURIComponent(taskId)}/${archived ? "archive" : "unarchive"}`,
    { method: "POST", body, schema: taskSchema },
  );
}
