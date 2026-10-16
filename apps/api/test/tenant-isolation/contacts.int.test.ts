import { randomUUID } from "node:crypto";
import { cleanupTestUsers, getAdminClient } from "@atlas/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenants, expectPgError, PERMISSION_DENIED } from "./fixture.js";
import type { Tenants } from "./fixture.js";

// Straight through PostgREST with real signed-in users: RLS, column grants and the composite
// company/owner FKs are the only things standing between org B and org A's contacts. Every
// "0 rows" is paired with a positive control, and every denial asserts the exact SQLSTATE and that
// nothing changed.
let t: Tenants;
let contactA: string;
let contactB: string;
let companyA: string;

async function snapshot(id: string) {
  const { data, error } = await getAdminClient()
    .from("contacts")
    .select("organization_id, owner_id, company_id, first_name, version, archived_at")
    .eq("id", id)
    .single();
  expect(error).toBeNull();
  return data;
}

async function countContacts(orgId: string): Promise<number> {
  const { count, error } = await getAdminClient()
    .from("contacts")
    .select("*", { count: "exact", head: true })
    .eq("organization_id", orgId);
  expect(error).toBeNull();
  return count ?? 0;
}

beforeAll(async () => {
  t = await createTenants();
  const company = await t.a.client
    .from("companies")
    .insert({ organization_id: t.orgA.id, owner_id: t.a.id, name: "Acme A (contacts)" })
    .select("id")
    .single();
  expect(company.error).toBeNull();
  companyA = company.data?.id ?? "";
  const [a, b] = await Promise.all([
    t.a.client
      .from("contacts")
      .insert({
        organization_id: t.orgA.id,
        owner_id: t.a.id,
        company_id: companyA,
        first_name: "Ann",
        email: "ann@a-contacts.com",
      })
      .select("id")
      .single(),
    t.b.client
      .from("contacts")
      .insert({
        organization_id: t.orgB.id,
        owner_id: t.b.id,
        first_name: "Bob",
        email: "bob@b-contacts.com",
      })
      .select("id")
      .single(),
  ]);
  expect(a.error).toBeNull();
  expect(b.error).toBeNull();
  contactA = a.data?.id ?? "";
  contactB = b.data?.id ?? "";
  expect(contactA).not.toBe("");
});

afterAll(async () => {
  await cleanupTestUsers();
});

describe("contacts: tenant isolation straight through PostgREST + RLS", () => {
  it("positive control: every member of A sees A's contact, B sees only B's", async () => {
    for (const user of [t.a, t.adminA, t.managerA]) {
      const res = await user.client.from("contacts").select("id").eq("organization_id", t.orgA.id);
      expect(res.error).toBeNull();
      expect(res.data?.map((c) => c.id)).toEqual([contactA]);
    }
    const own = await t.b.client.from("contacts").select("id");
    expect(own.data?.map((c) => c.id)).toEqual([contactB]);
  });

  it("B selecting A's contacts (by org and by id) gets 0 rows", async () => {
    const byOrg = await t.b.client.from("contacts").select("id").eq("organization_id", t.orgA.id);
    expect(byOrg.error).toBeNull();
    expect(byOrg.data).toEqual([]);
    const byId = await t.b.client.from("contacts").select("id").eq("id", contactA);
    expect(byId.data).toEqual([]);
  });

  it("list_contacts for A as B is empty (also searching A's email); as A it returns the contact", async () => {
    const b = await t.b.client.rpc("list_contacts", {
      p_org_id: t.orgA.id,
      p_limit: 50,
      p_q: "a-contacts",
    });
    expect(b.error).toBeNull();
    expect(b.data).toEqual([]);
    const a = await t.a.client.rpc("list_contacts", { p_org_id: t.orgA.id, p_limit: 50 });
    expect(a.data?.map((c) => c.id)).toEqual([contactA]);
    expect(a.data?.[0]?.company_name).toBe("Acme A (contacts)");
  });

  it("B inserting into A is refused by RLS (42501), even naming themselves owner", async () => {
    const before = await countContacts(t.orgA.id);
    for (const owner_id of [t.b.id, t.a.id, null]) {
      expectPgError(
        await t.b.client
          .from("contacts")
          .insert({ organization_id: t.orgA.id, owner_id, first_name: "Planted" }),
        PERMISSION_DENIED,
      );
    }
    expect(await countContacts(t.orgA.id)).toBe(before);
  });

  it("B updating or archiving A's contact changes 0 rows and A's row is untouched", async () => {
    const before = await snapshot(contactA);
    for (const patch of [{ first_name: "Hijacked" }, { archived_at: new Date().toISOString() }]) {
      const res = await t.b.client.from("contacts").update(patch).eq("id", contactA).select("id");
      expect(res.error).toBeNull();
      expect(res.data).toEqual([]);
    }
    expect(await snapshot(contactA)).toEqual(before);
  });

  it("A cannot move a contact to org B, and B cannot move theirs into A (42501)", async () => {
    const beforeA = await snapshot(contactA);
    const beforeB = await snapshot(contactB);
    expectPgError(
      await t.a.client.from("contacts").update({ organization_id: t.orgB.id }).eq("id", contactA),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.b.client.from("contacts").update({ organization_id: t.orgA.id }).eq("id", contactB),
      PERMISSION_DENIED,
    );
    expect(await snapshot(contactA)).toEqual(beforeA);
    expect(await snapshot(contactB)).toEqual(beforeB);
  });

  it("B cannot create a contact in org B linked to A's company (23503); A's company is untouched", async () => {
    const before = await countContacts(t.orgB.id);
    const res = await t.b.client
      .from("contacts")
      .insert({ organization_id: t.orgB.id, first_name: "Linker", company_id: companyA });
    expectPgError(res, "23503");
    expect(res.error?.message).toContain("contacts_company_fkey");
    const update = await t.b.client
      .from("contacts")
      .update({ company_id: companyA })
      .eq("id", contactB);
    expectPgError(update, "23503");
    expect(await countContacts(t.orgB.id)).toBe(before);
    expect((await snapshot(contactB))?.company_id).toBeNull();
    const company = await getAdminClient()
      .from("companies")
      .select("name, version, organization_id")
      .eq("id", companyA)
      .single();
    expect(company.data).toEqual({
      name: "Acme A (contacts)",
      version: 1,
      organization_id: t.orgA.id,
    });
  });

  it("nobody can delete (42501): not B, not A's owner", async () => {
    for (const [user, id] of [
      [t.b, contactA],
      [t.a, contactA],
    ] as const) {
      expectPgError(await user.client.from("contacts").delete().eq("id", id), PERMISSION_DENIED);
    }
    expect((await snapshot(contactA))?.first_name).toBe("Ann");
  });

  it("server-owned and generated columns cannot be written by anyone", async () => {
    const before = await snapshot(contactA);
    const updates = [
      { version: 99 },
      { id: randomUUID() },
      { created_at: "2000-01-01T00:00:00Z" },
      { full_name: "Hacked" },
      { normalized_email: "x@y.zz" },
    ];
    for (const patch of updates) {
      // The generated types forbid writing these columns; the point is to try anyway.
      const res = await t.a.client
        .from("contacts")
        .update(patch as never)
        .eq("id", contactA);
      expect(res.error, JSON.stringify(patch)).not.toBeNull();
      expect(["42501", "428C9"]).toContain(res.error?.code);
    }
    expectPgError(
      await t.a.client
        .from("contacts")
        .insert({ organization_id: t.orgA.id, first_name: "V", version: 7 }),
      PERMISSION_DENIED,
    );
    expect(await snapshot(contactA)).toEqual(before);
  });

  it("the owner must belong to the same organization (23503), checked by the database", async () => {
    const before = await countContacts(t.orgA.id);
    const res = await t.a.client
      .from("contacts")
      .insert({ organization_id: t.orgA.id, owner_id: t.b.id, first_name: "Foreign owner" });
    expectPgError(res, "23503");
    expect(res.error?.message).toContain("contacts_owner_fkey");
    expectPgError(
      await t.a.client.from("contacts").update({ owner_id: t.b.id }).eq("id", contactA),
      "23503",
    );
    expect(await countContacts(t.orgA.id)).toBe(before);
    expect((await snapshot(contactA))?.owner_id).toBe(t.a.id);
  });

  it("members of A (admin, manager) can write A's contacts; the version bumps once per update", async () => {
    for (const [user, first_name] of [
      [t.adminA, "By admin"],
      [t.managerA, "By manager"],
    ] as const) {
      const before = await snapshot(contactA);
      const res = await user.client
        .from("contacts")
        .update({ first_name })
        .eq("id", contactA)
        .select("first_name, version");
      expect(res.error).toBeNull();
      expect(res.data).toEqual([{ first_name, version: (before?.version ?? 0) + 1 }]);
    }
  });
});
