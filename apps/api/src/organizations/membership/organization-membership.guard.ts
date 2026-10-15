import { Inject, Injectable } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { DomainError } from "../../common/errors/domain-error.js";
import { SupabaseClientFactory } from "../../supabase/supabase-client.factory.js";
import { MembershipRepository } from "./membership.repository.js";

const orgIdSchema = z.uuid();

/**
 * Guards every `:orgId` route (D-005): validates the id, loads the caller's membership with their
 * user-scoped client and attaches `req.membership`. A caller who is not a member gets exactly the
 * 404 an unknown organization gets (D-025, D-032), so existence is never confirmed.
 *
 * Runs after the global `AuthGuard`, so `req.user` is set.
 */
@Injectable()
export class OrganizationMembershipGuard implements CanActivate {
  constructor(
    @Inject(SupabaseClientFactory) private readonly supabase: SupabaseClientFactory,
    @Inject(MembershipRepository) private readonly memberships: MembershipRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const user = req.user;
    if (user === undefined) throw new DomainError("AUTH_REQUIRED");

    const parsed = orgIdSchema.safeParse(req.params["orgId"]);
    if (!parsed.success) {
      throw new DomainError("VALIDATION_FAILED", {
        errors: [{ path: "orgId", message: "The organization id is not valid." }],
      });
    }
    const orgId = parsed.data;

    const role = await this.memberships.findRole(this.supabase.forUser(user), orgId, user.id);
    if (role === null) {
      throw new DomainError("NOT_FOUND", { detail: "Organization not found." });
    }
    req.membership = { organizationId: orgId, role };
    return true;
  }
}
