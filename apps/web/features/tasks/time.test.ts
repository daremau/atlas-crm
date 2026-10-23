import { describe, expect, it } from "vitest";
import { utcOffset } from "@/features/activities/time";
import { dueState, formatDueAt, toLocalInputValue } from "./time";

// UTC+13 (Pacific/Auckland in summer), as a fixed offset so the test holds anywhere.
const auckland = () => 13 * 60;

describe("dueState", () => {
  const now = new Date("2027-03-15T12:00:00.000Z");
  const iso = (shiftMs: number): string => new Date(now.getTime() + shiftMs).toISOString();

  it("classifies instants around now", () => {
    expect(dueState(null, now, utcOffset)).toBe("none");
    expect(dueState(iso(-60_000), now, utcOffset)).toBe("overdue");
    expect(dueState(iso(0), now, utcOffset)).toBe("today");
    expect(dueState(iso(3 * 86_400_000), now, utcOffset)).toBe("soon");
    expect(dueState(iso(7 * 86_400_000), now, utcOffset)).toBe("soon");
    expect(dueState(iso(8 * 86_400_000), now, utcOffset)).toBe("later");
    expect(dueState("not-a-date", now, utcOffset)).toBe("none");
  });

  it("decides today by the calendar day of the zone", () => {
    // In UTC both are on the 15th; in UTC+13 now is 01:00 and the due time 12:00 on the 16th.
    const due = "2027-03-15T23:00:00.000Z";
    expect(dueState(due, now, utcOffset)).toBe("today");
    expect(dueState(due, now, auckland)).toBe("today");
    // 10:30 UTC on the 16th: tomorrow in UTC, but 23:30 on the 16th (today) in UTC+13.
    const lateTomorrowUtc = "2027-03-16T10:30:00.000Z";
    expect(dueState(lateTomorrowUtc, now, utcOffset)).toBe("soon");
    expect(dueState(lateTomorrowUtc, now, auckland)).toBe("today");
    const lateTodayUtc = "2027-03-15T10:59:00.000Z";
    expect(dueState(lateTodayUtc, new Date("2027-03-15T10:00:00.000Z"), auckland)).toBe("today");
  });
});

describe("formatDueAt", () => {
  it("formats in the given zone and labels the UTC pass", () => {
    expect(formatDueAt("2027-03-15T14:30:00.000Z", utcOffset, true)).toBe("15 Mar 2027, 14:30 UTC");
    expect(formatDueAt("2027-03-15T14:30:00.000Z", auckland, false)).toBe("16 Mar 2027, 03:30");
  });
});

describe("toLocalInputValue", () => {
  it("gives a datetime-local value, or empty without a due date", () => {
    expect(toLocalInputValue("2027-03-15T14:30:00.000Z")).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/,
    );
    expect(toLocalInputValue(null)).toBe("");
  });
});
