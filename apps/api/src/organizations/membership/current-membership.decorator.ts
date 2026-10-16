import { createParamDecorator } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import type { Role } from "@atlas/contracts";
import type { Request } from "express";
import { DomainError } from "../../common/errors/domain-error.js";

/** Injects the caller's verified membership of the route's organization (set by the guard). */
export const CurrentMembership = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): { organizationId: string; role: Role } => {
    const { membership } = ctx.switchToHttp().getRequest<Request>();
    if (membership === undefined) {
      // Used on a route without @OrgScoped(): a programming error. Fail closed.
      throw new DomainError("FORBIDDEN");
    }
    return membership;
  },
);
