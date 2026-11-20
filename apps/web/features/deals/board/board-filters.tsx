"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { Member, Pipeline } from "@atlas/contracts";
import { SearchField } from "@/components/list-filters";
import { OwnerFilter } from "@/components/owner-select";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { boardHref, clearBoardFilters, hasBoardFilters } from "../board-params";
import type { BoardParams } from "../board-params";

/** Pipeline, owner and search for the board. Every change updates the URL. */
export function BoardFilters({
  params,
  pipelineId,
  pipelines,
  members,
  currentUserId,
}: {
  params: BoardParams;
  /** The pipeline being shown (the default one when the URL names none). */
  pipelineId: string;
  pipelines: Pipeline[];
  members: Member[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function go(next: BoardParams, mode: "push" | "replace" = "push") {
    startTransition(() => {
      router[mode](boardHref(next));
    });
  }

  return (
    <div
      className="surface grid items-end gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
      aria-busy={pending}
    >
      <SearchField
        id="board-search"
        label="Search deals"
        placeholder="Search deals by name"
        urlValue={params.q ?? ""}
        onCommit={(value) => {
          go({ ...params, q: value === "" ? undefined : value }, "replace");
        }}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="board-pipeline">Pipeline</Label>
          <NativeSelect
            id="board-pipeline"
            value={pipelineId}
            onChange={(event) => {
              go({ ...params, pipelineId: event.target.value });
            }}
          >
            {pipelines.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <OwnerFilter
          id="board-owner"
          members={members}
          currentUserId={currentUserId}
          value={params.owner}
          onChange={(owner) => {
            go({ ...params, owner });
          }}
        />
      </div>
      {hasBoardFilters(params) ? (
        <div>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => {
              go(clearBoardFilters(params));
            }}
          >
            Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );
}
