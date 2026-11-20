"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Member } from "@atlas/contracts";
import { ArchivedFilterSelect, SearchField, SortMenu } from "@/components/list-filters";
import type { SortOption } from "@/components/list-filters";
import { OwnerFilter } from "@/components/owner-select";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { CompanyCombobox } from "@/features/companies/company-combobox";
import type { CompanyOption } from "@/features/companies/search";
import { isListSort, withChange } from "@/features/shared/list-params";
import type { ListSort } from "@/features/shared/list-params";
import { clearFilters, hasActiveFilters, listHref } from "./list-params";
import type { ContactListParams } from "./list-params";

const SORT_OPTIONS: readonly SortOption<ListSort>[] = [
  { value: "name:asc", label: "Name, A to Z" },
  { value: "name:desc", label: "Name, Z to A" },
  { value: "updatedAt:desc", label: "Recently updated" },
  { value: "updatedAt:asc", label: "Least recently updated" },
  { value: "createdAt:desc", label: "Newest first" },
  { value: "createdAt:asc", label: "Oldest first" },
];

interface ContactsFiltersProps {
  orgId: string;
  params: ContactListParams;
  members: Member[];
  currentUserId: string;
  /** The company named by `params.companyId`, looked up by the server; `null` when not filtering. */
  companyFilter: CompanyOption | null;
}

/** Search, filters and (on small screens) the sort menu. Every change updates the URL. */
export function ContactsFilters({
  orgId,
  params,
  members,
  currentUserId,
  companyFilter,
}: ContactsFiltersProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // What the picker shows. It follows the URL when the URL changes from outside (back/forward,
  // "Clear filters"), and the user's pick in between.
  const [company, setCompany] = useState(companyFilter);
  const [seenCompanyId, setSeenCompanyId] = useState(params.companyId);
  if (params.companyId !== seenCompanyId) {
    setSeenCompanyId(params.companyId);
    setCompany(companyFilter);
  }

  function go(next: ContactListParams, mode: "push" | "replace" = "push") {
    startTransition(() => {
      router[mode](listHref(next));
    });
  }

  return (
    <div className="surface flex flex-col gap-3 p-3 sm:p-4" aria-busy={pending}>
      <SearchField
        id="contact-search"
        label="Search contacts"
        placeholder="Search contacts by name or email"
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

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="filter-company">Company</Label>
          <CompanyCombobox
            id="filter-company"
            orgId={orgId}
            value={company}
            noneLabel="Any company"
            placeholder="Any company"
            onChange={(next) => {
              setCompany(next);
              go(withChange(params, { companyId: next?.id }));
            }}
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
