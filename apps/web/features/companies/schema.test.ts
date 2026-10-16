import { describe, expect, it } from "vitest";
import type { Company } from "@atlas/contracts";
import { changedFields, companyFormSchema, companyToFormValues } from "./schema";

const OWNER = "11111111-1111-4111-8111-111111111111";

const company: Company = {
  id: "22222222-2222-4222-8222-222222222222",
  ownerId: OWNER,
  name: "Acme",
  domain: "acme.com",
  website: null,
  phone: null,
  industry: "Retail",
  description: null,
  version: 3,
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-01T10:00:00.000Z",
  archivedAt: null,
};

const blank = companyToFormValues(undefined, OWNER);

describe("companyFormSchema", () => {
  it("asks for a name in plain words", () => {
    const result = companyFormSchema.safeParse(blank);
    expect(result.error?.issues[0]?.message).toBe("Enter a company name");
  });

  it("normalizes the domain and turns blanks into null", () => {
    const result = companyFormSchema.parse({
      ...blank,
      name: "  Acme  ",
      domain: "https://www.Acme.com/pricing",
    });
    expect(result).toMatchObject({
      name: "Acme",
      domain: "acme.com",
      website: null,
      phone: null,
      industry: null,
      description: null,
      ownerId: OWNER,
    });
  });

  it("treats an empty owner as unassigned", () => {
    expect(companyFormSchema.parse({ ...blank, name: "A", ownerId: "" }).ownerId).toBeNull();
  });

  it("explains bad domains, websites and phones", () => {
    const messages = companyFormSchema
      .safeParse({ ...blank, name: "A", domain: "not a domain", website: "ftp://x", phone: "1" })
      .error?.issues.map((issue) => issue.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        "Enter a domain like acme.com",
        "Enter a full web address starting with http:// or https://",
        "Phone must be 3–50 characters",
      ]),
    );
  });
});

describe("changedFields", () => {
  const unchanged = companyFormSchema.parse(companyToFormValues(company));

  it("is empty when nothing changed", () => {
    expect(changedFields(company, unchanged)).toEqual({});
  });

  it("includes only what changed, with cleared fields as null", () => {
    const next = companyFormSchema.parse({
      ...companyToFormValues(company),
      name: "Acme Inc",
      industry: "",
      ownerId: "",
    });
    expect(changedFields(company, next)).toEqual({
      name: "Acme Inc",
      industry: null,
      ownerId: null,
    });
  });
});
