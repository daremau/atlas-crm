import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type { Activity, ActivityListQuery, CreateActivityRequest, Page } from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { decodeOccurredAtIdCursor, encodeOccurredAtIdCursor } from "../common/pagination/cursor.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { ActivitiesRepository } from "./activities.repository.js";
import type { ActivityListFilters } from "./activities.repository.js";

/**
 * Activities application logic (D-061, D-062). Authorization is done by the guards
 * (`activities.read` / `activities.write`, held by every role); the actor is always the verified
 * caller, never a request field. Never logs the body.
 */
@Injectable()
export class ActivitiesService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly activities: ActivitiesRepository,
    private readonly logger: PinoLogger,
  ) {}

  async list(user: RequestUser, orgId: string, query: ActivityListQuery): Promise<Page<Activity>> {
    const filters: ActivityListFilters = {
      after: query.cursor === undefined ? undefined : decodeOccurredAtIdCursor(query.cursor),
      dealId: query.dealId,
      companyId: query.companyId,
      contactId: query.contactId,
      type: query.type,
    };
    // One extra row tells us whether another page exists.
    const rows = await this.activities.list(
      this.supabase.forUser(user),
      orgId,
      query.limit + 1,
      filters,
    );
    const pageRows = rows.slice(0, query.limit);
    const last = pageRows.at(-1);
    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? encodeOccurredAtIdCursor({ occurredAt: last.occurredAtRaw, id: last.activity.id })
        : null;
    return { items: pageRows.map((row) => row.activity), nextCursor };
  }

  async create(user: RequestUser, orgId: string, input: CreateActivityRequest): Promise<Activity> {
    const startedAt = performance.now();
    const record = await this.activities.create(this.supabase.forUser(user), orgId, {
      actor_id: user.id,
      type: input.type,
      body: input.body,
      ...(input.occurredAt === undefined ? {} : { occurred_at: input.occurredAt }),
      ...(input.companyId === undefined ? {} : { company_id: input.companyId }),
      ...(input.contactId === undefined ? {} : { contact_id: input.contactId }),
      ...(input.dealId === undefined ? {} : { deal_id: input.dealId }),
    });
    const { activity } = record;
    this.logger.info(
      {
        operation: "activities.create",
        organizationId: orgId,
        userId: user.id,
        activityId: activity.id,
        type: activity.type,
        ...(activity.dealId === null ? {} : { dealId: activity.dealId }),
        ...(activity.companyId === null ? {} : { companyId: activity.companyId }),
        ...(activity.contactId === null ? {} : { contactId: activity.contactId }),
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Activity logged",
    );
    return activity;
  }
}
