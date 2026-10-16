import { describe, expect, it } from "vitest";
import type { PinoLogger } from "nestjs-pino";
import { DomainError } from "../common/errors/domain-error.js";
import type { UserSupabaseClient } from "../supabase/supabase-client.factory.js";
import { ContactsRepository } from "./contacts.repository.js";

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
  const repo = new ContactsRepository(logger);
  try {
    await repo.create(failingClient(error), ORG, { first_name: "A" });
  } catch (caught) {
    return caught instanceof DomainError ? caught.code : "NOT_A_DOMAIN_ERROR";
  }
  return "NO_ERROR";
}

describe("ContactsRepository constraint mapping", () => {
  it("maps the active-email unique index to CONTACT_EMAIL_TAKEN", async () => {
    expect(
      await codeOf({
        code: "23505",
        message: 'duplicate key value violates unique constraint "contacts_org_email_active_key"',
      }),
    ).toBe("CONTACT_EMAIL_TAKEN");
  });

  it("maps the company FK to COMPANY_NOT_FOUND and the owner FK to OWNER_NOT_MEMBER", async () => {
    expect(
      await codeOf({
        code: "23503",
        message: 'violates foreign key constraint "contacts_company_fkey"',
      }),
    ).toBe("COMPANY_NOT_FOUND");
    expect(
      await codeOf({
        code: "23503",
        message: 'violates foreign key constraint "contacts_owner_fkey"',
      }),
    ).toBe("OWNER_NOT_MEMBER");
  });

  it("maps the name check to VALIDATION_FAILED", async () => {
    expect(
      await codeOf({
        code: "23514",
        message: 'violates check constraint "contacts_name_present"',
      }),
    ).toBe("VALIDATION_FAILED");
  });

  it("does not mistake another unique index or foreign key for them", async () => {
    expect(
      await codeOf({ code: "23505", message: 'unique constraint "contacts_org_id_key"' }),
    ).toBe("INTERNAL_ERROR");
    expect(
      await codeOf({
        code: "23503",
        message: 'foreign key constraint "contacts_organization_id_fkey"',
      }),
    ).toBe("INTERNAL_ERROR");
  });
});
