import type { ExecutionContext } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClientFactory } from "../../supabase/supabase-client.factory.js";
import type { MembershipRepository } from "./membership.repository.js";
import { OrganizationMembershipGuard } from "./organization-membership.guard.js";

const ORG = "11111111-1111-4111-8111-111111111111";

function context(req: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function guard(findRole: (orgId: string, userId: string) => Promise<string | null>) {
  const supabase = { forUser: vi.fn((user: unknown) => ({ user })) } as unknown as {
    forUser: SupabaseClientFactory["forUser"];
  };
  const memberships = {
    findRole: vi.fn((_client: unknown, orgId: string, userId: string) => findRole(orgId, userId)),
  } as unknown as MembershipRepository;
  return new OrganizationMembershipGuard(supabase as unknown as SupabaseClientFactory, memberships);
}

describe("OrganizationMembershipGuard", () => {
  it("rejects a request without a user before touching the database", async () => {
    const findRole = vi.fn(() => Promise.resolve("OWNER"));
    const g = guard(findRole);
    await expect(g.canActivate(context({ params: { orgId: ORG } }))).rejects.toMatchObject({
      code: "AUTH_REQUIRED",
    });
    expect(findRole).not.toHaveBeenCalled();
  });

  it("rejects a malformed org id without touching the database", async () => {
    const findRole = vi.fn(() => Promise.resolve("OWNER"));
    const g = guard(findRole);
    await expect(
      g.canActivate(context({ user: { id: "u" }, params: { orgId: "nope" } })),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    expect(findRole).not.toHaveBeenCalled();
  });

  it("answers 404 for a non-member, hiding existence", async () => {
    const g = guard(() => Promise.resolve(null));
    await expect(
      g.canActivate(context({ user: { id: "u" }, params: { orgId: ORG } })),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("attaches the membership for a member", async () => {
    const g = guard(() => Promise.resolve("MANAGER"));
    const req: { user: unknown; params: unknown; membership?: unknown } = {
      user: { id: "u" },
      params: { orgId: ORG },
    };
    await expect(g.canActivate(context(req))).resolves.toBe(true);
    expect(req.membership).toEqual({ organizationId: ORG, role: "MANAGER" });
  });
});
