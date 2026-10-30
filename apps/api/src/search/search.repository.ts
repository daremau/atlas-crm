import { Injectable } from "@nestjs/common";
import type { PostgrestError } from "@supabase/supabase-js";
import { PinoLogger } from "nestjs-pino";
import type { GlobalSearchCompany, GlobalSearchContact, GlobalSearchDeal } from "@atlas/contracts";
import { DomainError } from "../common/errors/domain-error.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

/**
 * Escape `LIKE` metacharacters exactly once: backslash first, then `%` and `_`. Mirrors the
 * escaping the `list_*` RPCs do in SQL (D-046), so `%`, `_` and `\` in the query are literal.
 * Exported for unit tests.
 */
export function escapeLikePattern(value: string): string {
  return `%${value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
}

/**
 * Global-search reads (CRM-030, D-072). Three lean, SQL-filtered, server-limited selects through
 * the caller's user-scoped client: RLS plus the column grants are the safety net, and every
 * statement ALSO filters on the route's organization id explicitly. Only active records are
 * returned (like the pickers), and only the columns the palette shows, so amounts, descriptions
 * and notes never leave the database for this endpoint.
 */
@Injectable()
export class SearchRepository {
  constructor(private readonly logger: PinoLogger) {}

  async searchCompanies(
    client: UserSupabaseClient,
    orgId: string,
    pattern: string,
    limit: number,
  ): Promise<GlobalSearchCompany[]> {
    const { data, error } = await client
      .from("companies")
      .select("id, name, domain")
      .eq("organization_id", orgId)
      .is("archived_at", null)
      .ilike("name", pattern)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .limit(limit);
    if (error) throw this.mapError(error, "search.companies");
    return data;
  }

  /**
   * Contacts match on the display name or the email. PostgREST `or()` splits on commas, so a
   * query containing one would corrupt a combined filter; two capped queries merged here (at most
   * `2 * limit` small rows, name matches first) keep every filter a plain `ilike`.
   */
  async searchContacts(
    client: UserSupabaseClient,
    orgId: string,
    pattern: string,
    limit: number,
  ): Promise<GlobalSearchContact[]> {
    const columns = "id, full_name, email";
    const [byName, byEmail] = await Promise.all([
      client
        .from("contacts")
        .select(columns)
        .eq("organization_id", orgId)
        .is("archived_at", null)
        .ilike("full_name", pattern)
        .order("full_name", { ascending: true })
        .order("id", { ascending: true })
        .limit(limit),
      client
        .from("contacts")
        .select(columns)
        .eq("organization_id", orgId)
        .is("archived_at", null)
        .ilike("normalized_email", pattern)
        .order("normalized_email", { ascending: true })
        .order("id", { ascending: true })
        .limit(limit),
    ]);
    if (byName.error) throw this.mapError(byName.error, "search.contacts");
    if (byEmail.error) throw this.mapError(byEmail.error, "search.contacts");
    const seen = new Set(byName.data.map((row) => row.id));
    const merged: GlobalSearchContact[] = [...byName.data.map(toContact)];
    for (const row of byEmail.data) {
      if (!seen.has(row.id)) merged.push(toContact(row));
    }
    return merged.slice(0, limit);
  }

  async searchDeals(
    client: UserSupabaseClient,
    orgId: string,
    pattern: string,
    limit: number,
  ): Promise<GlobalSearchDeal[]> {
    const { data, error } = await client
      .from("deals")
      .select("id, name")
      .eq("organization_id", orgId)
      .is("archived_at", null)
      .ilike("name", pattern)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .limit(limit);
    if (error) throw this.mapError(error, "search.deals");
    return data;
  }

  private mapError(error: PostgrestError, operation: string): DomainError {
    return mapPostgrestError(error, this.logger, operation);
  }
}

function toContact(row: {
  id: string;
  full_name: string | null;
  email: string | null;
}): GlobalSearchContact {
  // `full_name` is non-null in practice (the name check), but the generated type is nullable.
  return { id: row.id, fullName: row.full_name ?? "", email: row.email };
}
