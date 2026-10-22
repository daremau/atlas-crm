import type { Activity } from "@atlas/contracts";

/**
 * Time handling for the activity timeline (D-066).
 *
 * The server cannot know the viewer's time zone, and a timeline groups by day ("Today",
 * "Yesterday"), so server HTML and the hydration pass render in UTC with a "UTC" label, and the
 * client then switches to the browser's zone. Both zones go through the same code: a zone is a
 * function from an instant to its offset in minutes, and every field is read from the shifted
 * instant with the `getUTC*` accessors. Nothing here reads the process or browser zone unless the
 * caller passes `browserOffset`, so output is deterministic and unit-testable.
 */

export type OffsetMinutes = (instant: Date) => number;

export const utcOffset: OffsetMinutes = () => 0;

/** The browser's zone. Only ever used after hydration. */
export const browserOffset: OffsetMinutes = (instant) => -instant.getTimezoneOffset();

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (value: number) => String(value).padStart(2, "0");

interface Parts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function partsOf(instant: Date, offset: OffsetMinutes): Parts {
  const shifted = new Date(instant.getTime() + offset(instant) * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/** `yyyy-mm-dd` of the instant in the zone: the grouping key. */
export function dayKey(instant: Date, offset: OffsetMinutes): string {
  const { year, month, day } = partsOf(instant, offset);
  return `${String(year)}-${pad(month + 1)}-${pad(day)}`;
}

/** `d MMM yyyy`, for example `5 Mar 2026`. */
export function formatDate(instant: Date, offset: OffsetMinutes): string {
  const { year, month, day } = partsOf(instant, offset);
  return `${String(day)} ${MONTHS[month] ?? ""} ${String(year)}`;
}

/** `HH:mm` (24 hours). */
export function formatClock(instant: Date, offset: OffsetMinutes): string {
  const { hour, minute } = partsOf(instant, offset);
  return `${pad(hour)}:${pad(minute)}`;
}

/** "Today", "Yesterday" or `d MMM yyyy`, relative to `now` in the same zone. */
export function dayLabel(instant: Date, now: Date, offset: OffsetMinutes): string {
  const key = dayKey(instant, offset);
  if (key === dayKey(now, offset)) return "Today";
  // 24 hours before `now` is "yesterday's day" except across a DST change, so step back by the
  // calendar day instead: the previous day's key is the day before `now`'s own key.
  const { year, month, day } = partsOf(now, offset);
  const yesterday = new Date(Date.UTC(year, month, day - 1));
  const yesterdayKey = `${String(yesterday.getUTCFullYear())}-${pad(yesterday.getUTCMonth() + 1)}-${pad(yesterday.getUTCDate())}`;
  if (key === yesterdayKey) return "Yesterday";
  return formatDate(instant, offset);
}

export interface DayGroup {
  key: string;
  label: string;
  items: Activity[];
}

/**
 * Groups activities (already newest first) into consecutive days. The input order is kept, so a
 * day that straddles two pages simply appears on both.
 */
export function groupByDay(
  items: readonly Activity[],
  now: Date,
  offset: OffsetMinutes,
): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const item of items) {
    const when = new Date(item.occurredAt);
    const key = dayKey(when, offset);
    const last = groups[groups.length - 1];
    if (last?.key === key) {
      last.items.push(item);
    } else {
      groups.push({ key, label: dayLabel(when, now, offset), items: [item] });
    }
  }
  return groups;
}

/** The time of one entry: `14:05 UTC` before hydration, `14:05` in the browser zone after. */
export function formatEntryTime(instant: Date, offset: OffsetMinutes, utc: boolean): string {
  const clock = formatClock(instant, offset);
  return utc ? `${clock} UTC` : clock;
}

/** The `title` of an entry's time: the full date and time, labelled when it is UTC. */
export function formatEntryTitle(instant: Date, offset: OffsetMinutes, utc: boolean): string {
  return `${formatDate(instant, offset)} ${formatEntryTime(instant, offset, utc)}`;
}

/**
 * Converts a `datetime-local` value (`2026-10-22T14:30`, in the browser's zone) to an ISO UTC
 * string. Blank gives `undefined` ("now" on the server); an unparseable value gives `null`.
 * Must run in the browser: the server does not know the user's zone (D-066).
 */
export function localInputToIso(value: string): string | undefined | null {
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}
