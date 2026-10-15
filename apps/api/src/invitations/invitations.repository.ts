import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type { AcceptInvitationResponse, InvitationPreview, Role } from "@atlas/contracts";
import type { CreatedAtIdCursor } from "../common/pagination/cursor.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import { toRole } from "../organizations/membership/membership.repository.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";

/** PostgREST returns microsecond offsets; the API contract is ISO 8601 UTC. */
function toIso(value: string): string {
  return new Date(value).toISOString();
}

/** A pending invitation row. `createdAtRaw` keeps full precision for keyset cursors. */
export interface InvitationRecord {
  id: string;
  email: string;
  role: Role;
  invitedBy: { userId: string; displayName: string } | null;
  expiresAt: string;
  createdAt: string;
  createdAtRaw: string;
}

interface ListRow {
  id: string;
  email: string;
  role: string;
  // Nullable in the database; the generated function type cannot express that.
  invited_by: string | null;
  invited_by_name: string | null;
  expires_at: string;
  created_at: string;
}

function toRecord(row: ListRow): InvitationRecord {
  return {
    id: row.id,
    email: row.email,
    role: toRole(row.role),
    invitedBy:
      row.invited_by === null
        ? null
        : { userId: row.invited_by, displayName: row.invited_by_name ?? "Former member" },
    expiresAt: toIso(row.expires_at),
    createdAt: toIso(row.created_at),
    createdAtRaw: row.created_at,
  };
}

const PREVIEW_STATUSES = ["pending", "expired", "accepted", "revoked"] as const;

/**
 * All Supabase access for invitations, through the caller's user-scoped client. Reads rely on RLS
 * (organization managers only); every write is a security-definer RPC that authorizes the caller
 * in the database. Token hashes go in, never raw tokens, and are never returned or logged.
 */
@Injectable()
export class InvitationsRepository {
  constructor(private readonly logger: PinoLogger) {}

  /** Returns the new invitation WITHOUT the token hash, which stays inside this class's RPC call. */
  async create(
    client: UserSupabaseClient,
    orgId: string,
    email: string,
    role: Role,
    tokenHash: string,
  ): Promise<InvitationRecord> {
    const { data, error } = await client.rpc("create_invitation", {
      p_org_id: orgId,
      p_email: email,
      p_role: role,
      p_token_hash: tokenHash,
    });
    if (error) throw mapPostgrestError(error, this.logger, "invitations.create");
    const inviter =
      data.invited_by === null ? null : await this.displayName(client, data.invited_by);
    return toRecord({
      id: data.id,
      email: data.email,
      role: data.role,
      invited_by: data.invited_by,
      invited_by_name: inviter,
      expires_at: data.expires_at,
      created_at: data.created_at,
    });
  }

  private async displayName(client: UserSupabaseClient, userId: string): Promise<string | null> {
    const { data, error } = await client
      .from("profiles")
      .select("display_name")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw mapPostgrestError(error, this.logger, "invitations.inviter_name");
    return data?.display_name ?? null;
  }

  /** Up to `limit` pending invitations, newest first (service asks for one extra row). */
  async listPending(
    client: UserSupabaseClient,
    orgId: string,
    limit: number,
    after: CreatedAtIdCursor | undefined,
  ): Promise<InvitationRecord[]> {
    const { data, error } = await client.rpc("list_invitations", {
      p_org_id: orgId,
      p_limit: limit,
      ...(after === undefined ? {} : { p_after_created_at: after.createdAt, p_after_id: after.id }),
    });
    if (error) throw mapPostgrestError(error, this.logger, "invitations.list");
    return data.map(toRecord);
  }

  async revoke(client: UserSupabaseClient, orgId: string, invitationId: string): Promise<void> {
    const { error } = await client.rpc("revoke_invitation", {
      p_org_id: orgId,
      p_invitation_id: invitationId,
    });
    if (error) throw mapPostgrestError(error, this.logger, "invitations.revoke");
  }

  /** `null` for an unknown token. */
  async preview(client: UserSupabaseClient, tokenHash: string): Promise<InvitationPreview | null> {
    const { data, error } = await client.rpc("get_invitation_preview", { p_token_hash: tokenHash });
    if (error) throw mapPostgrestError(error, this.logger, "invitations.preview");
    const row = data[0];
    if (row === undefined) return null;
    const status = PREVIEW_STATUSES.find((candidate) => candidate === row.status);
    if (status === undefined) throw new Error(`Unexpected invitation status "${row.status}"`);
    return {
      organizationName: row.organization_name,
      role: toRole(row.role),
      // The inviter may have left the organization or deleted their account.
      inviterName: row.inviter_name,
      expiresAt: toIso(row.expires_at),
      status,
    };
  }

  async accept(client: UserSupabaseClient, tokenHash: string): Promise<AcceptInvitationResponse> {
    const { data, error } = await client.rpc("accept_invitation", { p_token_hash: tokenHash });
    if (error) throw mapPostgrestError(error, this.logger, "invitations.accept");
    const row = data[0];
    if (row === undefined) throw new Error("accept_invitation returned no row");
    return { organizationId: row.organization_id, role: toRole(row.role) };
  }
}
