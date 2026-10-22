import { describe, expect, it } from "vitest";
import { activityLinks, parseActivityCursor, timelineTarget } from "./links";

describe("activityLinks (D-064)", () => {
  it("links a deal with its company and primary contact", () => {
    expect(activityLinks({ kind: "deal", id: "d", companyId: "c", primaryContactId: "p" })).toEqual(
      { dealId: "d", companyId: "c", contactId: "p" },
    );
  });

  it("leaves out what a deal does not have", () => {
    expect(
      activityLinks({ kind: "deal", id: "d", companyId: null, primaryContactId: null }),
    ).toEqual({ dealId: "d" });
    expect(
      activityLinks({ kind: "deal", id: "d", companyId: "c", primaryContactId: null }),
    ).toEqual({ dealId: "d", companyId: "c" });
  });

  it("links a contact with its company", () => {
    expect(activityLinks({ kind: "contact", id: "p", companyId: "c" })).toEqual({
      contactId: "p",
      companyId: "c",
    });
    expect(activityLinks({ kind: "contact", id: "p", companyId: null })).toEqual({
      contactId: "p",
    });
  });

  it("links a company to itself only", () => {
    expect(activityLinks({ kind: "company", id: "c" })).toEqual({ companyId: "c" });
  });
});

describe("timelineTarget", () => {
  it("lists by exactly the page's own record", () => {
    expect(
      timelineTarget({ kind: "deal", id: "d", companyId: "c", primaryContactId: "p" }),
    ).toEqual({ dealId: "d" });
    expect(timelineTarget({ kind: "contact", id: "p", companyId: "c" })).toEqual({
      contactId: "p",
    });
    expect(timelineTarget({ kind: "company", id: "c" })).toEqual({ companyId: "c" });
  });
});

describe("parseActivityCursor", () => {
  it("accepts a bounded non-empty string", () => {
    expect(parseActivityCursor("abc")).toBe("abc");
    expect(parseActivityCursor("a".repeat(512))).toBe("a".repeat(512));
  });

  it("ignores everything else", () => {
    expect(parseActivityCursor(undefined)).toBeUndefined();
    expect(parseActivityCursor("")).toBeUndefined();
    expect(parseActivityCursor("a".repeat(513))).toBeUndefined();
    expect(parseActivityCursor(["a", "b"])).toBeUndefined();
  });
});
