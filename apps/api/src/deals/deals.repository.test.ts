import { describe, expect, it, vi } from "vitest";
import type { PinoLogger } from "nestjs-pino";
import { DomainError } from "../common/errors/domain-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";
import { DealsRepository } from "./deals.repository.js";

const ORG = "0f0e0d0c-0b0a-4908-8706-050403020100";
const PLACEMENT = {
  pipelineId: "11111111-1111-4111-8111-111111111111",
  stageId: "22222222-2222-4222-8222-222222222222",
};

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
  const repo = new DealsRepository(logger);
  try {
    await repo.create(failingClient(error), ORG, { name: "A" }, PLACEMENT);
  } catch (caught) {
    return caught instanceof DomainError ? caught.code : "NOT_A_DOMAIN_ERROR";
  }
  return "NO_ERROR";
}

const fk = (name: string) => ({
  code: "23503",
  message: `insert or update on table "deals" violates foreign key constraint "${name}"`,
});

describe("DealsRepository constraint mapping (by constraint name)", () => {
  it.each([
    ["deals_company_fkey", "COMPANY_NOT_FOUND"],
    ["deals_primary_contact_fkey", "CONTACT_NOT_FOUND"],
    ["deals_owner_fkey", "OWNER_NOT_MEMBER"],
    ["deals_pipeline_fkey", "PIPELINE_NOT_FOUND"],
    ["deals_stage_fkey", "STAGE_NOT_IN_PIPELINE"],
  ])("maps %s to %s", async (constraint, code) => {
    expect(await codeOf(fk(constraint))).toBe(code);
  });

  it("does not mistake another foreign key for one of these", async () => {
    expect(await codeOf(fk("deals_organization_id_fkey"))).toBe("INTERNAL_ERROR");
  });

  it("maps an RLS refusal to FORBIDDEN, but a missing grant stays an internal error", async () => {
    expect(
      await codeOf({
        code: "42501",
        message: 'new row violates row-level security policy for table "deals"',
      }),
    ).toBe("FORBIDDEN");
    expect(await codeOf({ code: "42501", message: "permission denied for table deals" })).toBe(
      "INTERNAL_ERROR",
    );
  });
});

describe("DealsRepository.moveToStage", () => {
  const DEAL = "33333333-3333-4333-8333-333333333333";
  const STAGE = "22222222-2222-4222-8222-222222222222";

  function rpcClient(result: { data: unknown; error: unknown }) {
    const rpc = vi.fn(() => Promise.resolve(result));
    return { client: { rpc } as unknown as UserSupabaseClient, rpc };
  }

  it("maps the arguments to the RPC's p_* parameters", async () => {
    const { client, rpc } = rpcClient({ data: [], error: null });
    const repo = new DealsRepository(logger);
    // An empty result is a bug in the function, not a client error.
    await expect(
      repo.moveToStage(
        client,
        ORG,
        DEAL,
        STAGE,
        7,
        "req_test",
        "00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01",
      ),
    ).rejects.toThrow(/no row/);
    expect(rpc).toHaveBeenCalledWith("move_deal_to_stage", {
      p_org_id: ORG,
      p_deal_id: DEAL,
      p_to_stage_id: STAGE,
      p_expected_version: 7,
      p_request_id: "req_test",
      p_traceparent: "00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01",
    });
  });

  it("omits a null traceparent so the SQL default applies", async () => {
    const { client, rpc } = rpcClient({ data: [], error: null });
    const repo = new DealsRepository(logger);
    await expect(repo.moveToStage(client, ORG, DEAL, STAGE, 7, "req_test", null)).rejects.toThrow(
      /no row/,
    );
    expect(rpc).toHaveBeenCalledWith("move_deal_to_stage", {
      p_org_id: ORG,
      p_deal_id: DEAL,
      p_to_stage_id: STAGE,
      p_expected_version: 7,
      p_request_id: "req_test",
    });
  });

  it.each(["VERSION_CONFLICT", "DEAL_ARCHIVED", "STAGE_NOT_IN_PIPELINE", "NOT_FOUND", "FORBIDDEN"])(
    "maps the RPC's %s to the same API code",
    async (code) => {
      const { client } = rpcClient({
        data: null,
        error: { name: "PostgrestError", code: "P0001", message: code, details: "", hint: "" },
      });
      const repo = new DealsRepository(logger);
      await expect(
        repo.moveToStage(client, ORG, DEAL, STAGE, 1, "req_test", null),
      ).rejects.toMatchObject({ code });
    },
  );
});
