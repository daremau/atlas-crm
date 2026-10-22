import { describe, expect, it } from "vitest";
import { DEAL_EDIT_FIELDS, DEAL_FIELD_LABELS, formatDealField } from "./conflict";
import type { DealEditValues, DealNames } from "./conflict";

const OWNER = "11111111-1111-4111-8111-111111111111";
const COMPANY = "22222222-2222-4222-8222-222222222222";
const CONTACT = "33333333-3333-4333-8333-333333333333";
const names: DealNames = {
  owners: new Map([[OWNER, "Mia Manager"]]),
  companies: new Map([[COMPANY, "Acme"]]),
  contacts: new Map([[CONTACT, "Ada Lovelace"]]),
};
const values: DealEditValues = {
  name: "Big deal",
  value: "1250.5",
  currency: "EUR",
  companyId: COMPANY,
  primaryContactId: CONTACT,
  ownerId: OWNER,
  expectedCloseDate: "2026-11-05",
  description: "",
};

describe("formatDealField", () => {
  it("formats money with the record's own currency, as text", () => {
    expect(formatDealField("value", values, names)).toBe("€1,250.50");
    expect(formatDealField("value", { ...values, currency: "USD" }, names)).toBe("$1,250.50");
  });

  it("shows names, never ids", () => {
    expect(formatDealField("ownerId", values, names)).toBe("Mia Manager");
    expect(formatDealField("companyId", values, names)).toBe("Acme");
    expect(formatDealField("primaryContactId", values, names)).toBe("Ada Lovelace");
    for (const field of DEAL_EDIT_FIELDS) {
      const text = formatDealField(field, values, names);
      expect(text).not.toContain(OWNER);
      expect(text).not.toContain(COMPANY);
      expect(text).not.toContain(CONTACT);
    }
  });

  it("handles empty and unknown values", () => {
    const empty = { ...values, companyId: "", primaryContactId: "", ownerId: "" };
    expect(formatDealField("companyId", empty, names)).toBe("No company");
    expect(formatDealField("primaryContactId", empty, names)).toBe("No contact");
    expect(formatDealField("ownerId", empty, names)).toBe("Unassigned");
    expect(formatDealField("description", values, names)).toBe("Not set");
    expect(formatDealField("ownerId", { ...values, ownerId: COMPANY }, names)).toBe(
      "Former member",
    );
    expect(formatDealField("companyId", { ...values, companyId: OWNER }, names)).toBe(
      "Unknown company",
    );
  });

  it("formats the close date and has a label for every field", () => {
    expect(formatDealField("expectedCloseDate", values, names)).toBe("5 Nov 2026");
    for (const field of DEAL_EDIT_FIELDS) expect(DEAL_FIELD_LABELS[field]).not.toBe("");
  });
});
