import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type { AuditListQuery, AuditPage } from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import {
  decodeCreatedAtIdCursor,
  encodeCreatedAtIdCursor,
  AuditRepository,
} from "./audit.repository.js";

/**
 * Audit application logic. Authorization is already done by the guards (`audit.read`, held by
 * OWNER/ADMIN/MANAGER); the service owns cursor rules and logging. It never builds HTTP
 * responses, and no audit payload is ever logged.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly audit: AuditRepository,
    private readonly logger: PinoLogger,
  ) {}

  async list(user: RequestUser, orgId: string, query: AuditListQuery): Promise<AuditPage> {
    const after = query.cursor === undefined ? undefined : decodeCreatedAtIdCursor(query.cursor);
    // One extra row tells us whether another page exists.
    const rows = await this.audit.list(
      this.supabase.forUser(user),
      orgId,
      query.limit + 1,
      query,
      after,
    );
    const pageRows = rows.slice(0, query.limit);
    const last = pageRows.at(-1);
    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? encodeCreatedAtIdCursor({ createdAt: last.createdAtRaw, id: last.event.id })
        : null;
    this.logger.debug(
      {
        operation: "audit.list",
        organizationId: orgId,
        userId: user.id,
        limit: query.limit,
        count: pageRows.length,
      },
      "Audit events listed",
    );
    return { items: pageRows.map((row) => row.event), nextCursor };
  }
}
