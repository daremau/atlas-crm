"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DEAL_STATUSES } from "@atlas/contracts";
import type { DealSort, DealStatus, Member, Pipeline } from "@atlas/contracts";
import { ArchivedFilterSelect, SearchField, SortMenu } from "@/components/list-filters";
import type { SortOption } from "@/components/list-filters";
import { OwnerFilter } from "@/components/owner-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useUrlText } from "@/hooks/use-url-text";
import { CompanyCombobox } from "@/features/companies/company-combobox";
import type { CompanyOption } from "@/features/companies/search";
import { ContactCombobox } from "@/features/contacts/contact-combobox";
import type { ContactOption } from "@/features/contacts/search";
import { STAGE_TYPE_LABELS } from "./deal-row";
import { clearFilters, hasActiveFilters, isDealSort, listHref, withChange } from "./list-params";
import type { DealListParams } from "./list-params";

const SORT_OPTIONS: readonly SortOption<DealSort>[] = [
  { value: "createdAt:desc", label: "Newest first" },
  { value: "createdAt:asc", label: "Oldest first" },
  { value: "updatedAt:desc", label: "Recently updated" },
  { value: "updatedAt:asc", label: "Least recently updated" },
  { value: "value:desc", label: "Value, high to low" },
  { value: "value:asc", label: "Value, low to high" },
  { value: "name:asc", label: "Name, A to Z" },
  { value: "name:desc", label: "Name, Z to A" },
];

const STATUS_LABELS: Record<DealStatus, string> = {
  all: "All",
  open: STAGE_TYPE_LABELS.OPEN,
  won: STAGE_TYPE_LABELS.WON,
  lost: STAGE_TYPE_LABELS.LOST,
};

function isStatus(value: string): value is DealStatus {
  return DEAL_STATUSES.some((status) => status === value);
}

interface DealsFiltersProps {
  orgId: string;
  params: DealListParams;
  members: Member[];
  currentUserId: string;
  /** The default pipeline first, as the server sorted them. */
  pipelines: Pipeline[];
  /** The company named by `params.companyId`, looked up by the server; `null` when not filtering. */
  companyFilter: CompanyOption | null;
  /** The contact named by `params.contactId`, looked up by the server; `null` when not filtering. */
  contactFilter: ContactOption | null;
}

/** Search, filters and (on small screens) the sort menu. Every change updates the URL. */
export function DealsFilters({
  orgId,
  params,
  members,
  currentUserId,
  pipelines,
  companyFilter,
  contactFilter,
}: DealsFiltersProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // What the pickers show. They follow the URL when it changes from outside (back/forward,
  // "Clear filters"), and the user's pick in between.
  const [company, setCompany] = useState(companyFilter);
  const [seenCompanyId, setSeenCompanyId] = useState(params.companyId);
  if (params.companyId !== seenCompanyId) {
    setSeenCompanyId(params.companyId);
    setCompany(companyFilter);
  }
  const [contact, setContact] = useState(contactFilter);
  const [seenContactId, setSeenContactId] = useState(params.contactId);
  if (params.contactId !== seenContactId) {
    setSeenContactId(params.contactId);
    setContact(contactFilter);
  }

  const pipeline = pipelines.find((candidate) => candidate.id === params.pipelineId);

  function go(next: DealListParams, mode: "push" | "replace" = "push") {
    startTransition(() => {
      router[mode](listHref(next));
    });
  }

  function commitRange(change: Partial<DealListParams>) {
    // Text committed through replace (like search): typing a range never spams history.
    go(withChange(params, change), "replace");
  }

  return (
    <div className="surface flex flex-col gap-3 p-3 sm:p-4" aria-busy={pending}>
      <SearchField
        id="deal-search"
        label="Search deals"
        placeholder="Search deals by name"
        urlValue={params.q ?? ""}
        onCommit={(value) => {
          go(withChange(params, { q: value === "" ? undefined : value }), "replace");
        }}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="filter-pipeline">Pipeline</Label>
          <NativeSelect
            id="filter-pipeline"
            value={params.pipelineId ?? ""}
            onChange={(event) => {
              const next = event.target.value;
              go(withChange(params, { pipelineId: next === "" ? undefined : next }));
            }}
          >
            <option value="">All pipelines</option>
            {pipelines.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </NativeSelect>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="filter-stage">Stage</Label>
          <NativeSelect
            id="filter-stage"
            value={params.stageId ?? ""}
            disabled={pipeline === undefined}
            onChange={(event) => {
              const next = event.target.value;
              go(withChange(params, { stageId: next === "" ? undefined : next }));
            }}
          >
            <option value="">
              {pipeline === undefined ? "Choose a pipeline first" : "Any stage"}
            </option>
            {pipeline?.stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.name}
              </option>
            ))}
            {pipeline === undefined && params.stageId !== undefined ? (
              <option value={params.stageId}>Selected stage</option>
            ) : null}
          </NativeSelect>
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="filter-deal-status">Status</Label>
          <NativeSelect
            id="filter-deal-status"
            value={params.status}
            onChange={(event) => {
              const next = event.target.value;
              if (isStatus(next)) go(withChange(params, { status: next }));
            }}
          >
            {DEAL_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </NativeSelect>
        </div>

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

        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="filter-contact">Contact</Label>
          <ContactCombobox
            id="filter-contact"
            orgId={orgId}
            value={contact}
            noneLabel="Any contact"
            placeholder="Any contact"
            onChange={(next) => {
              setContact(next);
              go(withChange(params, { contactId: next?.id }));
            }}
          />
        </div>

        <ArchivedFilterSelect
          id="filter-archived"
          label="Archive"
          value={params.archived}
          onChange={(archived) => {
            go(withChange(params, { archived }));
          }}
        />

        <RangeField
          id="filter-min-value"
          label="Min value"
          placeholder="0.00"
          inputMode="decimal"
          type="text"
          urlValue={params.minValue ?? ""}
          onCommit={(value) => {
            commitRange({ minValue: value === "" ? undefined : value });
          }}
        />

        <RangeField
          id="filter-max-value"
          label="Max value"
          placeholder="No maximum"
          inputMode="decimal"
          type="text"
          urlValue={params.maxValue ?? ""}
          onCommit={(value) => {
            commitRange({ maxValue: value === "" ? undefined : value });
          }}
        />

        <RangeField
          id="filter-close-from"
          label="Closing from"
          placeholder=""
          type="date"
          urlValue={params.closeFrom ?? ""}
          onCommit={(value) => {
            commitRange({ closeFrom: value === "" ? undefined : value });
          }}
        />

        <RangeField
          id="filter-close-to"
          label="Closing to"
          placeholder=""
          type="date"
          urlValue={params.closeTo ?? ""}
          onCommit={(value) => {
            commitRange({ closeTo: value === "" ? undefined : value });
          }}
        />

        <SortMenu
          id="sort-menu"
          sort={params.sort}
          dir={params.dir}
          options={SORT_OPTIONS}
          isSort={isDealSort}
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

/**
 * A range bound (money or date) whose committed value lives in the URL. Money typing is debounced
 * like search; date inputs deliver complete values, so they commit immediately and never depend
 * on a pending timer surviving a remount. An invalid value is dropped by the URL parser and the
 * draft follows the cleaned URL back, so nothing typed can break the list.
 */
function RangeField({
  id,
  label,
  placeholder,
  inputMode,
  type,
  urlValue,
  onCommit,
}: {
  id: string;
  label: string;
  placeholder: string;
  inputMode?: "decimal";
  type: "text" | "date";
  urlValue: string;
  onCommit: (value: string) => void;
}) {
  const field = useUrlText(urlValue, onCommit);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        inputMode={inputMode}
        autoComplete="off"
        placeholder={placeholder}
        value={field.draft}
        onChange={(event) => {
          // Dates have no intermediate states worth debouncing: commit at once, explicitly (a
          // flush here would read the previous draft).
          if (type === "date") field.commitNow(event.target.value);
          else field.onChange(event.target.value);
        }}
        onBlur={() => {
          field.flush();
        }}
        className="h-10"
      />
    </div>
  );
}
