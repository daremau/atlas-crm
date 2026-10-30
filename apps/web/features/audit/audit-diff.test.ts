import { describe, expect, it } from "vitest";
import { diffSnapshots } from "./audit-diff";

describe("diffSnapshots", () => {
  it("lists changed, added and removed fields only", () => {
    expect(
      diffSnapshots({ name: "Acme", industry: "SaaS", gone: 1 }, { name: "Acme Inc", extra: true }),
    ).toEqual([
      { field: "name", before: "Acme", after: "Acme Inc" },
      { field: "industry", before: "SaaS", after: null },
      { field: "gone", before: "1", after: null },
      { field: "extra", before: null, after: "true" },
    ]);
  });

  it("renders non-strings as JSON and treats both-null as empty", () => {
    expect(diffSnapshots(null, null)).toEqual([]);
    expect(diffSnapshots(null, { n: 2 })).toEqual([{ field: "n", before: null, after: "2" }]);
  });

  it("ignores unchanged fields", () => {
    expect(diffSnapshots({ a: "x" }, { a: "x" })).toEqual([]);
  });
});
