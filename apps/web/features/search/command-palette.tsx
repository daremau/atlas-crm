"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { fetchGlobalSearch, GlobalSearchError } from "./search-client";

const DEBOUNCE_MS = 250;

interface CommandPaletteProps {
  orgId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * `⌘K` command palette (CRM-030): one query across companies, contacts and deals, grouped with
 * links to the detail pages. Matches come from our read-only route handler through TanStack
 * Query (D-049); the browser never calls the API. Opens with `⌘K`/`Ctrl+K` or the trigger
 * buttons, closes on Escape (Base UI dialog semantics), and returns focus to the trigger.
 */
export function CommandPalette({ orgId, open, onOpenChange }: CommandPaletteProps) {
  const [typed, setTyped] = useState("");
  const trimmed = typed.trim();
  const q = useDebouncedValue(trimmed, DEBOUNCE_MS);

  const search = useQuery({
    queryKey: ["org", orgId, "global-search", q],
    queryFn: ({ signal }) => fetchGlobalSearch(orgId, q, signal),
    enabled: open && q !== "",
  });

  function handleOpenChange(next: boolean): void {
    // A fresh query on every open. Clearing here (an event handler, not an effect) also resets
    // the debounced value, so reopening never flashes the previous results.
    if (!next) setTyped("");
    onOpenChange(next);
  }

  const waiting = trimmed !== q || search.isFetching;
  const groups = search.data;
  const total =
    groups === undefined
      ? 0
      : groups.companies.length + groups.contacts.length + groups.deals.length;

  let body: React.ReactNode = null;
  if (trimmed === "") {
    body = (
      <p className="px-3 py-6 text-center text-sm">Type to search companies, contacts and deals.</p>
    );
  } else if (search.isError && !waiting) {
    const message =
      search.error instanceof GlobalSearchError
        ? search.error.message
        : "The search failed. Please try again.";
    body = (
      <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
        <Button type="button" variant="outline" size="lg" onClick={() => void search.refetch()}>
          Try again
        </Button>
      </div>
    );
  } else if (waiting) {
    body = (
      <p role="status" className="px-3 py-6 text-center text-sm text-muted-foreground">
        Searching…
      </p>
    );
  } else if (total === 0) {
    body = (
      <p className="px-3 py-6 text-center text-sm text-muted-foreground">
        No matches for “{trimmed}”.
      </p>
    );
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Popup
          aria-label="Search results"
          className="fixed left-1/2 top-[10vh] z-50 max-h-[70vh] w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 overflow-y-auto rounded-xl border border-border bg-popover text-popover-foreground shadow-lg outline-none"
        >
          <Dialog.Title className="sr-only">Search records</Dialog.Title>
          <div className="sticky top-0 border-b border-border bg-popover p-2">
            <input
              aria-label="Search companies, contacts and deals"
              placeholder="Search companies, contacts, deals…"
              autoComplete="off"
              spellCheck={false}
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
              className="h-11 w-full rounded-lg bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
          {body ?? (
            <div className="flex flex-col gap-4 p-2">
              <PaletteGroup
                title="Companies"
                items={(groups?.companies ?? []).map((company) => ({
                  key: company.id,
                  href: `/app/companies/${company.id}`,
                  name: company.name,
                  detail: company.domain,
                }))}
                onNavigate={() => {
                  onOpenChange(false);
                }}
              />
              <PaletteGroup
                title="Contacts"
                items={(groups?.contacts ?? []).map((contact) => ({
                  key: contact.id,
                  href: `/app/contacts/${contact.id}`,
                  name: contact.fullName,
                  detail: contact.email,
                }))}
                onNavigate={() => {
                  onOpenChange(false);
                }}
              />
              <PaletteGroup
                title="Deals"
                items={(groups?.deals ?? []).map((deal) => ({
                  key: deal.id,
                  href: `/app/deals/${deal.id}`,
                  name: deal.name,
                  detail: null,
                }))}
                onNavigate={() => {
                  onOpenChange(false);
                }}
              />
            </div>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface PaletteItem {
  key: string;
  href: string;
  name: string;
  detail: string | null;
}

function PaletteGroup({
  title,
  items,
  onNavigate,
}: {
  title: string;
  items: PaletteItem[];
  onNavigate: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="px-3 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h2>
      <ul className="flex flex-col">
        {items.map((item) => (
          <li key={item.key}>
            <Link
              href={item.href}
              onClick={onNavigate}
              className="flex min-h-11 flex-col justify-center gap-0.5 rounded-lg px-3 py-1.5 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="text-sm font-medium [overflow-wrap:anywhere]">{item.name}</span>
              {item.detail === null ? null : (
                <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {item.detail}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
