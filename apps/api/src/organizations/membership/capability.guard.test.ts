import "reflect-metadata";
import { Reflector } from "@nestjs/core";
import type { ExecutionContext } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import type { Role } from "@atlas/contracts";
import { DomainError } from "../../common/errors/domain-error.js";
import { CapabilityGuard } from "./capability.guard.js";
import { REQUIRED_CAPABILITY_KEY } from "./require-capability.decorator.js";

const guarded = (): void => undefined;
const undeclared = (): void => undefined;
Reflect.defineMetadata(REQUIRED_CAPABILITY_KEY, "members.manage", guarded);

function context(handler: () => void, role: Role | undefined): ExecutionContext {
  const req = { membership: role === undefined ? undefined : { organizationId: "o", role } };
  return {
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

const guard = new CapabilityGuard(new Reflector());

describe("CapabilityGuard fails closed", () => {
  it("allows a role holding the capability", () => {
    expect(guard.canActivate(context(guarded, "ADMIN"))).toBe(true);
  });

  it("refuses a role lacking the capability with FORBIDDEN", () => {
    expect(() => guard.canActivate(context(guarded, "MANAGER"))).toThrow(DomainError);
  });

  it("refuses an :orgId handler that declares no capability", () => {
    expect(() => guard.canActivate(context(undeclared, "OWNER"))).toThrow(DomainError);
  });

  it("refuses a request without a membership", () => {
    expect(() => guard.canActivate(context(guarded, undefined))).toThrow(DomainError);
  });
});
