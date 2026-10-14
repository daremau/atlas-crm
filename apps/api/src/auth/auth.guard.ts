import { Inject, Injectable } from "@nestjs/common";
import type { CanActivate, ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { DomainError } from "../common/errors/domain-error.js";
import { IS_PUBLIC_KEY } from "./public.decorator.js";
import { JwtVerifier } from "./jwt-verifier.js";

/** Exactly `Bearer <token>`: scheme is case-insensitive, one token, no extra parts. */
export function parseBearer(header: string): string | null {
  const parts = header.split(" ");
  if (parts.length !== 2) return null;
  const [scheme, token] = parts;
  if (scheme?.toLowerCase() !== "bearer" || token === undefined || token === "") return null;
  return token;
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(JwtVerifier) private readonly verifier: JwtVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic === true) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers.authorization;
    if (header === undefined || header === "") {
      throw new DomainError("AUTH_REQUIRED");
    }
    const token = parseBearer(header);
    if (token === null) {
      throw new DomainError("AUTH_INVALID_TOKEN");
    }
    req.user = await this.verifier.verify(token);
    return true;
  }
}
