import "reflect-metadata";
import { Reflector } from "@nestjs/core";
import type { ExecutionContext } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { DomainError } from "../common/errors/domain-error.js";
import { RATE_LIMIT_KEY } from "./rate-limit.decorator.js";
import type { RateLimitWindow } from "./rate-limit.decorator.js";
import { RateLimitGuard } from "./rate-limit.guard.js";
import type { RateLimitService } from "./rate-limit.service.js";

const CLASS_WINDOW: RateLimitWindow = { limit: 2, windowSec: 60 };
const HANDLER_WINDOW: RateLimitWindow = { limit: 1, windowSec: 3600 };

/** Handler functions with metadata applied exactly as the decorators apply it. */
function stubHandler(meta?: RateLimitWindow): () => string {
  const fn = (): string => "ok";
  if (meta !== undefined) Reflect.defineMetadata(RATE_LIMIT_KEY, meta, fn);
  return fn;
}

const stubClassWithMetadata: object = {};
Reflect.defineMetadata(RATE_LIMIT_KEY, CLASS_WINDOW, stubClassWithMetadata);
const plainClass: object = {};

function contextFor(
  classTarget: object,
  handler: () => unknown,
  req: unknown,
): {
  context: ExecutionContext;
  headers: Record<string, string>;
} {
  const headers: Record<string, string> = {};
  const context = {
    getHandler: () => handler,
    getClass: () => classTarget,
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({
        setHeader: (name: string, value: string) => {
          headers[name] = value;
        },
      }),
    }),
  } as unknown as ExecutionContext;
  return { context, headers };
}

function serviceAllowing(): {
  service: RateLimitService;
  check: (
    key: string,
    window: RateLimitWindow,
  ) => Promise<{ allowed: boolean; retryAfterSec: number }>;
} {
  const check = (): Promise<{ allowed: boolean; retryAfterSec: number }> =>
    Promise.resolve({ allowed: true, retryAfterSec: 0 });
  const checkMock = vi.fn(check);
  return { service: { check: checkMock } as unknown as RateLimitService, check: checkMock };
}

describe("RateLimitGuard", () => {
  it("passes routes without metadata and never touches Redis", async () => {
    const { service, check } = serviceAllowing();
    const guard = new RateLimitGuard(new Reflector(), service);
    const { context } = contextFor(plainClass, stubHandler(), {
      method: "GET",
      route: {},
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(check).not.toHaveBeenCalled();
  });

  it("keys class-level windows by user, method and route", async () => {
    const { service, check } = serviceAllowing();
    const guard = new RateLimitGuard(new Reflector(), service);
    const { context } = contextFor(stubClassWithMetadata, stubHandler(), {
      method: "GET",
      route: { path: "/api/v1/organizations/:orgId/search" },
      user: { id: "user-1" },
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(check).toHaveBeenCalledExactlyOnceWith(
      "rl:GET /api/v1/organizations/:orgId/search:user:user-1",
      CLASS_WINDOW,
    );
  });

  it("prefers handler metadata over class metadata and falls back to IP", async () => {
    const { service, check } = serviceAllowing();
    const guard = new RateLimitGuard(new Reflector(), service);
    const { context } = contextFor(stubClassWithMetadata, stubHandler(HANDLER_WINDOW), {
      method: "POST",
      route: { path: "/x" },
      ip: "10.0.0.1",
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(check).toHaveBeenCalledExactlyOnceWith("rl:POST /x:ip:10.0.0.1", HANDLER_WINDOW);
  });

  it("labels anonymous requests without an IP as unknown", async () => {
    const { service, check } = serviceAllowing();
    const guard = new RateLimitGuard(new Reflector(), service);
    const { context } = contextFor(stubClassWithMetadata, stubHandler(HANDLER_WINDOW), {
      method: "POST",
      route: { path: "/x" },
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(check).toHaveBeenCalledExactlyOnceWith("rl:POST /x:ip:unknown", HANDLER_WINDOW);
  });

  it("sets Retry-After and throws RATE_LIMITED on exceed", async () => {
    const check = vi.fn((): Promise<{ allowed: boolean; retryAfterSec: number }> =>
      Promise.resolve({ allowed: false, retryAfterSec: 42 }),
    );
    const service = { check } as unknown as RateLimitService;
    const guard = new RateLimitGuard(new Reflector(), service);
    const { context, headers } = contextFor(stubClassWithMetadata, stubHandler(), {
      method: "GET",
      route: { path: "/x" },
      user: { id: "user-1" },
    });
    const failure = await guard.canActivate(context).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(DomainError);
    expect((failure as DomainError).code).toBe("RATE_LIMITED");
    expect(headers).toEqual({ "Retry-After": "42" });
  });
});
