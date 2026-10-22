import { describe, expect, it } from "vitest";
import type { PinoLogger } from "nestjs-pino";
import { DomainError } from "../common/errors/domain-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";
import { TasksRepository } from "./tasks.repository.js";

const ORG = "0f0e0d0c-0b0a-4908-8706-050403020100";
const USER = "44444444-4444-4444-8444-444444444444";

const logger = {
  error: () => undefined,
  warn: () => undefined,
  info: () => undefined,
} as unknown as PinoLogger;

interface PgError {
  code: string;
  message: string;
  details?: string;
}

function failure(error: PgError) {
  return Promise.resolve({
    data: null,
    error: { name: "PostgrestError", details: "", hint: "", ...error },
  });
}

/** A client whose insert fails with the given Postgres error. */
function failingInsert(error: PgError) {
  const chain = { select: () => ({ single: () => failure(error) }) };
  return { from: () => ({ insert: () => chain }) } as unknown as UserSupabaseClient;
}

/** A client whose RPC fails with the given Postgres error. */
function failingRpc(error: PgError) {
  return { rpc: () => failure(error) } as unknown as UserSupabaseClient;
}

async function codeOf(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (caught) {
    return caught instanceof DomainError ? caught.code : "NOT_A_DOMAIN_ERROR";
  }
  return "NO_ERROR";
}

const repo = new TasksRepository(logger);
const create = (error: PgError) => () =>
  repo.create(failingInsert(error), ORG, USER, { title: "A" });

const fk = (name: string) => ({
  code: "23503",
  message: `insert or update on table "tasks" violates foreign key constraint "${name}"`,
});

describe("TasksRepository constraint mapping (by constraint name)", () => {
  it.each([
    ["tasks_company_fkey", "COMPANY_NOT_FOUND"],
    ["tasks_contact_fkey", "CONTACT_NOT_FOUND"],
    ["tasks_deal_fkey", "DEAL_NOT_FOUND"],
    ["tasks_assignee_fkey", "ASSIGNEE_NOT_MEMBER"],
  ])("maps %s to %s", async (constraint, code) => {
    expect(await codeOf(create(fk(constraint)))).toBe(code);
  });

  it("does not mistake another foreign key for one of these", async () => {
    expect(await codeOf(create(fk("tasks_organization_id_fkey")))).toBe("INTERNAL_ERROR");
  });

  it("maps an RLS refusal to FORBIDDEN, but a missing grant stays an internal error", async () => {
    expect(
      await codeOf(
        create({
          code: "42501",
          message: 'new row violates row-level security policy for table "tasks"',
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await codeOf(create({ code: "42501", message: "permission denied for table tasks" })),
    ).toBe("INTERNAL_ERROR");
  });
});

describe("TasksRepository.changeStatus", () => {
  it.each(["NOT_FOUND", "FORBIDDEN", "TASK_ARCHIVED", "VERSION_CONFLICT", "AUTH_REQUIRED"])(
    "maps the RPC's %s",
    async (code) => {
      const client = failingRpc({ code: "P0001", message: code });
      expect(await codeOf(() => repo.changeStatus(client, ORG, USER, "complete", 1))).toBe(code);
    },
  );

  it("never passes an unknown database message through", async () => {
    const client = failingRpc({ code: "P0001", message: "something internal" });
    expect(await codeOf(() => repo.changeStatus(client, ORG, USER, "reopen", 1))).toBe(
      "INTERNAL_ERROR",
    );
  });
});
