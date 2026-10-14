import { Inject, Injectable } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { hasCapability } from "@atlas/contracts";
import type { Capability } from "@atlas/contracts";
import { DomainError } from "../../common/errors/domain-error.js";
import { REQUIRED_CAPABILITY_KEY } from "./require-capability.decorator.js";

/**
 * Checks the handler's `@RequireCapability` against the caller's role from `req.membership`
 * (set by `OrganizationMembershipGuard`, which must run first). Fails closed: a handler without a
 * declared capability, or a request without a membership, is refused.
 */
@Injectable()
export class CapabilityGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.get<Capability | undefined>(
      REQUIRED_CAPABILITY_KEY,
      context.getHandler(),
    );
    const membership = context.switchToHttp().getRequest<Request>().membership;
    if (required === undefined || membership === undefined) {
      throw new DomainError("FORBIDDEN");
    }
    if (!hasCapability(membership.role, required)) {
      throw new DomainError("FORBIDDEN");
    }
    return true;
  }
}
