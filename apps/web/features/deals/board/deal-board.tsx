"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { Announcements, DragEndEvent, ScreenReaderInstructions } from "@dnd-kit/core";
import {
  startTransition,
  useEffect,
  useId,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { PipelineStage } from "@atlas/contracts";
import { Button } from "@/components/ui/button";
import { moveDeal } from "../actions";
import { applyMove, cardsInStage } from "./board-model";
import type { BoardCard } from "./board-model";
import { BoardColumn } from "./board-column";
import { DealCardView } from "./deal-card";
import { columnCoordinateGetter } from "./keyboard";

const INSTRUCTIONS: ScreenReaderInstructions = {
  draggable:
    "To pick up a deal, press space or enter. Use the left and right arrow keys to choose a stage, then press space to drop it, or escape to cancel. You can also use the Move button on the card.",
};

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
function subscribeReducedMotion(notify: () => void): () => void {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", notify);
  return () => {
    query.removeEventListener("change", notify);
  };
}
const prefersReducedMotion = () => window.matchMedia(REDUCED_MOTION).matches;

interface Problem {
  dealId: string;
  dealName: string;
  message: string;
}

type FocusTarget = { dealId: string; via: "menu" | "handle" } | null;

interface DealBoardProps {
  orgId: string;
  stages: readonly PipelineStage[];
  cards: readonly BoardCard[];
  /** Stage ids whose column the server cut at its limit. */
  truncatedStageIds: readonly string[];
  /** Per stage id: the list view of that stage with the board's filters. */
  viewAllHrefs: Readonly<Record<string, string>>;
}

/**
 * The board (D-059): server-rendered columns, `useOptimistic` for the instant move, then the
 * Server Action; the optimistic value is replaced by the refreshed server data when the
 * transition ends (or simply dropped when the move fails).
 */
export function DealBoard({
  orgId,
  stages,
  cards,
  truncatedStageIds,
  viewAllHrefs,
}: DealBoardProps) {
  const [optimistic, applyOptimistic] = useOptimistic(cards, applyMove);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const banner = useRef<HTMLDivElement>(null);
  const [lifted, setLifted] = useState<BoardCard | null>(null);
  const focusAfter = useRef<FocusTarget>(null);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    prefersReducedMotion,
    () => false,
  );
  const dndId = useId();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: columnCoordinateGetter(stages.map((stage) => stage.id)),
    }),
  );

  const announcements: Announcements = useMemo(() => {
    const stageName = (id: string | number) =>
      stages.find((stage) => stage.id === id)?.name ?? "another stage";
    const dealName = (id: string | number) =>
      optimistic.find((card) => card.id === id)?.name ?? "the deal";
    return {
      onDragStart: ({ active }) => `Picked up ${dealName(active.id)}.`,
      onDragOver: ({ active, over }) =>
        over === null
          ? `${dealName(active.id)} is not over a stage.`
          : `${dealName(active.id)} is over ${stageName(over.id)}.`,
      onDragEnd: ({ active, over }) =>
        over === null
          ? `${dealName(active.id)} was dropped outside the stages.`
          : `Dropped ${dealName(active.id)} on ${stageName(over.id)}.`,
      onDragCancel: ({ active }) => `Move cancelled. ${dealName(active.id)} stays where it was.`,
    };
  }, [optimistic, stages]);

  // After a keyboard move the card is re-rendered in another column, which drops focus. Put it
  // back on the same control once the move has settled.
  useEffect(() => {
    const target = focusAfter.current;
    if (target === null || pendingIds.has(target.dealId)) return;
    focusAfter.current = null;
    const attribute = target.via === "menu" ? "data-card-menu" : "data-card-handle";
    document.querySelector<HTMLElement>(`[${attribute}="${target.dealId}"]`)?.focus();
  });

  // A failed move: put focus on the banner that names the deal, not on <body> (CRM-023 QA F1).
  useEffect(() => {
    if (problem !== null) banner.current?.focus();
  }, [problem]);

  function dismissProblem() {
    const dealId = problem?.dealId;
    setProblem(null);
    // Back to the card's Move button while the card is still on the board, else the heading.
    const button =
      dealId !== undefined && optimistic.some((card) => card.id === dealId)
        ? document.querySelector<HTMLElement>(`[data-card-menu="${dealId}"]`)
        : null;
    (button ?? document.getElementById("board-heading"))?.focus();
  }

  function move(card: BoardCard, stage: PipelineStage, via: "menu" | "handle" | "pointer") {
    const current = optimistic.find((candidate) => candidate.id === card.id) ?? card;
    if (current.stageId === stage.id || pendingIds.has(card.id)) return;
    focusAfter.current = via === "pointer" ? null : { dealId: card.id, via };
    setPendingIds((previous) => new Set(previous).add(card.id));
    setProblem(null);
    setStatus("");
    startTransition(async () => {
      applyOptimistic({ dealId: card.id, stageId: stage.id });
      let outcome: Awaited<ReturnType<typeof moveDeal>>;
      try {
        outcome = await moveDeal(orgId, card.id, stage.id, card.version);
        // A failure keeps focus on the banner, so the success-path focus return must not run.
        if (!outcome.ok) focusAfter.current = null;
      } finally {
        setPendingIds((previous) => {
          const next = new Set(previous);
          next.delete(card.id);
          return next;
        });
      }
      if (outcome.ok) setStatus(`Moved ${card.name} to ${stage.name}`);
      else setProblem({ dealId: card.id, dealName: card.name, message: outcome.message });
    });
  }

  function onDragEnd(event: DragEndEvent) {
    setLifted(null);
    const { active, over } = event;
    if (over === null) return;
    const card = optimistic.find((candidate) => candidate.id === active.id);
    const stage = stages.find((candidate) => candidate.id === over.id);
    if (card === undefined || stage === undefined) return;
    move(card, stage, event.activatorEvent instanceof KeyboardEvent ? "handle" : "pointer");
  }

  const truncated = new Set(truncatedStageIds);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p role="status" className="sr-only">
        {status}
      </p>
      {problem === null ? null : (
        <div
          ref={banner}
          role="alert"
          tabIndex={-1}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <p className="min-w-0 [overflow-wrap:anywhere]">
            <strong className="font-semibold">{problem.dealName}</strong> was not moved.{" "}
            {problem.message}
          </p>
          <Button type="button" variant="outline" className="min-h-11" onClick={dismissProblem}>
            Dismiss
          </Button>
        </div>
      )}
      <DndContext
        id={dndId}
        sensors={sensors}
        accessibility={{ announcements, screenReaderInstructions: INSTRUCTIONS }}
        onDragStart={({ active }) => {
          setLifted(optimistic.find((card) => card.id === active.id) ?? null);
        }}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setLifted(null);
        }}
      >
        <div className="relative -mx-4 flex snap-x snap-mandatory items-start gap-3 overflow-x-auto px-4 pb-3 md:snap-none">
          {stages.map((stage) => (
            <BoardColumn
              key={stage.id}
              stage={stage}
              stages={stages}
              cards={cardsInStage(optimistic, stage.id)}
              hasMore={truncated.has(stage.id)}
              viewAllHref={viewAllHrefs[stage.id] ?? "/app/deals"}
              pendingIds={pendingIds}
              onMove={(card, target) => {
                move(card, target, "menu");
              }}
            />
          ))}
        </div>
        <DragOverlay {...(reducedMotion ? { dropAnimation: null } : {})}>
          {lifted === null ? null : (
            <DealCardView card={lifted} asPreview className="w-72 shadow-lg" />
          )}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
