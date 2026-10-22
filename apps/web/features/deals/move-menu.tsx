"use client";

import { ArrowRightLeft } from "lucide-react";
import type { PipelineStage } from "@atlas/contracts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * The "Move to" menu: lists the other stages of the deal's pipeline. Used on the board cards and
 * on the deal page; the caller performs the move (the `moveDeal` Server Action) and decides what
 * to do with the result.
 */
export function MoveMenu({
  dealName,
  currentStageId,
  stages,
  pending,
  onMove,
  label,
  triggerProps,
}: {
  dealName: string;
  currentStageId: string;
  stages: readonly PipelineStage[];
  pending: boolean;
  onMove: (stage: PipelineStage) => void;
  /** Visible text beside the icon (the deal page); the board uses the icon alone. */
  label?: string;
  /** Extra attributes for the trigger, e.g. the board's `data-card-menu` focus hook. */
  triggerProps?: Record<`data-${string}`, string>;
}) {
  const others = stages.filter((stage) => stage.id !== currentStageId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={pending}
        render={
          <Button
            variant="ghost"
            className={label === undefined ? "size-11 shrink-0" : "h-11 shrink-0 gap-2 px-3"}
            {...(label === undefined ? { "aria-label": `Move ${dealName}` } : {})}
            {...triggerProps}
          />
        }
      >
        <ArrowRightLeft aria-hidden className="size-5" />
        {label}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Move to</DropdownMenuLabel>
          {others.map((stage) => (
            <DropdownMenuItem
              key={stage.id}
              onClick={() => {
                onMove(stage);
              }}
            >
              {stage.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
