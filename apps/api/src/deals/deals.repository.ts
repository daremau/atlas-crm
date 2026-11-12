import { Injectable } from "@nestjs/common";
import type { PostgrestError } from "@supabase/supabase-js";
import { PinoLogger } from "nestjs-pino";
import { STAGE_TYPES } from "@atlas/contracts";
import type { Deal } from "@atlas/contracts";
import type { Database } from "@atlas/database-types";
import { DomainError } from "../common/errors/domain-error.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

type DealInsert = Database["public"]["Tables"]["deals"]["Insert"];
type DealUpdate = Database["public"]["Tables"]["deals"]["Update"];

/** PostgREST returns microsecond offsets; the API contract is ISO 8601 UTC. */
function toIso(value: string): string {
  return new Date(value).toISOString();
}

function toStageType(value: string): Deal["stage"]["type"] {
  const type = STAGE_TYPES.find((candidate) => candidate === value);
  if (type === undefined) throw new Error(`Unexpected stage type "${value}"`);
  return type;
}

/**
 * A deal row joined with the names the API embeds. Both `list_deals` and the embedded single-row
 * selects are normalised to this shape (the generated RPC type calls every column non-null, which
 * is wrong for the optional ones, hence the explicit nullability).
 */
interface DealRowShape {
  id: string;
  company_id: string | null;
  primary_contact_id: string | null;
  owner_id: string | null;
  pipeline_id: string;
  pipeline_stage_id: string;
  name: string;
  description: string | null;
  /** Money as exact decimal text (D-053): selected with `value::text`, never a JS number. */
  value: string;
  currency: string;
  expected_close_date: string | null;
  closed_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  company_name: string | null;
  company_archived_at: string | null;
  contact_full_name: string | null;
  contact_archived_at: string | null;
  pipeline_name: string;
  stage_name: string;
  stage_type: string;
}

/**
 * A deal plus the database's own timestamps at full precision. Keyset cursors need them (a JS Date
 * would truncate to milliseconds and skip or repeat rows that share one).
 */
export interface DealRecord {
  deal: Deal;
  createdAtRaw: string;
  updatedAtRaw: string;
}

function toRecord(row: DealRowShape): DealRecord {
  return {
    deal: {
      id: row.id,
      name: row.name,
      description: row.description,
      value: row.value,
      currency: row.currency,
      expectedCloseDate: row.expected_close_date,
      closedAt: row.closed_at === null ? null : toIso(row.closed_at),
      companyId: row.company_id,
      company:
        row.company_id !== null && row.company_name !== null
          ? {
              id: row.company_id,
              name: row.company_name,
              archived: row.company_archived_at !== null,
            }
          : null,
      primaryContactId: row.primary_contact_id,
      primaryContact:
        row.primary_contact_id !== null && row.contact_full_name !== null
          ? {
              id: row.primary_contact_id,
              fullName: row.contact_full_name,
              archived: row.contact_archived_at !== null,
            }
          : null,
      ownerId: row.owner_id,
      pipelineId: row.pipeline_id,
      pipeline: { id: row.pipeline_id, name: row.pipeline_name },
      stageId: row.pipeline_stage_id,
      stage: {
        id: row.pipeline_stage_id,
        name: row.stage_name,
        type: toStageType(row.stage_type),
      },
      version: row.version,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
      archivedAt: row.archived_at === null ? null : toIso(row.archived_at),
    },
    createdAtRaw: row.created_at,
    updatedAtRaw: row.updated_at,
  };
}

/**
 * Single-row selects embed the joined names through the composite FKs. `value::text` makes
 * PostgREST return the exact numeric text instead of a JSON number (D-053).
 */
const SELECT_WITH_JOINS =
  "id, company_id, primary_contact_id, owner_id, pipeline_id, pipeline_stage_id, name, description, value::text, currency, expected_close_date, closed_at, version, created_at, updated_at, archived_at, company:companies!deals_company_fkey(name, archived_at), contact:contacts!deals_primary_contact_fkey(full_name, archived_at), pipeline:pipelines!deals_pipeline_fkey(name), stage:pipeline_stages!deals_stage_fkey(name, type)";

interface EmbeddedRow extends Omit<
  DealRowShape,
  | "company_name"
  | "company_archived_at"
  | "contact_full_name"
  | "contact_archived_at"
  | "pipeline_name"
  | "stage_name"
  | "stage_type"
> {
  company: { name: string; archived_at: string | null } | null;
  contact: { full_name: string | null; archived_at: string | null } | null;
  pipeline: { name: string };
  stage: { name: string; type: string };
}

function fromEmbedded({ company, contact, pipeline, stage, ...row }: EmbeddedRow): DealRecord {
  return toRecord({
    ...row,
    company_name: company?.name ?? null,
    company_archived_at: company?.archived_at ?? null,
    contact_full_name: contact?.full_name ?? null,
    contact_archived_at: contact?.archived_at ?? null,
    pipeline_name: pipeline.name,
    stage_name: stage.name,
    stage_type: stage.type,
  });
}

/** Fields a client may write on create, in database column names (undefined = leave unchanged). */
export interface DealWrite {
  company_id?: string | null;
  primary_contact_id?: string | null;
  owner_id?: string | null;
  name?: string;
  description?: string | null;
  /** Decimal string, already validated by the contract schema (D-053). */
  value?: string;
  currency?: string;
  expected_close_date?: string | null;
  archived_at?: string | null;
}

/** The initial placement of a new deal (D-052): the only time a client chooses it. */
export interface DealPlacement {
  pipelineId: string;
  stageId: string;
}

export interface DealListFilters {
  sort: "name" | "created_at" | "updated_at" | "value";
  dir: "asc" | "desc";
  /** Previous page's last sort value and id, both or neither. */
  after: { value: string; id: string } | undefined;
  pipelineId: string | undefined;
  stageId: string | undefined;
  status: "open" | "won" | "lost" | "all";
  ownerId: string | undefined;
  companyId: string | undefined;
  contactId: string | undefined;
  archived: "active" | "archived" | "all";
  q: string | undefined;
  /** Normalized decimal strings (D-053); PostgREST casts them to numeric exactly. */
  minValue: string | undefined;
  maxValue: string | undefined;
  /** `YYYY-MM-DD` dates for the expected-close-date bounds. */
  closeFrom: string | undefined;
  closeTo: string | undefined;
}

// Constraint names from supabase/migrations/*_deals.sql.
const COMPANY_FK = "deals_company_fkey";
const CONTACT_FK = "deals_primary_contact_fkey";
const OWNER_FK = "deals_owner_fkey";
const PIPELINE_FK = "deals_pipeline_fkey";
const STAGE_FK = "deals_stage_fkey";

/**
 * The generated types describe `numeric` columns as `number`, because PostgREST normally returns
 * and accepts JSON numbers. Money never travels that way (D-053): requests carry the validated
 * decimal string, which PostgREST casts to numeric exactly. This is the one place the types are
 * bridged, and it only retypes the payload; it never converts the amount.
 */
function asInsertPayload(payload: object): DealInsert {
  return payload as DealInsert;
}

function asUpdatePayload(payload: DealWrite): DealUpdate {
  return payload as unknown as DealUpdate;
}

/**
 * All Supabase access for deals, through the caller's user-scoped client (D-043). Every statement
 * also filters on the route's organization id explicitly (D-046). Mirrors ContactsRepository.
 */
@Injectable()
export class DealsRepository {
  constructor(private readonly logger: PinoLogger) {}

  /** Up to `limit` rows (the service asks for one extra to detect a next page). */
  async list(
    client: UserSupabaseClient,
    orgId: string,
    limit: number,
    filters: DealListFilters,
  ): Promise<DealRecord[]> {
    // `exactOptionalPropertyTypes`: leave undefined arguments out instead of passing undefined.
    const { data, error } = await client.rpc("list_deals", {
      p_org_id: orgId,
      p_limit: limit,
      p_sort: filters.sort,
      p_dir: filters.dir,
      p_status: filters.status,
      p_archived: filters.archived,
      ...(filters.after === undefined
        ? {}
        : { p_after_value: filters.after.value, p_after_id: filters.after.id }),
      ...(filters.pipelineId === undefined ? {} : { p_pipeline_id: filters.pipelineId }),
      ...(filters.stageId === undefined ? {} : { p_stage_id: filters.stageId }),
      ...(filters.ownerId === undefined ? {} : { p_owner_id: filters.ownerId }),
      ...(filters.companyId === undefined ? {} : { p_company_id: filters.companyId }),
      ...(filters.contactId === undefined ? {} : { p_contact_id: filters.contactId }),
      ...(filters.q === undefined ? {} : { p_q: filters.q }),
      // D-053 bridge (as for the write payloads below): the generated types describe numeric
      // params as `number`, but the validated decimal string is what travels; PostgREST casts it
      // to numeric exactly, so precision is never at risk.
      ...(filters.minValue === undefined
        ? {}
        : { p_min_value: filters.minValue as unknown as number }),
      ...(filters.maxValue === undefined
        ? {}
        : { p_max_value: filters.maxValue as unknown as number }),
      ...(filters.closeFrom === undefined ? {} : { p_close_from: filters.closeFrom }),
      ...(filters.closeTo === undefined ? {} : { p_close_to: filters.closeTo }),
    });
    if (error) throw this.mapError(error, "deals.list");
    return data.map((row: DealRowShape) => toRecord(row));
  }

  /** `null` when the deal does not exist in THIS organization (or RLS hides it). */
  async findById(
    client: UserSupabaseClient,
    orgId: string,
    dealId: string,
  ): Promise<DealRecord | null> {
    const { data, error } = await client
      .from("deals")
      .select(SELECT_WITH_JOINS)
      .eq("organization_id", orgId)
      .eq("id", dealId)
      .maybeSingle();
    if (error) throw this.mapError(error, "deals.get");
    return data === null ? null : fromEmbedded(data);
  }

  /**
   * Resolves where a new deal goes: the requested pipeline (or the organization's default) and the
   * requested stage (or the pipeline's first OPEN stage by position). Looking both up through the
   * caller's client, filtered by the route's organization, gives a precise 422 for a pipeline or
   * stage that is missing, belongs to another organization, or is not part of the pipeline; the
   * composite foreign keys remain the backstop.
   */
  async resolvePlacement(
    client: UserSupabaseClient,
    orgId: string,
    requested: { pipelineId: string | undefined; stageId: string | undefined },
  ): Promise<DealPlacement> {
    const pipelines = client.from("pipelines").select("id").eq("organization_id", orgId);
    const { data: pipeline, error: pipelineError } = await (
      requested.pipelineId === undefined
        ? pipelines.eq("is_default", true)
        : pipelines.eq("id", requested.pipelineId)
    ).maybeSingle();
    if (pipelineError) throw this.mapError(pipelineError, "deals.resolvePipeline");
    if (pipeline === null) throw this.pipelineNotFound();

    const stages = client
      .from("pipeline_stages")
      .select("id")
      .eq("organization_id", orgId)
      .eq("pipeline_id", pipeline.id);
    const { data: stage, error: stageError } = await (
      requested.stageId === undefined
        ? stages.eq("type", "OPEN").order("position", { ascending: true }).limit(1)
        : stages.eq("id", requested.stageId)
    ).maybeSingle();
    if (stageError) throw this.mapError(stageError, "deals.resolveStage");
    if (stage === null) throw this.stageNotInPipeline();
    return { pipelineId: pipeline.id, stageId: stage.id };
  }

  async create(
    client: UserSupabaseClient,
    orgId: string,
    values: DealWrite,
    placement: DealPlacement,
  ): Promise<DealRecord> {
    const { data, error } = await client
      .from("deals")
      // organization_id comes from the route (guard-verified), never from the request body.
      .insert(
        asInsertPayload({
          ...values,
          organization_id: orgId,
          pipeline_id: placement.pipelineId,
          pipeline_stage_id: placement.stageId,
        }),
      )
      .select(SELECT_WITH_JOINS)
      .single();
    if (error) throw this.mapError(error, "deals.create");
    return fromEmbedded(data);
  }

  /**
   * Version-checked update (D-044): `where id = $1 and organization_id = $2 and version = $3`.
   * Zero rows means the deal is gone/not ours (404) or changed first (409); a re-select tells the
   * two apart.
   */
  async update(
    client: UserSupabaseClient,
    orgId: string,
    dealId: string,
    expectedVersion: number,
    values: DealWrite,
  ): Promise<DealRecord> {
    const { data, error } = await client
      .from("deals")
      .update(asUpdatePayload(values))
      .eq("organization_id", orgId)
      .eq("id", dealId)
      .eq("version", expectedVersion)
      .select(SELECT_WITH_JOINS);
    if (error) throw this.mapError(error, "deals.update");
    const row = data[0];
    if (row !== undefined) return fromEmbedded(row);

    const current = await this.findById(client, orgId, dealId);
    if (current === null) {
      throw new DomainError("NOT_FOUND", { detail: "Deal not found." });
    }
    throw new DomainError("VERSION_CONFLICT", {
      detail: `This deal is now at version ${String(current.deal.version)}.`,
    });
  }

  /**
   * Calls `move_deal_to_stage` (D-057): the only way to change a stage. The RPC authorizes the
   * caller, checks the version and writes the deal, history, audit and outbox rows in one
   * transaction, raising a stable code (mapped here) when it refuses. The deal is then re-read
   * through the normal getter so there is a single mapping of the deal shape.
   */
  async moveToStage(
    client: UserSupabaseClient,
    orgId: string,
    dealId: string,
    toStageId: string,
    expectedVersion: number,
    requestId: string,
    traceparent: string | null,
  ): Promise<{ record: DealRecord; fromStageId: string; moved: boolean }> {
    const { data, error } = await client.rpc("move_deal_to_stage", {
      p_org_id: orgId,
      p_deal_id: dealId,
      p_to_stage_id: toStageId,
      p_expected_version: expectedVersion,
      p_request_id: requestId,
      // Generated RPC args are exact-optional: omit (don't null) to take the SQL default.
      ...(traceparent === null ? {} : { p_traceparent: traceparent }),
    });
    if (error) throw this.mapError(error, "deals.move");
    const result = data[0];
    if (result === undefined) {
      throw new Error("move_deal_to_stage returned no row");
    }
    const record = await this.findById(client, orgId, dealId);
    if (record === null) throw new DomainError("NOT_FOUND", { detail: "Deal not found." });
    return { record, fromStageId: result.out_from_stage_id, moved: result.out_moved };
  }

  private pipelineNotFound(): DomainError {
    return new DomainError("PIPELINE_NOT_FOUND", {
      detail: "That pipeline doesn't exist in this organization.",
      errors: [
        { path: "pipelineId", message: "That pipeline doesn't exist in this organization." },
      ],
    });
  }

  private stageNotInPipeline(): DomainError {
    return new DomainError("STAGE_NOT_IN_PIPELINE", {
      detail: "That stage doesn't belong to the pipeline.",
      errors: [{ path: "stageId", message: "That stage doesn't belong to the pipeline." }],
    });
  }

  /**
   * Constraint violations with a stable API code, mapped by constraint name so another foreign key
   * can never be mistaken for these. The FK checks run as the table owner, so another tenant's row
   * and a nonexistent one give the same answer (D-048). An RLS refusal (a race with a change of
   * ownership, since the service checks first) is a 403, never a raw database error.
   */
  private mapError(error: PostgrestError, operation: string): DomainError {
    const text = `${error.message} ${error.details}`;
    if (error.code === "23503" && text.includes(COMPANY_FK)) {
      return new DomainError("COMPANY_NOT_FOUND", {
        detail: "That company doesn't exist in this organization.",
        errors: [
          { path: "companyId", message: "That company doesn't exist in this organization." },
        ],
        cause: error,
      });
    }
    if (error.code === "23503" && text.includes(CONTACT_FK)) {
      return new DomainError("CONTACT_NOT_FOUND", {
        detail: "That contact doesn't exist in this organization.",
        errors: [
          {
            path: "primaryContactId",
            message: "That contact doesn't exist in this organization.",
          },
        ],
        cause: error,
      });
    }
    if (error.code === "23503" && text.includes(OWNER_FK)) {
      return new DomainError("OWNER_NOT_MEMBER", {
        errors: [{ path: "ownerId", message: "The owner must be a member of this organization." }],
        cause: error,
      });
    }
    if (error.code === "23503" && text.includes(PIPELINE_FK)) {
      return new DomainError("PIPELINE_NOT_FOUND", {
        detail: "That pipeline doesn't exist in this organization.",
        errors: [
          { path: "pipelineId", message: "That pipeline doesn't exist in this organization." },
        ],
        cause: error,
      });
    }
    if (error.code === "23503" && text.includes(STAGE_FK)) {
      return new DomainError("STAGE_NOT_IN_PIPELINE", {
        detail: "That stage doesn't belong to the pipeline.",
        errors: [{ path: "stageId", message: "That stage doesn't belong to the pipeline." }],
        cause: error,
      });
    }
    if (error.code === "42501" && error.message.includes("row-level security")) {
      return new DomainError("FORBIDDEN", { cause: error });
    }
    return mapPostgrestError(error, this.logger, operation);
  }
}
