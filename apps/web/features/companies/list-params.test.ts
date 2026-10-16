import { describe, expect, it } from "vitest";
import {
  DEFAULT_PARAMS,
  clearFilters,
  hasActiveFilters,
  listHref,
  parseListParams,
  serializeListParams,
  toApiQuery,
  toggleSort,
  withChange,
} from "./list-params";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

describe("parseListParams", () => {
  it("uses the defaults for an empty query", () => {
    expect(parseListParams({})).toEqual({
      q: undefined,
      sort: "name",
      dir: "asc",
      owner: undefined,
      industry: undefined,
      archived: "active",
      cursor: undefined,
    });
  });

  it("reads valid values and derives the default direction from the sort", () => {
    const params = parseListParams({
      q: "acme",
      sort: "updatedAt",
      owner: "me",
      industry: "Retail",
      archived: "all",
      cursor: "abc",
    });
    expect(params).toMatchObject({
      q: "acme",
      sort: "updatedAt",
      dir: "desc",
      owner: "me",
      industry: "Retail",
      archived: "all",
      cursor: "abc",
    });
  });

  it("drops invalid values to their defaults without discarding the valid ones", () => {
    const params = parseListParams({
      sort: "nonsense",
      dir: "sideways",
      archived: "maybe",
      owner: "not-a-uuid",
      q: "x".repeat(101),
      industry: "Retail",
    });
    expect(params).toMatchObject({
      sort: "name",
      dir: "asc",
      archived: "active",
      owner: undefined,
      q: undefined,
      industry: "Retail",
    });
  });

  it("takes the first of repeated values and ignores empty ones", () => {
    expect(parseListParams({ q: ["first", "second"], industry: "" })).toMatchObject({
      q: "first",
      industry: undefined,
    });
  });
});

describe("serializeListParams", () => {
  it("omits defaults", () => {
    expect(serializeListParams(DEFAULT_PARAMS)).toBe("");
    expect(listHref(DEFAULT_PARAMS)).toBe("/app/companies");
  });

  it("round-trips every field", () => {
    const params = parseListParams({
      q: "a&b c",
      sort: "createdAt",
      dir: "asc",
      owner: OTHER,
      industry: "Real estate",
      archived: "archived",
      cursor: "eyJ4IjoxfQ",
    });
    const reparsed = parseListParams(
      Object.fromEntries(new URLSearchParams(serializeListParams(params))),
    );
    expect(reparsed).toEqual(params);
  });
});

describe("changing the list state", () => {
  const withCursor = { ...DEFAULT_PARAMS, cursor: "page-2" };

  it("drops the cursor whenever sort, direction or a filter changes", () => {
    expect(withChange(withCursor, { q: "acme" }).cursor).toBeUndefined();
    expect(withChange(withCursor, { archived: "all" }).cursor).toBeUndefined();
    expect(toggleSort(withCursor, "name").cursor).toBeUndefined();
    expect(clearFilters(withCursor).cursor).toBeUndefined();
  });

  it("keeps the cursor only when the change is the cursor itself", () => {
    expect(withChange(DEFAULT_PARAMS, { cursor: "page-2" }).cursor).toBe("page-2");
  });

  it("flips the direction on the same column and resets it on a new one", () => {
    const desc = toggleSort(DEFAULT_PARAMS, "name");
    expect(desc).toMatchObject({ sort: "name", dir: "desc" });
    expect(toggleSort(desc, "name")).toMatchObject({ sort: "name", dir: "asc" });
    expect(toggleSort(desc, "updatedAt")).toMatchObject({ sort: "updatedAt", dir: "desc" });
    expect(toggleSort(DEFAULT_PARAMS, "createdAt")).toMatchObject({
      sort: "createdAt",
      dir: "desc",
    });
  });

  it("reports and clears active filters but keeps the sort", () => {
    const filtered = { ...DEFAULT_PARAMS, sort: "updatedAt" as const, dir: "asc" as const, q: "x" };
    expect(hasActiveFilters(DEFAULT_PARAMS)).toBe(false);
    expect(hasActiveFilters(filtered)).toBe(true);
    expect(hasActiveFilters({ ...DEFAULT_PARAMS, archived: "all" })).toBe(true);
    const cleared = clearFilters(filtered);
    expect(hasActiveFilters(cleared)).toBe(false);
    expect(cleared).toMatchObject({ sort: "updatedAt", dir: "asc" });
  });
});

describe("toApiQuery", () => {
  it("resolves `me` to the caller and passes everything else through", () => {
    const query = toApiQuery({ ...DEFAULT_PARAMS, owner: "me", q: "acme", cursor: "c" }, USER);
    expect(query.get("ownerId")).toBe(USER);
    expect(query.get("q")).toBe("acme");
    expect(query.get("cursor")).toBe("c");
    expect(query.get("limit")).toBe("25");
    expect(toApiQuery({ ...DEFAULT_PARAMS, owner: OTHER }, USER).get("ownerId")).toBe(OTHER);
    expect(toApiQuery(DEFAULT_PARAMS, USER).has("ownerId")).toBe(false);
  });
});
