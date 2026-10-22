import { Injectable } from "@nestjs/common";
import type { PostgrestError } from "@supabase/supabase-js";
import { PinoLogger } from "nestjs-pino";
import { TASK_PRIORITIES, TASK_STATUSES } from "@atlas/contracts";
import type { Task, TaskPriority, TaskStatus } from "@atlas/contracts";
import { DomainError } from "../common/errors/domain-error.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

/** PostgREST returns microsecond offsets; the API contract is ISO 8601 UTC. */
function toIso(value: string): string {
  return new Date(value).toISOString();
}

function toPriority(value: string): TaskPriority {
  const priority = TASK_PRIORITIES.find((candidate) => candidate === value);
  if (priority === undefined) throw new Error(`Unexpected task priority "${value}"`);
  return priority;
}

function toStatus(value: string): TaskStatus {
  const status = TASK_STATUSES.find((candidate) => candidate === value);
  if (status === undefined) throw new Error(`Unexpected task status "${value}"`);
  return status;
}

/**
 * A task row joined with the names the API embeds. Both `list_tasks` and the embedded single-row
 * selects are normalised to this shape (the generated RPC type calls every column non-null, which
 * is wrong for the optional ones, hence the explicit nullability).
 */
interface TaskRowShape {
  id: string;
  company_id: string | null;
  contact_id: string | null;
  deal_id: string | null;
  assigned_to: string | null;
  created_by: string | null;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  due_at: string | null;
  completed_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  company_name: string | null;
  company_archived_at: string | null;
  contact_full_name: string | null;
  contact_archived_at: string | null;
  deal_name: string | null;
  deal_archived_at: string | null;
}

/**
 * A task plus the database's own timestamps at full precision. Keyset cursors need them (a JS Date
 * would truncate to milliseconds and skip or repeat rows that share one).
 */
export interface TaskRecord {
  task: Task;
  dueAtRaw: string | null;
  createdAtRaw: string;
  updatedAtRaw: string;
}

function toRecord(row: TaskRowShape): TaskRecord {
  return {
    task: {
      id: row.id,
      title: row.title,
      description: row.description,
      priority: toPriority(row.priority),
      status: toStatus(row.status),
      dueAt: row.due_at === null ? null : toIso(row.due_at),
      completedAt: row.completed_at === null ? null : toIso(row.completed_at),
      assignedTo: row.assigned_to,
      createdBy: row.created_by,
      companyId: row.company_id,
      company:
        row.company_id !== null && row.company_name !== null
          ? {
              id: row.company_id,
              name: row.company_name,
              archived: row.company_archived_at !== null,
            }
          : null,
      contactId: row.contact_id,
      contact:
        row.contact_id !== null && row.contact_full_name !== null
          ? {
              id: row.contact_id,
              fullName: row.contact_full_name,
              archived: row.contact_archived_at !== null,
            }
          : null,
      dealId: row.deal_id,
      deal:
        row.deal_id !== null && row.deal_name !== null
          ? { id: row.deal_id, name: row.deal_name, archived: row.deal_archived_at !== null }
          : null,
      version: row.version,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
      archivedAt: row.archived_at === null ? null : toIso(row.archived_at),
    },
    dueAtRaw: row.due_at,
    createdAtRaw: row.created_at,
    updatedAtRaw: row.updated_at,
  };
}

/** Single-row selects embed the linked records' names through the composite FKs. */
const SELECT_WITH_JOINS =
  "id, company_id, contact_id, deal_id, assigned_to, created_by, title, description, priority, status, due_at, completed_at, version, created_at, updated_at, archived_at, company:companies!tasks_company_fkey(name, archived_at), contact:contacts!tasks_contact_fkey(full_name, archived_at), deal:deals!tasks_deal_fkey(name, archived_at)";

interface EmbeddedRow extends Omit<
  TaskRowShape,
  | "company_name"
  | "company_archived_at"
  | "contact_full_name"
  | "contact_archived_at"
  | "deal_name"
  | "deal_archived_at"
> {
  company: { name: string; archived_at: string | null } | null;
  contact: { full_name: string | null; archived_at: string | null } | null;
  deal: { name: string; archived_at: string | null } | null;
}

function fromEmbedded({ company, contact, deal, ...row }: EmbeddedRow): TaskRecord {
  return toRecord({
    ...row,
    company_name: company?.name ?? null,
    company_archived_at: company?.archived_at ?? null,
    contact_full_name: contact?.full_name ?? null,
    contact_archived_at: contact?.archived_at ?? null,
    deal_name: deal?.name ?? null,
    deal_archived_at: deal?.archived_at ?? null,
  });
}

/** Fields a client may write, in database column names (undefined = leave unchanged). */
export interface TaskWrite {
  company_id?: string | null;
  contact_id?: string | null;
  deal_id?: string | null;
  assigned_to?: string | null;
  title?: string;
  description?: string | null;
  priority?: TaskPriority;
  due_at?: string | null;
  archived_at?: string | null;
}

export interface TaskListFilters {
  sort: "due_at" | "created_at" | "updated_at";
  dir: "asc" | "desc";
  /** Previous page's last sort value and id, both or neither. */
  after: { value: string; id: string } | undefined;
  /** A member id, or the literal `unassigned` for tasks without an assignee. */
  assignedTo: string | undefined;
  status: "open" | "completed" | "all";
  archived: "active" | "archived" | "all";
  dueBefore: string | undefined;
  dueAfter: string | undefined;
  overdue: boolean;
  companyId: string | undefined;
  contactId: string | undefined;
  dealId: string | undefined;
  q: string | undefined;
}

/** Which status RPC to call (D-068). */
export type TaskStatusChange = "complete" | "reopen";

const STATUS_RPC = {
  complete: "complete_task",
  reopen: "reopen_task",
} as const satisfies Record<TaskStatusChange, string>;

// Constraint names from supabase/migrations/*_tasks.sql.
const COMPANY_FK = "tasks_company_fkey";
const CONTACT_FK = "tasks_contact_fkey";
const DEAL_FK = "tasks_deal_fkey";
const ASSIGNEE_FK = "tasks_assignee_fkey";

/**
 * All Supabase access for tasks, through the caller's user-scoped client (D-043). Every statement
 * also filters on the route's organization id explicitly (D-046). Mirrors DealsRepository.
 */
@Injectable()
export class TasksRepository {
  constructor(private readonly logger: PinoLogger) {}

  /** Up to `limit` rows (the service asks for one extra to detect a next page). */
  async list(
    client: UserSupabaseClient,
    orgId: string,
    limit: number,
    filters: TaskListFilters,
  ): Promise<TaskRecord[]> {
    // `exactOptionalPropertyTypes`: leave undefined arguments out instead of passing undefined.
    const { data, error } = await client.rpc("list_tasks", {
      p_org_id: orgId,
      p_limit: limit,
      p_sort: filters.sort,
      p_dir: filters.dir,
      p_status: filters.status,
      p_archived: filters.archived,
      p_overdue: filters.overdue,
      p_unassigned: filters.assignedTo === "unassigned",
      ...(filters.after === undefined
        ? {}
        : { p_after_value: filters.after.value, p_after_id: filters.after.id }),
      ...(filters.assignedTo === undefined || filters.assignedTo === "unassigned"
        ? {}
        : { p_assigned_to: filters.assignedTo }),
      ...(filters.dueBefore === undefined ? {} : { p_due_before: filters.dueBefore }),
      ...(filters.dueAfter === undefined ? {} : { p_due_after: filters.dueAfter }),
      ...(filters.companyId === undefined ? {} : { p_company_id: filters.companyId }),
      ...(filters.contactId === undefined ? {} : { p_contact_id: filters.contactId }),
      ...(filters.dealId === undefined ? {} : { p_deal_id: filters.dealId }),
      ...(filters.q === undefined ? {} : { p_q: filters.q }),
    });
    if (error) throw this.mapError(error, "tasks.list");
    return data.map((row: TaskRowShape) => toRecord(row));
  }

  /** `null` when the task does not exist in THIS organization (or RLS hides it). */
  async findById(
    client: UserSupabaseClient,
    orgId: string,
    taskId: string,
  ): Promise<TaskRecord | null> {
    const { data, error } = await client
      .from("tasks")
      .select(SELECT_WITH_JOINS)
      .eq("organization_id", orgId)
      .eq("id", taskId)
      .maybeSingle();
    if (error) throw this.mapError(error, "tasks.get");
    return data === null ? null : fromEmbedded(data);
  }

  /** `created_by` is the verified caller (the insert policy checks it equals `auth.uid()`). */
  async create(
    client: UserSupabaseClient,
    orgId: string,
    createdBy: string,
    values: TaskWrite & { title: string },
  ): Promise<TaskRecord> {
    const { data, error } = await client
      .from("tasks")
      // organization_id comes from the route (guard-verified), never from the request body.
      .insert({ ...values, organization_id: orgId, created_by: createdBy })
      .select(SELECT_WITH_JOINS)
      .single();
    if (error) throw this.mapError(error, "tasks.create");
    return fromEmbedded(data);
  }

  /**
   * Version-checked update (D-044): `where id = $1 and organization_id = $2 and version = $3`.
   * Zero rows means the task is gone/not ours (404) or changed first (409); a re-select tells the
   * two apart.
   */
  async update(
    client: UserSupabaseClient,
    orgId: string,
    taskId: string,
    expectedVersion: number,
    values: TaskWrite,
  ): Promise<TaskRecord> {
    const { data, error } = await client
      .from("tasks")
      .update(values)
      .eq("organization_id", orgId)
      .eq("id", taskId)
      .eq("version", expectedVersion)
      .select(SELECT_WITH_JOINS);
    if (error) throw this.mapError(error, "tasks.update");
    const row = data[0];
    if (row !== undefined) return fromEmbedded(row);

    const current = await this.findById(client, orgId, taskId);
    if (current === null) {
      throw new DomainError("NOT_FOUND", { detail: "Task not found." });
    }
    throw new DomainError("VERSION_CONFLICT", {
      detail: `This task is now at version ${String(current.task.version)}.`,
    });
  }

  /**
   * Calls `complete_task` or `reopen_task` (D-068): the only way to change a status. The RPC
   * authorizes the caller, checks the version and writes the task, audit and (on completion) the
   * SYSTEM activity in one transaction, raising a stable code (mapped here) when it refuses. The
   * task is then re-read through the normal getter so there is a single mapping of the task shape.
   */
  async changeStatus(
    client: UserSupabaseClient,
    orgId: string,
    taskId: string,
    change: TaskStatusChange,
    expectedVersion: number,
  ): Promise<{ record: TaskRecord; changed: boolean }> {
    const { data, error } = await client.rpc(STATUS_RPC[change], {
      p_org_id: orgId,
      p_task_id: taskId,
      p_expected_version: expectedVersion,
    });
    if (error) throw this.mapError(error, `tasks.${change}`);
    const result = data[0];
    if (result === undefined) {
      throw new Error(`${STATUS_RPC[change]} returned no row`);
    }
    const record = await this.findById(client, orgId, taskId);
    if (record === null) throw new DomainError("NOT_FOUND", { detail: "Task not found." });
    return { record, changed: result.out_changed };
  }

  /**
   * Constraint violations with a stable API code, mapped by constraint name so another foreign key
   * can never be mistaken for these. The FK checks run as the table owner, so another tenant's row
   * and a nonexistent one give the same answer (D-048). An RLS refusal (a race with a change of
   * assignee, since the service checks first) is a 403, never a raw database error.
   */
  private mapError(error: PostgrestError, operation: string): DomainError {
    const text = `${error.message} ${error.details}`;
    if (error.code === "23503") {
      if (text.includes(COMPANY_FK)) {
        return new DomainError("COMPANY_NOT_FOUND", {
          detail: "That company doesn't exist in this organization.",
          errors: [
            { path: "companyId", message: "That company doesn't exist in this organization." },
          ],
          cause: error,
        });
      }
      if (text.includes(CONTACT_FK)) {
        return new DomainError("CONTACT_NOT_FOUND", {
          detail: "That contact doesn't exist in this organization.",
          errors: [
            { path: "contactId", message: "That contact doesn't exist in this organization." },
          ],
          cause: error,
        });
      }
      if (text.includes(DEAL_FK)) {
        return new DomainError("DEAL_NOT_FOUND", {
          detail: "That deal doesn't exist in this organization.",
          errors: [{ path: "dealId", message: "That deal doesn't exist in this organization." }],
          cause: error,
        });
      }
      if (text.includes(ASSIGNEE_FK)) {
        return new DomainError("ASSIGNEE_NOT_MEMBER", {
          detail: "The assignee must be a member of this organization.",
          errors: [
            { path: "assignedTo", message: "The assignee must be a member of this organization." },
          ],
          cause: error,
        });
      }
    }
    if (error.code === "42501" && error.message.includes("row-level security")) {
      return new DomainError("FORBIDDEN", { cause: error });
    }
    return mapPostgrestError(error, this.logger, operation);
  }
}
