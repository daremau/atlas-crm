import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import type { Member, Page, PageQuery, Role } from "@atlas/contracts";
import type { RequestUser } from "../auth/request-user.js";
import { DomainError } from "../common/errors/domain-error.js";
import { decodeNameIdCursor, encodeNameIdCursor } from "../common/pagination/cursor.js";
import { MembershipRepository } from "../organizations/membership/membership.repository.js";
import { SupabaseClientFactory } from "../supabase/supabase-client.factory.js";
import { MembersRepository } from "./members.repository.js";

function notFound(): DomainError {
  return new DomainError("NOT_FOUND", { detail: "Member not found." });
}

@Injectable()
export class MembersService {
  constructor(
    private readonly supabase: SupabaseClientFactory,
    private readonly members: MembersRepository,
    private readonly memberships: MembershipRepository,
    private readonly logger: PinoLogger,
  ) {}

  async list(user: RequestUser, orgId: string, query: PageQuery): Promise<Page<Member>> {
    const after = query.cursor === undefined ? undefined : decodeNameIdCursor(query.cursor);
    // One extra row tells us whether another page exists.
    const rows = await this.members.list(
      this.supabase.forUser(user),
      orgId,
      query.limit + 1,
      after,
    );
    const items = rows.slice(0, query.limit);
    const last = items.at(-1);
    const nextCursor =
      rows.length > query.limit && last !== undefined
        ? encodeNameIdCursor({ name: last.displayName, id: last.userId })
        : null;
    return { items, nextCursor };
  }

  async changeRole(
    user: RequestUser,
    orgId: string,
    targetUserId: string,
    role: Role,
  ): Promise<Member> {
    const startedAt = performance.now();
    const client = this.supabase.forUser(user);
    const fromRole = await this.memberships.findRole(client, orgId, targetUserId);
    if (fromRole === null) throw notFound();

    // The RPC re-checks every rule (capability, owner rules, last owner) inside the database.
    await this.members.changeRole(client, orgId, targetUserId, role);

    const member = await this.members.find(client, orgId, targetUserId);
    if (member === null) throw notFound();
    this.logger.info(
      {
        operation: "member.role_change",
        organizationId: orgId,
        userId: user.id,
        targetUserId,
        fromRole,
        toRole: role,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Member role changed",
    );
    return member;
  }

  async remove(user: RequestUser, orgId: string, targetUserId: string): Promise<void> {
    const startedAt = performance.now();
    const client = this.supabase.forUser(user);
    const fromRole = await this.memberships.findRole(client, orgId, targetUserId);
    if (fromRole === null) throw notFound();

    await this.members.remove(client, orgId, targetUserId);

    this.logger.info(
      {
        operation: "member.remove",
        organizationId: orgId,
        userId: user.id,
        targetUserId,
        fromRole,
        durationMs: Math.round(performance.now() - startedAt),
      },
      "Member removed",
    );
  }
}
