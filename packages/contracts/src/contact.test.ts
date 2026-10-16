import { describe, expect, it } from "vitest";
import {
  archiveContactRequestSchema,
  contactListQuerySchema,
  createContactRequestSchema,
  updateContactRequestSchema,
} from "./index.js";

function messages(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.error?.issues.map((issue) => issue.message) ?? [];
}

describe("createContactRequestSchema", () => {
  it("trims text, keeps the email's casing and turns empty strings into null", () => {
    const parsed = createContactRequestSchema.parse({
      firstName: "  Ann ",
      lastName: "",
      email: "  Ann@Example.COM ",
      phone: " ",
      jobTitle: " CTO ",
      notes: "",
    });
    expect(parsed).toEqual({
      firstName: "Ann",
      lastName: null,
      email: "Ann@Example.COM",
      phone: null,
      jobTitle: "CTO",
      notes: null,
    });
  });

  it("keeps omitted keys omitted, so the API can default the owner", () => {
    const parsed = createContactRequestSchema.parse({ lastName: "Lee" });
    expect(Object.keys(parsed)).toEqual(["lastName"]);
  });

  it("accepts either name alone, but needs one", () => {
    expect(createContactRequestSchema.safeParse({ firstName: "Ann" }).success).toBe(true);
    expect(createContactRequestSchema.safeParse({ lastName: "Lee" }).success).toBe(true);
    expect(messages(createContactRequestSchema.safeParse({}))).toEqual([
      "Enter a first or last name",
    ]);
    expect(
      messages(createContactRequestSchema.safeParse({ firstName: "  ", lastName: "" })),
    ).toEqual(["Enter a first or last name"]);
  });

  it("gives human messages for a bad email and company", () => {
    expect(
      messages(createContactRequestSchema.safeParse({ firstName: "A", email: "nope" })),
    ).toEqual(["Enter a valid email address"]);
    expect(
      messages(createContactRequestSchema.safeParse({ firstName: "A", companyId: "x" })),
    ).toEqual(["Choose a valid company"]);
  });

  it("accepts a null company and null owner", () => {
    const parsed = createContactRequestSchema.parse({
      firstName: "A",
      companyId: null,
      ownerId: null,
    });
    expect(parsed.companyId).toBeNull();
    expect(parsed.ownerId).toBeNull();
  });

  it.each(["normalizedEmail", "fullName", "organizationId", "version", "id", "createdAt"])(
    "rejects the server-owned key %s",
    (key) => {
      const result = createContactRequestSchema.safeParse({ firstName: "A", [key]: "x" });
      expect(result.success).toBe(false);
      expect(messages(result)[0]).toMatch(/^Only .* can be set$/);
    },
  );
});

describe("updateContactRequestSchema", () => {
  it("requires expectedVersion and at least one field", () => {
    expect(updateContactRequestSchema.safeParse({ firstName: "A" }).success).toBe(false);
    expect(messages(updateContactRequestSchema.safeParse({ expectedVersion: 1 }))).toEqual([
      "Change at least one field",
    ]);
    expect(updateContactRequestSchema.safeParse({ expectedVersion: 1, phone: null }).success).toBe(
      true,
    );
  });

  it("refuses clearing both names at once", () => {
    expect(
      messages(
        updateContactRequestSchema.safeParse({ expectedVersion: 1, firstName: "", lastName: null }),
      ),
    ).toEqual(["Enter a first or last name"]);
  });

  it("rejects mass assignment", () => {
    const result = updateContactRequestSchema.safeParse({
      expectedVersion: 1,
      firstName: "A",
      normalizedEmail: "x@y.zz",
    });
    expect(result.success).toBe(false);
  });
});

describe("archiveContactRequestSchema", () => {
  it("takes only expectedVersion", () => {
    expect(archiveContactRequestSchema.safeParse({ expectedVersion: 2 }).success).toBe(true);
    expect(archiveContactRequestSchema.safeParse({ expectedVersion: 2, x: 1 }).success).toBe(false);
  });
});

describe("contactListQuerySchema", () => {
  it("defaults: name asc, active, 25", () => {
    expect(contactListQuerySchema.parse({})).toEqual({
      limit: 25,
      sort: "name",
      dir: "asc",
      archived: "active",
    });
  });

  it("dates default to newest first and a blank q is dropped", () => {
    const parsed = contactListQuerySchema.parse({ sort: "updatedAt", q: "  " });
    expect(parsed.dir).toBe("desc");
    expect(parsed.q).toBeUndefined();
  });

  it("rejects out-of-range limits and bad ids", () => {
    expect(contactListQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(contactListQuerySchema.safeParse({ companyId: "x" }).success).toBe(false);
    expect(contactListQuerySchema.safeParse({ sort: "email" }).success).toBe(false);
  });
});
