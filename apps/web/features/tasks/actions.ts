"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  createTaskRequestSchema,
  taskVersionRequestSchema,
  updateTaskRequestSchema,
} from "@atlas/contracts";
import type { Task } from "@atlas/contracts";
import { zodFieldErrors } from "@/features/shared/messages";
import { ApiError } from "@/lib/api/errors";
import {
  completeTaskRequest,
  createTaskRequest,
  getTask,
  reopenTaskRequest,
  setTaskArchivedRequest,
  updateTaskRequest,
} from "./api";
import { taskFailure, toggleFailure } from "./messages";
import type { TaskActionState } from "./messages";
import { isTaskFormField } from "./schema";

/**
 * `latest` is set on a save conflict when the current record could be re-read, so the form can
 * offer "Load latest version" without losing the user's input (D-044, D-060 pattern).
 */
export type TaskResult = TaskActionState & { task?: Task; latest?: Task };

const idSchema = z.uuid();
const ID_ERROR: TaskResult = { ok: false, formError: "That task could not be found." };

function fromZod(error: z.ZodError): TaskResult {
  const fieldErrors = zodFieldErrors(error, isTaskFormField);
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  return { ok: false, formError: error.issues[0]?.message ?? "Check the details and try again." };
}

function failure(error: unknown, action: Parameters<typeof taskFailure>[1]): TaskResult {
  if (!(error instanceof ApiError)) throw error;
  if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID_TOKEN") redirect("/sign-in");
  const result = taskFailure(error, action);
  // The record moved on: refresh so the page behind the message shows what is current.
  if (result.conflict === true) refresh();
  return result;
}

/** A failed save: on a version conflict also re-read the record for "Load latest version". */
async function saveFailure(error: unknown, orgId: string, taskId: string): Promise<TaskResult> {
  const result = failure(error, "save");
  if (result.conflict !== true) return result;
  try {
    return { ...result, latest: await getTask(orgId, taskId) };
  } catch (reread) {
    if (!(reread instanceof ApiError)) throw reread;
    return result;
  }
}

/** Server Action: validates again (never trust the client), calls the API, then redirects. */
export async function createTask(orgId: string, input: unknown): Promise<TaskResult> {
  const id = idSchema.safeParse(orgId);
  const body = createTaskRequestSchema.safeParse(input);
  if (!id.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let created: Task;
  try {
    created = await createTaskRequest(id.data, body.data);
  } catch (error) {
    return failure(error, "save");
  }
  redirect(`/app/tasks/${created.id}?notice=created`);
}

/** `input` carries `expectedVersion` and only the changed fields. */
export async function updateTask(
  orgId: string,
  taskId: string,
  input: unknown,
): Promise<TaskResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, taskId]);
  const body = updateTaskRequestSchema.safeParse(input);
  if (!ids.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let task: Task;
  try {
    task = await updateTaskRequest(ids.data[0], ids.data[1], body.data);
  } catch (error) {
    return saveFailure(error, ids.data[0], ids.data[1]);
  }
  refresh();
  return { ok: true, task };
}

export async function setTaskArchived(
  orgId: string,
  taskId: string,
  archived: boolean,
  expectedVersion: number,
): Promise<TaskResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, taskId]);
  const body = taskVersionRequestSchema.safeParse({ expectedVersion });
  if (!ids.success) return ID_ERROR;
  if (!body.success) return fromZod(body.error);
  let task: Task;
  try {
    task = await setTaskArchivedRequest(ids.data[0], ids.data[1], archived, body.data);
  } catch (error) {
    return failure(error, archived ? "archive" : "unarchive");
  }
  refresh();
  return { ok: true, task };
}

/** Re-fetches the task for "Load latest version" after a conflict. */
export async function loadLatestTask(orgId: string, taskId: string): Promise<TaskResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, taskId]);
  if (!ids.success) return ID_ERROR;
  try {
    const task = await getTask(ids.data[0], ids.data[1]);
    refresh();
    return { ok: true, task };
  } catch (error) {
    return failure(error, "load");
  }
}

export type TaskToggleResult =
  { ok: true; task: Task } | { ok: false; message: string; conflict?: boolean };

/**
 * Completes or reopens a task (CRM-028's endpoints). Validates again, then maps every API
 * failure to a message; a conflict or a vanished task refreshes the list behind it.
 */
export async function toggleTaskStatus(
  orgId: string,
  taskId: string,
  to: "complete" | "reopen",
  expectedVersion: number,
): Promise<TaskToggleResult> {
  const ids = z.tuple([idSchema, idSchema]).safeParse([orgId, taskId]);
  const body = taskVersionRequestSchema.safeParse({ expectedVersion });
  if (!ids.success) return { ok: false, message: "That task could not be found." };
  if (!body.success) {
    return { ok: false, message: body.error.issues[0]?.message ?? "Check the task and try again." };
  }
  const run = to === "complete" ? completeTaskRequest : reopenTaskRequest;
  let task: Task;
  try {
    task = await run(ids.data[0], ids.data[1], body.data);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID_TOKEN") {
      redirect("/sign-in");
    }
    const failed = toggleFailure(error);
    if (failed.refresh) refresh();
    return failed.conflict
      ? { ok: false, message: failed.message, conflict: true }
      : { ok: false, message: failed.message };
  }
  refresh();
  return { ok: true, task };
}
