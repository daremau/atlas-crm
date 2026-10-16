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
const anyOf = (): void => undefined;
const emptyList = (): void => undefined;
const managersOrAuditors = (): void => undefined;
Reflect.defineMetadata(REQUIRED_CAPABILITY_KEY, "members.manage", guarded);
Reflect.defineMetadata(REQUIRED_CAPABILITY_KEY, ["deals.write.all", "deals.write.own"], anyOf);
Reflect.defineMetadata(REQUIRED_CAPABILITY_KEY, [], emptyList);
Reflect.defineMetadata(
  REQUIRED_CAPABILITY_KEY,
  ["members.manage", "audit.read"],
  managersOrAuditors,
);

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

describe("CapabilityGuard with an any-of list (D-054)", () => {
  it("admits a role holding any one of the capabilities", () => {
    // MANAGER holds only deals.write.all, SALES_REP only deals.write.own, OWNER both.
    for (const role of ["OWNER", "ADMIN", "MANAGER", "SALES_REP"] as const) {
      expect(guard.canActivate(context(anyOf, role)), role).toBe(true);
    }
  });

  it("refuses a role holding none of them", () => {
    // SALES_REP holds neither members.manage nor audit.read; MANAGER holds audit.read.
    expect(guard.canActivate(context(managersOrAuditors, "MANAGER"))).toBe(true);
    expect(() => guard.canActivate(context(managersOrAuditors, "SALES_REP"))).toThrow(DomainError);
  });

  it("refuses a request without a membership", () => {
    expect(() => guard.canActivate(context(anyOf, undefined))).toThrow(DomainError);
  });

  it("fails closed on an empty list", () => {
    expect(() => guard.canActivate(context(emptyList, "OWNER"))).toThrow(DomainError);
  });
});
