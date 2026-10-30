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

const PIPELINE = "0b6f7a4e-5f0a-4b0e-8d0e-6a9a2f6a1111";
const STAGE = "1c7f7a4e-5f0a-4b0e-8d0e-6a9a2f6a2222";
const USER = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";

describe("parseListParams", () => {
  it("defaults to newest first, active, any status", () => {
    expect(parseListParams({})).toMatchObject({
      sort: "createdAt",
      dir: "desc",
      status: "all",
      archived: "active",
    });
  });

  it("reads every filter and ignores bad values one by one", () => {
    const params = parseListParams({
      q: "renewal",
      sort: "value",
      dir: "asc",
      pipelineId: PIPELINE,
      stageId: "nope",
      status: "won",
      owner: "me",
      companyId: "nope",
      contactId: USER,
      archived: "all",
      minValue: "100",
      maxValue: "1000.50",
      closeFrom: "2027-01-01",
      closeTo: "2027-12-31",
    });
    expect(params).toMatchObject({
      q: "renewal",
      sort: "value",
      dir: "asc",
      pipelineId: PIPELINE,
      stageId: undefined,
      status: "won",
      owner: "me",
      companyId: undefined,
      contactId: USER,
      archived: "all",
      minValue: "100",
      maxValue: "1000.50",
      closeFrom: "2027-01-01",
      closeTo: "2027-12-31",
    });
  });

  it("drops malformed ranges and keeps the valid half", () => {
    expect(
      parseListParams({
        minValue: "abc",
        maxValue: "50",
        closeFrom: "2027-13-01",
        closeTo: "2027-01-01",
      }),
    ).toMatchObject({
      minValue: undefined,
      maxValue: "50",
      closeFrom: undefined,
      closeTo: "2027-01-01",
    });
    // min above max cannot be committed: the second key fails against the first.
    expect(parseListParams({ minValue: "100", maxValue: "20" })).toMatchObject({
      minValue: "100",
      maxValue: undefined,
    });
  });

  it("falls back for an unknown sort or status", () => {
    expect(parseListParams({ sort: "bogus", status: "bogus" })).toMatchObject({
      sort: "createdAt",
      status: "all",
    });
  });
});

describe("serializeListParams", () => {
  it("omits defaults and round-trips the rest", () => {
    expect(serializeListParams(DEFAULT_PARAMS)).toBe("");
    const params = parseListParams({ sort: "value", status: "open", stageId: STAGE, owner: "me" });
    expect(
      parseListParams(Object.fromEntries(new URLSearchParams(serializeListParams(params)))),
    ).toEqual(params);
  });

  it("builds list links", () => {
    expect(listHref(DEFAULT_PARAMS)).toBe("/app/deals");
    expect(listHref({ ...DEFAULT_PARAMS, status: "lost" })).toBe("/app/deals?status=lost");
  });
});

describe("withChange / toggleSort / clearFilters", () => {
  const base = parseListParams({ pipelineId: PIPELINE, stageId: STAGE, cursor: "abc" });

  it("drops the cursor on any change but its own", () => {
    expect(withChange(base, { status: "won" }).cursor).toBeUndefined();
    expect(withChange(base, { cursor: "next" }).cursor).toBe("next");
  });

  it("drops the stage when the pipeline changes, keeps it otherwise", () => {
    expect(withChange(base, { pipelineId: undefined }).stageId).toBeUndefined();
    expect(withChange(base, { status: "open" }).stageId).toBe(STAGE);
  });

  it("starts a new column at its default direction and flips the same one", () => {
    expect(toggleSort(DEFAULT_PARAMS, "name")).toMatchObject({ sort: "name", dir: "asc" });
    expect(toggleSort(DEFAULT_PARAMS, "value")).toMatchObject({ sort: "value", dir: "desc" });
    const byValue = toggleSort(DEFAULT_PARAMS, "value");
    expect(toggleSort(byValue, "value")).toMatchObject({ sort: "value", dir: "asc" });
  });

  it("clears filters but keeps the sort", () => {
    const filtered = parseListParams({ sort: "value", status: "won", q: "x" });
    expect(hasActiveFilters(filtered)).toBe(true);
    const cleared = clearFilters(filtered);
    expect(cleared.sort).toBe("value");
    expect(hasActiveFilters(cleared)).toBe(false);
  });
});

describe("toApiQuery", () => {
  it("resolves me to the caller and sends the filters", () => {
    const query = toApiQuery(
      parseListParams({
        owner: "me",
        status: "open",
        contactId: USER,
        sort: "value",
        minValue: "20",
        maxValue: "30.5",
        closeFrom: "2027-01-01",
        closeTo: "2027-06-30",
      }),
      USER,
    );
    expect(query.get("ownerId")).toBe(USER);
    expect(query.get("status")).toBe("open");
    expect(query.get("contactId")).toBe(USER);
    expect(query.get("sort")).toBe("value");
    expect(query.get("limit")).toBe("25");
    expect(query.get("minValue")).toBe("20");
    expect(query.get("maxValue")).toBe("30.5");
    expect(query.get("closeFrom")).toBe("2027-01-01");
    expect(query.get("closeTo")).toBe("2027-06-30");
  });
});
