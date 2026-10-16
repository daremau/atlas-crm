import { randomUUID } from "node:crypto";
import { cleanupTestUsers, getAdminClient } from "@atlas/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenants, expectPgError, PERMISSION_DENIED } from "./fixture.js";
import type { Tenants } from "./fixture.js";

// Straight through PostgREST with real signed-in users: RLS, column grants and the composite owner
// FK are the only things standing between org B and org A's companies. Every "0 rows" is paired
// with a positive control, and every denial asserts the exact SQLSTATE and that nothing changed.
let t: Tenants;
let companyA: string;
let companyB: string;

/** Row state as the service role sees it: ground truth for "nothing changed". */
async function snapshot(id: string) {
  const { data, error } = await getAdminClient()
    .from("companies")
    .select("organization_id, owner_id, name, version, archived_at")
    .eq("id", id)
    .single();
  expect(error).toBeNull();
  return data;
}

async function countCompanies(orgId: string): Promise<number> {
  const { count, error } = await getAdminClient()
    .from("companies")
    .select("*", { count: "exact", head: true })
    .eq("organization_id", orgId);
  expect(error).toBeNull();
  return count ?? 0;
}

beforeAll(async () => {
  t = await createTenants();
  const [a, b] = await Promise.all([
    t.a.client
      .from("companies")
      .insert({ organization_id: t.orgA.id, owner_id: t.a.id, name: "Acme A", domain: "a-co.com" })
      .select("id")
      .single(),
    t.b.client
      .from("companies")
      .insert({ organization_id: t.orgB.id, owner_id: t.b.id, name: "Acme B", domain: "b-co.com" })
      .select("id")
      .single(),
  ]);
  expect(a.error).toBeNull();
  expect(b.error).toBeNull();
  companyA = a.data?.id ?? "";
  companyB = b.data?.id ?? "";
  expect(companyA).not.toBe("");
});

afterAll(async () => {
  await cleanupTestUsers();
});

describe("companies: tenant isolation straight through PostgREST + RLS", () => {
  it("positive control: every member of A sees A's company, B sees only B's", async () => {
    for (const user of [t.a, t.adminA, t.managerA]) {
      const res = await user.client.from("companies").select("id").eq("organization_id", t.orgA.id);
      expect(res.error).toBeNull();
      expect(res.data?.map((c) => c.id)).toEqual([companyA]);
    }
    const own = await t.b.client.from("companies").select("id");
    expect(own.data?.map((c) => c.id)).toEqual([companyB]);
  });

  it("B selecting A's companies (by org and by id) gets 0 rows", async () => {
    const byOrg = await t.b.client.from("companies").select("id").eq("organization_id", t.orgA.id);
    expect(byOrg.error).toBeNull();
    expect(byOrg.data).toEqual([]);
    const byId = await t.b.client.from("companies").select("id").eq("id", companyA);
    expect(byId.error).toBeNull();
    expect(byId.data).toEqual([]);
  });

  it("list_companies for A as B is empty; as A it returns the company", async () => {
    const b = await t.b.client.rpc("list_companies", { p_org_id: t.orgA.id, p_limit: 50 });
    expect(b.error).toBeNull();
    expect(b.data).toEqual([]);
    const a = await t.a.client.rpc("list_companies", { p_org_id: t.orgA.id, p_limit: 50 });
    expect(a.data?.map((c) => c.id)).toEqual([companyA]);
  });

  it("B inserting into A is refused by RLS (42501), even naming themselves owner", async () => {
    const before = await countCompanies(t.orgA.id);
    for (const owner_id of [t.b.id, t.a.id, null]) {
      expectPgError(
        await t.b.client
          .from("companies")
          .insert({ organization_id: t.orgA.id, owner_id, name: "Planted" }),
        PERMISSION_DENIED,
      );
    }
    expect(await countCompanies(t.orgA.id)).toBe(before);
  });

  it("B updating or archiving A's company changes 0 rows and A's row is untouched", async () => {
    const before = await snapshot(companyA);
    const rename = await t.b.client
      .from("companies")
      .update({ name: "Hijacked" })
      .eq("id", companyA)
      .select("id");
    expect(rename.error).toBeNull();
    expect(rename.data).toEqual([]);
    const archive = await t.b.client
      .from("companies")
      .update({ archived_at: new Date().toISOString() })
      .eq("id", companyA)
      .select("id");
    expect(archive.error).toBeNull();
    expect(archive.data).toEqual([]);
    expect(await snapshot(companyA)).toEqual(before);
  });

  it("B moving their own company into A is refused (42501: organization_id is not updatable)", async () => {
    const before = await snapshot(companyB);
    expectPgError(
      await t.b.client.from("companies").update({ organization_id: t.orgA.id }).eq("id", companyB),
      PERMISSION_DENIED,
    );
    expect(await snapshot(companyB)).toEqual(before);
  });

  it("nobody can delete (42501): not B, not A's owner", async () => {
    for (const [user, id] of [
      [t.b, companyA],
      [t.a, companyA],
    ] as const) {
      expectPgError(await user.client.from("companies").delete().eq("id", id), PERMISSION_DENIED);
    }
    expect((await snapshot(companyA))?.name).toBe("Acme A");
  });

  it("server-owned columns cannot be written by anyone, in either direction", async () => {
    const before = await snapshot(companyA);
    expectPgError(
      await t.a.client.from("companies").update({ version: 99 }).eq("id", companyA),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.a.client.from("companies").update({ id: randomUUID() }).eq("id", companyA),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.a.client
        .from("companies")
        .update({ created_at: "2000-01-01T00:00:00Z" })
        .eq("id", companyA),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.a.client
        .from("companies")
        .insert({ organization_id: t.orgA.id, name: "V", version: 7 }),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.a.client
        .from("companies")
        .insert({ id: randomUUID(), organization_id: t.orgA.id, name: "I" }),
      PERMISSION_DENIED,
    );
    expect(await snapshot(companyA)).toEqual(before);
  });

  it("the owner must belong to the same organization (23503), checked by the database", async () => {
    // B is a member of org B only. A's owner naming B as owner of an A company must fail.
    const before = await countCompanies(t.orgA.id);
    const res = await t.a.client
      .from("companies")
      .insert({ organization_id: t.orgA.id, owner_id: t.b.id, name: "Foreign owner" });
    expectPgError(res, "23503");
    expect(res.error?.message).toContain("companies_owner_fkey");
    const update = await t.a.client
      .from("companies")
      .update({ owner_id: t.b.id })
      .eq("id", companyA);
    expectPgError(update, "23503");
    expect(await countCompanies(t.orgA.id)).toBe(before);
    expect((await snapshot(companyA))?.owner_id).toBe(t.a.id);
  });

  it("members of A (admin, manager) can write A's companies; the version bumps once per update", async () => {
    for (const [user, name] of [
      [t.adminA, "By admin"],
      [t.managerA, "By manager"],
    ] as const) {
      const before = await snapshot(companyA);
      const res = await user.client
        .from("companies")
        .update({ name })
        .eq("id", companyA)
        .select("name, version");
      expect(res.error).toBeNull();
      expect(res.data).toEqual([{ name, version: (before?.version ?? 0) + 1 }]);
    }
  });
});
