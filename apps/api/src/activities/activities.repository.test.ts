import { describe, expect, it } from "vitest";
import type { PinoLogger } from "nestjs-pino";
import { DomainError } from "../common/errors/domain-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";
import { ActivitiesRepository } from "./activities.repository.js";

const ORG = "0f0e0d0c-0b0a-4908-8706-050403020100";

const logger = {
  error: () => undefined,
  warn: () => undefined,
  info: () => undefined,
} as unknown as PinoLogger;

/** A client whose insert fails with the given Postgres error. */
function failingClient(error: { code: string; message: string; details?: string }) {
  const result = Promise.resolve({
    data: null,
    error: { name: "PostgrestError", details: "", hint: "", ...error },
  });
  const chain = { select: () => ({ single: () => result }) };
  return { from: () => ({ insert: () => chain }) } as unknown as UserSupabaseClient;
}

async function codeOf(error: { code: string; message: string; details?: string }) {
  const repo = new ActivitiesRepository(logger);
  try {
    await repo.create(failingClient(error), ORG, { actor_id: ORG, type: "NOTE", body: "x" });
  } catch (caught) {
    return caught instanceof DomainError ? caught.code : "NOT_A_DOMAIN_ERROR";
  }
  return "NO_ERROR";
}

describe("ActivitiesRepository constraint mapping", () => {
  it.each([
    ["activities_company_fkey", "COMPANY_NOT_FOUND"],
    ["activities_contact_fkey", "CONTACT_NOT_FOUND"],
    ["activities_deal_fkey", "DEAL_NOT_FOUND"],
  ])("maps %s to %s", async (constraint, code) => {
    expect(
      await codeOf({
        code: "23503",
        message: `insert violates foreign key constraint "${constraint}"`,
      }),
    ).toBe(code);
  });

  it("does not mistake another foreign key for a link", async () => {
    expect(
      await codeOf({
        code: "23503",
        message: 'violates foreign key constraint "activities_actor_id_fkey"',
      }),
    ).toBe("INTERNAL_ERROR");
  });

  it("maps a check violation to VALIDATION_FAILED", async () => {
    expect(
      await codeOf({ code: "23514", message: 'violates check constraint "activities_has_link"' }),
    ).toBe("VALIDATION_FAILED");
  });

  it("maps an RLS refusal to FORBIDDEN", async () => {
    expect(
      await codeOf({
        code: "42501",
        message: 'new row violates row-level security policy for table "activities"',
      }),
    ).toBe("FORBIDDEN");
  });

  it("maps anything else to INTERNAL_ERROR without leaking it", async () => {
    expect(await codeOf({ code: "XX000", message: "boom" })).toBe("INTERNAL_ERROR");
  });
});
