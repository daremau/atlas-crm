import { cleanupTestUsers } from "@atlas/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenants, expectPgError, PERMISSION_DENIED } from "./fixture.js";
import type { Tenants } from "./fixture.js";

// automation_rules through PostgREST with real signed-in users (CRM-048, D-089): OWNER/ADMIN only,
// tenant-scoped by RLS. The API endpoints arrive in CRM-049; the database boundary is proven here.
const STAGE = "11111111-1111-4111-8111-111111111111";

let t: Tenants;
let ruleA: string;

function body(organizationId: string, name = "Manager review") {
  return {
    organization_id: organizationId,
    name,
    conditions: [{ field: "stage", operator: "equals", value: STAGE }],
    actions: [{ type: "create_task", title: "Review the deal" }],
  };
}

beforeAll(async () => {
  t = await createTenants();
  const created = await t.a.client
    .from("automation_rules")
    .insert(body(t.orgA.id))
    .select("id")
    .single();
  expect(created.error).toBeNull();
  ruleA = created.data?.id ?? "";
  expect(ruleA).not.toBe("");
});

afterAll(async () => {
  await cleanupTestUsers();
});

describe("automation_rules: OWNER/ADMIN and tenant isolation through PostgREST", () => {
  it("the owner sees their rule; an admin sees it; a manager and a rep do not", async () => {
    for (const user of [t.a, t.adminA]) {
      const res = await user.client.from("automation_rules").select("id");
      expect(res.error).toBeNull();
      expect(res.data?.map((rule) => rule.id)).toEqual([ruleA]);
    }
    for (const user of [t.managerA, t.b]) {
      const res = await user.client.from("automation_rules").select("id");
      expect(res.error).toBeNull();
      expect(res.data).toEqual([]);
    }
  });

  it("the other tenant cannot read, update or delete the rule", async () => {
    expectPgError(
      await t.b.client.from("automation_rules").insert(body(t.orgA.id)),
      PERMISSION_DENIED,
    );
    const update = await t.b.client
      .from("automation_rules")
      .update({ name: "Hijacked" })
      .eq("id", ruleA)
      .select("id");
    expect(update.error).toBeNull();
    expect(update.data).toEqual([]);
    const remove = await t.b.client.from("automation_rules").delete().eq("id", ruleA).select("id");
    expect(remove.error).toBeNull();
    expect(remove.data).toEqual([]);
    const reread = await t.a.client
      .from("automation_rules")
      .select("name")
      .eq("id", ruleA)
      .single();
    expect(reread.data?.name).toBe("Manager review");
  });

  it("a manager cannot create a rule even in their own organization", async () => {
    expectPgError(
      await t.managerA.client.from("automation_rules").insert(body(t.orgA.id, "Planted")),
      PERMISSION_DENIED,
    );
  });

  it("an admin may create and edit a rule; the version is server-owned", async () => {
    const created = await t.adminA.client
      .from("automation_rules")
      .insert(body(t.orgA.id, "Admin rule"))
      .select("id, version")
      .single();
    expect(created.error).toBeNull();
    expect(created.data?.version).toBe(1);
    const updated = await t.adminA.client
      .from("automation_rules")
      .update({ enabled: false })
      .eq("id", created.data?.id ?? "")
      .select("version, enabled")
      .single();
    expect(updated.error).toBeNull();
    expect(updated.data).toEqual({ version: 2, enabled: false });
  });

  it("rejects an invalid payload at the database boundary", async () => {
    const res = await t.a.client.from("automation_rules").insert({
      organization_id: t.orgA.id,
      name: "Invalid",
      conditions: [{ field: "value", operator: "gt", value: "1.234" }],
      actions: [{ type: "create_task", title: "x" }],
    });
    expect(res.error?.code).toBe("23514");
  });
});
