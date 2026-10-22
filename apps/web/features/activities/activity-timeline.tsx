"use client";

import { ArrowRightLeft, Mail, Phone, StickyNote, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { Activity, ActivityType } from "@atlas/contracts";
import { Button } from "@/components/ui/button";
import { actorName, describeActivity } from "./describe";
import { browserOffset, formatEntryTime, formatEntryTitle, groupByDay, utcOffset } from "./time";

const ICONS: Record<ActivityType, ReactNode> = {
  NOTE: <StickyNote className="size-4" aria-hidden />,
  CALL: <Phone className="size-4" aria-hidden />,
  MEETING: <Users className="size-4" aria-hidden />,
  EMAIL: <Mail className="size-4" aria-hidden />,
  SYSTEM: <ArrowRightLeft className="size-4" aria-hidden />,
};

const noopSubscribe = () => () => undefined;

/**
 * `false` while rendering on the server and during hydration, `true` afterwards (D-066): the
 * switch from UTC to the browser's time zone is a normal re-render, never a hydration mismatch.
 */
function useIsBrowser(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/** A body longer than six lines is clamped, with a Show more / Show less toggle. */
function ActivityBody({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (node === null) return;
    const measure = () => {
      // Only meaningful while clamped; once expanded the toggle must stay.
      if (!expanded) setOverflows(node.scrollHeight > node.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [text, expanded]);

  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <p
        ref={ref}
        className={`w-full text-sm whitespace-pre-wrap [overflow-wrap:anywhere] ${expanded ? "" : "line-clamp-6"}`}
      >
        {text}
      </p>
      {overflows || expanded ? (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="min-h-10 px-0"
          aria-expanded={expanded}
          onClick={() => {
            setExpanded((value) => !value);
          }}
        >
          {expanded ? "Show less" : "Show more"}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * The activity list, grouped by day. Server HTML (and hydration) shows UTC, labelled; the browser
 * then re-renders in its own zone (D-066). `now` comes from the server so the first client render
 * matches the HTML.
 */
export function ActivityTimeline({
  items,
  actors,
  now,
  isDeal,
}: {
  items: readonly Activity[];
  /** User id to display name. */
  actors: Readonly<Record<string, string>>;
  /** Server clock (ISO), the "now" of the UTC pass. */
  now: string;
  isDeal: boolean;
}) {
  const browser = useIsBrowser();
  // Read the clock once the browser takes over; before that the server's `now` keeps the UTC pass
  // identical to the HTML.
  const [clientNow] = useState(() => new Date());
  const names = useMemo(() => new Map(Object.entries(actors)), [actors]);
  const offset = browser ? browserOffset : utcOffset;
  const groups = useMemo(
    () => groupByDay(items, browser ? clientNow : new Date(now), offset),
    [items, browser, clientNow, now, offset],
  );

  if (items.length === 0) {
    return (
      <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
        No activity yet. Notes, calls, meetings and emails you log appear here.
        {isDeal ? " Stage changes appear here automatically." : ""}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group.key} className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-muted-foreground">{group.label}</h3>
          <ol className="flex flex-col divide-y divide-border rounded-xl border border-border">
            {group.items.map((activity) => {
              const when = new Date(activity.occurredAt);
              return (
                <li key={activity.id} className="flex min-w-0 gap-3 p-4">
                  <span className="mt-0.5 shrink-0 text-muted-foreground">
                    {ICONS[activity.type]}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                      <span className="font-medium [overflow-wrap:anywhere]">
                        {describeActivity(activity, actorName(activity.actorId, names))}
                      </span>
                      <time
                        dateTime={activity.occurredAt}
                        title={formatEntryTitle(when, offset, !browser)}
                        className="text-muted-foreground tabular-nums"
                      >
                        {formatEntryTime(when, offset, !browser)}
                      </time>
                    </p>
                    {activity.body === null ? null : <ActivityBody text={activity.body} />}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </div>
  );
}
