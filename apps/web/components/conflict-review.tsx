"use client";

import { useEffect, useRef } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import type { ConflictItem, ConflictKind } from "@/features/shared/conflict";

/** The labels are long: let them wrap on a phone. */
const WRAP = "h-auto min-h-11 whitespace-normal py-2";

const KIND_BADGE: Record<ConflictKind, string> = {
  theirs: "Someone else",
  both: "Both changed",
  mine: "You",
};

const KIND_STYLE: Record<ConflictKind, string> = {
  theirs: "border-l-foreground/40",
  both: "border-l-destructive border-l-4",
  mine: "border-l-foreground/20 border-dashed",
};

/**
 * Shown under an edit form after a version conflict (409, D-044) when the latest record could be
 * re-read (D-060). It lists what differs, in text (not colour alone), and offers two explicit
 * choices. "Apply" puts the user's edits on top of the latest version in the form WITHOUT saving;
 * "Discard" replaces them. Nothing is saved or overwritten automatically.
 */
export function ConflictReview({
  entity,
  items,
  pending,
  sequence,
  onApply,
  onDiscard,
}: {
  /** "deal", "company" or "contact". */
  entity: string;
  items: readonly ConflictItem<string>[];
  pending: boolean;
  /** Bumps on every new conflict so the heading takes focus again. */
  sequence: number;
  onApply: () => void;
  onDiscard: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [sequence]);

  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3"
    >
      <h3 ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">
        This {entity} changed since you opened it
      </h3>
      <p className="text-sm">
        Review the latest version before saving again. Nothing has been saved yet.
      </p>
      {items.some((item) => item.kind !== "mine") ? null : (
        <p className="text-sm">
          Someone else saved this {entity} (for example archived, unarchived or moved it), but none
          of the fields you can edit here changed.
        </p>
      )}
      {items.length === 0 ? null : (
        <ul className="flex flex-col gap-2 text-sm">
          {items.map((item) => (
            <li
              key={item.field}
              className={cn("flex flex-col gap-0.5 border-l-2 pl-3", KIND_STYLE[item.kind])}
            >
              <span className="font-medium">
                {item.label}{" "}
                <span className="rounded border border-border px-1.5 py-0.5 text-xs font-normal">
                  {KIND_BADGE[item.kind]}
                </span>
              </span>
              <span className="[overflow-wrap:anywhere]">{item.text}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" size="lg" className={WRAP} disabled={pending} onClick={onApply}>
          Apply my changes to the latest version
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className={WRAP}
          disabled={pending}
          onClick={onDiscard}
        >
          Discard my changes and load the latest version
        </Button>
      </div>
    </div>
  );
}
