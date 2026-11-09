import { describe, expect, it } from "vitest";
import { importContactRowSchema, normalizeImportedPhone } from "./import.js";

const row = {
  firstName: "Ada",
  lastName: "Lovelace",
  email: "Ada@Example.COM",
  phone: "+1 (555) 010-0100",
  jobTitle: "Engineer",
  companyName: "Analytical Engines",
};

describe("normalizeImportedPhone", () => {
  it("compacts phone punctuation into an optional leading plus and digits", () => {
    expect(normalizeImportedPhone("+1 (555) 010-0100")).toBe("+15550100100");
    expect(normalizeImportedPhone("555.010.0100")).toBe("5550100100");
    expect(normalizeImportedPhone(" 0044 20 7946 0958 ")).toBe("00442079460958");
  });

  it("keeps values that contain more than phone formatting", () => {
    expect(normalizeImportedPhone("ext. 5")).toBe("ext. 5");
    expect(normalizeImportedPhone("call the office")).toBe("call the office");
  });

  it("turns blank values into null and keeps null", () => {
    expect(normalizeImportedPhone("   ")).toBeNull();
    expect(normalizeImportedPhone("()")).toBeNull();
    expect(normalizeImportedPhone(null)).toBeNull();
  });
});

describe("importContactRowSchema", () => {
  it("normalises a fully populated row", () => {
    expect(
      importContactRowSchema.parse({
        ...row,
        firstName: "  Ada  ",
        lastName: " Lovelace ",
        jobTitle: "  Engineer ",
        companyName: " Analytical Engines ",
      }),
    ).toEqual({
      firstName: "Ada",
      lastName: "Lovelace",
      email: "ada@example.com",
      phone: "+15550100100",
      jobTitle: "Engineer",
      companyName: "Analytical Engines",
    });
  });

  it("treats blank optional fields as null", () => {
    expect(
      importContactRowSchema.parse({
        firstName: "Ada",
        lastName: "",
        email: "ada@example.com",
        phone: "",
        jobTitle: "  ",
        companyName: "",
      }),
    ).toEqual({
      firstName: "Ada",
      lastName: null,
      email: "ada@example.com",
      phone: null,
      jobTitle: null,
      companyName: null,
    });
  });

  it("requires an email (imports need a duplicate/idempotency key)", () => {
    for (const email of ["", "   ", null]) {
      const result = importContactRowSchema.safeParse({ ...row, email });
      expect(result.success, String(email)).toBe(false);
      if (!result.success) {
        expect(result.error.issues.map((issue) => issue.message)).toContain(
          "Enter an email address",
        );
      }
    }
  });

  it("requires at least one name", () => {
    const result = importContactRowSchema.safeParse({
      ...row,
      firstName: "",
      lastName: "   ",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.message)).toContain(
        "Enter a first or last name",
      );
    }
  });

  it("rejects an invalid email and says why", () => {
    const result = importContactRowSchema.safeParse({ ...row, email: "not-an-email" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe("Enter a valid email address");
    }
  });

  it("applies the contacts field limits", () => {
    expect(importContactRowSchema.safeParse({ ...row, firstName: "a".repeat(101) }).success).toBe(
      false,
    );
    expect(importContactRowSchema.safeParse({ ...row, jobTitle: "a".repeat(151) }).success).toBe(
      false,
    );
    expect(importContactRowSchema.safeParse({ ...row, companyName: "a".repeat(201) }).success).toBe(
      false,
    );
    expect(
      importContactRowSchema.safeParse({ ...row, email: `${"a".repeat(250)}@x.com` }).success,
    ).toBe(false);
  });

  it("rejects a phone that is too short after cleanup", () => {
    const result = importContactRowSchema.safeParse({ ...row, phone: "(1)" });
    expect(result.success).toBe(false);
  });

  it("keeps a phone with letters as trimmed text", () => {
    expect(importContactRowSchema.parse({ ...row, phone: " ext. 555 " }).phone).toBe("ext. 555");
  });

  it("rejects unknown keys (the parser supplies exactly the six columns)", () => {
    expect(importContactRowSchema.safeParse({ ...row, notes: "x" }).success).toBe(false);
  });

  it("reports every field problem for one row, so a reject reason is complete", () => {
    const result = importContactRowSchema.safeParse({
      firstName: "",
      lastName: "",
      email: "bad",
      phone: "1",
      jobTitle: "a".repeat(151),
      companyName: "a".repeat(201),
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      // Name, email, phone, job title and company name.
      expect(result.error.issues.length).toBeGreaterThanOrEqual(5);
    }
  });
});
