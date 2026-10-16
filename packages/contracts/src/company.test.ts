import { describe, expect, it } from "vitest";
import {
  archiveCompanyRequestSchema,
  companyListQuerySchema,
  createCompanyRequestSchema,
  normalizeDomain,
  updateCompanyRequestSchema,
} from "./index.js";

function messages(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.error?.issues.map((issue) => issue.message) ?? [];
}

describe("normalizeDomain", () => {
  it.each([
    ["https://www.Acme.com/", "acme.com"],
    ["  HTTP://acme.com/pricing?x=1#top ", "acme.com"],
    ["www.acme.co.uk", "acme.co.uk"],
    ["acme.com.", "acme.com"],
    ["acme.com", "acme.com"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeDomain(input)).toBe(expected);
  });
});

describe("createCompanyRequestSchema", () => {
  it("normalises the domain, trims text and turns empty strings into null", () => {
    const parsed = createCompanyRequestSchema.parse({
      name: "  Acme  ",
      domain: "https://www.Acme.com/",
      website: "",
      phone: "  ",
      industry: " SaaS ",
      description: "",
    });
    expect(parsed).toEqual({
      name: "Acme",
      domain: "acme.com",
      website: null,
      phone: null,
      industry: "SaaS",
      description: null,
    });
  });

  it("keeps omitted keys omitted, so the API can default the owner", () => {
    const parsed = createCompanyRequestSchema.parse({ name: "Acme" });
    expect(Object.keys(parsed)).toEqual(["name"]);
  });

  it("accepts an explicit null owner (unowned company)", () => {
    expect(createCompanyRequestSchema.parse({ name: "A", ownerId: null }).ownerId).toBeNull();
  });

  it("gives human messages", () => {
    expect(messages(createCompanyRequestSchema.safeParse({ name: "   " }))).toEqual([
      "Enter a company name",
    ]);
    expect(messages(createCompanyRequestSchema.safeParse({ name: "A", domain: "nope" }))).toEqual([
      "Enter a domain like acme.com",
    ]);
    expect(
      messages(createCompanyRequestSchema.safeParse({ name: "A", website: "ftp://x.com" })),
    ).toEqual(["Enter a full web address starting with http:// or https://"]);
    expect(messages(createCompanyRequestSchema.safeParse({ name: "A", phone: "12" }))).toEqual([
      "Phone must be 3–50 characters",
    ]);
    expect(messages(createCompanyRequestSchema.safeParse({ name: "A".repeat(201) }))).toEqual([
      "Name must be 200 characters or fewer",
    ]);
  });

  it.each(["organizationId", "id", "version", "createdAt", "archivedAt", "expectedVersion"])(
    "rejects the server-owned key %s (mass assignment)",
    (key) => {
      const result = createCompanyRequestSchema.safeParse({ name: "A", [key]: "x" });
      expect(result.success).toBe(false);
      expect(messages(result)[0]).toMatch(/^Only name, ownerId/);
    },
  );
});

describe("updateCompanyRequestSchema", () => {
  it("requires expectedVersion", () => {
    expect(messages(updateCompanyRequestSchema.safeParse({ name: "A" }))).toContain(
      "expectedVersion is required",
    );
  });

  it("requires at least one field besides expectedVersion", () => {
    expect(messages(updateCompanyRequestSchema.safeParse({ expectedVersion: 1 }))).toEqual([
      "Change at least one field",
    ]);
  });

  it("allows clearing a field with null or an empty string", () => {
    expect(
      updateCompanyRequestSchema.parse({ expectedVersion: 2, phone: null, industry: "" }),
    ).toEqual({ expectedVersion: 2, phone: null, industry: null });
  });

  it("rejects a non-integer or non-positive version and unknown keys", () => {
    expect(updateCompanyRequestSchema.safeParse({ expectedVersion: 1.5, name: "A" }).success).toBe(
      false,
    );
    expect(updateCompanyRequestSchema.safeParse({ expectedVersion: 0, name: "A" }).success).toBe(
      false,
    );
    expect(
      updateCompanyRequestSchema.safeParse({ expectedVersion: 1, name: "A", version: 9 }).success,
    ).toBe(false);
  });
});

describe("archiveCompanyRequestSchema", () => {
  it("accepts only expectedVersion", () => {
    expect(archiveCompanyRequestSchema.parse({ expectedVersion: 3 })).toEqual({
      expectedVersion: 3,
    });
    expect(archiveCompanyRequestSchema.safeParse({}).success).toBe(false);
    expect(archiveCompanyRequestSchema.safeParse({ expectedVersion: 1, name: "x" }).success).toBe(
      false,
    );
  });
});

describe("companyListQuerySchema", () => {
  it("defaults to name ascending, 25 per page, active companies", () => {
    expect(companyListQuerySchema.parse({})).toEqual({
      limit: 25,
      sort: "name",
      dir: "asc",
      archived: "active",
    });
  });

  it("defaults dates to descending and honours an explicit direction", () => {
    expect(companyListQuerySchema.parse({ sort: "createdAt" }).dir).toBe("desc");
    expect(companyListQuerySchema.parse({ sort: "updatedAt", dir: "asc" }).dir).toBe("asc");
  });

  it("caps the limit at 100 and trims q (blank q is dropped)", () => {
    expect(companyListQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(companyListQuerySchema.parse({ q: "  acme " }).q).toBe("acme");
    expect(companyListQuerySchema.parse({ q: "   " }).q).toBeUndefined();
    expect(companyListQuerySchema.safeParse({ q: "x".repeat(101) }).success).toBe(false);
  });

  it("rejects unknown sorts, filters and a non-uuid owner", () => {
    expect(companyListQuerySchema.safeParse({ sort: "version" }).success).toBe(false);
    expect(companyListQuerySchema.safeParse({ archived: "maybe" }).success).toBe(false);
    expect(companyListQuerySchema.safeParse({ ownerId: "me" }).success).toBe(false);
  });
});
