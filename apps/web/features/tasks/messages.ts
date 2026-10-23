import type { ApiError } from "@/lib/api/errors";
import { apiFieldErrors, reference } from "@/features/shared/messages";
import { isTaskFormField } from "./schema";
import type { TaskFormField } from "./schema";

export const TASK_CONFLICT_MESSAGE =
  "This task was changed by someone else since you opened it. Your edits weren't saved.";

export interface TaskActionState {
  ok: boolean;
  formError?: string;
  fieldErrors?: Partial<Record<TaskFormField, string>>;
  /** The record changed since it was loaded (409 VERSION_CONFLICT, D-044). */
  conflict?: boolean;
}

/** Human result for a failed task call. Never exposes raw API text beyond contract messages. */
export function taskFailure(
  error: ApiError,
  action: "save" | "archive" | "unarchive" | "load",
): TaskActionState {
  switch (error.code) {
    case "COMPANY_NOT_FOUND":
      return {
        ok: false,
        fieldErrors: { companyId: "That company could not be found. Choose another one." },
      };
    case "CONTACT_NOT_FOUND":
      return {
        ok: false,
        fieldErrors: { contactId: "That contact could not be found. Choose another one." },
      };
    case "DEAL_NOT_FOUND":
      return {
        ok: false,
        fieldErrors: { dealId: "That deal could not be found. Choose another one." },
      };
    case "ASSIGNEE_NOT_MEMBER":
      return {
        ok: false,
        fieldErrors: {
          assignedTo:
            "That person is no longer a member of this organization. Choose another assignee.",
        },
      };
    case "VERSION_CONFLICT":
      return {
        ok: false,
        conflict: true,
        formError:
          action === "save"
            ? TASK_CONFLICT_MESSAGE
            : `This task was changed by someone else since you opened it. The page now shows the latest version; try again.`,
      };
    case "TASK_ARCHIVED":
      return {
        ok: false,
        formError: "This task was archived. Unarchive it before changing it.",
      };
    case "FORBIDDEN":
      return {
        ok: false,
        formError:
          action === "load"
            ? "You do not have permission to see this task."
            : "You do not have permission to change this task. Only its assignee or a manager can.",
      };
    case "NOT_FOUND":
      return { ok: false, formError: "This task no longer exists. Go back to the list." };
    case "VALIDATION_FAILED": {
      const fieldErrors = apiFieldErrors(error, isTaskFormField);
      if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
      return { ok: false, formError: `Check the details and try again.${reference(error)}` };
    }
    default: {
      const verb = action === "load" ? "load the latest version" : `${action} the task`;
      return { ok: false, formError: `We could not ${verb}. Please try again.${reference(error)}` };
    }
  }
}

/** Why an optimistic complete/reopen failed, and whether the list must be re-read. */
export interface TaskToggleFailure {
  message: string;
  /** The task changed or vanished behind the list: refresh so it shows what is current. */
  refresh: boolean;
  /** A version conflict (409): the task changed since it was loaded. */
  conflict?: boolean;
}

/** Human result for a failed complete/reopen (CRM-029). Never exposes raw API text. */
export function toggleFailure(error: ApiError): TaskToggleFailure {
  switch (error.code) {
    case "VERSION_CONFLICT":
      return {
        message:
          "This task was changed by someone else. The list now shows the latest version; try again.",
        refresh: true,
        conflict: true,
      };
    case "TASK_ARCHIVED":
      return { message: "This task was archived, so it can't be changed.", refresh: true };
    case "FORBIDDEN":
      return { message: "You can only change tasks assigned to you.", refresh: false };
    case "NOT_FOUND":
      return { message: "This task no longer exists.", refresh: true };
    default:
      return {
        message: `We could not change the task. Please try again.${reference(error)}`,
        refresh: false,
      };
  }
}
