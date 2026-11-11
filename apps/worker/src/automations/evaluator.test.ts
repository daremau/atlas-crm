import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createLogger } from "@atlas/logger";
import type { Logger } from "@atlas/logger";
import type { DealStageChangedEvent, JobEnvelope } from "@atlas/contracts";
import { PermanentError } from "@atlas/queue";
import { evaluateDealStageChanged } from "./evaluator.js";
import type { AutomationRepository, AutomationRuleRecord } from "./repository.js";
import { parseAutomationRuleRow } from "./repository.js";

const ORG = randomUUID();
const STAGE = randomUUID();

function rule(overrides: Partial<AutomationRuleRecord> = {}): AutomationRuleRecord {
  return {
    id: randomUUID(),
    organizationId: ORG,
    name: "Review big deals",
    enabled: true,
    createdBy: randomUUID(),
    conditions: [
      { field: "stage", operator: "equals", value: STAGE },
      { field: "value", operator: "gte", value: "20000.00" },
    ],
    actions: [],
    ...overrides,
  };
}

function input(toStageId: string = STAGE): { envelope: JobEnvelope; event: DealStageChangedEvent } {
  const jobId = randomUUID();
  return {
    envelope: {
      jobId,
      requestId: `req_${jobId.replaceAll("-", "")}`,
      organizationId: ORG,
      type: "deal.stage_changed",
      payload: {},
      createdAt: new Date().toISOString(),
    },
    event: {
      schemaVersion: 1,
      organizationId: ORG,
      dealId: randomUUID(),
      pipelineId: randomUUID(),
      fromStageId: randomUUID(),
      toStageId,
      fromStageType: "OPEN",
      toStageType: "OPEN",
      actorId: randomUUID(),
      dealVersion: 2,
      occurredAt: new Date().toISOString(),
    },
  };
}

function setup(repo: Partial<AutomationRepository>): {
  repository: AutomationRepository;
  lines: Record<string, unknown>[];
  logger: Logger;
} {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    level: "debug",
    destination: {
      write: (chunk: string) => {
        lines.push(JSON.parse(chunk) as Record<string, unknown>);
      },
    },
  });
  return { repository: repo as AutomationRepository, lines, logger };
}

describe("evaluateDealStageChanged", () => {
  it("records a PENDING execution for each matching rule", async () => {
    const matched = rule();
    const createPendingExecutions = vi.fn((): Promise<{ created: number }> =>
      Promise.resolve({ created: 2 }),
    );
    const { repository, logger } = setup({
      listEnabledRules: (): Promise<AutomationRuleRecord[]> => Promise.resolve([matched, rule()]),
      getDealValue: (): Promise<string | null> => Promise.resolve("25000.00"),
      createPendingExecutions,
    });
    const { envelope, event } = input();
    const summary = await evaluateDealStageChanged(envelope, event, repository, logger);
    expect(summary).toEqual({ evaluated: 2, matched: 2, triggered: 2 });
    expect(createPendingExecutions).toHaveBeenCalledExactlyOnceWith(ORG, envelope.jobId, [
      matched.id,
      expect.any(String),
    ]);
  });

  it("triggers nothing when no rule matches", async () => {
    const createPendingExecutions = vi.fn((): Promise<{ created: number }> =>
      Promise.resolve({ created: 0 }),
    );
    const { repository, logger } = setup({
      listEnabledRules: (): Promise<AutomationRuleRecord[]> => Promise.resolve([rule()]),
      getDealValue: (): Promise<string | null> => Promise.resolve("100.00"),
      createPendingExecutions,
    });
    const { envelope, event } = input(randomUUID());
    expect(await evaluateDealStageChanged(envelope, event, repository, logger)).toEqual({
      evaluated: 1,
      matched: 0,
      triggered: 0,
    });
    expect(createPendingExecutions).not.toHaveBeenCalled();
  });

  it("skips evaluation when the deal is gone", async () => {
    const createPendingExecutions = vi.fn((): Promise<{ created: number }> =>
      Promise.resolve({ created: 0 }),
    );
    const { repository, lines, logger } = setup({
      listEnabledRules: (): Promise<AutomationRuleRecord[]> => Promise.resolve([rule()]),
      getDealValue: (): Promise<string | null> => Promise.resolve(null),
      createPendingExecutions,
    });
    const { envelope, event } = input();
    expect(await evaluateDealStageChanged(envelope, event, repository, logger)).toEqual({
      evaluated: 1,
      matched: 0,
      triggered: 0,
    });
    expect(createPendingExecutions).not.toHaveBeenCalled();
    expect(lines.some((line) => String(line["msg"]).includes("Deal gone"))).toBe(true);
  });
});

describe("parseAutomationRuleRow", () => {
  const row = {
    id: randomUUID(),
    organization_id: ORG,
    name: "Review",
    enabled: true,
    created_by: randomUUID(),
    trigger_type: "deal.stage_changed",
    conditions: [{ field: "stage", operator: "equals", value: randomUUID() }],
    actions: [{ type: "create_task", title: "Review" }],
  };

  it("parses a valid row", () => {
    expect(parseAutomationRuleRow(row)).toMatchObject({
      id: row.id,
      organizationId: ORG,
      name: "Review",
    });
  });

  it("fails loudly on every invalid family", () => {
    const bad = [
      null,
      { ...row, id: 7 },
      { ...row, organization_id: null },
      { ...row, enabled: "yes" },
      { ...row, created_by: 7 },
      { ...row, trigger_type: "deal.created" },
      { ...row, conditions: [] },
      { ...row, conditions: [{ field: "stage", operator: "equals", value: "nope" }] },
      { ...row, actions: [] },
      { ...row, actions: [{ type: "send_email" }] },
    ];
    for (const candidate of bad) {
      expect(() => parseAutomationRuleRow(candidate), JSON.stringify(candidate)).toThrow(
        PermanentError,
      );
    }
  });
});
