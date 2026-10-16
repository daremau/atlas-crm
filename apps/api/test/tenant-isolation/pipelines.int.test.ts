import { cleanupTestUsers, getAdminClient } from "@atlas/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTenants, expectPgError, PERMISSION_DENIED } from "./fixture.js";
import type { Tenants } from "./fixture.js";

// Straight through PostgREST with real signed-in users. Pipelines and stages are read-only for
// clients (D-050), so besides the 0-row reads every write must be denied with 42501.
let t: Tenants;
let pipelineA: string;
let pipelineB: string;

async function stageCount(pipelineId: string): Promise<number> {
  const { count, error } = await getAdminClient()
    .from("pipeline_stages")
    .select("*", { count: "exact", head: true })
    .eq("pipeline_id", pipelineId);
  expect(error).toBeNull();
  return count ?? 0;
}

beforeAll(async () => {
  t = await createTenants();
  const [a, b] = await Promise.all([
    t.a.client.from("pipelines").select("id").eq("organization_id", t.orgA.id).single(),
    t.b.client.from("pipelines").select("id").eq("organization_id", t.orgB.id).single(),
  ]);
  expect(a.error).toBeNull();
  expect(b.error).toBeNull();
  pipelineA = a.data?.id ?? "";
  pipelineB = b.data?.id ?? "";
  expect(pipelineA).not.toBe("");
});

afterAll(async () => {
  await cleanupTestUsers();
});

describe("pipelines: tenant isolation straight through PostgREST + RLS", () => {
  it("positive control: every member of A sees A's pipeline and six stages", async () => {
    for (const user of [t.a, t.adminA, t.managerA]) {
      const pipes = await user.client
        .from("pipelines")
        .select("id")
        .eq("organization_id", t.orgA.id);
      expect(pipes.error).toBeNull();
      expect(pipes.data?.map((p) => p.id)).toEqual([pipelineA]);
      const stages = await user.client
        .from("pipeline_stages")
        .select("id")
        .eq("pipeline_id", pipelineA);
      expect(stages.data).toHaveLength(6);
    }
  });

  it("B reading A's pipelines and stages gets 0 rows", async () => {
    const pipes = await t.b.client.from("pipelines").select("id").eq("organization_id", t.orgA.id);
    expect(pipes.error).toBeNull();
    expect(pipes.data).toEqual([]);
    const byId = await t.b.client.from("pipelines").select("id").eq("id", pipelineA);
    expect(byId.data).toEqual([]);
    const stages = await t.b.client
      .from("pipeline_stages")
      .select("id")
      .eq("organization_id", t.orgA.id);
    expect(stages.error).toBeNull();
    expect(stages.data).toEqual([]);
  });

  it("B cannot insert a stage into A's pipeline, nor into its own with A's org id", async () => {
    const before = await stageCount(pipelineA);
    expectPgError(
      await t.b.client.from("pipeline_stages").insert({
        organization_id: t.orgA.id,
        pipeline_id: pipelineA,
        name: "Intruder",
        position: 9,
        type: "OPEN",
      }),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.b.client.from("pipeline_stages").insert({
        organization_id: t.orgB.id,
        pipeline_id: pipelineA,
        name: "Intruder",
        position: 9,
        type: "OPEN",
      }),
      PERMISSION_DENIED,
    );
    expect(await stageCount(pipelineA)).toBe(before);
  });

  it("not even A's owner can write: insert, update and delete are denied (42501)", async () => {
    expectPgError(
      await t.a.client.from("pipelines").insert({ organization_id: t.orgA.id, name: "Mine" }),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.a.client.from("pipelines").update({ name: "Renamed" }).eq("id", pipelineA),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.a.client.from("pipelines").delete().eq("id", pipelineA),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.a.client.from("pipeline_stages").update({ name: "X" }).eq("pipeline_id", pipelineA),
      PERMISSION_DENIED,
    );
    expectPgError(
      await t.a.client.from("pipeline_stages").delete().eq("pipeline_id", pipelineA),
      PERMISSION_DENIED,
    );
    const { data } = await getAdminClient()
      .from("pipelines")
      .select("name, is_default")
      .eq("id", pipelineB);
    expect(data).toEqual([{ name: "Sales pipeline", is_default: true }]);
    expect(await stageCount(pipelineA)).toBe(6);
  });
});
