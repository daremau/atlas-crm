import { randomUUID } from "node:crypto";
import { adminAddMember, cleanupTestUsers, createTestUser, getAdminClient } from "@atlas/testing";
import type { TestUser } from "@atlas/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenants, expectDomainError, expectPgError, PERMISSION_DENIED } from "./fixture.js";
import type { Tenants } from "./fixture.js";

// Straight through PostgREST with real signed-in users: RLS, column grants and the composite
// company/contact/owner/pipeline/stage FKs are the only things standing between org B and org A's
// deals. Every "0 rows" is paired with a positive control, and every denial asserts the exact
// SQLSTATE and that nothing changed.
let t: Tenants;
let repA: TestUser;
let dealA: string;
let dealB: string;
let companyA: string;
let contactA: string;
let pipelineA: string;
let pipelineB: string;
let leadA: string;
let leadB: string;
let wonA: string;

async function snapshot(id: string) {
  const { data, error } = await getAdminClient()
    .from("deals")
    .select(
      "organization_id, owner_id, company_id, primary_contact_id, pipeline_id, pipeline_stage_id, name, version, archived_at, closed_at",
    )
    .eq("id", id)
    .single();
  expect(error).toBeNull();
  return data;
}

async function countDeals(orgId: string): Promise<number> {
  const { count, error } = await getAdminClient()
    .from("deals")
    .select("*", { count: "exact", head: true })
    .eq("organization_id", orgId);
  expect(error).toBeNull();
  return count ?? 0;
}

async function stage(pipelineId: string, name: string): Promise<string> {
  const { data, error } = await getAdminClient()
    .from("pipeline_stages")
    .select("id")
    .eq("pipeline_id", pipelineId)
    .eq("name", name)
    .single();
  expect(error).toBeNull();
  return data?.id ?? "";
}

async function defaultPipeline(orgId: string): Promise<string> {
  const { data, error } = await getAdminClient()
    .from("pipelines")
    .select("id")
    .eq("organization_id", orgId)
    .eq("is_default", true)
    .single();
  expect(error).toBeNull();
  return data?.id ?? "";
}

beforeAll(async () => {
  t = await createTenants();
  repA = await createTestUser({ displayName: "Tenant A Rep" });
  await adminAddMember(t.orgA.id, repA.id, "SALES_REP");
  [pipelineA, pipelineB] = await Promise.all([
    defaultPipeline(t.orgA.id),
    defaultPipeline(t.orgB.id),
  ]);
  [leadA, wonA, leadB] = await Promise.all([
    stage(pipelineA, "Lead"),
    stage(pipelineA, "Won"),
    stage(pipelineB, "Lead"),
  ]);
  const company = await t.a.client
    .from("companies")
    .insert({ organization_id: t.orgA.id, owner_id: t.a.id, name: "Acme A (deals)" })
    .select("id")
    .single();
  const contact = await t.a.client
    .from("contacts")
    .insert({ organization_id: t.orgA.id, owner_id: t.a.id, first_name: "Ann" })
    .select("id")
    .single();
  expect(company.error).toBeNull();
  expect(contact.error).toBeNull();
  companyA = company.data?.id ?? "";
  contactA = contact.data?.id ?? "";
  const [a, b] = await Promise.all([
    t.a.client
      .from("deals")
      .insert({
        organization_id: t.orgA.id,
        owner_id: t.a.id,
        company_id: companyA,
        primary_contact_id: contactA,
        pipeline_id: pipelineA,
        pipeline_stage_id: leadA,
        name: "Deal A",
        currency: "USD",
      })
      .select("id")
      .single(),
    t.b.client
      .from("deals")
      .insert({
        organization_id: t.orgB.id,
        owner_id: t.b.id,
        pipeline_id: pipelineB,
        pipeline_stage_id: leadB,
        name: "Deal B",
        currency: "USD",
      })
      .select("id")
      .single(),
  ]);
  expect(a.error).toBeNull();
  expect(b.error).toBeNull();
  dealA = a.data?.id ?? "";
  dealB = b.data?.id ?? "";
  expect(dealA).not.toBe("");
});

afterAll(async () => {
  await cleanupTestUsers();
});

describe("deals: tenant isolation straight through PostgREST + RLS", () => {
  it("positive control: every member of A sees A's deal, B sees only B's", async () => {
    for (const user of [t.a, t.adminA, t.managerA, repA]) {
      const res = await user.client.from("deals").select("id").eq("organization_id", t.orgA.id);
      expect(res.error).toBeNull();
      expect(res.data?.map((d) => d.id)).toEqual([dealA]);
    }
    const own = await t.b.client.from("deals").select("id");
    expect(own.data?.map((d) => d.id)).toEqual([dealB]);
  });

  it("B selecting A's deals (by org and by id) gets 0 rows", async () => {
    const byOrg = await t.b.client.from("deals").select("id").eq("organization_id", t.orgA.id);
    expect(byOrg.error).toBeNull();
    expect(byOrg.data).toEqual([]);
    const byId = await t.b.client.from("deals").select("id").eq("id", dealA);
    expect(byId.data).toEqual([]);
  });

  it("list_deals for A as B is empty (also searching A's name); as A it returns the deal", async () => {
    const b = await t.b.client.rpc("list_deals", {
      p_org_id: t.orgA.id,
      p_limit: 50,
      p_q: "Deal A",
    });
    expect(b.error).toBeNull();
    expect(b.data).toEqual([]);
    const a = await t.a.client.rpc("list_deals", { p_org_id: t.orgA.id, p_limit: 50 });
    expect(a.data?.map((d) => d.id)).toEqual([dealA]);
    expect(a.data?.[0]).toMatchObject({
      company_name: "Acme A (deals)",
      contact_full_name: "Ann",
      stage_name: "Lead",
      stage_type: "OPEN",
      value: "0.00",
    });
  });

  it("B inserting into A is refused by RLS (42501), even naming themselves owner", async () => {
    const before = await countDeals(t.orgA.id);
    for (const owner_id of [t.b.id, t.a.id, null]) {
      expectPgError(
        await t.b.client.from("deals").insert({
          organization_id: t.orgA.id,
          owner_id,
          pipeline_id: pipelineA,
          pipeline_stage_id: leadA,
          name: "Planted",
          currency: "USD",
        }),
        PERMISSION_DENIED,
      );
    }
    expect(await countDeals(t.orgA.id)).toBe(before);
  });

  it("B updating or archiving A's deal changes 0 rows and A's row is untouched", async () => {
    const before = await snapshot(dealA);
    for (const patch of [{ name: "Hijacked" }, { archived_at: new Date().toISOString() }]) {
      const res = await t.b.client.from("deals").update(patch).eq("id", dealA).select("id");
      expect(res.error).toBeNull();
      expect(res.data).toEqual([]);
    }
    expect(await snapshot(dealA)).toEqual(before);
  });

  it("A cannot move a deal to org B, and B cannot move theirs into A (42501)", async () => {
    const beforeA = await snapshot(dealA);
    const beforeB = await snapshot(dealB);
    expectPgError(
      await t.a.client.from("deals").update({ organization_id: t.orgB.id }).eq("id", dealA),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.b.client.from("deals").update({ organization_id: t.orgA.id }).eq("id", dealB),
      PERMISSION_DENIED,
    );
    expect(await snapshot(dealA)).toEqual(beforeA);
    expect(await snapshot(dealB)).toEqual(beforeB);
  });

  it("B cannot create a deal in org B pointing at A's company, contact, pipeline or stage (23503)", async () => {
    const before = await countDeals(t.orgB.id);
    const base = {
      organization_id: t.orgB.id,
      owner_id: t.b.id,
      pipeline_id: pipelineB,
      pipeline_stage_id: leadB,
      name: "Linker",
      currency: "USD",
    };
    const attempts = [
      { ...base, company_id: companyA, constraint: "deals_company_fkey" },
      { ...base, primary_contact_id: contactA, constraint: "deals_primary_contact_fkey" },
      { ...base, pipeline_id: pipelineA, constraint: "deals_pipeline_fkey" },
      { ...base, pipeline_stage_id: leadA, constraint: "deals_stage_fkey" },
      {
        ...base,
        pipeline_id: pipelineA,
        pipeline_stage_id: leadA,
        constraint: "deals_pipeline_fkey",
      },
    ];
    for (const { constraint, ...row } of attempts) {
      const res = await t.b.client.from("deals").insert(row);
      expectPgError(res, "23503");
      expect(res.error?.message, constraint).toContain("deals_");
    }
    for (const patch of [{ company_id: companyA }, { primary_contact_id: contactA }]) {
      expectPgError(await t.b.client.from("deals").update(patch).eq("id", dealB), "23503");
    }
    expect(await countDeals(t.orgB.id)).toBe(before);
    const row = await snapshot(dealB);
    expect(row).toMatchObject({ company_id: null, primary_contact_id: null, version: 1 });
    // A's rows are untouched.
    const company = await getAdminClient()
      .from("companies")
      .select("name, version")
      .eq("id", companyA)
      .single();
    expect(company.data).toEqual({ name: "Acme A (deals)", version: 1 });
  });

  it("nobody can delete (42501): not B, not A's owner", async () => {
    for (const [user, id] of [
      [t.b, dealA],
      [t.a, dealA],
    ] as const) {
      expectPgError(await user.client.from("deals").delete().eq("id", id), PERMISSION_DENIED);
    }
    expect((await snapshot(dealA))?.name).toBe("Deal A");
  });

  it("the stage, pipeline, closed_at, version and id cannot be written by anyone", async () => {
    const before = await snapshot(dealA);
    const updates = [
      { pipeline_stage_id: wonA },
      { pipeline_id: pipelineA },
      { closed_at: "2000-01-01T00:00:00Z" },
      { version: 99 },
      { id: randomUUID() },
      { created_at: "2000-01-01T00:00:00Z" },
    ];
    for (const patch of updates) {
      const res = await t.a.client.from("deals").update(patch).eq("id", dealA);
      expectPgError(res, PERMISSION_DENIED);
    }
    expectPgError(
      await t.a.client.from("deals").insert({
        organization_id: t.orgA.id,
        pipeline_id: pipelineA,
        pipeline_stage_id: leadA,
        name: "Closed at birth",
        currency: "USD",
        closed_at: "2000-01-01T00:00:00Z",
      }),
      PERMISSION_DENIED,
    );
    expect(await snapshot(dealA)).toEqual(before);
  });

  it("the owner must belong to the same organization (23503), checked by the database", async () => {
    const before = await countDeals(t.orgA.id);
    const res = await t.a.client.from("deals").insert({
      organization_id: t.orgA.id,
      owner_id: t.b.id,
      pipeline_id: pipelineA,
      pipeline_stage_id: leadA,
      name: "Foreign owner",
      currency: "USD",
    });
    expectPgError(res, "23503");
    expect(res.error?.message).toContain("deals_owner_fkey");
    expectPgError(
      await t.a.client.from("deals").update({ owner_id: t.b.id }).eq("id", dealA),
      "23503",
    );
    expect(await countDeals(t.orgA.id)).toBe(before);
    expect((await snapshot(dealA))?.owner_id).toBe(t.a.id);
  });

  it("own vs all at the RLS level: a rep reads everything but writes only what they own", async () => {
    // The rep may create a deal they own...
    const own = await repA.client
      .from("deals")
      .insert({
        organization_id: t.orgA.id,
        owner_id: repA.id,
        pipeline_id: pipelineA,
        pipeline_stage_id: leadA,
        name: "Rep deal",
        currency: "USD",
      })
      .select("id")
      .single();
    expect(own.error).toBeNull();
    const repDeal = own.data?.id ?? "";
    // ...but not one owned by someone else or nobody.
    for (const owner_id of [t.a.id, t.managerA.id, null]) {
      expectPgError(
        await repA.client.from("deals").insert({
          organization_id: t.orgA.id,
          owner_id,
          pipeline_id: pipelineA,
          pipeline_stage_id: leadA,
          name: "Rep for someone else",
          currency: "USD",
        }),
        PERMISSION_DENIED,
      );
    }
    // Cannot edit the owner's deal, nor take it over by naming themselves owner (0 rows).
    const before = await snapshot(dealA);
    for (const patch of [{ name: "Rep edit" }, { owner_id: repA.id }]) {
      const res = await repA.client.from("deals").update(patch).eq("id", dealA).select("id");
      expect(res.error).toBeNull();
      expect(res.data).toEqual([]);
    }
    expect(await snapshot(dealA)).toEqual(before);
    // Can edit their own, but cannot give it away (the new row would fail the policy).
    const edit = await repA.client
      .from("deals")
      .update({ name: "Rep renamed" })
      .eq("id", repDeal)
      .select("name, version");
    expect(edit.data).toEqual([{ name: "Rep renamed", version: 2 }]);
    expectPgError(
      await repA.client.from("deals").update({ owner_id: t.managerA.id }).eq("id", repDeal),
      PERMISSION_DENIED,
    );
    // A manager and an admin can edit the rep's deal.
    for (const user of [t.managerA, t.adminA]) {
      const res = await user.client
        .from("deals")
        .update({ description: `by ${user.displayName}` })
        .eq("id", repDeal)
        .select("id");
      expect(res.data).toEqual([{ id: repDeal }]);
    }
  });
});

describe("deals: stage moves across tenants (CRM-024)", () => {
  async function auditCount(orgId: string): Promise<number> {
    const { count, error } = await getAdminClient()
      .from("audit_events")
      .select("*", { count: "exact", head: true })
      .eq("organization_id", orgId);
    expect(error).toBeNull();
    return count ?? 0;
  }

  it("positive control: A's owner moves A's deal and A's manager reads history and audit", async () => {
    const res = await t.a.client.rpc("move_deal_to_stage", {
      p_org_id: t.orgA.id,
      p_deal_id: dealA,
      p_to_stage_id: wonA,
      p_expected_version: 1,
    });
    expect(res.error).toBeNull();
    const history = await t.managerA.client.from("deal_stage_history").select("id, to_stage_id");
    expect(history.data).toEqual([expect.objectContaining({ to_stage_id: wonA })]);
    const audit = await t.managerA.client
      .from("audit_events")
      .select("action")
      .eq("action", "deal.stage_changed");
    expect(audit.data).toEqual([{ action: "deal.stage_changed" }]);
  });

  it("B cannot move A's deal, through A's org id or through B's own", async () => {
    const before = await snapshot(dealA);
    for (const orgId of [t.orgA.id, t.orgB.id]) {
      expectDomainError(
        await t.b.client.rpc("move_deal_to_stage", {
          p_org_id: orgId,
          p_deal_id: dealA,
          p_to_stage_id: leadA,
          p_expected_version: before?.version ?? 0,
        }),
        "NOT_FOUND",
      );
    }
    expect(await snapshot(dealA)).toEqual(before);
  });

  it("A cannot move A's deal into B's stage (STAGE_NOT_IN_PIPELINE), and nothing changes", async () => {
    const before = await snapshot(dealA);
    const auditBefore = await auditCount(t.orgA.id);
    expectDomainError(
      await t.a.client.rpc("move_deal_to_stage", {
        p_org_id: t.orgA.id,
        p_deal_id: dealA,
        p_to_stage_id: leadB,
        p_expected_version: before?.version ?? 0,
      }),
      "STAGE_NOT_IN_PIPELINE",
    );
    expect(await snapshot(dealA)).toEqual(before);
    expect(await auditCount(t.orgA.id)).toBe(auditBefore);
  });

  it("B reads none of A's history or audit, and a rep of A reads no audit at all", async () => {
    const history = await t.b.client.from("deal_stage_history").select("id");
    expect(history.error).toBeNull();
    expect(history.data).toEqual([]);
    // Org-scoped: B sees none of A's rows (but still reads their own org's creation row).
    const audit = await t.b.client
      .from("audit_events")
      .select("id")
      .eq("organization_id", t.orgA.id);
    expect(audit.error).toBeNull();
    expect(audit.data).toEqual([]);
    const ownAudit = await t.b.client
      .from("audit_events")
      .select("action")
      .eq("organization_id", t.orgB.id)
      .order("created_at", { ascending: true });
    expect(ownAudit.data).toEqual([
      { action: "organization.created" },
      { action: "deal.created" },
    ]);
    const repAudit = await repA.client.from("audit_events").select("id");
    expect(repAudit.data).toEqual([]);
    // Positive control: a rep does read A's history.
    const repHistory = await repA.client.from("deal_stage_history").select("id");
    expect(repHistory.data?.length).toBeGreaterThan(0);
  });

  it("nobody can read the outbox or write history/audit/outbox through the API", async () => {
    expectPgError(await t.a.client.from("outbox_events").select("id"), PERMISSION_DENIED);
    expectPgError(
      await t.a.client
        .from("audit_events")
        .insert({ organization_id: t.orgA.id, entity_type: "deal", entity_id: dealA, action: "x" }),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.a.client.from("deal_stage_history").delete().eq("deal_id", dealA),
      PERMISSION_DENIED,
    );
  });
});
