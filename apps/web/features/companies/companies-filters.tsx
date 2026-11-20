"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { Member } from "@atlas/contracts";
import { ArchivedFilterSelect, SearchField, SortMenu } from "@/components/list-filters";
import type { SortOption } from "@/components/list-filters";
import { OwnerFilter } from "@/components/owner-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isListSort } from "@/features/shared/list-params";
import type { ListSort } from "@/features/shared/list-params";
import { useUrlText } from "@/hooks/use-url-text";
import { clearFilters, hasActiveFilters, listHref, withChange } from "./list-params";
import type { CompanyListParams } from "./list-params";

const SORT_OPTIONS: readonly SortOption<ListSort>[] = [
  { value: "name:asc", label: "Name, A to Z" },
  { value: "name:desc", label: "Name, Z to A" },
  { value: "updatedAt:desc", label: "Recently updated" },
  { value: "updatedAt:asc", label: "Least recently updated" },
  { value: "createdAt:desc", label: "Newest first" },
  { value: "createdAt:asc", label: "Oldest first" },
];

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

  const industry = useUrlText(params.industry ?? "", (value) => {
    go(withChange(params, { industry: value === "" ? undefined : value }), "replace");
  });

  return (
    <div className="surface flex flex-col gap-3 p-3 sm:p-4" aria-busy={pending}>
      <SearchField
        id="company-search"
        label="Search companies"
        placeholder="Search companies by name"
        urlValue={params.q ?? ""}
        onCommit={(value) => {
          go(withChange(params, { q: value === "" ? undefined : value }), "replace");
        }}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <OwnerFilter
          id="filter-owner"
          members={members}
          currentUserId={currentUserId}
          value={params.owner}
          onChange={(owner) => {
            go(withChange(params, { owner }));
          }}
        />

        <div className="flex flex-col gap-1">
          <Label htmlFor="filter-industry">Industry</Label>
          <Input
            id="filter-industry"
            type="text"
            autoComplete="off"
            placeholder="Exact name, e.g. Retail (case-insensitive)"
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

        <ArchivedFilterSelect
          id="filter-status"
          value={params.archived}
          onChange={(archived) => {
            go(withChange(params, { archived }));
          }}
        />

        <SortMenu
          isSort={isListSort}
          id="sort-menu"
          sort={params.sort}
          dir={params.dir}
          options={SORT_OPTIONS}
          onChange={(sort, dir) => {
            go(withChange(params, { sort, dir }));
          }}
        />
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
