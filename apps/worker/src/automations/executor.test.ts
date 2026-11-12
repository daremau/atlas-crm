import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import { createLogger } from "@atlas/logger";
import type { Logger } from "@atlas/logger";
import { createMetrics } from "@atlas/tracing";
import { AutomationExecutor } from "./executor.js";
import type { DueExecution } from "./executor.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@atlas/database-types";

const ORG = randomUUID();
const EVENT = randomUUID();
const DEAL = randomUUID();

function dueExecution(overrides: Partial<DueExecution> = {}): DueExecution {
  return {
    executionId: randomUUID(),
    ruleId: randomUUID(),
    ruleName: "Review",
    ruleEnabled: true,
    ruleCreatedBy: randomUUID(),
    actions: [
      {
        type: "create_task",
        title: "Manager review required",
        assignee: "rule_creator",
        priority: "HIGH",
        dueInDays: 3,
      },
    ],
    invalid: null,
    ...overrides,
  };
}

function ruleJoin(row: DueExecution) {
  return {
    id: row.executionId,
    rule_id: row.ruleId,
    automation_rules: {
      id: row.ruleId,
      organization_id: ORG,
      name: row.ruleName,
      enabled: row.ruleEnabled,
      created_by: row.ruleCreatedBy,
      trigger_type: "deal.stage_changed",
      conditions: [{ field: "stage", operator: "equals", value: randomUUID() }],
      actions: row.actions,
    },
  };
}

/** A client stub programmable per test: pending rows, deal owner, RPC behavior, update capture. */
function setup(options: {
  pending?: DueExecution[];
  owner?: string | null | undefined;
  rpc?: (
    args: unknown,
  ) => { data?: unknown; error?: { message: string; code?: string } | null } | Promise<never>;
  metrics?: ReturnType<typeof createMetrics>;
  /** Makes the pending-listing query fail with a codeless error (retry path). */
  listError?: { message: string } | undefined;
  /** Makes the deal-owner lookup fail with a codeless error (retry path). */
  ownerError?: { message: string } | undefined;
  /** Makes marking FAILED fail with a codeless error (retry path). */
  markFailedError?: { message: string } | undefined;
  /** Raw execution rows, bypassing the DueExecution → row join (e.g. a dangling rule_id). */
  rawRows?: unknown[] | undefined;
}): {
  executor: AutomationExecutor;
  lines: Record<string, unknown>[];
  rpcCalls: unknown[];
  updates: unknown[];
} {
  const lines: Record<string, unknown>[] = [];
  const logger: Logger = createLogger({
    level: "debug",
    destination: {
      write: (chunk: string) => {
        lines.push(JSON.parse(chunk) as Record<string, unknown>);
      },
    },
  });
  const rpcCalls: unknown[] = [];
  const updates: unknown[] = [];
  const pending = (options.pending ?? []).map(ruleJoin);
  const rows = options.rawRows ?? pending;
  const ownerOption = options.owner;
  const behavior: (args: unknown) =>
    | {
        data?: unknown;
        error?: { message: string; code?: string } | null;
      }
    | Promise<never> =
    options.rpc ??
    (() => ({ data: [{ out_task_ids: [randomUUID()], out_completed: true }], error: null }));

  interface Terminal {
    select: () => Terminal;
    eq: () => Terminal;
    maybeSingle: () => Promise<unknown>;
    then: (resolve: (result: unknown) => void) => void;
    update: (values: unknown) => { eq: () => { eq: () => Promise<unknown> } };
  }
  const terminal = (value: unknown): Terminal => {
    const chain: Terminal = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: () => Promise.resolve(value),
      then: (resolve) => {
        resolve(value);
      },
      update: (values: unknown) => {
        updates.push(values);
        return {
          eq: () => ({
            eq: () =>
              Promise.resolve(
                options.markFailedError === undefined
                  ? { error: null }
                  : { error: options.markFailedError },
              ),
          }),
        };
      },
    };
    return chain;
  };
  const client = {
    from: (table: string) => {
      if (table === "automation_executions")
        return terminal(
          options.listError === undefined
            ? { data: rows, error: null }
            : { data: null, error: options.listError },
        );
      if (table === "deals") {
        return terminal(
          options.ownerError === undefined
            ? ownerOption === undefined
              ? { data: null, error: null }
              : { data: { owner_id: ownerOption }, error: null }
            : { data: null, error: options.ownerError },
        );
      }
      throw new Error(`unexpected table ${table}`);
    },
    rpc: (name: string, args: unknown) => {
      rpcCalls.push({ name, args });
      return Promise.resolve(behavior(args));
    },
  } as unknown as SupabaseClient<Database>;
  return {
    executor: new AutomationExecutor(client, logger, options.metrics),
    lines,
    rpcCalls,
    updates,
  };
}

describe("AutomationExecutor", () => {
  it("does nothing when no executions are pending", async () => {
    const { executor, rpcCalls } = setup({});
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).resolves.toEqual({
      executed: 0,
      skipped: 0,
      failed: 0,
    });
    expect(rpcCalls).toEqual([]);
  });

  it("performs the rule's actions and completes the execution", async () => {
    const execution = dueExecution();
    const { executor, rpcCalls } = setup({ pending: [execution], owner: randomUUID() });
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).resolves.toEqual({
      executed: 1,
      skipped: 0,
      failed: 0,
    });
    expect(rpcCalls).toHaveLength(1);
    const args = (rpcCalls[0] as { args: Record<string, unknown> }).args;
    expect(args).toMatchObject({
      p_org_id: ORG,
      p_execution_id: execution.executionId,
      p_rule_id: execution.ruleId,
      p_event_id: EVENT,
      p_deal_id: DEAL,
    });
    expect(args["p_actions"]).toEqual([
      {
        title: "Manager review required",
        description: null,
        assigned_to: execution.ruleCreatedBy,
        created_by: execution.ruleCreatedBy,
        priority: "HIGH",
        due_in_days: 3,
      },
    ]);
  });

  it("resolves deal_owner from the deal and unassigned when null", async () => {
    const owner = randomUUID();
    const execution = dueExecution({
      actions: [
        {
          type: "create_task",
          title: "Owner task",
          assignee: "deal_owner",
          priority: "MEDIUM",
          dueInDays: 0,
        },
      ],
    });
    const owned = setup({ pending: [execution], owner });
    await owned.executor.executeDue(ORG, EVENT, DEAL, "req_test");
    expect((owned.rpcCalls[0] as { args: Record<string, unknown> }).args["p_actions"]).toEqual([
      expect.objectContaining({ assigned_to: owner }),
    ]);

    const unowned = setup({ pending: [execution], owner: null });
    await unowned.executor.executeDue(ORG, EVENT, DEAL, "req_test");
    expect((unowned.rpcCalls[0] as { args: Record<string, unknown> }).args["p_actions"]).toEqual([
      expect.objectContaining({ assigned_to: null }),
    ]);
  });

  it("skips already-completed executions without performing", async () => {
    const { executor, rpcCalls } = setup({
      pending: [dueExecution()],
      owner: randomUUID(),
      rpc: () => ({ data: [{ out_task_ids: [], out_completed: false }], error: null }),
    });
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).resolves.toEqual({
      executed: 0,
      skipped: 1,
      failed: 0,
    });
    expect(rpcCalls).toHaveLength(1);
  });

  it("marks FAILED on coded errors and continues with the rest", async () => {
    const bad = dueExecution();
    const good = dueExecution();
    const { executor, updates } = setup({
      pending: [bad, good],
      owner: randomUUID(),
      rpc: (args) => {
        if ((args as { p_execution_id: string }).p_execution_id === bad.executionId) {
          return { data: null, error: { code: "P0001", message: "BOOM" } };
        }
        return { data: [{ out_task_ids: [randomUUID()], out_completed: true }], error: null };
      },
    });
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).resolves.toEqual({
      executed: 1,
      skipped: 0,
      failed: 1,
    });
    expect(updates).toHaveLength(1);
    const failed = updates[0] as { status: unknown; error: unknown };
    expect(failed.status).toBe("FAILED");
    expect(typeof failed.error).toBe("string");
  });

  it("marks FAILED when the deal is gone and performs nothing", async () => {
    const { executor, rpcCalls, lines } = setup({ pending: [dueExecution()], owner: undefined });
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).resolves.toEqual({
      executed: 0,
      skipped: 0,
      failed: 1,
    });
    expect(rpcCalls).toEqual([]);
    expect(lines.some((line) => String(line["msg"]).includes("failed permanently"))).toBe(true);
  });

  it("skips disabled rules and rethrows codeless errors for retry", async () => {
    const disabled = setup({ pending: [dueExecution({ ruleEnabled: false })], owner: null });
    await expect(disabled.executor.executeDue(ORG, EVENT, DEAL, "req_test")).resolves.toEqual({
      executed: 0,
      skipped: 1,
      failed: 0,
    });

    const broken = setup({
      pending: [dueExecution()],
      owner: null,
      rpc: () => {
        throw new TypeError("fetch failed");
      },
    });
    await expect(broken.executor.executeDue(ORG, EVENT, DEAL, "req_test")).rejects.toThrow(
      "fetch failed",
    );
  });

  it("rethrows non-Error failures with their string form", async () => {
    const { executor } = setup({
      pending: [dueExecution()],
      owner: null,
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- messageOf's String() fallback only runs for non-Error throws, which TypeScript cannot express
      rpc: () => Promise.reject("boom"),
    });
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).rejects.toBe("boom");
  });

  it("accepts a non-array rule join from PostgREST", async () => {
    const joined = ruleJoin(dueExecution());
    const single = {
      id: joined.id,
      rule_id: joined.rule_id,
      organization_id: joined.automation_rules.organization_id,
      event_id: EVENT,
      status: "PENDING",
      automation_rules: joined.automation_rules,
    };
    const { executor } = setup({ rawRows: [single], owner: randomUUID() });
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).resolves.toEqual({
      executed: 1,
      skipped: 0,
      failed: 0,
    });
  });

  it("records executed/skipped/failed outcome totals", async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const reader = new PeriodicExportingMetricReader({ exporter });
    const provider = new MeterProvider({ readers: [reader] });
    try {
      const { executor } = setup({
        pending: [dueExecution(), dueExecution({ ruleEnabled: false })],
        owner: randomUUID(),
        metrics: createMetrics(provider.getMeter("test-executor")),
      });
      await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).resolves.toEqual({
        executed: 1,
        skipped: 1,
        failed: 0,
      });
      await reader.forceFlush();
      const outcomes = new Map<string, number>();
      for (const batch of exporter.getMetrics()) {
        for (const scope of batch.scopeMetrics) {
          for (const metric of scope.metrics) {
            if (metric.descriptor.name !== "automation.executions") continue;
            for (const point of metric.dataPoints) {
              const outcome = (point.attributes as { outcome?: unknown } | undefined)?.outcome;
              const key = typeof outcome === "string" ? outcome : "unknown";
              const value = typeof point.value === "number" ? point.value : 0;
              outcomes.set(key, (outcomes.get(key) ?? 0) + value);
            }
          }
        }
      }
      expect(outcomes.get("executed")).toBe(1);
      expect(outcomes.get("skipped")).toBe(1);
      expect(outcomes.get("failed")).toBe(0);
    } finally {
      await provider.shutdown();
    }
  });

  it("fails the execution without performing when the rule no longer parses", async () => {
    const { executor, rpcCalls } = setup({
      pending: [
        dueExecution({
          actions: [{ type: "unknown_action" }] as unknown as DueExecution["actions"],
        }),
      ],
      owner: randomUUID(),
    });
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).resolves.toEqual({
      executed: 0,
      skipped: 0,
      failed: 1,
    });
    expect(rpcCalls).toEqual([]);
  });

  it("rethrows when the pending listing itself fails", async () => {
    const { executor } = setup({
      pending: [dueExecution()],
      listError: { message: "db unreachable" },
    });
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).rejects.toThrow(
      "Failed to list pending automation executions: db unreachable",
    );
  });

  it("rethrows when the deal owner lookup fails", async () => {
    const { executor } = setup({
      pending: [dueExecution()],
      owner: randomUUID(),
      ownerError: { message: "db unreachable" },
    });
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).rejects.toThrow(
      "Failed to load deal owner: db unreachable",
    );
  });

  it("rethrows when recording the failure fails", async () => {
    const { executor } = setup({
      pending: [
        dueExecution({
          actions: [{ type: "unknown_action" }] as unknown as DueExecution["actions"],
        }),
      ],
      markFailedError: { message: "db unreachable" },
    });
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).rejects.toThrow(
      "Failed to mark automation execution failed: db unreachable",
    );
  });

  it("fails the execution when its rule row is gone", async () => {
    const orphan = {
      id: randomUUID(),
      rule_id: randomUUID(),
      organization_id: ORG,
      event_id: EVENT,
      status: "PENDING",
      automation_rules: null,
    };
    const { executor, updates } = setup({
      rawRows: [orphan, ruleJoin(dueExecution())],
      owner: randomUUID(),
    });
    // The orphan fails alone; the healthy row still executes (no sweep poison, D-093).
    await expect(executor.executeDue(ORG, EVENT, DEAL, "req_test")).resolves.toEqual({
      executed: 1,
      skipped: 0,
      failed: 1,
    });
    expect(updates).toHaveLength(1);
  });
});
