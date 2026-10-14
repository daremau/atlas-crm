import { createParamDecorator } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { DomainError } from "../common/errors/domain-error.js";
import type { RequestUser } from "./request-user.js";

/** Injects the authenticated user set by `AuthGuard`. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestUser => {
    const { user } = ctx.switchToHttp().getRequest<Request>();
    if (user === undefined) {
      // A handler used @CurrentUser() on a @Public() route: a programming error, not a client error.
      throw new DomainError("AUTH_REQUIRED");
    }
    return user;
  },
);
