import { Injectable } from "@nestjs/common";
import type { Page, PageQuery, Pipeline } from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeNameIdCursor, encodeNameIdCursor } from "../common/pagination/cursor.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { PipelinesRepository } from "./pipelines.repository.js";

/** Read-only pipelines (D-050). Authorization (`organization.read`) is done by the guards. */
@Injectable()
export class PipelinesService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly pipelines: PipelinesRepository,
  ) {}

  async list(user: RequestUser, orgId: string, query: PageQuery): Promise<Page<Pipeline>> {
    const after = query.cursor === undefined ? undefined : decodeNameIdCursor(query.cursor);
    // One extra row tells us whether another page exists.
    const rows = await this.pipelines.list(
      this.supabase.forUser(user),
      orgId,
      query.limit + 1,
      after,
    );
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? encodeNameIdCursor({ name: last.name, id: last.id })
        : null;
    return { items, nextCursor };
  }

  async get(user: RequestUser, orgId: string, pipelineId: string): Promise<Pipeline> {
    const pipeline = await this.pipelines.findById(this.supabase.forUser(user), orgId, pipelineId);
    if (pipeline === null) throw new DomainError("NOT_FOUND", { detail: "Pipeline not found." });
    return pipeline;
  }
}
