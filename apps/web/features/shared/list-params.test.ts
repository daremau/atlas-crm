import { describe, expect, it } from "vitest";
import { collectValid, droppedUrlKeys, toggleSort, withChange } from "./list-params";
import type { BaseListParams } from "./list-params";

const base: BaseListParams = {
  q: undefined,
  sort: "name",
  dir: "asc",
  archived: "active",
  cursor: "abc",
};

describe("collectValid", () => {
  it("keeps valid values, skips empty ones and judges each value on its own", () => {
    const accepted = collectValid(
      { a: "1", b: ["2", "3"], c: "", d: "bad", e: undefined },
      ["a", "b", "c", "d", "e"],
      (_key, value) => value !== "bad",
    );
    expect(accepted).toEqual({ a: "1", b: "2" });
  });
});

describe("droppedUrlKeys", () => {
  it("reports keys that carried a value but parsed out", () => {
    expect(
      droppedUrlKeys(
        { owner: "nope", companyId: "c1", q: "x", empty: "" },
        { owner: undefined, companyId: "c1", q: "x" },
        ["owner", "companyId", "q"],
      ),
    ).toEqual(["owner"]);
  });
});

describe("withChange and toggleSort", () => {
  it("drops the cursor on any change except a cursor change", () => {
    expect(withChange(base, { q: "x" }).cursor).toBeUndefined();
    expect(withChange(base, { cursor: "next" }).cursor).toBe("next");
  });

  it("resets the direction when the sort column changes", () => {
    expect(withChange(base, { sort: "updatedAt" })).toMatchObject({
      sort: "updatedAt",
      dir: "desc",
    });
  });

  it("flips the direction on the same column and starts a new one at its default", () => {
    expect(toggleSort(base, "name").dir).toBe("desc");
    expect(toggleSort(base, "createdAt")).toMatchObject({ sort: "createdAt", dir: "desc" });
  });
});
