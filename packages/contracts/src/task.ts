import { z } from "zod";
import { SORT_DIRECTIONS, expectedVersionField, nullableText, strictOptions } from "./company.js";
import type { SortDirection } from "./company.js";
import { pageSchema } from "./pagination.js";

/**
 * Tasks (CRM-028, D-067 to D-069). Field limits mirror the `tasks` check constraints. The status
 * changes only through the complete and reopen endpoints, so neither the create nor the update
 * schema has a `status` or `completedAt` key and the strict objects reject them. `createdBy`,
 * `version` and timestamps are server-owned.
 */

export const TASK_STATUSES = ["OPEN", "COMPLETED"] as const;
export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH"] as const;

export const taskStatusSchema = z.enum(TASK_STATUSES);
export const taskPrioritySchema = z.enum(TASK_PRIORITIES, {
  error: "Choose a low, medium or high priority",
});

export type TaskStatus = z.infer<typeof taskStatusSchema>;
export type TaskPriority = z.infer<typeof taskPrioritySchema>;

const titleField = z
  .string({ error: "Enter a title" })
  .trim()
  .min(1, "Enter a title")
  .max(200, "Title must be 200 characters or fewer");

// An instant with an explicit offset; the past is allowed (a task can be logged late). The day and
// time-zone meaning of "due today" is the client's job (D-067).
const dueAtField = z.iso
  .datetime({ offset: true, error: "Enter a valid due date and time" })
  .nullable();

const writableShape = {
  title: titleField,
  description: nullableText({ label: "Description", max: 5000 }),
  priority: taskPrioritySchema,
  dueAt: dueAtField,
  assignedTo: z.uuid({ error: "Choose a valid assignee" }).nullable(),
  companyId: z.uuid({ error: "Choose a valid company" }).nullable(),
  contactId: z.uuid({ error: "Choose a valid contact" }).nullable(),
  dealId: z.uuid({ error: "Choose a valid deal" }).nullable(),
};

const WRITABLE_KEYS =
  "title, description, priority, dueAt, assignedTo, companyId, contactId and dealId";

/**
 * `POST /organizations/:orgId/tasks`. When `assignedTo` is omitted the API assigns the caller; an
 * explicit `null` creates an unassigned task (write-all roles only, D-069). Links are optional.
 */
export const createTaskRequestSchema = z.strictObject(
  {
    title: writableShape.title,
    description: writableShape.description.optional(),
    priority: writableShape.priority.optional(),
    dueAt: writableShape.dueAt.optional(),
    assignedTo: writableShape.assignedTo.optional(),
    companyId: writableShape.companyId.optional(),
    contactId: writableShape.contactId.optional(),
    dealId: writableShape.dealId.optional(),
  },
  strictOptions(WRITABLE_KEYS),
);

export type CreateTaskRequest = z.infer<typeof createTaskRequestSchema>;

/**
 * `PATCH /organizations/:orgId/tasks/:taskId` (D-044). `expectedVersion` is mandatory. An omitted
 * key is left unchanged; `null` clears an optional field. There is no status key (D-068).
 */
export const updateTaskRequestSchema = z
  .strictObject(
    {
      expectedVersion: expectedVersionField,
      title: writableShape.title.optional(),
      description: writableShape.description.optional(),
      priority: writableShape.priority.optional(),
      dueAt: writableShape.dueAt.optional(),
      assignedTo: writableShape.assignedTo.optional(),
      companyId: writableShape.companyId.optional(),
      contactId: writableShape.contactId.optional(),
      dealId: writableShape.dealId.optional(),
    },
    strictOptions(`expectedVersion, ${WRITABLE_KEYS}`),
  )
  .refine(
    (body) => Object.keys(body).some((key) => key !== "expectedVersion"),
    "Change at least one field",
  );

export type UpdateTaskRequest = z.infer<typeof updateTaskRequestSchema>;

/** Body of `POST .../tasks/:taskId/complete`, `/reopen`, `/archive` and `/unarchive`. */
export const taskVersionRequestSchema = z.strictObject(
  { expectedVersion: expectedVersionField },
  strictOptions("expectedVersion"),
);

export type TaskVersionRequest = z.infer<typeof taskVersionRequestSchema>;

const linkSchema = z.object({ id: z.uuid(), name: z.string(), archived: z.boolean() });

export const taskSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string().nullable(),
  priority: taskPrioritySchema,
  status: taskStatusSchema,
  dueAt: z.iso.datetime({ offset: true }).nullable(),
  /** Set while the task is COMPLETED, otherwise null. */
  completedAt: z.iso.datetime({ offset: true }).nullable(),
  /** Null for an unassigned task. */
  assignedTo: z.uuid().nullable(),
  /** Null when the creator's account no longer exists. */
  createdBy: z.uuid().nullable(),
  companyId: z.uuid().nullable(),
  company: linkSchema.nullable(),
  contactId: z.uuid().nullable(),
  contact: z.object({ id: z.uuid(), fullName: z.string(), archived: z.boolean() }).nullable(),
  dealId: z.uuid().nullable(),
  deal: linkSchema.nullable(),
  version: z.number().int(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  archivedAt: z.iso.datetime({ offset: true }).nullable(),
});

export type Task = z.infer<typeof taskSchema>;

export const taskPageSchema = pageSchema(taskSchema);

export const TASK_SORTS = ["dueAt", "createdAt", "updatedAt"] as const;
export const TASK_STATUS_FILTERS = ["open", "completed", "all"] as const;
export const TASK_ARCHIVED_FILTERS = ["active", "archived", "all"] as const;

export type TaskSort = (typeof TASK_SORTS)[number];
export type TaskStatusFilter = (typeof TASK_STATUS_FILTERS)[number];

/** Soonest due first by default; the date sorts newest first. */
export function defaultTaskDirection(sort: TaskSort): SortDirection {
  return sort === "dueAt" ? "asc" : "desc";
}

const ASSIGNED_TO_MESSAGE = "Use me, unassigned or a member id";

const instantFilter = z.iso.datetime({ offset: true, error: "Enter a valid date and time" });

/**
 * `GET /organizations/:orgId/tasks` query.
 * - `assignedTo`: `me` (resolved on the server from the verified user), `unassigned`, or a user id.
 * - `status` defaults to `open`, `archived` to `active`.
 * - `dueBefore` (exclusive) and `dueAfter` (inclusive) are instants; `overdue=true` keeps open
 *   tasks due before now.
 * - `sort=dueAt` puts undated tasks last in both directions. `cursor` is opaque and only valid for
 *   the `sort`/`dir` it was minted for (400 otherwise).
 * - `q` is a case-insensitive substring match on the title; `%`, `_` and `\` are literal.
 */
export const taskListQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: z.string().min(1).max(512).optional(),
    sort: z.enum(TASK_SORTS).default("dueAt"),
    dir: z.enum(SORT_DIRECTIONS).optional(),
    assignedTo: z
      .union([z.literal("me"), z.literal("unassigned"), z.uuid({ error: ASSIGNED_TO_MESSAGE })], {
        error: ASSIGNED_TO_MESSAGE,
      })
      .optional(),
    status: z.enum(TASK_STATUS_FILTERS).default("open"),
    archived: z.enum(TASK_ARCHIVED_FILTERS).default("active"),
    dueBefore: instantFilter.optional(),
    dueAfter: instantFilter.optional(),
    overdue: z
      .enum(["true", "false"], { error: "Use true or false" })
      .default("false")
      .transform((value) => value === "true"),
    companyId: z.uuid().optional(),
    contactId: z.uuid().optional(),
    dealId: z.uuid().optional(),
    q: z
      .string()
      .trim()
      .max(100, "Search text must be 100 characters or fewer")
      .optional()
      .transform((value) => (value === "" ? undefined : value)),
  })
  .transform((query) => ({ ...query, dir: query.dir ?? defaultTaskDirection(query.sort) }));

export type TaskListQuery = z.infer<typeof taskListQuerySchema>;
