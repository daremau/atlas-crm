import { describe, expect, it } from "vitest";
import type { ContactCsvRow } from "./csv.js";
import { validateContactRow } from "./validation.js";

function row(values: Partial<ContactCsvRow["values"]> = {}, index = 1): ContactCsvRow {
  return {
    row: index + 1,
    index,
    values: {
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.com",
      phone: "+1 (555) 010-0100",
      jobTitle: "Engineer",
      companyName: "Analytical Engines",
      ...values,
    },
  };
}

describe("validateContactRow", () => {
  it("returns the normalised contact fields", () => {
    const result = validateContactRow(
      row({ email: "Ada@Example.COM", phone: "+1 (555) 010-0100" }),
    );
    expect(result).toEqual({
      ok: true,
      value: {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.com",
        phone: "+15550100100",
        jobTitle: "Engineer",
        companyName: "Analytical Engines",
      },
    });
  });

  it("rejects a row with no name and explains it", () => {
    const result = validateContactRow(row({ firstName: null, lastName: "  " }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("Enter a first or last name");
  });

  it("reports every problem in the row, not just the first", () => {
    const result = validateContactRow(
      row({ firstName: null, lastName: null, email: "bad", phone: "1" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain("Enter a first or last name");
      expect(result.reason).toContain("Enter a valid email address");
      expect(result.reason).toContain("Phone must be 3–50 characters");
    }
  });

  it("accepts a minimal row (one name and an email)", () => {
    const result = validateContactRow(
      row({
        lastName: null,
        phone: null,
        jobTitle: null,
        companyName: null,
      }),
    );
    expect(result.ok).toBe(true);
  });

  it("rejects a row without an email (imports need a key)", () => {
    const result = validateContactRow(row({ email: null }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("Enter an email address");
  });

  it("stores formula-looking values verbatim (output layers escape, not the import)", () => {
    // `=1+1` is a legal name: React escapes it in the UI and the reject report prefixes it on
    // write (CRM-046), and no export feature exists to re-arm it — so the import keeps what the
    // user gave instead of corrupting data by guessing intent.
    const result = validateContactRow(row({ firstName: "=1+1", email: "a@x.com" }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.firstName).toBe("=1+1");
  });

  it("rejects an over-long field with the column reason", () => {
    const result = validateContactRow(row({ firstName: "A".repeat(300), email: "a@x.com" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("First name must be 100 characters or fewer");
  });

  it("deduplicates repeated messages", () => {
    const result = validateContactRow(
      row({ firstName: "a".repeat(101), lastName: "b".repeat(101) }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const messages = result.reason.split("; ");
      expect(new Set(messages).size).toBe(messages.length);
    }
  });
});
