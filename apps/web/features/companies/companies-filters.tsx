"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { COMPANY_ARCHIVED_FILTERS, COMPANY_SORTS, defaultDirection } from "@atlas/contracts";
import type { CompanySort, Member, SortDirection } from "@atlas/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { clearFilters, hasActiveFilters, listHref, withChange } from "./list-params";
import type { ArchivedFilter, CompanyListParams } from "./list-params";
import { useUrlText } from "./use-url-text";

const ARCHIVED_LABELS: Record<ArchivedFilter, string> = {
  active: "Active",
  archived: "Archived",
  all: "Active and archived",
};

const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "name:asc", label: "Name, A to Z" },
  { value: "name:desc", label: "Name, Z to A" },
  { value: "updatedAt:desc", label: "Recently updated" },
  { value: "updatedAt:asc", label: "Least recently updated" },
  { value: "createdAt:desc", label: "Newest first" },
  { value: "createdAt:asc", label: "Oldest first" },
];

function isSort(value: string | undefined): value is CompanySort {
  return COMPANY_SORTS.some((sort) => sort === value);
}

function isArchived(value: string): value is ArchivedFilter {
  return COMPANY_ARCHIVED_FILTERS.some((filter) => filter === value);
}

interface CompaniesFiltersProps {
  params: CompanyListParams;
  members: Member[];
  currentUserId: string;
}

/** Search, filters and (on small screens) the sort menu. Every change updates the URL. */
export function CompaniesFilters({ params, members, currentUserId }: CompaniesFiltersProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function go(next: CompanyListParams, mode: "push" | "replace" = "push") {
    startTransition(() => {
      router[mode](listHref(next));
    });
  }

  const search = useUrlText(params.q ?? "", (value) => {
    go(withChange(params, { q: value === "" ? undefined : value }), "replace");
  });
  const industry = useUrlText(params.industry ?? "", (value) => {
    go(withChange(params, { industry: value === "" ? undefined : value }), "replace");
  });

  const others = members.filter((member) => member.userId !== currentUserId);
  const ownerKnown =
    params.owner === undefined ||
    params.owner === "me" ||
    members.some((member) => member.userId === params.owner);

  return (
    <div className="flex flex-col gap-3" aria-busy={pending}>
      <form
        role="search"
        aria-label="Search companies"
        onSubmit={(event) => {
          event.preventDefault();
          search.flush();
        }}
        className="relative"
      >
        <Label htmlFor="company-search" className="sr-only">
          Search companies by name
        </Label>
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id="company-search"
          type="search"
          name="q"
          autoComplete="off"
          placeholder="Search companies by name"
          value={search.draft}
          onChange={(event) => {
            search.onChange(event.target.value);
          }}
          maxLength={100}
          className="h-10 pl-9"
        />
      </form>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="filter-owner">Owner</Label>
          <NativeSelect
            id="filter-owner"
            value={params.owner ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              go(withChange(params, { owner: value === "" ? undefined : value }));
            }}
          >
            <option value="">Anyone</option>
            <option value="me">Me</option>
            {others.map((member) => (
              <option key={member.userId} value={member.userId}>
                {member.displayName}
              </option>
            ))}
            {ownerKnown ? null : <option value={params.owner}>Former member</option>}
          </NativeSelect>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="filter-industry">Industry</Label>
          <Input
            id="filter-industry"
            type="text"
            autoComplete="off"
            placeholder="Exact name, e.g. Retail"
            value={industry.draft}
            maxLength={100}
            onChange={(event) => {
              industry.onChange(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") industry.flush();
            }}
            className="h-10"
          />
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="filter-status">Status</Label>
          <NativeSelect
            id="filter-status"
            value={params.archived}
            onChange={(event) => {
              const value = event.target.value;
              if (isArchived(value)) go(withChange(params, { archived: value }));
            }}
          >
            {COMPANY_ARCHIVED_FILTERS.map((filter) => (
              <option key={filter} value={filter}>
                {ARCHIVED_LABELS[filter]}
              </option>
            ))}
          </NativeSelect>
        </div>

        {/* The table headers sort on larger screens; cards have no headers, so offer a menu. */}
        <div className="flex flex-col gap-1 md:hidden">
          <Label htmlFor="sort-menu">Sort by</Label>
          <NativeSelect
            id="sort-menu"
            value={`${params.sort}:${params.dir}`}
            onChange={(event) => {
              const [sort, dir] = event.target.value.split(":");
              if (isSort(sort)) {
                const direction: SortDirection =
                  dir === "asc" || dir === "desc" ? dir : defaultDirection(sort);
                go(withChange(params, { sort, dir: direction }));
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

      {hasActiveFilters(params) ? (
        <div>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => {
              go(clearFilters(params));
            }}
          >
            Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );
}
