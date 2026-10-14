import { describe, expect, it } from "vitest";
import { organizationSlugSchema } from "@atlas/contracts";
import { slugify } from "./slugify";

describe("slugify", () => {
  it.each([
    ["Acme Inc", "acme-inc"],
    ["  Acme   &  Sons!  ", "acme-sons"],
    ["Café Münster", "cafe-munster"],
    ["--Already-Slugged--", "already-slugged"],
    ["日本語", ""],
    ["", ""],
  ])("%j -> %j", (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it("caps the length at 48 without a trailing hyphen", () => {
    const slug = slugify(`${"a".repeat(47)} bbb`);
    expect(slug.length).toBeLessThanOrEqual(48);
    expect(slug.endsWith("-")).toBe(false);
  });

  it("produces values the contract slug schema accepts", () => {
    for (const name of ["Acme Inc", "Café Münster", "A1 B2 C3"]) {
      expect(organizationSlugSchema.safeParse(slugify(name)).success).toBe(true);
    }
  });
});
