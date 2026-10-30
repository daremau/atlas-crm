import { describe, expect, it } from "vitest";
import {
  DEFAULT_PARAMS,
  clearFilters,
  hasActiveFilters,
  listHref,
  parseListParams,
  serializeListParams,
  toApiQuery,
  withChange,
} from "./list-params";

const USER = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";

describe("parseListParams", () => {
  it("defaults to no filters", () => {
    expect(parseListParams({})).toEqual({
      entityType: undefined,
      action: undefined,
      actor: undefined,
      from: undefined,
      to: undefined,
      cursor: undefined,
    });
  });

  it("reads every filter and ignores bad values one by one", () => {
    const params = parseListParams({
      entityType: "deal",
      action: "deal.created",
      actor: "me",
      from: "2027-01-01T00:00:00.000Z",
      to: "2027-12-31T23:59:59.999Z",
      cursor: "abc",
      entityType2: "deal",
    });
    expect(params).toEqual({
      entityType: "deal",
      action: "deal.created",
      actor: "me",
      from: "2027-01-01T00:00:00.000Z",
      to: "2027-12-31T23:59:59.999Z",
      cursor: "abc",
    });
    expect(
      parseListParams({ entityType: "spaceship", action: "", actor: "nope", from: "yesterday" }),
    ).toEqual(DEFAULT_PARAMS);
  });
});

describe("serializeListParams", () => {
  it("omits unset filters and round-trips the rest", () => {
    expect(serializeListParams(DEFAULT_PARAMS)).toBe("");
    const params = parseListParams({
      entityType: "task",
      actor: USER,
      from: "2027-01-01T00:00:00.000Z",
    });
    expect(
      parseListParams(Object.fromEntries(new URLSearchParams(serializeListParams(params)))),
    ).toEqual(params);
  });

  it("builds list links", () => {
    expect(listHref(DEFAULT_PARAMS)).toBe("/app/audit");
    expect(listHref({ ...DEFAULT_PARAMS, entityType: "deal" })).toBe("/app/audit?entityType=deal");
  });
});

describe("withChange / clearFilters", () => {
  const base = parseListParams({ entityType: "deal", cursor: "abc" });

  it("drops the cursor on any change but its own", () => {
    expect(withChange(base, { entityType: "task" }).cursor).toBeUndefined();
    expect(withChange(base, { cursor: "next" }).cursor).toBe("next");
  });

  it("clears filters but keeps nothing else (no sort on this list)", () => {
    const filtered = parseListParams({ entityType: "deal", action: "deal.created" });
    expect(hasActiveFilters(filtered)).toBe(true);
    const cleared = clearFilters(filtered);
    expect(hasActiveFilters(cleared)).toBe(false);
    expect(cleared).toEqual(DEFAULT_PARAMS);
  });
});

describe("toApiQuery", () => {
  it("resolves me to the caller and sends the filters", () => {
    const query = toApiQuery(
      parseListParams({
        entityType: "member",
        action: "member.removed",
        actor: "me",
        from: "2027-01-01T00:00:00.000Z",
        to: "2027-06-30T23:59:59.999Z",
      }),
      USER,
    );
    expect(query.get("entityType")).toBe("member");
    expect(query.get("action")).toBe("member.removed");
    expect(query.get("actorId")).toBe(USER);
    expect(query.get("from")).toBe("2027-01-01T00:00:00.000Z");
    expect(query.get("to")).toBe("2027-06-30T23:59:59.999Z");
    expect(query.get("limit")).toBe("25");
  });
});
