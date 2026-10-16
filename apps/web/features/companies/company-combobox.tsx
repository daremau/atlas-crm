"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxStatus,
} from "@/components/ui/combobox";
import { Button } from "@/components/ui/button";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { fetchCompanySearch } from "./search-client";
import type { CompanyOption } from "./search";

const DEBOUNCE_MS = 250;
/** Stands for "no company" in the list. Real ids are uuids, so it cannot collide. */
const NONE_ID = "";

interface CompanyComboboxProps {
  id: string;
  orgId: string;
  /** The selected company; `null` for none. Its name is shown without a lookup. */
  value: CompanyOption | null;
  onChange: (value: CompanyOption | null) => void;
  /** Label of the option that clears the selection: "No company" in forms, "Any company" in filters. */
  noneLabel: string;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string | undefined;
}

function labelOf(option: CompanyOption): string {
  return option.archived ? `${option.name} (archived)` : option.name;
}

/**
 * Type-to-search company picker. Matches come from our read-only route handler through TanStack
 * Query (D-049); the popup shows searching, empty and error states, and the whole control works
 * with the keyboard (Base UI combobox semantics).
 */
export function CompanyCombobox({
  id,
  orgId,
  value,
  onChange,
  noneLabel,
  placeholder = "Search companies by name",
  invalid = false,
  describedBy,
}: CompanyComboboxProps) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const trimmed = typed.trim();
  const q = useDebouncedValue(trimmed, DEBOUNCE_MS);

  const search = useQuery({
    queryKey: ["org", orgId, "companies", "search", q],
    queryFn: ({ signal }) => fetchCompanySearch(orgId, q, signal),
    enabled: open,
    placeholderData: keepPreviousData,
  });

  const none: CompanyOption = { id: NONE_ID, name: noneLabel, archived: false };
  const matches = search.data ?? [];
  // "No company" leads the list unless the user is typing a search.
  const shown = value !== null && trimmed === "" ? [none, ...matches] : matches;
  // The selected company must stay a known item so its label resolves outside the results.
  const known = value === null ? shown : [value, ...shown.filter((item) => item.id !== value.id)];

  const waiting = trimmed !== q || search.isFetching;
  let status: string | null = null;
  if (search.isError && !waiting) status = "We could not search companies. Please try again.";
  else if (waiting) status = "Searching…";
  else if (matches.length === 0) {
    status = trimmed === "" ? "There are no companies yet." : "No companies match.";
  }

  return (
    <Combobox<CompanyOption>
      items={known}
      filteredItems={shown}
      filter={null}
      modal
      value={value}
      itemToStringLabel={labelOf}
      isItemEqualToValue={(item, selected) => item.id === selected.id}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setTyped("");
      }}
      onInputValueChange={(text, details) => {
        // Only what the user types is a search; picking an item fills the input with its label.
        if (details.reason === "input-change") setTyped(text);
      }}
      onValueChange={(next) => {
        onChange(next === null || next.id === NONE_ID ? null : next);
      }}
    >
      <ComboboxInput
        id={id}
        placeholder={placeholder}
        autoComplete="off"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        showClear={value !== null}
        triggerLabel="Show companies"
        clearLabel="Clear company"
        className="h-10"
        inputClassName="h-full"
      />
      <ComboboxContent aria-busy={waiting || undefined}>
        <ComboboxStatus>
          {status === null ? null : (
            <span className="flex flex-wrap items-center gap-2">
              {status}
              {search.isError && !waiting ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void search.refetch();
                  }}
                >
                  Try again
                </Button>
              ) : null}
            </span>
          )}
        </ComboboxStatus>
        <ComboboxList>
          {(item: CompanyOption) => (
            <ComboboxItem
              key={item.id === NONE_ID ? "none" : item.id}
              value={item}
              className="min-h-10 sm:min-h-8"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">{labelOf(item)}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
