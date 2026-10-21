"use client";

import { useDraggable } from "@dnd-kit/core";
import { ArrowRightLeft, GripVertical } from "lucide-react";
import type { PipelineStage } from "@atlas/contracts";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { BoardCard } from "./board-model";
import { DealCardView } from "./deal-card";

/**
 * A card the signed-in user may move. Two ways to do it, both calling `onMove`: the drag handle
 * (pointer, touch or keyboard through dnd-kit) and the "Move to" menu, the primary path for
 * keyboard, touch and screen-reader users.
 */
export function MovableCard({
  card,
  stages,
  pending,
  onMove,
}: {
  card: BoardCard;
  stages: readonly PipelineStage[];
  pending: boolean;
  onMove: (card: BoardCard, stage: PipelineStage) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: card.id,
    disabled: pending,
  });
  const others = stages.filter((stage) => stage.id !== card.stageId);

  const handle = (
    <button
      ref={setActivatorNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      aria-label={`Drag ${card.name}`}
      data-card-handle={card.id}
      className="flex size-11 shrink-0 cursor-grab touch-manipulation items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing aria-disabled:cursor-default"
    >
      <GripVertical aria-hidden className="size-5" />
    </button>
  );

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={pending}
        render={
          <Button
            variant="ghost"
            className="size-11 shrink-0"
            aria-label={`Move ${card.name}`}
            data-card-menu={card.id}
          />
        }
      >
        <ArrowRightLeft aria-hidden className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Move to</DropdownMenuLabel>
          {others.map((stage) => (
            <DropdownMenuItem
              key={stage.id}
              onClick={() => {
                onMove(card, stage);
              }}
            >
              {stage.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <li
      ref={setNodeRef}
      aria-busy={pending}
      className={cn(isDragging && "rounded-lg outline-2 outline-dashed outline-ring")}
    >
      <DealCardView card={card} handle={handle} menu={menu} moving={pending} />
    </li>
  );
}

/** A card the user may look at but not move: a colleague's deal (D-054). No handle, no menu. */
export function StaticCard({ card }: { card: BoardCard }) {
  return (
    <li>
      <DealCardView card={card} />
    </li>
  );
}
