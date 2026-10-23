"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { browserOffset, utcOffset } from "@/features/activities/time";
import type { OffsetMinutes } from "@/features/activities/time";
import { useIsBrowser } from "@/hooks/use-is-browser";
import { dueState, DUE_STATE_LABELS, formatDueAt } from "./time";

export interface DueClock {
  now: Date;
  offset: OffsetMinutes;
  utc: boolean;
}

/**
 * The clock due dates are shown against (D-066): the server's `now` in UTC until hydration has
 * finished, then the browser's own clock and zone. `serverNow` is an ISO instant.
 */
export function useDueClock(serverNow: string): DueClock {
  const browser = useIsBrowser();
  const [clientNow] = useState(() => new Date());
  return browser
    ? { now: clientNow, offset: browserOffset, utc: false }
    : { now: new Date(serverNow), offset: utcOffset, utc: true };
}

/** "Overdue" / "Due today" / "Due soon" / "Scheduled"; nothing without a due date. */
export function DueBadge({ dueAt, clock }: { dueAt: string | null; clock: DueClock }) {
  const state = dueState(dueAt, clock.now, clock.offset);
  if (dueAt === null || state === "none") return null;
  return (
    <Badge variant={state === "overdue" ? "destructive" : "outline"}>
      <time dateTime={dueAt} title={formatDueAt(dueAt, clock.offset, clock.utc)}>
        {DUE_STATE_LABELS[state]}
      </time>
    </Badge>
  );
}

/** The due date and time, for example `15 Mar 2027, 14:30`. */
export function DueAt({ dueAt, clock }: { dueAt: string; clock: DueClock }) {
  return <time dateTime={dueAt}>{formatDueAt(dueAt, clock.offset, clock.utc)}</time>;
}
