import { describe, expect, it } from "vitest";
import {
  createOrganizationRequestSchema,
  organizationSlugSchema,
  pageQuerySchema,
  pageSchema,
} from "./index.js";
import { z } from "zod";

describe("organizationSlugSchema", () => {
  it("trims and lowercases", () => {
    expect(organizationSlugSchema.parse("  Acme-Co ")).toBe("acme-co");
  });

  it.each(["ab", "a b", "-x-", "a--b", "x".repeat(49), "under_score", ""])(
    "rejects %j",
    (value) => {
      expect(organizationSlugSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe("createOrganizationRequestSchema", () => {
  it("accepts name and slug and trims the name", () => {
    expect(createOrganizationRequestSchema.parse({ name: " Acme ", slug: "acme" })).toEqual({
      name: "Acme",
      slug: "acme",
    });
  });

  it("rejects unknown keys (mass assignment)", () => {
    const result = createOrganizationRequestSchema.safeParse({
      name: "Acme",
      slug: "acme",
      createdBy: "x",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a blank or over-long name", () => {
    expect(createOrganizationRequestSchema.safeParse({ name: "  ", slug: "acme" }).success).toBe(
      false,
    );
    expect(
      createOrganizationRequestSchema.safeParse({ name: "x".repeat(101), slug: "acme" }).success,
    ).toBe(false);
  });
});

describe("organization validation messages", () => {
  const messages = (input: unknown) =>
    createOrganizationRequestSchema.safeParse(input).error?.issues.map((i) => i.message);

  it("uses human messages for every rule", () => {
    expect(messages({ name: "", slug: "acme" })).toEqual(["Enter an organization name"]);
    expect(messages({ name: "x".repeat(101), slug: "acme" })).toEqual([
      "Name must be 100 characters or fewer",
    ]);
    expect(messages({ name: "Acme", slug: "ab" })).toEqual(["URL name must be 3–48 characters"]);
    expect(messages({ name: "Acme", slug: "x".repeat(49) })).toEqual([
      "URL name must be 3–48 characters",
    ]);
    expect(messages({ name: "Acme", slug: "A B" })).toEqual([
      "Use lowercase letters, numbers and single hyphens.",
    ]);
    expect(messages({})).toEqual(["Enter an organization name", "Enter a URL name"]);
  });
});

describe("pagination", () => {
  it("defaults the limit to 25", () => {
    expect(pageQuerySchema.parse({})).toEqual({ limit: 25 });
  });

  it("coerces a string limit", () => {
    expect(pageQuerySchema.parse({ limit: "50", cursor: "abc" })).toEqual({
      limit: 50,
      cursor: "abc",
    });
  });

  it.each(["0", "101", "-1", "1.5", "abc"])("rejects limit %s", (limit) => {
    expect(pageQuerySchema.safeParse({ limit }).success).toBe(false);
  });

  it("pageSchema wraps items with a nullable cursor", () => {
    const schema = pageSchema(z.string());
    expect(schema.parse({ items: ["a"], nextCursor: null })).toEqual({
      items: ["a"],
      nextCursor: null,
    });
  });
});
