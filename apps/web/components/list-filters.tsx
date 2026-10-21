"use client";

import { Search } from "lucide-react";
import { COMPANY_ARCHIVED_FILTERS } from "@atlas/contracts";
import type { SortDirection } from "@atlas/contracts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useUrlText } from "@/hooks/use-url-text";
import type { ArchivedFilter } from "@/features/shared/list-params";

const ARCHIVED_LABELS: Record<ArchivedFilter, string> = {
  active: "Active",
  archived: "Archived",
  all: "Active and archived",
};

function isArchived(value: string): value is ArchivedFilter {
  return COMPANY_ARCHIVED_FILTERS.some((filter) => filter === value);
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
  label = "Status",
  onChange,
}: {
  id: string;
  value: ArchivedFilter;
  /** Lists with another "status" filter of their own name this one differently. */
  label?: string;
  onChange: (value: ArchivedFilter) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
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

export interface SortOption<S extends string = string> {
  value: `${S}:${SortDirection}`;
  label: string;
}

/**
 * The table headers sort on larger screens; cards have no headers, so small screens get a menu.
 * `isSort` narrows the menu's value back to the list's own sort type.
 */
export function SortMenu<S extends string>({
  id,
  sort,
  dir,
  options,
  isSort,
  onChange,
}: {
  id: string;
  sort: S;
  dir: SortDirection;
  options: readonly SortOption<S>[];
  isSort: (value: string) => value is S;
  onChange: (sort: S, dir: SortDirection) => void;
}) {
  return (
    <div className="flex flex-col gap-1 md:hidden">
      <Label htmlFor={id}>Sort by</Label>
      <NativeSelect
        id={id}
        value={`${sort}:${dir}`}
        onChange={(event) => {
          const separator = event.target.value.lastIndexOf(":");
          const nextSort = event.target.value.slice(0, separator);
          const nextDir = event.target.value.slice(separator + 1);
          if (isSort(nextSort) && (nextDir === "asc" || nextDir === "desc")) {
            onChange(nextSort, nextDir);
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
