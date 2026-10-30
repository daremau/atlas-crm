import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { auditEventSchema } from "@atlas/contracts";
import type { AuditEvent, AuditListQuery } from "@atlas/contracts";
import type { Json } from "@atlas/database-types";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeCreatedAtIdCursor, encodeCreatedAtIdCursor } from "../common/pagination/cursor.js";
import type { CreatedAtIdCursor } from "../common/pagination/cursor.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";
import type { PostgrestError } from "@supabase/supabase-js";

/** An audit row plus the database's own timestamp at full precision (for the keyset cursor). */
export interface AuditRecord {
  event: AuditEvent;
  createdAtRaw: string;
}

function toRecord(row: {
  id: string;
  organization_id: string;
  actor_id: string | null;
  entity_type: string;
  entity_id: string;
  action: string;
  before_data: Json;
  after_data: Json;
  metadata: Json;
  created_at: string;
}): AuditRecord {
  // Rows we wrote ourselves; a shape we do not recognize is a bug to see, not to leak.
  const parsed = auditEventSchema.safeParse({
    id: row.id,
    organizationId: row.organization_id,
    actorId: row.actor_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    action: row.action,
    beforeData: row.before_data,
    afterData: row.after_data,
    metadata: row.metadata,
    createdAt: new Date(row.created_at).toISOString(),
  });
  if (!parsed.success) {
    throw new DomainError("INTERNAL_ERROR", {
      detail: "An audit event had an unexpected shape.",
    });
  }
  return { event: parsed.data, createdAtRaw: row.created_at };
}

/**
 * Audit reads through the caller's user-scoped client (D-043): the select policy restricts rows
 * to OWNER/ADMIN/MANAGER, mirroring `audit.read`. Every statement ALSO filters on the route's
 * organization id explicitly. Newest first on `(created_at desc, id desc)`.
 */
@Injectable()
export class AuditRepository {
  constructor(private readonly logger: PinoLogger) {}

  async list(
    client: UserSupabaseClient,
    orgId: string,
    limit: number,
    query: AuditListQuery,
    after: CreatedAtIdCursor | undefined,
  ): Promise<AuditRecord[]> {
    let select = client
      .from("audit_events")
      .select(
        "id, organization_id, actor_id, entity_type, entity_id, action, before_data, after_data, metadata, created_at",
      )
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);
    if (query.entityType !== undefined) select = select.eq("entity_type", query.entityType);
    if (query.action !== undefined) select = select.eq("action", query.action);
    if (query.actorId !== undefined) select = select.eq("actor_id", query.actorId);
    if (query.from !== undefined) select = select.gte("created_at", query.from);
    if (query.to !== undefined) select = select.lte("created_at", query.to);
    if (after !== undefined) {
      select = select.or(
        `created_at.lt.${after.createdAt},and(created_at.eq.${after.createdAt},id.lt.${after.id})`,
      );
    }
    const { data, error } = await select;
    if (error) throw this.mapError(error);
    return data.map(toRecord);
  }

  private mapError(error: PostgrestError): DomainError {
    return mapPostgrestError(error, this.logger, "audit.list");
  }
}

export { decodeCreatedAtIdCursor, encodeCreatedAtIdCursor };
