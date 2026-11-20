"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { AUDIT_ENTITY_TYPES } from "@atlas/contracts";
import type { Member } from "@atlas/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { OwnerFilter } from "@/components/owner-select";
import { useUrlText } from "@/hooks/use-url-text";
import { clearFilters, hasActiveFilters, listHref, withChange } from "./list-params";
import type { AuditListParams } from "./list-params";

interface AuditFiltersProps {
  params: AuditListParams;
  members: Member[];
  currentUserId: string;
}

/**
 * Entity, action, actor and date filters. Every change updates the URL; dates are UTC days
 * (see `dayToInstant`).
 */
export function AuditFilters({ params, members, currentUserId }: AuditFiltersProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function go(next: AuditListParams, mode: "push" | "replace" = "push") {
    startTransition(() => {
      router[mode](listHref(next));
    });
  }

  return (
    <div className="surface flex flex-col gap-3 p-3 sm:p-4" aria-busy={pending}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="filter-entity">Entity</Label>
          <NativeSelect
            id="filter-entity"
            value={params.entityType ?? ""}
            onChange={(event) => {
              const next = event.target.value;
              go(
                withChange(params, {
                  entityType: next === "" ? undefined : (next as AuditListParams["entityType"]),
                }),
              );
            }}
          >
            <option value="">All entities</option>
            {AUDIT_ENTITY_TYPES.map((entity) => (
              <option key={entity} value={entity}>
                {entity}
              </option>
            ))}
          </NativeSelect>
        </div>

        <ActionField
          urlValue={params.action ?? ""}
          onCommit={(value) => {
            go(withChange(params, { action: value === "" ? undefined : value }), "replace");
          }}
        />

        <OwnerFilter
          id="filter-actor"
          label="Actor"
          members={members}
          currentUserId={currentUserId}
          value={params.actor}
          onChange={(actor) => {
            go(withChange(params, { actor }));
          }}
        />

        <DayField
          id="filter-from"
          label="From day (UTC)"
          urlValue={params.from === undefined ? "" : params.from.slice(0, 10)}
          onCommit={(value) => {
            go(withChange(params, { from: value === "" ? undefined : dayStart(value) }), "replace");
          }}
        />

        <DayField
          id="filter-to"
          label="To day (UTC)"
          urlValue={params.to === undefined ? "" : params.to.slice(0, 10)}
          onCommit={(value) => {
            go(withChange(params, { to: value === "" ? undefined : dayEnd(value) }), "replace");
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

/** `2027-03-15` -> `2027-03-15T00:00:00.000Z`: the UTC day's first instant (pure strings). */
function dayStart(day: string): string {
  return `${day}T00:00:00.000Z`;
}

/** `2027-03-15` -> `2027-03-15T23:59:59.999Z`: the UTC day's last instant (pure strings). */
function dayEnd(day: string): string {
  return `${day}T23:59:59.999Z`;
}

/** Exact action match, debounced like search (mirrors the industry filter). */
function ActionField({
  urlValue,
  onCommit,
}: {
  urlValue: string;
  onCommit: (value: string) => void;
}) {
  const field = useUrlText(urlValue, onCommit);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor="filter-action">Action</Label>
      <Input
        id="filter-action"
        type="text"
        autoComplete="off"
        placeholder="Exact name, e.g. deal.created"
        value={field.draft}
        maxLength={100}
        onChange={(event) => {
          field.onChange(event.target.value);
        }}
        onBlur={() => {
          field.flush();
        }}
        className="h-10"
      />
    </div>
  );
}

/** A UTC-day picker bound to a full instant in the URL. Dates commit immediately: they have
 * no intermediate states worth debouncing (see `commitNow`, RangeField in deals-filters). */
function DayField({
  id,
  label,
  urlValue,
  onCommit,
}: {
  id: string;
  label: string;
  urlValue: string;
  onCommit: (value: string) => void;
}) {
  const field = useUrlText(urlValue, onCommit);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="date"
        autoComplete="off"
        value={field.draft}
        onChange={(event) => {
          field.commitNow(event.target.value);
        }}
        onBlur={() => {
          field.flush();
        }}
        className="h-10"
      />
    </div>
  );
}
