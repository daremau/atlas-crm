import { describe, expect, it } from "vitest";
import type { Contact } from "@atlas/contracts";
import { changedFields, contactFormSchema, contactToFormValues } from "./schema";

const OWNER = "11111111-1111-4111-8111-111111111111";
const COMPANY = "33333333-3333-4333-8333-333333333333";

const contact: Contact = {
  id: "22222222-2222-4222-8222-222222222222",
  companyId: COMPANY,
  company: { id: COMPANY, name: "Acme", archived: false },
  ownerId: OWNER,
  firstName: "Rae",
  lastName: "Rep",
  fullName: "Rae Rep",
  email: "Rae@Example.com",
  phone: null,
  jobTitle: "Buyer",
  notes: null,
  version: 3,
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-01T10:00:00.000Z",
  archivedAt: null,
};

const blank = contactToFormValues(undefined, { ownerId: OWNER });

describe("contactFormSchema", () => {
  it("asks for a first or last name in plain words, on the first name field", () => {
    const result = contactFormSchema.safeParse(blank);
    expect(result.error?.issues[0]).toMatchObject({
      message: "Enter a first or last name",
      path: ["firstName"],
    });
    expect(contactFormSchema.safeParse({ ...blank, lastName: "Rep" }).success).toBe(true);
    expect(contactFormSchema.safeParse({ ...blank, firstName: "   " }).success).toBe(false);
  });

  it("trims, turns blanks into null and keeps the email's casing", () => {
    expect(
      contactFormSchema.parse({ ...blank, firstName: " Rae ", email: " Rae@Example.com " }),
    ).toMatchObject({
      firstName: "Rae",
      lastName: null,
      email: "Rae@Example.com",
      phone: null,
      companyId: null,
      ownerId: OWNER,
    });
  });

  it("says what is wrong with an email in plain words", () => {
    const result = contactFormSchema.safeParse({ ...blank, firstName: "Rae", email: "nope" });
    expect(result.error?.issues[0]?.message).toBe("Enter a valid email address");
  });

  it("maps empty selects to null and rejects a malformed company", () => {
    expect(contactFormSchema.parse({ ...blank, firstName: "Rae", ownerId: "" }).ownerId).toBeNull();
    const bad = contactFormSchema.safeParse({ ...blank, firstName: "Rae", companyId: "x" });
    expect(bad.error?.issues[0]?.message).toBe("Choose a valid company");
  });
});

describe("changedFields", () => {
  it("returns nothing when the form equals the contact", () => {
    const next = contactFormSchema.parse(contactToFormValues(contact));
    expect(changedFields(contact, next)).toEqual({});
  });

  it("returns only what changed, with null for cleared fields", () => {
    const next = contactFormSchema.parse({
      ...contactToFormValues(contact),
      jobTitle: "",
      companyId: "",
      phone: "555 1234",
    });
    expect(changedFields(contact, next)).toEqual({
      jobTitle: null,
      companyId: null,
      phone: "555 1234",
    });
  });
});
