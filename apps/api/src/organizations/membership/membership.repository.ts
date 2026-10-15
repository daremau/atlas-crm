import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { ROLES } from "@atlas/contracts";
import type { Role } from "@atlas/contracts";
import { mapPostgrestError } from "../../common/supabase/map-postgrest-error.js";
import type { UserSupabaseClient } from "../../supabase/supabase-client.factory.js";

export function toRole(value: string): Role {
  const role = ROLES.find((candidate) => candidate === value);
  if (role === undefined) throw new Error(`Unexpected organization role "${value}"`);
  return role;
}

/** Reads the caller's own membership through their user-scoped client (RLS applies). */
@Injectable()
export class MembershipRepository {
  constructor(private readonly logger: PinoLogger) {}

  /** The role of `userId` in `orgId`, or `null` when there is no membership visible to the caller. */
  async findRole(client: UserSupabaseClient, orgId: string, userId: string): Promise<Role | null> {
    const { data, error } = await client
      .from("organization_members")
      .select("role")
      .eq("organization_id", orgId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw mapPostgrestError(error, this.logger, "membership.find_role");
    return data === null ? null : toRole(data.role);
  }
}
