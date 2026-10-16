import { describe, expect, it } from "vitest";
import {
  DEFAULT_PARAMS,
  clearFilters,
  hasActiveFilters,
  listHref,
  parseListParams,
  serializeListParams,
  toApiQuery,
} from "./list-params";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const COMPANY = "33333333-3333-4333-8333-333333333333";

describe("parseListParams", () => {
  it("uses the defaults for an empty query", () => {
    expect(parseListParams({})).toEqual({
      q: undefined,
      sort: "name",
      dir: "asc",
      owner: undefined,
      companyId: undefined,
      archived: "active",
      cursor: undefined,
    });
  });

  it("reads valid values and derives the default direction from the sort", () => {
    expect(
      parseListParams({
        q: "rae",
        sort: "createdAt",
        owner: "me",
        companyId: COMPANY,
        archived: "all",
        cursor: "abc",
      }),
    ).toMatchObject({
      q: "rae",
      sort: "createdAt",
      dir: "desc",
      owner: "me",
      companyId: COMPANY,
      archived: "all",
      cursor: "abc",
    });
  });

  it("drops invalid values without discarding the valid ones", () => {
    const params = parseListParams({
      q: "x".repeat(101),
      sort: "bogus",
      dir: "sideways",
      owner: "not-a-uuid",
      companyId: "nope",
      archived: "maybe",
      cursor: "keep",
    });
    expect(params).toMatchObject({ ...DEFAULT_PARAMS, cursor: "keep" });
  });

  it("takes the first of repeated values and ignores empty ones", () => {
    expect(parseListParams({ q: ["a", "b"], owner: "", companyId: [COMPANY] })).toMatchObject({
      q: "a",
      owner: undefined,
      companyId: COMPANY,
    });
  });
});

describe("serializeListParams", () => {
  it("round-trips and omits defaults", () => {
    expect(listHref(DEFAULT_PARAMS)).toBe("/app/contacts");
    const params = parseListParams({
      q: "a b",
      sort: "updatedAt",
      dir: "asc",
      owner: OTHER,
      companyId: COMPANY,
      archived: "archived",
    });
    const query = serializeListParams(params);
    expect(parseListParams(Object.fromEntries(new URLSearchParams(query)))).toEqual(params);
    expect(serializeListParams({ ...DEFAULT_PARAMS, sort: "updatedAt", dir: "desc" })).toBe(
      "sort=updatedAt",
    );
  });
});

describe("filters", () => {
  it("knows when filters are active and clears them but keeps the sort", () => {
    expect(hasActiveFilters(DEFAULT_PARAMS)).toBe(false);
    const filtered = { ...DEFAULT_PARAMS, companyId: COMPANY, sort: "createdAt" as const };
    expect(hasActiveFilters(filtered)).toBe(true);
    expect(clearFilters({ ...filtered, cursor: "c" })).toEqual({
      ...DEFAULT_PARAMS,
      sort: "createdAt",
    });
  });
});

describe("toApiQuery", () => {
  it("resolves me to the caller and passes the company filter", () => {
    const query = toApiQuery(
      { ...DEFAULT_PARAMS, owner: "me", companyId: COMPANY, q: "rae" },
      USER,
    );
    expect(query.get("ownerId")).toBe(USER);
    expect(query.get("companyId")).toBe(COMPANY);
    expect(query.get("q")).toBe("rae");
    expect(query.get("limit")).toBe("25");
    expect(toApiQuery({ ...DEFAULT_PARAMS, owner: OTHER }, USER).get("ownerId")).toBe(OTHER);
  });
});
