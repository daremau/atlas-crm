import { dayKey, formatClock, formatDate } from "@/features/activities/time";
import type { OffsetMinutes } from "@/features/activities/time";

/**
 * Due-date display for tasks. The API stores instants (D-067); "today" and "due soon" are
 * calendar days in a zone. As in the timeline (D-066), server HTML and the hydration pass use UTC
 * with a "UTC" label, then the browser re-renders in its own zone. Every function takes the zone
 * as an offset, so output is deterministic and unit-testable.
 */

export type DueState = "overdue" | "today" | "soon" | "later" | "none";

/** Days from `now`'s calendar day to the due day, both in the zone (DST-safe: compares keys). */
function daysBetween(now: Date, due: Date, offset: OffsetMinutes): number {
  const toUtcMidnight = (key: string) => Date.parse(`${key}T00:00:00.000Z`);
  return Math.round(
    (toUtcMidnight(dayKey(due, offset)) - toUtcMidnight(dayKey(now, offset))) / 86_400_000,
  );
}

/** `dueAt` is an ISO instant or null. "Soon" is within the next seven calendar days (D-070). */
export function dueState(dueAt: string | null, now: Date, offset: OffsetMinutes): DueState {
  if (dueAt === null) return "none";
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return "none";
  if (due.getTime() < now.getTime()) return "overdue";
  const days = daysBetween(now, due, offset);
  if (days <= 0) return "today";
  if (days <= 7) return "soon";
  return "later";
}

export const DUE_STATE_LABELS: Record<Exclude<DueState, "none">, string> = {
  overdue: "Overdue",
  today: "Due today",
  soon: "Due soon",
  later: "Scheduled",
};

/** `"2027-03-15T14:30:00.000Z"` -> `"15 Mar 2027, 14:30"`, with `" UTC"` before hydration. */
export function formatDueAt(dueAt: string, offset: OffsetMinutes, utc: boolean): string {
  const due = new Date(dueAt);
  const text = `${formatDate(due, offset)}, ${formatClock(due, offset)}`;
  return utc ? `${text} UTC` : text;
}

/**
 * The value for a `datetime-local` input from an ISO instant (`""` when none), in the browser's
 * zone. Only call it in the browser: the edit form renders after a click, never on the server.
 */
export function toLocalInputValue(dueAt: string | null): string {
  if (dueAt === null) return "";
  const due = new Date(dueAt);
  const pad = (part: number): string => String(part).padStart(2, "0");
  return `${String(due.getFullYear())}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T${pad(due.getHours())}:${pad(due.getMinutes())}`;
}
