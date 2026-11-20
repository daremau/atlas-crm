"use client";

import { useDroppable } from "@dnd-kit/core";
import Link from "next/link";
import type { PipelineStage } from "@atlas/contracts";
import { cn } from "cn";
import { StageBadge } from "../stage-badge";
import { COLUMN_LIMIT } from "../board-params";
import type { BoardCard } from "./board-model";
import { countLabel } from "./board-model";
import { MovableCard, StaticCard } from "./movable-card";

/** One stage: a drop target with its heading, count and cards. */
export function BoardColumn({
  stage,
  stages,
  cards,
  hasMore,
  viewAllHref,
  pendingIds,
  onMove,
}: {
  stage: PipelineStage;
  stages: readonly PipelineStage[];
  cards: readonly BoardCard[];
  /** The server cut this column at its limit. */
  hasMore: boolean;
  viewAllHref: string;
  pendingIds: ReadonlySet<string>;
  onMove: (card: BoardCard, stage: PipelineStage) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const headingId = `stage-${stage.id}`;
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      className={cn(
        "flex w-64 shrink-0 snap-start flex-col gap-2.5 rounded-xl border border-border bg-secondary/65 p-2.5",
        isOver && "border-ring ring-2 ring-ring/40",
      )}
    >
      <header className="flex items-center justify-between gap-2 px-1 py-1">
        <h2 id={headingId} className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <StageBadge name={stage.name} type={stage.type} />
        </h2>
        <span
          className="rounded-md bg-card px-2 py-0.5 text-xs font-semibold text-muted-foreground tabular-nums"
          aria-label={`${countLabel(cards.length, hasMore)} deals`}
        >
          {countLabel(cards.length, hasMore)}
        </span>
      </header>
      {cards.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
          No deals
        </p>
      ) : (
        <ul className="flex max-h-[65vh] flex-col gap-2 overflow-y-auto pr-0.5">
          {cards.map((card) =>
            card.movable ? (
              <MovableCard
                key={card.id}
                card={card}
                stages={stages}
                pending={pendingIds.has(card.id)}
                onMove={onMove}
              />
            ) : (
              <StaticCard key={card.id} card={card} />
            ),
          )}
        </ul>
      )}
      {hasMore ? (
        <p className="px-1 pb-1 text-xs text-muted-foreground">
          Showing the {COLUMN_LIMIT} most recently updated.{" "}
          <Link href={viewAllHref} className="font-medium underline underline-offset-4">
            View all<span className="sr-only"> {stage.name} deals</span>
          </Link>
        </p>
      ) : null}
    </section>
  );
}
