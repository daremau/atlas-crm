import { z } from "zod";
import { createTaskRequestSchema } from "@atlas/contracts";
import type { Task, TaskPriority, UpdateTaskRequest } from "@atlas/contracts";
import { toLocalInputValue } from "./time";

const field = createTaskRequestSchema.shape;

const optionalUuid = (message: string) =>
  z.union([z.literal("").transform(() => null), z.uuid({ error: message })]);

/**
 * Form schema for create and edit: the contract's own field rules (so the messages match what
 * the API would say), except `dueAt`, which is the raw `datetime-local` value (`""` means no
 * due date). It is converted to an ISO instant before the Server Action (see `dueInputToIso`);
 * the API validates the instant itself. The pickers hold ids (`""` means none).
 */
export const taskFormSchema = z.object({
  title: field.title,
  description: field.description,
  priority: field.priority,
  dueAt: z
    .string()
    .max(16, "Enter a valid due date and time")
    .refine((value) => value === "" || !Number.isNaN(new Date(value).getTime()), {
      message: "Enter a valid due date and time",
    }),
  assignedTo: optionalUuid("Choose a valid assignee"),
  companyId: optionalUuid("Choose a valid company"),
  contactId: optionalUuid("Choose a valid contact"),
  dealId: optionalUuid("Choose a valid deal"),
});

export type TaskFormInput = z.input<typeof taskFormSchema>;
export type TaskFormOutput = z.output<typeof taskFormSchema>;

export const TASK_FORM_FIELDS = [
  "title",
  "description",
  "priority",
  "dueAt",
  "assignedTo",
  "companyId",
  "contactId",
  "dealId",
] as const;
export type TaskFormField = (typeof TASK_FORM_FIELDS)[number];

export function isTaskFormField(value: unknown): value is TaskFormField {
  return TASK_FORM_FIELDS.some((candidate) => candidate === value);
}

/** Text inputs are never `null`; an empty string stands for "not set". */
export interface TaskFormValues {
  title: string;
  description: string;
  priority: TaskPriority;
  dueAt: string;
  assignedTo: string;
  companyId: string;
  contactId: string;
  dealId: string;
}

const EMPTY_VALUES: TaskFormValues = {
  title: "",
  description: "",
  priority: "MEDIUM",
  dueAt: "",
  assignedTo: "",
  companyId: "",
  contactId: "",
  dealId: "",
};

export function taskToFormValues(
  task: Task | undefined,
  defaults: Partial<TaskFormValues> = {},
): TaskFormValues {
  const base: TaskFormValues =
    task === undefined
      ? { ...EMPTY_VALUES }
      : {
          title: task.title,
          description: task.description ?? "",
          priority: task.priority,
          dueAt: toLocalInputValue(task.dueAt),
          assignedTo: task.assignedTo ?? "",
          companyId: task.companyId ?? "",
          contactId: task.contactId ?? "",
          dealId: task.dealId ?? "",
        };
  return { ...base, ...defaults };
}

/** The `datetime-local` value converted to the ISO instant the API takes (`null` = none). */
export function dueInputToIso(value: string): string | null {
  if (value === "") return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

/** Two instants rounded to the minute, so an untouched picker never counts as a change. */
function sameMinute(left: string | null, right: string | null): boolean {
  if (left === null || right === null) return left === right;
  return left.slice(0, 16) === right.slice(0, 16);
}

/**
 * Only the fields whose validated value differs from the loaded task, so an edit never
 * overwrites a field the user did not touch (D-044). `dueAt` arrives as the `datetime-local`
 * value and is compared at minute precision. Empty means nothing to save.
 */
export function changedTaskFields(
  task: Task,
  next: TaskFormOutput,
): Omit<UpdateTaskRequest, "expectedVersion"> {
  const changes: Omit<UpdateTaskRequest, "expectedVersion"> = {};
  if (next.title !== task.title) changes.title = next.title;
  if ((next.description ?? null) !== task.description) {
    changes.description = next.description ?? null;
  }
  if (next.priority !== task.priority) changes.priority = next.priority;
  const nextDue = dueInputToIso(next.dueAt);
  if (!sameMinute(nextDue, task.dueAt)) changes.dueAt = nextDue;
  // The form holds `""` for "none"; the API takes `null` to clear a link or unassign.
  if ((next.assignedTo === "" ? null : next.assignedTo) !== task.assignedTo) {
    changes.assignedTo = next.assignedTo === "" ? null : next.assignedTo;
  }
  if ((next.companyId === "" ? null : next.companyId) !== task.companyId) {
    changes.companyId = next.companyId === "" ? null : next.companyId;
  }
  if ((next.contactId === "" ? null : next.contactId) !== task.contactId) {
    changes.contactId = next.contactId === "" ? null : next.contactId;
  }
  if ((next.dealId === "" ? null : next.dealId) !== task.dealId) {
    changes.dealId = next.dealId === "" ? null : next.dealId;
  }
  return changes;
}

/** The create payload from validated form values. `""` (no picker choice) is omitted. */
export function toCreateTask(
  next: TaskFormOutput,
  canChooseAssignee: boolean,
): {
  title: string;
  description: string | null | undefined;
  priority: TaskFormOutput["priority"];
  dueAt: string | null | undefined;
  assignedTo: string | null | undefined;
  companyId: string | null | undefined;
  contactId: string | null | undefined;
  dealId: string | null | undefined;
} {
  return {
    title: next.title,
    description: next.description,
    priority: next.priority,
    dueAt: dueInputToIso(next.dueAt),
    // Without `tasks.write.all` the caller is always the assignee; omit so the API assigns them.
    assignedTo: !canChooseAssignee ? undefined : next.assignedTo === "" ? null : next.assignedTo,
    companyId: next.companyId === "" ? undefined : next.companyId,
    contactId: next.contactId === "" ? undefined : next.contactId,
    dealId: next.dealId === "" ? undefined : next.dealId,
  };
}
