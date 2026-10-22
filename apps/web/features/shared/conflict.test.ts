import { describe, expect, it } from "vitest";
import { conflictItems, mergeOnConflict } from "./conflict";

const FIELDS = ["name", "value", "owner"] as const;
type F = (typeof FIELDS)[number];
const rec = (name: string, value: string, owner: string): Record<F, string> => ({
  name,
  value,
  owner,
});

describe("mergeOnConflict", () => {
  it("takes their change where only they changed a field", () => {
    const result = mergeOnConflict(
      FIELDS,
      rec("A", "1.00", "x"),
      rec("B", "1.00", "x"),
      rec("A", "1.00", "x"),
    );
    expect(result.theirs).toEqual(["name"]);
    expect(result.both).toEqual([]);
    expect(result.mine).toEqual([]);
    expect(result.values.name).toBe("B");
  });

  it("keeps my change where only I changed a field", () => {
    const result = mergeOnConflict(
      FIELDS,
      rec("A", "1.00", "x"),
      rec("A", "1.00", "x"),
      rec("A", "2.00", "x"),
    );
    expect(result.mine).toEqual(["value"]);
    expect(result.values.value).toBe("2.00");
  });

  it("keeps mine and flags a field both changed to different values", () => {
    const result = mergeOnConflict(
      FIELDS,
      rec("A", "1.00", "x"),
      rec("B", "1.00", "x"),
      rec("C", "1.00", "x"),
    );
    expect(result.both).toEqual(["name"]);
    expect(result.theirs).toEqual([]);
    expect(result.values.name).toBe("C");
  });

  it("is not a conflict when both changed to the same value", () => {
    const result = mergeOnConflict(
      FIELDS,
      rec("A", "1.00", "x"),
      rec("B", "1.00", "x"),
      rec("B", "1.00", "x"),
    );
    expect(result.both).toEqual([]);
    expect(result.theirs).toEqual([]);
    expect(result.mine).toEqual([]);
    expect(result.values.name).toBe("B");
  });

  it("reports nothing when only the version moved", () => {
    const same = rec("A", "1.00", "x");
    const result = mergeOnConflict(FIELDS, same, { ...same }, { ...same, value: "1.00" });
    expect(result.theirs).toEqual([]);
    expect(result.both).toEqual([]);
    expect(result.mine).toEqual([]);
    expect(result.values).toEqual(same);
  });

  it("keeps the field order of the list in every category", () => {
    const result = mergeOnConflict(
      FIELDS,
      rec("A", "1", "x"),
      rec("B", "2", "y"),
      rec("A", "1", "x"),
    );
    expect(result.theirs).toEqual(["name", "value", "owner"]);
    const both = mergeOnConflict(
      FIELDS,
      rec("A", "1", "x"),
      rec("B", "2", "y"),
      rec("C", "3", "z"),
    );
    expect(both.both).toEqual(["name", "value", "owner"]);
  });

  it("treats unchanged fields as the latest value", () => {
    const result = mergeOnConflict(
      FIELDS,
      rec("A", "1", "x"),
      rec("A", "1", "x"),
      rec("A", "1", "x"),
    );
    expect(result.values).toEqual(rec("A", "1", "x"));
  });
});

describe("conflictItems", () => {
  const labels = { name: "Name", value: "Value", owner: "Owner" };
  const format = (field: F, values: Record<F, string>) => `<${values[field]}>`;

  it("describes each category in field order", () => {
    const base = rec("A", "1", "x");
    const latest = rec("B", "1", "y");
    const mine = rec("C", "2", "x");
    const merge = mergeOnConflict(FIELDS, base, latest, mine);
    expect(conflictItems(FIELDS, merge, latest, mine, labels, format)).toEqual([
      {
        field: "name",
        kind: "both",
        label: "Name",
        text: "Also changed by someone else: theirs <B>, yours <C>",
      },
      { field: "value", kind: "mine", label: "Value", text: "Your change: <2>" },
      {
        field: "owner",
        kind: "theirs",
        label: "Owner",
        text: "Changed by someone else: now <y>",
      },
    ]);
  });

  it("is empty when only the version moved", () => {
    const same = rec("A", "1", "x");
    const merge = mergeOnConflict(FIELDS, same, same, same);
    expect(conflictItems(FIELDS, merge, same, same, labels, format)).toEqual([]);
  });
});
