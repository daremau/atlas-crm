import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { can, canWriteOwned, capabilitiesFor } from "@atlas/contracts";
import type {
  Capability,
  CreateTaskRequest,
  Page,
  Role,
  Task,
  TaskListQuery,
  TaskSort,
  TaskVersionRequest,
  UpdateTaskRequest,
} from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeSortedCursor, encodeSortedCursor } from "../common/pagination/cursor.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { TasksRepository } from "./tasks.repository.js";
import type {
  TaskListFilters,
  TaskRecord,
  TaskStatusChange,
  TaskWrite,
} from "./tasks.repository.js";

const SORT_COLUMN = {
  dueAt: "due_at",
  createdAt: "created_at",
  updatedAt: "updated_at",
} as const satisfies Record<TaskSort, TaskListFilters["sort"]>;

/** Own vs all (D-069): the pair of capabilities `canWriteOwned` decides between. */
const WRITE = { all: "tasks.write.all", own: "tasks.write.own" } as const satisfies Record<
  "all" | "own",
  Capability
>;

/**
 * The value the keyset compares on, taken from the row at full database precision. An undated
 * task's due-date key is +/-infinity, matching `coalesce(due_at, ...)` in `list_tasks`, so undated
 * tasks sort last in both directions.
 */
function sortValue(record: TaskRecord, sort: TaskSort, dir: "asc" | "desc"): string {
  switch (sort) {
    case "dueAt":
      return record.dueAtRaw ?? (dir === "asc" ? "infinity" : "-infinity");
    case "createdAt":
      return record.createdAtRaw;
    case "updatedAt":
      return record.updatedAtRaw;
  }
}

function notFound(): DomainError {
  return new DomainError("NOT_FOUND", { detail: "Task not found." });
}

function forbidden(detail: string, path?: string): DomainError {
  return new DomainError("FORBIDDEN", {
    detail,
    ...(path === undefined ? {} : { errors: [{ path, message: detail }] }),
  });
}

/**
 * Tasks application logic. The guards admit callers holding `tasks.write.all` OR `tasks.write.own`
 * (D-069); this service then applies the assignee rule on the LOADED task (`canWriteOwned`), so a
 * sales rep can only change tasks assigned to them. RLS repeats the rule. Status changes go
 * through the database RPCs, which authorize the caller themselves (D-068). It never builds HTTP
 * responses, and it never logs the title or description.
 */
@Injectable()
export class TasksService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly tasks: TasksRepository,
    private readonly logger: PinoLogger,
  ) {}

  async list(user: RequestUser, orgId: string, query: TaskListQuery): Promise<Page<Task>> {
    const cursor = query.cursor === undefined ? undefined : decodeSortedCursor(query.cursor);
    // A cursor is a position in ONE ordering. Replaying it under another sort/dir would silently
    // skip or repeat rows, so it is a client error.
    if (cursor !== undefined && (cursor.sort !== query.sort || cursor.dir !== query.dir)) {
      throw new DomainError("VALIDATION_FAILED", {
        detail: "This cursor belongs to a different sort order.",
        errors: [{ path: "cursor", message: "This cursor belongs to a different sort order." }],
      });
    }
    const filters: TaskListFilters = {
      sort: SORT_COLUMN[query.sort],
      dir: query.dir,
      after: cursor === undefined ? undefined : { value: cursor.value, id: cursor.id },
      // `me` is resolved from the verified user, never from client input.
      assignedTo: query.assignedTo === "me" ? user.id : query.assignedTo,
      status: query.status,
      archived: query.archived,
      dueBefore: query.dueBefore,
      dueAfter: query.dueAfter,
      overdue: query.overdue,
      companyId: query.companyId,
      contactId: query.contactId,
      dealId: query.dealId,
      q: query.q,
    };
    // One extra row tells us whether another page exists.
    const rows = await this.tasks.list(
      this.supabase.forUser(user),
      orgId,
      query.limit + 1,
      filters,
    );
    const pageRows = rows.slice(0, query.limit);
    const last = pageRows.at(-1);
    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? encodeSortedCursor({
            sort: query.sort,
            dir: query.dir,
            value: sortValue(last, query.sort, query.dir),
            id: last.task.id,
          })
        : null;
    return { items: pageRows.map((row) => row.task), nextCursor };
  }

  async get(user: RequestUser, orgId: string, taskId: string): Promise<Task> {
    const record = await this.tasks.findById(this.supabase.forUser(user), orgId, taskId);
    if (record === null) throw notFound();
    return record.task;
  }

  async create(
    user: RequestUser,
    orgId: string,
    role: Role,
    input: CreateTaskRequest,
  ): Promise<Task> {
    const startedAt = performance.now();
    // The creator is the assignee unless the request says otherwise (null = unassigned).
    const assignedTo = input.assignedTo === undefined ? user.id : input.assignedTo;
    // Callers with only `tasks.write.own` may create tasks for themselves, nobody else (and not an
    // unassigned one: they could never change it afterwards).
    if (!can(capabilitiesFor(role), WRITE.all) && assignedTo !== user.id) {
      throw forbidden("You can only create tasks assigned to yourself.", "assignedTo");
    }
    const record = await this.tasks.create(this.supabase.forUser(user), orgId, user.id, {
      ...toWrite(input),
      title: input.title,
      assigned_to: assignedTo,
    });
    this.logOperation("task.create", user, orgId, record.task.id, startedAt);
    return record.task;
  }

  async update(
    user: RequestUser,
    orgId: string,
    role: Role,
    taskId: string,
    input: UpdateTaskRequest,
  ): Promise<Task> {
    const startedAt = performance.now();
    const client = this.supabase.forUser(user);
    const current = await this.tasks.findById(client, orgId, taskId);
    if (current === null) throw notFound();
    const capabilities = capabilitiesFor(role);
    this.assertCanWrite(capabilities, current, user);
    // A rep cannot hand their task to someone else, or unassign it (they would lose it).
    if (
      !can(capabilities, WRITE.all) &&
      input.assignedTo !== undefined &&
      input.assignedTo !== user.id
    ) {
      throw forbidden("You can only keep tasks assigned to yourself.", "assignedTo");
    }
    const record = await this.tasks.update(
      client,
      orgId,
      taskId,
      input.expectedVersion,
      toWrite(input),
    );
    this.logOperation("task.update", user, orgId, taskId, startedAt);
    return record.task;
  }

  /**
   * Marks a task completed (D-068). Deliberately thin: the RPC is authoritative for membership,
   * the assignee rule, archive state and the version check (one round trip, no TOCTOU), and writes
   * the audit row and SYSTEM activity atomically. Completing a completed task is a no-op.
   */
  complete(
    user: RequestUser,
    orgId: string,
    taskId: string,
    input: TaskVersionRequest,
  ): Promise<Task> {
    return this.changeStatus(user, orgId, taskId, "complete", input);
  }

  /** Mirror of {@link complete}: reopening an open task is a no-op. */
  reopen(
    user: RequestUser,
    orgId: string,
    taskId: string,
    input: TaskVersionRequest,
  ): Promise<Task> {
    return this.changeStatus(user, orgId, taskId, "reopen", input);
  }

  /**
   * Archive is a soft delete (and how a task is cancelled, D-067). Archiving an archived task is
   * idempotent: it returns the current record unchanged (200, no version bump) whatever
   * `expectedVersion` says. Otherwise it is a normal version-checked update.
   */
  archive(
    user: RequestUser,
    orgId: string,
    role: Role,
    taskId: string,
    input: TaskVersionRequest,
  ): Promise<Task> {
    return this.setArchived(user, orgId, role, taskId, input, true);
  }

  /** Mirror of {@link archive}: unarchiving an active task is an idempotent no-op. */
  unarchive(
    user: RequestUser,
    orgId: string,
    role: Role,
    taskId: string,
    input: TaskVersionRequest,
  ): Promise<Task> {
    return this.setArchived(user, orgId, role, taskId, input, false);
  }

  private async changeStatus(
    user: RequestUser,
    orgId: string,
    taskId: string,
    change: TaskStatusChange,
    input: TaskVersionRequest,
  ): Promise<Task> {
    const startedAt = performance.now();
    const { record, changed } = await this.tasks.changeStatus(
      this.supabase.forUser(user),
      orgId,
      taskId,
      change,
      input.expectedVersion,
    );
    this.logger.info(
      {
        operation: `task.${change}`,
        organizationId: orgId,
        userId: user.id,
        taskId,
        changed,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Task status changed",
    );
    return record.task;
  }

  private async setArchived(
    user: RequestUser,
    orgId: string,
    role: Role,
    taskId: string,
    input: TaskVersionRequest,
    archived: boolean,
  ): Promise<Task> {
    const startedAt = performance.now();
    const client = this.supabase.forUser(user);
    const current = await this.tasks.findById(client, orgId, taskId);
    if (current === null) throw notFound();
    this.assertCanWrite(capabilitiesFor(role), current, user);
    if ((current.task.archivedAt !== null) === archived) return current.task;

    const record = await this.tasks.update(client, orgId, taskId, input.expectedVersion, {
      archived_at: archived ? new Date().toISOString() : null,
    });
    this.logOperation(archived ? "task.archive" : "task.unarchive", user, orgId, taskId, startedAt);
    return record.task;
  }

  /** `tasks.write.all`, or `tasks.write.own` on a task assigned to the caller (D-069); else 403. */
  private assertCanWrite(
    capabilities: readonly Capability[],
    current: TaskRecord,
    user: RequestUser,
  ): void {
    if (!canWriteOwned(capabilities, WRITE, current.task.assignedTo, user.id)) {
      throw forbidden("You can only change tasks assigned to you.");
    }
  }

  /** Only ids and the operation are logged: never the title or description. */
  private logOperation(
    operation: string,
    user: RequestUser,
    orgId: string,
    taskId: string,
    startedAt: number,
  ): void {
    this.logger.info(
      {
        operation,
        organizationId: orgId,
        userId: user.id,
        taskId,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Task changed",
    );
  }
}

/**
 * Request fields -> database columns. Only keys the client actually sent are copied (an omitted
 * key means "unchanged"; `null` means "clear"); `expectedVersion` is never a column.
 */
function toWrite(input: Omit<UpdateTaskRequest, "expectedVersion"> | CreateTaskRequest): TaskWrite {
  const write: TaskWrite = {};
  if (input.title !== undefined) write.title = input.title;
  if (input.description !== undefined) write.description = input.description;
  if (input.priority !== undefined) write.priority = input.priority;
  if (input.dueAt !== undefined) write.due_at = input.dueAt;
  if (input.assignedTo !== undefined) write.assigned_to = input.assignedTo;
  if (input.companyId !== undefined) write.company_id = input.companyId;
  if (input.contactId !== undefined) write.contact_id = input.contactId;
  if (input.dealId !== undefined) write.deal_id = input.dealId;
  return write;
}
