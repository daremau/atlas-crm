import { adminCountRows, cleanupTestUsers, getAdminClient } from "@atlas/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenants, expectDomainError, expectPgError, PERMISSION_DENIED } from "./fixture.js";
import type { Tenants } from "./fixture.js";

let t: Tenants;

beforeAll(async () => {
  t = await createTenants();
});

afterAll(async () => {
  await cleanupTestUsers();
});

async function roleOf(orgId: string, userId: string): Promise<string | undefined> {
  const res = await getAdminClient()
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", userId)
    .maybeSingle();
  return res.data?.role;
}

describe("organization_members: tenant isolation straight through PostgREST + RLS", () => {
  it("positive control: members of A see all three A memberships", async () => {
    for (const user of [t.a, t.adminA, t.managerA]) {
      const res = await user.client
        .from("organization_members")
        .select("user_id")
        .eq("organization_id", t.orgA.id);
      expect(res.error).toBeNull();
      expect(res.data).toHaveLength(3);
    }
  });

  it("B selecting A's memberships gets 0 rows", async () => {
    const res = await t.b.client
      .from("organization_members")
      .select("*")
      .eq("organization_id", t.orgA.id);
    expect(res.error).toBeNull();
    expect(res.data).toEqual([]);
  });

  it("B cannot insert themself into org A (42501)", async () => {
    const res = await t.b.client
      .from("organization_members")
      .insert({ organization_id: t.orgA.id, user_id: t.b.id, role: "OWNER" });
    expectPgError(res, PERMISSION_DENIED);
    expect(await roleOf(t.orgA.id, t.b.id)).toBeUndefined();
  });

  it("B cannot change the role of A's membership (42501)", async () => {
    const res = await t.b.client
      .from("organization_members")
      .update({ role: "SALES_REP" })
      .eq("organization_id", t.orgA.id)
      .eq("user_id", t.a.id);
    expectPgError(res, PERMISSION_DENIED);
    expect(await roleOf(t.orgA.id, t.a.id)).toBe("OWNER");
  });

  it("B cannot delete A's membership (42501)", async () => {
    const res = await t.b.client
      .from("organization_members")
      .delete()
      .eq("organization_id", t.orgA.id)
      .eq("user_id", t.a.id);
    expectPgError(res, PERMISSION_DENIED);
    expect(
      await adminCountRows("organization_members", { column: "organization_id", value: t.orgA.id }),
    ).toBe(3);
  });

  it("members of A cannot write memberships directly either (42501): RPCs are the only path", async () => {
    expectPgError(
      await t.adminA.client
        .from("organization_members")
        .update({ role: "OWNER" })
        .eq("user_id", t.adminA.id),
      PERMISSION_DENIED,
    );
  });

  it("change_member_role / remove_member for org A as B raise NOT_FOUND and change nothing", async () => {
    expectDomainError(
      await t.b.client.rpc("change_member_role", {
        p_org_id: t.orgA.id,
        p_user_id: t.a.id,
        p_role: "SALES_REP",
      }),
      "NOT_FOUND",
    );
    expectDomainError(
      await t.b.client.rpc("remove_member", { p_org_id: t.orgA.id, p_user_id: t.managerA.id }),
      "NOT_FOUND",
    );
    expect(await roleOf(t.orgA.id, t.a.id)).toBe("OWNER");
    expect(await roleOf(t.orgA.id, t.managerA.id)).toBe("MANAGER");
  });

  it("B cannot promote themself by naming their own id in org A either", async () => {
    expectDomainError(
      await t.b.client.rpc("change_member_role", {
        p_org_id: t.orgA.id,
        p_user_id: t.b.id,
        p_role: "OWNER",
      }),
      "NOT_FOUND",
    );
  });

  it("list_members for org A as B returns no rows (and as A returns three)", async () => {
    const b = await t.b.client.rpc("list_members", { p_org_id: t.orgA.id, p_limit: 50 });
    expect(b.error).toBeNull();
    expect(b.data).toEqual([]);
    const a = await t.a.client.rpc("list_members", { p_org_id: t.orgA.id, p_limit: 50 });
    expect(a.data).toHaveLength(3);
  });
});
