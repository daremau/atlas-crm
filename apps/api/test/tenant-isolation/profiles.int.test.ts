import { adminAddMember, cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenants } from "./fixture.js";
import type { Tenants } from "./fixture.js";

let t: Tenants;

beforeAll(async () => {
  t = await createTenants();
});

afterAll(async () => {
  await cleanupTestUsers();
});

async function displayName(userId: string): Promise<string | undefined> {
  const res = await getAdminClient()
    .from("profiles")
    .select("display_name")
    .eq("id", userId)
    .single();
  return res.data?.display_name;
}

describe("profiles: tenant isolation straight through PostgREST + RLS", () => {
  it("positive control: a user reads their own profile", async () => {
    const res = await t.a.client.from("profiles").select("id, display_name").eq("id", t.a.id);
    expect(res.error).toBeNull();
    expect(res.data).toEqual([{ id: t.a.id, display_name: "Tenant A Owner" }]);
  });

  it("B cannot see A's profile when they share no organization", async () => {
    const res = await t.b.client.from("profiles").select("id").eq("id", t.a.id);
    expect(res.error).toBeNull();
    expect(res.data).toEqual([]);
    const all = await t.b.client.from("profiles").select("id");
    expect(all.data?.map((p) => p.id)).toEqual([t.b.id]);
  });

  it("B cannot update A's profile: 0 rows affected and the name is unchanged", async () => {
    const res = await t.b.client
      .from("profiles")
      .update({ display_name: "Pwned" })
      .eq("id", t.a.id)
      .select();
    expect(res.error).toBeNull();
    expect(res.data).toEqual([]);
    expect(await displayName(t.a.id)).toBe("Tenant A Owner");
  });

  it("once they share an organization B sees A's profile but still cannot update it", async () => {
    const colleague = await createTestUser({ displayName: "Colleague" });
    await adminAddMember(t.orgA.id, colleague.id, "SALES_REP");

    const visible = await colleague.client
      .from("profiles")
      .select("id, display_name")
      .eq("id", t.a.id);
    expect(visible.error).toBeNull();
    expect(visible.data).toEqual([{ id: t.a.id, display_name: "Tenant A Owner" }]);

    const res = await colleague.client
      .from("profiles")
      .update({ display_name: "Pwned" })
      .eq("id", t.a.id)
      .select();
    expect(res.error).toBeNull();
    expect(res.data).toEqual([]);
    expect(await displayName(t.a.id)).toBe("Tenant A Owner");

    // Sharing org A grants no view of org B's people.
    const other = await colleague.client.from("profiles").select("id").eq("id", t.b.id);
    expect(other.data).toEqual([]);
  });

  it("a user can update their own display name, and only that column", async () => {
    const ok = await t.b.client
      .from("profiles")
      .update({ display_name: "Tenant B Renamed" })
      .eq("id", t.b.id)
      .select();
    expect(ok.error).toBeNull();
    expect(ok.data).toHaveLength(1);
    const bad = await t.b.client.from("profiles").update({ id: t.a.id }).eq("id", t.b.id);
    expect(bad.error?.code).toBe("42501");
  });
});
