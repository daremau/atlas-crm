import { Injectable } from "@nestjs/common";
import type { PostgrestError } from "@supabase/supabase-js";
import { PinoLogger } from "nestjs-pino";
import type { Company } from "@atlas/contracts";
import type { Database } from "@atlas/database-types";
import { DomainError } from "../common/errors/domain-error.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

type CompanyRow = Database["public"]["Tables"]["companies"]["Row"];
type CompanyUpdate = Database["public"]["Tables"]["companies"]["Update"];

/** PostgREST returns microsecond offsets; the API contract is ISO 8601 UTC. */
function toIso(value: string): string {
  return new Date(value).toISOString();
}

/**
 * A company plus the database's own timestamps at full precision. Keyset cursors need those
 * (a JS Date would truncate to milliseconds and skip or repeat rows that share one).
 */
export interface CompanyRecord {
  company: Company;
  createdAtRaw: string;
  updatedAtRaw: string;
}

function toRecord(row: CompanyRow): CompanyRecord {
  return {
    company: {
      id: row.id,
      ownerId: row.owner_id,
      name: row.name,
      domain: row.domain,
      website: row.website,
      phone: row.phone,
      industry: row.industry,
      description: row.description,
      version: row.version,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
      archivedAt: row.archived_at === null ? null : toIso(row.archived_at),
    },
    createdAtRaw: row.created_at,
    updatedAtRaw: row.updated_at,
  };
}

/** Fields a client may write, in database column names (undefined = leave unchanged). */
export interface CompanyWrite {
  owner_id?: string | null;
  name?: string;
  domain?: string | null;
  website?: string | null;
  phone?: string | null;
  industry?: string | null;
  description?: string | null;
  archived_at?: string | null;
}

export interface CompanyListFilters {
  sort: "name" | "created_at" | "updated_at";
  dir: "asc" | "desc";
  /** Previous page's last sort value and id, both or neither. */
  after: { value: string; id: string } | undefined;
  ownerId: string | undefined;
  industry: string | undefined;
  archived: "active" | "archived" | "all";
  q: string | undefined;
}

// Constraint names from supabase/migrations/*_companies.sql.
const DOMAIN_UNIQUE = "companies_org_domain_active_key";
const OWNER_FK = "companies_owner_fkey";

/**
 * All Supabase access for companies, through the caller's user-scoped client (D-043): reads and
 * writes are plain table calls and RLS plus the column grants are the safety net. Every statement
 * ALSO filters on the route's organization id explicitly, so correctness never depends on RLS
 * alone. Copy this class's shape for contacts, deals and tasks.
 */
@Injectable()
export class CompaniesRepository {
  constructor(private readonly logger: PinoLogger) {}

  /** Up to `limit` rows (the service asks for one extra to detect a next page). */
  async list(
    client: UserSupabaseClient,
    orgId: string,
    limit: number,
    filters: CompanyListFilters,
  ): Promise<CompanyRecord[]> {
    // `exactOptionalPropertyTypes`: leave undefined arguments out instead of passing undefined.
    const { data, error } = await client.rpc("list_companies", {
      p_org_id: orgId,
      p_limit: limit,
      p_sort: filters.sort,
      p_dir: filters.dir,
      p_archived: filters.archived,
      ...(filters.after === undefined
        ? {}
        : { p_after_value: filters.after.value, p_after_id: filters.after.id }),
      ...(filters.ownerId === undefined ? {} : { p_owner_id: filters.ownerId }),
      ...(filters.industry === undefined ? {} : { p_industry: filters.industry }),
      ...(filters.q === undefined ? {} : { p_q: filters.q }),
    });
    if (error) throw this.mapError(error, "companies.list");
    return data.map(toRecord);
  }

  /** `null` when the company does not exist in THIS organization (or RLS hides it). */
  async findById(
    client: UserSupabaseClient,
    orgId: string,
    companyId: string,
  ): Promise<CompanyRecord | null> {
    const { data, error } = await client
      .from("companies")
      .select("*")
      .eq("organization_id", orgId)
      .eq("id", companyId)
      .maybeSingle();
    if (error) throw this.mapError(error, "companies.get");
    return data === null ? null : toRecord(data);
  }

  async create(
    client: UserSupabaseClient,
    orgId: string,
    values: CompanyWrite & { name: string },
  ): Promise<CompanyRecord> {
    const { data, error } = await client
      .from("companies")
      // organization_id comes from the route (guard-verified), never from the request body.
      .insert({ ...values, organization_id: orgId })
      .select("*")
      .single();
    if (error) throw this.mapError(error, "companies.create");
    return toRecord(data);
  }

  /**
   * Version-checked update (D-044): `where id = $1 and organization_id = $2 and version = $3`.
   * Zero rows means either the company is gone/not ours (404) or somebody changed it first (409);
   * a re-select tells the two apart.
   */
  async update(
    client: UserSupabaseClient,
    orgId: string,
    companyId: string,
    expectedVersion: number,
    values: CompanyWrite,
  ): Promise<CompanyRecord> {
    const patch: CompanyUpdate = { ...values };
    const { data, error } = await client
      .from("companies")
      .update(patch)
      .eq("organization_id", orgId)
      .eq("id", companyId)
      .eq("version", expectedVersion)
      .select("*");
    if (error) throw this.mapError(error, "companies.update");
    const row = data[0];
    if (row !== undefined) return toRecord(row);

    const current = await this.findById(client, orgId, companyId);
    if (current === null) {
      throw new DomainError("NOT_FOUND", { detail: "Company not found." });
    }
    throw new DomainError("VERSION_CONFLICT", {
      detail: `This company is now at version ${String(current.company.version)}.`,
    });
  }

  /**
   * Postgres constraint violations that have a stable API code. Mapped here, by constraint name,
   * so another unique index or foreign key can never be mistaken for these. Everything else goes
   * through the shared mapper (logged, then a generic 500).
   */
  private mapError(error: PostgrestError, operation: string): DomainError {
    const text = `${error.message} ${error.details}`;
    if (error.code === "23505" && text.includes(DOMAIN_UNIQUE)) {
      return new DomainError("COMPANY_DOMAIN_TAKEN", {
        detail: "Another active company in this organization already uses that domain.",
        errors: [{ path: "domain", message: "This domain is already used by another company." }],
        cause: error,
      });
    }
    if (error.code === "23503" && text.includes(OWNER_FK)) {
      return new DomainError("OWNER_NOT_MEMBER", {
        errors: [{ path: "ownerId", message: "The owner must be a member of this organization." }],
        cause: error,
      });
    }
    return mapPostgrestError(error, this.logger, operation);
  }
}
