import { describe, expect, it } from "vitest";
import type { Activity } from "@atlas/contracts";
import {
  dayKey,
  dayLabel,
  formatClock,
  formatDate,
  formatEntryTime,
  formatEntryTitle,
  groupByDay,
  localInputToIso,
  utcOffset,
} from "./time";
import type { OffsetMinutes } from "./time";

const ID = "0b8a6f2e-6a53-4f0a-8c5d-1d2e3f4a5b6c";
/** UTC+10 (for example Brisbane, no DST) and UTC-5. */
const plus10: OffsetMinutes = () => 600;
const minus5: OffsetMinutes = () => -300;

function activity(occurredAt: string, n = 0): Activity {
  return {
    id: ID.replace(/.$/, String(n)),
    type: "NOTE",
    body: "x",
    metadata: null,
    occurredAt,
    createdAt: occurredAt,
    actorId: null,
    companyId: null,
    contactId: null,
    dealId: ID,
  };
}

describe("formatting", () => {
  const instant = new Date("2026-03-05T09:07:00.000Z");

  it("formats the clock, date and day key in UTC", () => {
    expect(formatClock(instant, utcOffset)).toBe("09:07");
    expect(formatDate(instant, utcOffset)).toBe("5 Mar 2026");
    expect(dayKey(instant, utcOffset)).toBe("2026-03-05");
  });

  it("labels the UTC pass and leaves the browser pass bare", () => {
    expect(formatEntryTime(instant, utcOffset, true)).toBe("09:07 UTC");
    expect(formatEntryTime(instant, plus10, false)).toBe("19:07");
    expect(formatEntryTitle(instant, utcOffset, true)).toBe("5 Mar 2026 09:07 UTC");
  });

  it("moves across midnight in a shifted zone", () => {
    expect(dayKey(instant, plus10)).toBe("2026-03-05");
    expect(dayKey(new Date("2026-03-05T15:00:00.000Z"), plus10)).toBe("2026-03-06");
    expect(formatClock(new Date("2026-03-05T02:30:00.000Z"), minus5)).toBe("21:30");
    expect(dayKey(new Date("2026-03-05T02:30:00.000Z"), minus5)).toBe("2026-03-04");
  });

  it("accepts an offset-bearing ISO value from the API", () => {
    expect(formatClock(new Date("2026-03-05T10:07:00+01:00"), utcOffset)).toBe("09:07");
  });
});

describe("dayLabel", () => {
  const now = new Date("2026-03-05T12:00:00.000Z");

  it("says Today, Yesterday, then the date", () => {
    expect(dayLabel(new Date("2026-03-05T00:00:00.000Z"), now, utcOffset)).toBe("Today");
    expect(dayLabel(new Date("2026-03-04T23:59:59.000Z"), now, utcOffset)).toBe("Yesterday");
    expect(dayLabel(new Date("2026-03-03T23:59:59.000Z"), now, utcOffset)).toBe("3 Mar 2026");
  });

  it("follows the zone at the UTC-midnight boundary", () => {
    const justAfterMidnightUtc = new Date("2026-03-05T00:30:00.000Z");
    expect(dayLabel(justAfterMidnightUtc, now, utcOffset)).toBe("Today");
    // In UTC-5 that instant is 19:30 on the 4th, while "now" is 07:00 on the 5th.
    expect(dayLabel(justAfterMidnightUtc, now, minus5)).toBe("Yesterday");
  });

  it("steps back across a month and year", () => {
    const newYear = new Date("2026-01-01T10:00:00.000Z");
    expect(dayLabel(new Date("2025-12-31T23:00:00.000Z"), newYear, utcOffset)).toBe("Yesterday");
  });
});

describe("groupByDay", () => {
  const now = new Date("2026-03-05T12:00:00.000Z");

  it("groups consecutive entries per day and keeps the order", () => {
    const groups = groupByDay(
      [
        activity("2026-03-05T11:00:00.000Z", 1),
        activity("2026-03-05T01:00:00.000Z", 2),
        activity("2026-03-04T22:00:00.000Z", 3),
        activity("2026-02-01T08:00:00.000Z", 4),
      ],
      now,
      utcOffset,
    );
    expect(groups.map((group) => [group.label, group.items.length])).toEqual([
      ["Today", 2],
      ["Yesterday", 1],
      ["1 Feb 2026", 1],
    ]);
  });

  it("regroups the same entries in another zone", () => {
    const items = [
      activity("2026-03-05T00:30:00.000Z", 1),
      activity("2026-03-04T20:00:00.000Z", 2),
    ];
    expect(groupByDay(items, now, utcOffset).map((group) => group.label)).toEqual([
      "Today",
      "Yesterday",
    ]);
    expect(groupByDay(items, now, minus5).map((group) => group.label)).toEqual(["Yesterday"]);
  });

  it("returns nothing for no entries", () => {
    expect(groupByDay([], now, utcOffset)).toEqual([]);
  });
});

describe("localInputToIso", () => {
  it("treats blank as now (undefined)", () => {
    expect(localInputToIso("")).toBeUndefined();
    expect(localInputToIso("  ")).toBeUndefined();
  });

  it("converts a datetime-local value to an ISO UTC string", () => {
    const iso = localInputToIso("2026-03-05T09:07");
    expect(iso).toMatch(/^2026-03-0[45]T|^2026-03-05T/);
    expect(iso).toBe(new Date("2026-03-05T09:07").toISOString());
    expect(iso).toMatch(/Z$/);
  });

  it("returns null for garbage", () => {
    expect(localInputToIso("not a date")).toBeNull();
  });
});
