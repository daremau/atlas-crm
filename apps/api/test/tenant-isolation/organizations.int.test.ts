import { adminCountRows, cleanupTestUsers, getAdminClient } from "@atlas/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenants, expectPgError, PERMISSION_DENIED } from "./fixture.js";
import type { Tenants } from "./fixture.js";

let t: Tenants;

beforeAll(async () => {
  t = await createTenants();
});

afterAll(async () => {
  await cleanupTestUsers();
});

describe("organizations: tenant isolation straight through PostgREST + RLS", () => {
  it("positive control: each owner sees exactly their own organization", async () => {
    const a = await t.a.client.from("organizations").select("id");
    expect(a.error).toBeNull();
    expect(a.data?.map((o) => o.id)).toEqual([t.orgA.id]);
    const b = await t.b.client.from("organizations").select("id");
    expect(b.data?.map((o) => o.id)).toEqual([t.orgB.id]);
  });

  it("B selecting A's organization gets 0 rows", async () => {
    const res = await t.b.client.from("organizations").select("*").eq("id", t.orgA.id);
    expect(res.error).toBeNull();
    expect(res.data).toEqual([]);
  });

  it("B cannot insert an organization (42501)", async () => {
    const res = await t.b.client
      .from("organizations")
      .insert({ name: "Sneaky", slug: "sneaky-org" });
    expectPgError(res, PERMISSION_DENIED);
  });

  it("B cannot update A's organization (42501) and it stays unchanged", async () => {
    const res = await t.b.client
      .from("organizations")
      .update({ name: "Hijacked" })
      .eq("id", t.orgA.id);
    expectPgError(res, PERMISSION_DENIED);
    const after = await getAdminClient()
      .from("organizations")
      .select("name")
      .eq("id", t.orgA.id)
      .single();
    expect(after.data?.name).toBe("Tenant A");
  });

  it("B cannot delete A's organization (42501) and it still exists", async () => {
    const res = await t.b.client.from("organizations").delete().eq("id", t.orgA.id);
    expectPgError(res, PERMISSION_DENIED);
    expect(await adminCountRows("organizations", { column: "id", value: t.orgA.id })).toBe(1);
  });

  it("even A's own owner has no direct write path: writes go through RPCs only", async () => {
    expectPgError(
      await t.a.client.from("organizations").update({ name: "Renamed" }).eq("id", t.orgA.id),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.a.client.from("organizations").delete().eq("id", t.orgA.id),
      PERMISSION_DENIED,
    );
  });
});
