import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type { Member, Role } from "@atlas/contracts";
import type { NameIdCursor } from "../common/pagination/cursor.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import { toRole } from "../organizations/membership/membership.repository.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

/** PostgREST returns microsecond offsets; the API contract is ISO 8601 UTC. */
function toIso(value: string): string {
  return new Date(value).toISOString();
}

interface MemberRow {
  user_id: string;
  display_name: string;
  // Nullable in the database; the generated function type cannot express that.
  avatar_url: string | null;
  role: string;
  joined_at: string;
}

function toMember(row: MemberRow): Member {
  return {
    userId: row.user_id,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    role: toRole(row.role),
    joinedAt: toIso(row.joined_at),
  };
}

/**
 * All Supabase access for members, through the caller's user-scoped client. Reads rely on RLS
 * (co-members only); writes go through the `change_member_role` / `remove_member` RPCs, which
 * enforce the owner rules in the database (D-034).
 */
@Injectable()
export class MembersRepository {
  constructor(private readonly logger: PinoLogger) {}

  /**
   * Keyset page ordered by `(display_name, user_id)`, via the `list_members` SQL function: PostgREST
   * cannot order or filter a parent table by an embedded column, so the keyset comparison lives in
   * SQL. Returns up to `limit` rows (the service asks for one extra to detect a next page).
   */
  async list(
    client: UserSupabaseClient,
    orgId: string,
    limit: number,
    after: NameIdCursor | undefined,
  ): Promise<Member[]> {
    const { data, error } = await client.rpc("list_members", {
      p_org_id: orgId,
      p_limit: limit,
      ...(after === undefined ? {} : { p_after_name: after.name, p_after_id: after.id }),
    });
    if (error) throw mapPostgrestError(error, this.logger, "members.list");
    return data.map(toMember);
  }

  /** One member with their profile, or `null` if the caller cannot see such a membership. */
  async find(client: UserSupabaseClient, orgId: string, userId: string): Promise<Member | null> {
    const { data, error } = await client
      .from("organization_members")
      .select("user_id, role, created_at, profiles!inner(display_name, avatar_url)")
      .eq("organization_id", orgId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw mapPostgrestError(error, this.logger, "members.find");
    if (data === null) return null;
    return toMember({
      user_id: data.user_id,
      display_name: data.profiles.display_name,
      avatar_url: data.profiles.avatar_url,
      role: data.role,
      joined_at: data.created_at,
    });
  }

  async changeRole(
    client: UserSupabaseClient,
    orgId: string,
    userId: string,
    role: Role,
  ): Promise<void> {
    const { error } = await client.rpc("change_member_role", {
      p_org_id: orgId,
      p_user_id: userId,
      p_role: role,
    });
    if (error) throw mapPostgrestError(error, this.logger, "members.change_role");
  }

  async remove(client: UserSupabaseClient, orgId: string, userId: string): Promise<void> {
    const { error } = await client.rpc("remove_member", { p_org_id: orgId, p_user_id: userId });
    if (error) throw mapPostgrestError(error, this.logger, "members.remove");
  }
}
