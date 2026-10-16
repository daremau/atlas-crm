"use client";

import { Search } from "lucide-react";
import { COMPANY_ARCHIVED_FILTERS, COMPANY_SORTS, defaultDirection } from "@atlas/contracts";
import type { SortDirection } from "@atlas/contracts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useUrlText } from "@/hooks/use-url-text";
import type { ArchivedFilter, ListSort } from "@/features/shared/list-params";

const ARCHIVED_LABELS: Record<ArchivedFilter, string> = {
  active: "Active",
  archived: "Archived",
  all: "Active and archived",
};

function isArchived(value: string): value is ArchivedFilter {
  return COMPANY_ARCHIVED_FILTERS.some((filter) => filter === value);
}

function isSort(value: string | undefined): value is ListSort {
  return COMPANY_SORTS.some((sort) => sort === value);
}

/** Search box whose committed value lives in the URL (debounced; Enter commits at once). */
export function SearchField({
  id,
  label,
  placeholder,
  urlValue,
  onCommit,
}: {
  id: string;
  label: string;
  placeholder: string;
  urlValue: string;
  onCommit: (value: string) => void;
}) {
  const search = useUrlText(urlValue, onCommit);
  return (
    <form
      role="search"
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        search.flush();
      }}
      className="relative"
    >
      <Label htmlFor={id} className="sr-only">
        {placeholder}
      </Label>
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        id={id}
        type="search"
        name="q"
        autoComplete="off"
        placeholder={placeholder}
        value={search.draft}
        onChange={(event) => {
          search.onChange(event.target.value);
        }}
        maxLength={100}
        className="h-10 pl-9"
      />
    </form>
  );
}

/** Active / Archived / Active and archived. */
export function ArchivedFilterSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: ArchivedFilter;
  onChange: (value: ArchivedFilter) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>Status</Label>
      <NativeSelect
        id={id}
        value={value}
        onChange={(event) => {
          const next = event.target.value;
          if (isArchived(next)) onChange(next);
        }}
      >
        {COMPANY_ARCHIVED_FILTERS.map((filter) => (
          <option key={filter} value={filter}>
            {ARCHIVED_LABELS[filter]}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

export interface SortOption {
  value: `${ListSort}:${SortDirection}`;
  label: string;
}

/** The table headers sort on larger screens; cards have no headers, so small screens get a menu. */
export function SortMenu({
  id,
  sort,
  dir,
  options,
  onChange,
}: {
  id: string;
  sort: ListSort;
  dir: SortDirection;
  options: readonly SortOption[];
  onChange: (sort: ListSort, dir: SortDirection) => void;
}) {
  return (
    <div className="flex flex-col gap-1 md:hidden">
      <Label htmlFor={id}>Sort by</Label>
      <NativeSelect
        id={id}
        value={`${sort}:${dir}`}
        onChange={(event) => {
          const [nextSort, nextDir] = event.target.value.split(":");
          if (isSort(nextSort)) {
            onChange(
              nextSort,
              nextDir === "asc" || nextDir === "desc" ? nextDir : defaultDirection(nextSort),
            );
          }
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
