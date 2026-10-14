import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type { Organization } from "@atlas/contracts";
import { ROLES } from "@atlas/contracts";
import type { NameIdCursor } from "../common/pagination/cursor.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

/** Columns selected for an organization plus the caller's membership (embedded, inner-joined). */
const ORG_WITH_ROLE = "id, name, slug, created_at, organization_members!inner(role)" as const;

interface OrgRow {
  id: string;
  name: string;
  slug: string;
  created_at: string;
  organization_members: { role: string }[];
}

function toRole(value: string): Organization["role"] {
  const role = ROLES.find((candidate) => candidate === value);
  if (role === undefined) throw new Error(`Unexpected organization role "${value}"`);
  return role;
}

/** PostgREST returns microsecond offsets; the API contract is ISO 8601 UTC. */
function toIso(value: string): string {
  return new Date(value).toISOString();
}

function toOrganization(row: OrgRow): Organization {
  const membership = row.organization_members[0];
  if (membership === undefined) throw new Error("Organization row has no membership");
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    role: toRole(membership.role),
    createdAt: toIso(row.created_at),
  };
}

/** Quotes a value for use inside a PostgREST `or=(...)` filter (`\` and `"` escaped). */
function quoteFilterValue(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/**
 * All Supabase access for organizations. Every call goes through the caller's user-scoped client,
 * so RLS limits results to organizations the caller belongs to.
 */
@Injectable()
export class OrganizationsRepository {
  constructor(private readonly logger: PinoLogger) {}

  /**
   * Keyset page ordered by `(name, id)`. Returns up to `limit` rows; the service asks for one
   * extra row to learn whether another page exists.
   */
  async listForUser(
    client: UserSupabaseClient,
    userId: string,
    limit: number,
    after: NameIdCursor | undefined,
  ): Promise<Organization[]> {
    let query = client
      .from("organizations")
      .select(ORG_WITH_ROLE)
      // Explicit even though RLS already hides other members' rows: CRM-012 widens that policy.
      .eq("organization_members.user_id", userId)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .limit(limit);
    if (after !== undefined) {
      const name = quoteFilterValue(after.name);
      query = query.or(`name.gt.${name},and(name.eq.${name},id.gt.${after.id})`);
    }
    const { data, error } = await query;
    if (error) throw mapPostgrestError(error, this.logger, "organizations.list");
    return data.map(toOrganization);
  }

  /** `null` when the organization does not exist or the caller is not a member (same answer). */
  async findForUser(
    client: UserSupabaseClient,
    userId: string,
    orgId: string,
  ): Promise<Organization | null> {
    const { data, error } = await client
      .from("organizations")
      .select(ORG_WITH_ROLE)
      .eq("id", orgId)
      .eq("organization_members.user_id", userId)
      .maybeSingle();
    if (error) throw mapPostgrestError(error, this.logger, "organizations.find");
    return data === null ? null : toOrganization(data);
  }

  /** Atomic org + OWNER membership creation (D-002) via the `create_organization` RPC. */
  async create(client: UserSupabaseClient, name: string, slug: string): Promise<Organization> {
    const { data, error } = await client.rpc("create_organization", {
      p_name: name,
      p_slug: slug,
    });
    if (error) throw mapPostgrestError(error, this.logger, "organizations.create");
    return {
      id: data.id,
      name: data.name,
      slug: data.slug,
      // The RPC makes the caller the OWNER and nothing else.
      role: "OWNER",
      createdAt: toIso(data.created_at),
    };
  }
}
