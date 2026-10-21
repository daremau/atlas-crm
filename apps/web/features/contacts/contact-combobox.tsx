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
import { fetchContactSearch } from "./search-client";
import type { ContactOption } from "./search";

const DEBOUNCE_MS = 250;
/** Stands for "no contact" in the list. Real ids are uuids, so it cannot collide. */
const NONE_ID = "";

interface ContactComboboxProps {
  id: string;
  orgId: string;
  /** The selected contact; `null` for none. Its name is shown without a lookup. */
  value: ContactOption | null;
  onChange: (value: ContactOption | null) => void;
  /** When set, only the contacts of this company are searched. */
  companyId?: string | undefined;
  /** Label of the option that clears the selection: "No contact" in forms, "Any contact" in filters. */
  noneLabel: string;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string | undefined;
}

function labelOf(option: ContactOption): string {
  return option.fullName;
}

/**
 * Type-to-search contact picker, the sibling of the company picker. Matches come from our
 * read-only route handler through TanStack Query (D-049). With `companyId` it searches that
 * company's contacts only.
 */
export function ContactCombobox({
  id,
  orgId,
  value,
  onChange,
  companyId,
  noneLabel,
  placeholder = "Search contacts by name or email",
  invalid = false,
  describedBy,
}: ContactComboboxProps) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const trimmed = typed.trim();
  const q = useDebouncedValue(trimmed, DEBOUNCE_MS);

  const search = useQuery({
    queryKey: ["org", orgId, "contacts", "search", companyId ?? "all", q],
    queryFn: ({ signal }) => fetchContactSearch(orgId, q, companyId, signal),
    enabled: open,
    placeholderData: keepPreviousData,
  });

  const none: ContactOption = { id: NONE_ID, fullName: noneLabel, email: null, companyName: null };
  const matches = search.data ?? [];
  // "No contact" leads the list unless the user is typing a search.
  const shown = value !== null && trimmed === "" ? [none, ...matches] : matches;
  // The selected contact must stay a known item so its label resolves outside the results.
  const known = value === null ? shown : [value, ...shown.filter((item) => item.id !== value.id)];

  const waiting = trimmed !== q || search.isFetching;
  let status: string | null = null;
  if (search.isError && !waiting) status = "We could not search contacts. Please try again.";
  else if (waiting) status = "Searching…";
  else if (matches.length === 0) {
    if (trimmed !== "") status = "No contacts match.";
    else
      status =
        companyId === undefined
          ? "There are no contacts yet."
          : "This company has no contacts yet.";
  }

  return (
    <Combobox<ContactOption>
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
        triggerLabel="Show contacts"
        clearLabel="Clear contact"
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
          {(item: ContactOption) => (
            <ComboboxItem
              key={item.id === NONE_ID ? "none" : item.id}
              value={item}
              className="min-h-10 sm:min-h-8"
            >
              <span className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
                <span>{labelOf(item)}</span>
                {item.email === null && item.companyName === null ? null : (
                  <span className="text-xs text-muted-foreground">
                    {[item.email, item.companyName].filter((part) => part !== null).join(" · ")}
                  </span>
                )}
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
