import { cleanupTestUsers, createAnonClient, getLocalSupabase } from "@atlas/testing";
import { afterAll, describe, expect, it } from "vitest";
import { PERMISSION_DENIED, expectPgError } from "./fixture.js";

const anon = createAnonClient();
const ZERO = "00000000-0000-0000-0000-000000000000";
const HASH = "0".repeat(64);

afterAll(async () => {
  await cleanupTestUsers();
});

const TABLES = [
  "organizations",
  "organization_members",
  "organization_invitations",
  "profiles",
  "companies",
  "contacts",
  "activities",
  "deals",
  "tasks",
  "pipelines",
  "pipeline_stages",
  "deal_stage_history",
  "audit_events",
  "outbox_events",
  "import_jobs",
  "automation_rules",
  "automation_executions",
] as const;

const INSERTS = {
  organizations: () => anon.from("organizations").insert({ name: "x", slug: "anon-org" }),
  organization_members: () =>
    anon
      .from("organization_members")
      .insert({ organization_id: ZERO, user_id: ZERO, role: "OWNER" }),
  organization_invitations: () =>
    anon.from("organization_invitations").insert({
      organization_id: ZERO,
      email: "a@example.com",
      role: "OWNER",
      token_hash: HASH,
      expires_at: "2099-01-01T00:00:00Z",
    }),
  profiles: () => anon.from("profiles").insert({ id: ZERO, display_name: "x" }),
  companies: () => anon.from("companies").insert({ organization_id: ZERO, name: "x" }),
  contacts: () => anon.from("contacts").insert({ organization_id: ZERO, first_name: "x" }),
  activities: () =>
    anon
      .from("activities")
      .insert({ organization_id: ZERO, deal_id: ZERO, actor_id: ZERO, type: "NOTE", body: "x" }),
  deals: () =>
    anon.from("deals").insert({
      organization_id: ZERO,
      pipeline_id: ZERO,
      pipeline_stage_id: ZERO,
      name: "x",
      currency: "USD",
    }),
  tasks: () => anon.from("tasks").insert({ organization_id: ZERO, title: "x" }),
  pipelines: () => anon.from("pipelines").insert({ organization_id: ZERO, name: "x" }),
  pipeline_stages: () =>
    anon.from("pipeline_stages").insert({
      organization_id: ZERO,
      pipeline_id: ZERO,
      name: "x",
      position: 0,
      type: "OPEN",
    }),
  deal_stage_history: () =>
    anon
      .from("deal_stage_history")
      .insert({ organization_id: ZERO, deal_id: ZERO, pipeline_id: ZERO, to_stage_id: ZERO }),
  audit_events: () =>
    anon
      .from("audit_events")
      .insert({ organization_id: ZERO, entity_type: "deal", entity_id: ZERO, action: "x" }),
  outbox_events: () =>
    anon.from("outbox_events").insert({
      organization_id: ZERO,
      aggregate_type: "deal",
      aggregate_id: ZERO,
      event_type: "x",
      payload: {},
    }),
  import_jobs: () => anon.from("import_jobs").insert({ organization_id: ZERO, filename: "x.csv" }),
  automation_rules: () =>
    anon.from("automation_rules").insert({
      organization_id: ZERO,
      name: "x",
      conditions: [{ field: "stage", operator: "equals", value: ZERO }],
      actions: [{ type: "create_task", title: "x" }],
    }),
  automation_executions: () =>
    anon
      .from("automation_executions")
      .insert({ organization_id: ZERO, rule_id: ZERO, event_id: ZERO }),
} as const;

/** One anonymous call per public RPC. A new RPC fails the drift test below until it is added. */
const RPC_CALLS = {
  create_organization: () => anon.rpc("create_organization", { p_name: "x", p_slug: "anon-org" }),
  list_members: () => anon.rpc("list_members", { p_org_id: ZERO, p_limit: 1 }),
  change_member_role: () =>
    anon.rpc("change_member_role", { p_org_id: ZERO, p_user_id: ZERO, p_role: "OWNER" }),
  remove_member: () => anon.rpc("remove_member", { p_org_id: ZERO, p_user_id: ZERO }),
  create_invitation: () =>
    anon.rpc("create_invitation", {
      p_org_id: ZERO,
      p_email: "a@example.com",
      p_role: "OWNER",
      p_token_hash: HASH,
    }),
  revoke_invitation: () => anon.rpc("revoke_invitation", { p_org_id: ZERO, p_invitation_id: ZERO }),
  get_invitation_preview: () => anon.rpc("get_invitation_preview", { p_token_hash: HASH }),
  accept_invitation: () => anon.rpc("accept_invitation", { p_token_hash: HASH }),
  list_invitations: () => anon.rpc("list_invitations", { p_org_id: ZERO, p_limit: 1 }),
  list_companies: () => anon.rpc("list_companies", { p_org_id: ZERO, p_limit: 1 }),
  list_contacts: () => anon.rpc("list_contacts", { p_org_id: ZERO, p_limit: 1 }),
  list_deals: () => anon.rpc("list_deals", { p_org_id: ZERO, p_limit: 1 }),
  move_deal_to_stage: () =>
    anon.rpc("move_deal_to_stage", {
      p_org_id: ZERO,
      p_deal_id: ZERO,
      p_to_stage_id: ZERO,
      p_expected_version: 1,
    }),
  list_tasks: () => anon.rpc("list_tasks", { p_org_id: ZERO, p_limit: 1 }),
  get_dashboard: () => anon.rpc("get_dashboard", { p_org_id: ZERO }),
  claim_outbox_events: () => anon.rpc("claim_outbox_events", { p_limit: 1 }),
  fail_outbox_event: () => anon.rpc("fail_outbox_event", { p_id: ZERO, p_error: "x" }),
  execute_automation_actions: () =>
    anon.rpc("execute_automation_actions", {
      p_org_id: ZERO,
      p_execution_id: ZERO,
      p_rule_id: ZERO,
      p_event_id: ZERO,
      p_actions: [],
      p_deal_id: ZERO,
    }),
  fail_import_job: () =>
    anon.rpc("fail_import_job", { p_org_id: ZERO, p_import_id: ZERO, p_error: "x" }),
  find_import_duplicates: () =>
    anon.rpc("find_import_duplicates", { p_org_id: ZERO, p_emails: ["a@example.com"] }),
  insert_import_contacts: () =>
    anon.rpc("insert_import_contacts", { p_org_id: ZERO, p_import_id: ZERO, p_rows: [] }),
  complete_task: () =>
    anon.rpc("complete_task", { p_org_id: ZERO, p_task_id: ZERO, p_expected_version: 1 }),
  reopen_task: () =>
    anon.rpc("reopen_task", { p_org_id: ZERO, p_task_id: ZERO, p_expected_version: 1 }),
} as const;

describe("anonymous (no JWT) access", () => {
  it.each(TABLES)("select on %s is permission denied (42501), not an empty list", async (table) => {
    expectPgError(await anon.from(table).select("*"), PERMISSION_DENIED);
  });

  it.each(TABLES)(
    "insert, update and delete on %s are permission denied (42501)",
    async (table) => {
      expectPgError(await INSERTS[table](), PERMISSION_DENIED);
      expectPgError(
        await anon.from(table).update({}).eq("created_at", "1970-01-01"),
        PERMISSION_DENIED,
      );
      expectPgError(
        await anon.from(table).delete().eq("created_at", "1970-01-01"),
        PERMISSION_DENIED,
      );
    },
  );

  it.each(Object.keys(RPC_CALLS) as (keyof typeof RPC_CALLS)[])(
    "rpc %s is not executable (42501)",
    async (name) => {
      expectPgError(await RPC_CALLS[name](), PERMISSION_DENIED);
    },
  );

  it("covers every RPC PostgREST exposes (drift tripwire)", async () => {
    const { url, serviceRoleKey } = getLocalSupabase();
    const res = await fetch(`${url}/rest/v1/`, {
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
    });
    expect(res.status).toBe(200);
    const spec = (await res.json()) as { paths: Record<string, unknown> };
    const exposed = Object.keys(spec.paths)
      .filter((p) => p.startsWith("/rpc/"))
      .map((p) => p.slice("/rpc/".length))
      .sort();
    expect(exposed).toEqual(Object.keys(RPC_CALLS).sort());
  });
});
