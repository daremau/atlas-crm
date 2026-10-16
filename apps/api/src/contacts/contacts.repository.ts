import { Injectable } from "@nestjs/common";
import type { PostgrestError } from "@supabase/supabase-js";
import { PinoLogger } from "nestjs-pino";
import type { Contact } from "@atlas/contracts";
import type { Database } from "@atlas/database-types";
import { DomainError } from "../common/errors/domain-error.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

type ContactUpdate = Database["public"]["Tables"]["contacts"]["Update"];

/** PostgREST returns microsecond offsets; the API contract is ISO 8601 UTC. */
function toIso(value: string): string {
  return new Date(value).toISOString();
}

/**
 * A contact row joined with its company's name and archive state. Both `list_contacts` and the
 * embedded single-row selects are normalised to this shape (the generated RPC type calls every
 * column non-null, which is wrong for the optional ones, hence the explicit nullability).
 */
interface ContactRowShape {
  id: string;
  company_id: string | null;
  owner_id: string | null;
  first_name: string | null;
  last_name: string | null;
  /** Generated, never null in practice (the name check); the generated types say nullable. */
  full_name: string | null;
  email: string | null;
  phone: string | null;
  job_title: string | null;
  notes: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  company_name: string | null;
  company_archived_at: string | null;
}

/**
 * A contact plus the database's own values at full precision. Keyset cursors need them (a JS Date
 * would truncate to milliseconds and skip or repeat rows that share one).
 */
export interface ContactRecord {
  contact: Contact;
  createdAtRaw: string;
  updatedAtRaw: string;
}

function toRecord(row: ContactRowShape): ContactRecord {
  return {
    contact: {
      id: row.id,
      companyId: row.company_id,
      company:
        row.company_id !== null && row.company_name !== null
          ? {
              id: row.company_id,
              name: row.company_name,
              archived: row.company_archived_at !== null,
            }
          : null,
      ownerId: row.owner_id,
      firstName: row.first_name,
      lastName: row.last_name,
      fullName: row.full_name ?? "",
      email: row.email,
      phone: row.phone,
      jobTitle: row.job_title,
      notes: row.notes,
      version: row.version,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
      archivedAt: row.archived_at === null ? null : toIso(row.archived_at),
    },
    createdAtRaw: row.created_at,
    updatedAtRaw: row.updated_at,
  };
}

/** Single-row selects embed the company through the composite FK. */
const SELECT_WITH_COMPANY = "*, company:companies!contacts_company_fkey(name, archived_at)";

interface EmbeddedRow extends Omit<ContactRowShape, "company_name" | "company_archived_at"> {
  company: { name: string; archived_at: string | null } | null;
}

function fromEmbedded({ company, ...row }: EmbeddedRow): ContactRecord {
  return toRecord({
    ...row,
    company_name: company?.name ?? null,
    company_archived_at: company?.archived_at ?? null,
  });
}

/** Fields a client may write, in database column names (undefined = leave unchanged). */
export interface ContactWrite {
  company_id?: string | null;
  owner_id?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  job_title?: string | null;
  notes?: string | null;
  archived_at?: string | null;
}

export interface ContactListFilters {
  sort: "name" | "created_at" | "updated_at";
  dir: "asc" | "desc";
  /** Previous page's last sort value and id, both or neither. */
  after: { value: string; id: string } | undefined;
  companyId: string | undefined;
  ownerId: string | undefined;
  archived: "active" | "archived" | "all";
  q: string | undefined;
}

// Constraint names from supabase/migrations/*_contacts.sql.
const EMAIL_UNIQUE = "contacts_org_email_active_key";
const COMPANY_FK = "contacts_company_fkey";
const OWNER_FK = "contacts_owner_fkey";
const NAME_CHECK = "contacts_name_present";

/**
 * All Supabase access for contacts, through the caller's user-scoped client (D-043). Every
 * statement also filters on the route's organization id explicitly (D-046). Mirrors
 * CompaniesRepository.
 */
@Injectable()
export class ContactsRepository {
  constructor(private readonly logger: PinoLogger) {}

  /** Up to `limit` rows (the service asks for one extra to detect a next page). */
  async list(
    client: UserSupabaseClient,
    orgId: string,
    limit: number,
    filters: ContactListFilters,
  ): Promise<ContactRecord[]> {
    // `exactOptionalPropertyTypes`: leave undefined arguments out instead of passing undefined.
    const { data, error } = await client.rpc("list_contacts", {
      p_org_id: orgId,
      p_limit: limit,
      p_sort: filters.sort,
      p_dir: filters.dir,
      p_archived: filters.archived,
      ...(filters.after === undefined
        ? {}
        : { p_after_value: filters.after.value, p_after_id: filters.after.id }),
      ...(filters.companyId === undefined ? {} : { p_company_id: filters.companyId }),
      ...(filters.ownerId === undefined ? {} : { p_owner_id: filters.ownerId }),
      ...(filters.q === undefined ? {} : { p_q: filters.q }),
    });
    if (error) throw this.mapError(error, "contacts.list");
    return data.map((row: ContactRowShape) => toRecord(row));
  }

  /** `null` when the contact does not exist in THIS organization (or RLS hides it). */
  async findById(
    client: UserSupabaseClient,
    orgId: string,
    contactId: string,
  ): Promise<ContactRecord | null> {
    const { data, error } = await client
      .from("contacts")
      .select(SELECT_WITH_COMPANY)
      .eq("organization_id", orgId)
      .eq("id", contactId)
      .maybeSingle();
    if (error) throw this.mapError(error, "contacts.get");
    return data === null ? null : fromEmbedded(data);
  }

  async create(
    client: UserSupabaseClient,
    orgId: string,
    values: ContactWrite,
  ): Promise<ContactRecord> {
    const { data, error } = await client
      .from("contacts")
      // organization_id comes from the route (guard-verified), never from the request body.
      .insert({ ...values, organization_id: orgId })
      .select(SELECT_WITH_COMPANY)
      .single();
    if (error) throw this.mapError(error, "contacts.create");
    return fromEmbedded(data);
  }

  /**
   * Version-checked update (D-044): `where id = $1 and organization_id = $2 and version = $3`.
   * Zero rows means the contact is gone/not ours (404) or changed first (409); a re-select tells
   * the two apart.
   */
  async update(
    client: UserSupabaseClient,
    orgId: string,
    contactId: string,
    expectedVersion: number,
    values: ContactWrite,
  ): Promise<ContactRecord> {
    const patch: ContactUpdate = { ...values };
    const { data, error } = await client
      .from("contacts")
      .update(patch)
      .eq("organization_id", orgId)
      .eq("id", contactId)
      .eq("version", expectedVersion)
      .select(SELECT_WITH_COMPANY);
    if (error) throw this.mapError(error, "contacts.update");
    const row = data[0];
    if (row !== undefined) return fromEmbedded(row);

    const current = await this.findById(client, orgId, contactId);
    if (current === null) {
      throw new DomainError("NOT_FOUND", { detail: "Contact not found." });
    }
    throw new DomainError("VERSION_CONFLICT", {
      detail: `This contact is now at version ${String(current.contact.version)}.`,
    });
  }

  /**
   * Constraint violations with a stable API code, mapped by constraint name so another unique
   * index or foreign key can never be mistaken for these. The company FK check runs as the table
   * owner, so another tenant's company and a nonexistent one give the same answer (D-048).
   */
  private mapError(error: PostgrestError, operation: string): DomainError {
    const text = `${error.message} ${error.details}`;
    if (error.code === "23505" && text.includes(EMAIL_UNIQUE)) {
      return new DomainError("CONTACT_EMAIL_TAKEN", {
        detail: "Another active contact in this organization already uses that email address.",
        errors: [{ path: "email", message: "This email is already used by another contact." }],
        cause: error,
      });
    }
    if (error.code === "23503" && text.includes(COMPANY_FK)) {
      return new DomainError("COMPANY_NOT_FOUND", {
        detail: "That company doesn't exist in this organization.",
        errors: [
          { path: "companyId", message: "That company doesn't exist in this organization." },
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
    if (error.code === "23514" && text.includes(NAME_CHECK)) {
      return new DomainError("VALIDATION_FAILED", {
        detail: "Enter a first or last name.",
        errors: [{ path: "firstName", message: "Enter a first or last name" }],
        cause: error,
      });
    }
    return mapPostgrestError(error, this.logger, operation);
  }
}
