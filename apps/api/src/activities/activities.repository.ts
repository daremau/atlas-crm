import { Injectable } from "@nestjs/common";
import type { PostgrestError } from "@supabase/supabase-js";
import { PinoLogger } from "nestjs-pino";
import { ACTIVITY_TYPES, activityMetadataSchema } from "@atlas/contracts";
import type { Activity, ActivityType } from "@atlas/contracts";
import type { Database } from "@atlas/database-types";
import { DomainError } from "../common/errors/domain-error.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

type ActivityRow = Database["public"]["Tables"]["activities"]["Row"];

/** PostgREST returns microsecond offsets; the API contract is ISO 8601 UTC. */
function toIso(value: string): string {
  return new Date(value).toISOString();
}

function toType(value: string): ActivityType {
  const type = ACTIVITY_TYPES.find((candidate) => candidate === value);
  if (type === undefined) throw new Error(`Unexpected activity type "${value}"`);
  return type;
}

/**
 * An activity plus the database's own `occurred_at` at full precision. The keyset cursor needs it
 * (a JS Date would truncate to milliseconds and skip or repeat rows that share one).
 */
export interface ActivityRecord {
  activity: Activity;
  occurredAtRaw: string;
}

function toRecord(row: ActivityRow): ActivityRecord {
  return {
    activity: {
      id: row.id,
      type: toType(row.type),
      body: row.body,
      // Parsed, not cast: a SYSTEM row with metadata the contract does not know is a bug to see.
      metadata: row.metadata === null ? null : activityMetadataSchema.parse(row.metadata),
      occurredAt: toIso(row.occurred_at),
      createdAt: toIso(row.created_at),
      actorId: row.actor_id,
      companyId: row.company_id,
      contactId: row.contact_id,
      dealId: row.deal_id,
    },
    occurredAtRaw: row.occurred_at,
  };
}

/** Columns a client may insert, in database names. `organization_id` is added by the repository. */
export interface ActivityWrite {
  actor_id: string;
  type: string;
  body: string;
  occurred_at?: string;
  company_id?: string;
  contact_id?: string;
  deal_id?: string;
}

export interface ActivityListFilters {
  /** Previous page's last position, both parts or nothing. */
  after: { occurredAt: string; id: string } | undefined;
  /** Exactly one of the three is set (the contract enforces it). */
  dealId: string | undefined;
  companyId: string | undefined;
  contactId: string | undefined;
  type: ActivityType | undefined;
}

// Constraint names from supabase/migrations/*_activities.sql.
const COMPANY_FK = "activities_company_fkey";
const CONTACT_FK = "activities_contact_fkey";
const DEAL_FK = "activities_deal_fkey";

/**
 * All Supabase access for activities, through the caller's user-scoped client (D-043). Every
 * statement also filters on the route's organization id explicitly (D-046).
 */
@Injectable()
export class ActivitiesRepository {
  constructor(private readonly logger: PinoLogger) {}

  /** Up to `limit` rows, newest first (the service asks for one extra to detect a next page). */
  async list(
    client: UserSupabaseClient,
    orgId: string,
    limit: number,
    filters: ActivityListFilters,
  ): Promise<ActivityRecord[]> {
    let query = client.from("activities").select("*").eq("organization_id", orgId);
    if (filters.dealId !== undefined) query = query.eq("deal_id", filters.dealId);
    if (filters.companyId !== undefined) query = query.eq("company_id", filters.companyId);
    if (filters.contactId !== undefined) query = query.eq("contact_id", filters.contactId);
    if (filters.type !== undefined) query = query.eq("type", filters.type);
    if (filters.after !== undefined) {
      // Both parts come from a cursor the contract schema validated (ISO timestamp + uuid), so
      // they contain no filter syntax characters.
      const { occurredAt, id } = filters.after;
      query = query.or(
        `occurred_at.lt.${occurredAt},and(occurred_at.eq.${occurredAt},id.lt.${id})`,
      );
    }
    const { data, error } = await query
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);
    if (error) throw this.mapError(error, "activities.list");
    return data.map(toRecord);
  }

  async create(
    client: UserSupabaseClient,
    orgId: string,
    values: ActivityWrite,
  ): Promise<ActivityRecord> {
    const { data, error } = await client
      .from("activities")
      .insert({ ...values, organization_id: orgId })
      .select("*")
      .single();
    if (error) throw this.mapError(error, "activities.create");
    return toRecord(data);
  }

  /**
   * Constraint violations with a stable API code, mapped by constraint name. The FK checks run as
   * the table owner, so another tenant's row and a nonexistent one give the same answer. An RLS
   * refusal is a 403, a check violation a 400; never a raw database error.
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
    }
    if (error.code === "23514") {
      return new DomainError("VALIDATION_FAILED", {
        detail: "The activity is not valid.",
        cause: error,
      });
    }
    if (error.code === "42501" && error.message.includes("row-level security")) {
      return new DomainError("FORBIDDEN", { cause: error });
    }
    return mapPostgrestError(error, this.logger, operation);
  }
}
