import type { ExecutionContext } from "@nestjs/common";
import { Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Response } from "express";
import { DomainError } from "../common/errors/domain-error.js";
import type { RequestUser } from "../auth/request-user.js";
import { RATE_LIMIT_KEY } from "./rate-limit.decorator.js";
import type { RateLimitWindow } from "./rate-limit.decorator.js";
import { RateLimitService } from "./rate-limit.service.js";

interface GuardRequest {
  user?: Pick<RequestUser, "id">;
  ip?: string;
  method?: string;
  route?: { path?: string };
}

/**
 * Global rate-limit guard (CRM-056): enforces `@RateLimit` windows, passes everything else.
 * Keys are per-user-per-route when authenticated, per-IP-per-route otherwise, so no guard
 * ordering with `AuthGuard` is needed — a 429-before-401 for token-less hammering is correct
 * behavior. Denials carry the `Retry-After` header and Problem Details `RATE_LIMITED`.
 */
@Injectable()
export class RateLimitGuard {
  constructor(
    private readonly reflector: Reflector,
    private readonly limits: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const window = this.reflector.getAllAndOverride<RateLimitWindow | undefined>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (window === undefined) return true;
    const request = context.switchToHttp().getRequest<GuardRequest>();
    const subject =
      typeof request.user?.id === "string"
        ? `user:${request.user.id}`
        : `ip:${request.ip ?? "unknown"}`;
    const label = `${request.method ?? "???"} ${request.route?.path ?? "unknown"}`;
    const verdict = await this.limits.check(`rl:${label}:${subject}`, window);
    if (verdict.allowed) return true;
    context
      .switchToHttp()
      .getResponse<Response>()
      .setHeader("Retry-After", String(verdict.retryAfterSec));
    throw new DomainError("RATE_LIMITED", {
      detail: `Rate limit exceeded (${String(window.limit)} requests per ${String(window.windowSec)} seconds).`,
    });
  }
}
