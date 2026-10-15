import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type { CreateOrganizationRequest, Organization, Page, PageQuery } from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeNameIdCursor, encodeNameIdCursor } from "../common/pagination/cursor.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { OrganizationsRepository } from "./organizations.repository.js";

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly organizations: OrganizationsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async list(user: RequestUser, query: PageQuery): Promise<Page<Organization>> {
    const after = query.cursor === undefined ? undefined : decodeNameIdCursor(query.cursor);
    // Fetch one extra row: its presence is how we know there is a next page.
    const rows = await this.organizations.listForUser(
      this.supabase.forUser(user),
      user.id,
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

  async get(user: RequestUser, orgId: string): Promise<Organization> {
    const org = await this.organizations.findForUser(this.supabase.forUser(user), user.id, orgId);
    if (org === null) {
      // D-025: a non-member gets exactly the answer an unknown id gets, so existence is not leaked.
      throw new DomainError("NOT_FOUND", { detail: "Organization not found." });
    }
    return org;
  }

  async create(user: RequestUser, input: CreateOrganizationRequest): Promise<Organization> {
    const startedAt = performance.now();
    const org = await this.organizations.create(
      this.supabase.forUser(user),
      input.name,
      input.slug,
    );
    this.logger.info(
      {
        operation: "organization.create",
        organizationId: org.id,
        userId: user.id,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Organization created",
    );
    return org;
  }
}
