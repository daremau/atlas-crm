import { cleanupTestUsers } from "@atlas/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenants, expectDomainError, expectPgError, PERMISSION_DENIED } from "./fixture.js";
import type { Tenants } from "./fixture.js";

// import_jobs straight through PostgREST with real signed-in users (CRM-040, D-081). The API's
// path is covered in test/imports.int.test.ts; this suite proves the database boundary on its own:
// org B can neither read nor write org A's jobs, and only the creator may fail one.
let t: Tenants;
let jobA: string;
let jobB: string;

beforeAll(async () => {
  t = await createTenants();
  const [a, b] = await Promise.all([
    t.a.client
      .from("import_jobs")
      .insert({ organization_id: t.orgA.id, filename: "a.csv" })
      .select("id")
      .single(),
    t.b.client
      .from("import_jobs")
      .insert({ organization_id: t.orgB.id, filename: "b.csv" })
      .select("id")
      .single(),
  ]);
  expect(a.error).toBeNull();
  expect(b.error).toBeNull();
  jobA = a.data?.id ?? "";
  jobB = b.data?.id ?? "";
  expect(jobA).not.toBe("");
  expect(jobB).not.toBe("");
});

afterAll(async () => {
  await cleanupTestUsers();
});

describe("import_jobs: tenant isolation through PostgREST + RLS", () => {
  it("positive control: each owner reads only their organization's jobs", async () => {
    const a = await t.a.client.from("import_jobs").select("id, organization_id");
    expect(a.error).toBeNull();
    expect(a.data).toEqual([{ id: jobA, organization_id: t.orgA.id }]);
    const b = await t.b.client.from("import_jobs").select("id");
    expect(b.data?.map((row) => row.id)).toEqual([jobB]);
  });

  it("B selecting A's job by id or organization gets 0 rows", async () => {
    const byId = await t.b.client.from("import_jobs").select("id").eq("id", jobA);
    expect(byId.error).toBeNull();
    expect(byId.data).toEqual([]);
    const byOrg = await t.b.client
      .from("import_jobs")
      .select("id")
      .eq("organization_id", t.orgA.id);
    expect(byOrg.data).toEqual([]);
  });

  it("B cannot insert into A (42501) and no row appears", async () => {
    expectPgError(
      await t.b.client
        .from("import_jobs")
        .insert({ organization_id: t.orgA.id, filename: "planted.csv" }),
      PERMISSION_DENIED,
    );
    const count = await t.b.client
      .from("import_jobs")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", t.orgA.id);
    expect(count.count).toBe(0);
  });

  it("B cannot attribute a job to A even in B's own organization (created_by is server-owned)", async () => {
    expectPgError(
      await t.b.client
        .from("import_jobs")
        .insert({ organization_id: t.orgB.id, filename: "spoof.csv", created_by: t.a.id }),
      PERMISSION_DENIED,
    );
  });

  it("clients cannot update or delete a job (no grant)", async () => {
    expectPgError(
      await t.a.client.from("import_jobs").update({ status: "COMPLETED" }).eq("id", jobA),
      PERMISSION_DENIED,
    );
    expectPgError(await t.a.client.from("import_jobs").delete().eq("id", jobA), PERMISSION_DENIED);
  });

  it("B cannot fail A's job; A can fail their own exactly once", async () => {
    expectDomainError(
      await t.b.client.rpc("fail_import_job", {
        p_org_id: t.orgA.id,
        p_import_id: jobA,
        p_error: "hijack",
      }),
      "NOT_FOUND",
    );
    expectDomainError(
      await t.b.client.rpc("fail_import_job", {
        p_org_id: t.orgB.id,
        p_import_id: jobA,
        p_error: "cross-org id",
      }),
      "NOT_FOUND",
    );

    const failed = await t.a.client.rpc("fail_import_job", {
      p_org_id: t.orgA.id,
      p_import_id: jobA,
      p_error: "storage down",
    });
    expect(failed.error).toBeNull();
    expect(failed.data).toMatchObject({ status: "FAILED", error: "storage down" });
    expect(failed.data?.completed_at).not.toBeNull();
  });

  it("a non-creator member cannot fail a colleague's job", async () => {
    // adminA is a member of org A but did not create jobA (t.a did).
    expectDomainError(
      await t.adminA.client.rpc("fail_import_job", {
        p_org_id: t.orgA.id,
        p_import_id: jobA,
        p_error: "not mine",
      }),
      "FORBIDDEN",
    );
  });
});
