"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { Member, TaskSort } from "@atlas/contracts";
import { ArchivedFilterSelect, SearchField } from "@/components/list-filters";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ME } from "@/features/shared/list-params";
import {
  clearTaskFilters,
  hasActiveTaskFilters,
  isTaskSort,
  taskListHref,
  withTaskChange,
} from "./list-params";
import type { TaskListParams } from "./list-params";

const SORT_OPTIONS: readonly { value: `${TaskSort}:${"asc" | "desc"}`; label: string }[] = [
  { value: "dueAt:asc", label: "Due date, earliest first" },
  { value: "dueAt:desc", label: "Due date, latest first" },
  { value: "createdAt:desc", label: "Newest first" },
  { value: "createdAt:asc", label: "Oldest first" },
  { value: "updatedAt:desc", label: "Recently updated" },
  { value: "updatedAt:asc", label: "Least recently updated" },
];

interface TasksFiltersProps {
  params: TaskListParams;
  members: Member[];
  currentUserId: string;
}

/** Search, assignee, archive and sort. Every change updates the URL (D-047). */
export function TasksFilters({ params, members, currentUserId }: TasksFiltersProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function go(next: TaskListParams, mode: "push" | "replace" = "push") {
    startTransition(() => {
      router[mode](taskListHref(next));
    });
  }

  const others = members.filter((member) => member.userId !== currentUserId);
  const knownAssignee =
    params.assignee === undefined ||
    params.assignee === ME ||
    members.some((member) => member.userId === params.assignee);

  return (
    <div className="surface flex flex-col gap-3 p-3 sm:p-4" aria-busy={pending}>
      <SearchField
        id="task-search"
        label="Search tasks"
        placeholder="Search tasks by title"
        urlValue={params.q ?? ""}
        onCommit={(value) => {
          go(withTaskChange(params, { q: value === "" ? undefined : value }), "replace");
        }}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {params.tab === "my" ? null : (
          <div className="flex flex-col gap-1">
            <Label htmlFor="filter-assignee">Assignee</Label>
            <NativeSelect
              id="filter-assignee"
              value={params.assignee ?? ""}
              onChange={(event) => {
                const next = event.target.value;
                go(withTaskChange(params, { assignee: next === "" ? undefined : next }));
              }}
            >
              <option value="">Anyone</option>
              <option value={ME}>Me</option>
              {others.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.displayName}
                </option>
              ))}
              {knownAssignee ? null : <option value={params.assignee}>Former member</option>}
            </NativeSelect>
          </div>
        )}

        <ArchivedFilterSelect
          id="filter-archived"
          label="Archive"
          value={params.archived}
          onChange={(archived) => {
            go(withTaskChange(params, { archived }));
          }}
        />

        <div className="flex flex-col gap-1">
          <Label htmlFor="sort-menu">Sort by</Label>
          <NativeSelect
            id="sort-menu"
            value={`${params.sort}:${params.dir}`}
            onChange={(event) => {
              const separator = event.target.value.lastIndexOf(":");
              const nextSort = event.target.value.slice(0, separator);
              const nextDir = event.target.value.slice(separator + 1);
              if (isTaskSort(nextSort) && (nextDir === "asc" || nextDir === "desc")) {
                go(withTaskChange(params, { sort: nextSort, dir: nextDir }));
              }
            }}
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {hasActiveTaskFilters(params) ? (
        <div>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => {
              go(clearTaskFilters(params));
            }}
          >
            Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );
}
