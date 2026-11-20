"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import { ChevronDown } from "lucide-react";
import { Fragment, useState } from "react";
import type { AuditEvent } from "@atlas/contracts";
import { RelativeTime } from "@/components/list-parts";
import { cn } from "cn";
import { diffSnapshots } from "./audit-diff";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, AuditRow>();

/** An event plus its actor's display name ("System" when no actor is recorded). */
export interface AuditRow {
  event: AuditEvent;
  actorName: string;
}

function entityHref(event: AuditEvent): string | null {
  switch (event.entityType) {
    case "company":
      return `/app/companies/${event.entityId}`;
    case "contact":
      return `/app/contacts/${event.entityId}`;
    case "deal":
      return `/app/deals/${event.entityId}`;
    case "task":
      return `/app/tasks/${event.entityId}`;
    default:
      return null;
  }
}

function DiffTable({ event }: { event: AuditEvent }) {
  const fields = diffSnapshots(event.beforeData, event.afterData);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">
        <time dateTime={event.createdAt}>{event.createdAt}</time>
        {" · "}
        {event.action}
      </p>
      {fields.length === 0 ? (
        <p className="text-sm text-muted-foreground">No field changes recorded.</p>
      ) : (
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">Changes in {event.action}</caption>
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="py-1 pr-2 font-medium">
                Field
              </th>
              <th scope="col" className="py-1 pr-2 font-medium">
                Before
              </th>
              <th scope="col" className="py-1 font-medium">
                After
              </th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => (
              <tr key={field.field} className="border-t border-border align-top">
                <th scope="row" className="py-1 pr-2 font-medium">
                  {field.field}
                </th>
                <td className="py-1 pr-2 [overflow-wrap:anywhere]">
                  {field.before ?? <span className="text-muted-foreground">—</span>}
                </td>
                <td className="py-1 [overflow-wrap:anywhere]">
                  {field.after ?? <span className="text-muted-foreground">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const columns = helper.columns([
  helper.accessor("event.createdAt", {
    id: "when",
    header: "When",
    cell: (info) => <RelativeTime value={info.row.original.event.createdAt} />,
  }),
  helper.accessor("actorName", { id: "actor", header: "Actor" }),
  helper.accessor("event.entityType", { id: "entity", header: "Entity" }),
  helper.accessor("event.action", { id: "action", header: "Action" }),
]);

/**
 * The audit list. TanStack Table renders it headlessly; the only ordering is newest-first from
 * the server, so no column sorts. Below 768px the same rows are cards. Every row expands to its
 * before/after diff.
 */
export function AuditTable({ rows }: { rows: AuditRow[] }) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  function toggle(id: string): void {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const table = useTable({
    features,
    columns: [
      ...columns,
      helper.display({
        id: "details",
        header: "",
        cell: (info) => {
          const row = info.row.original;
          const isOpen = expanded.has(row.event.id);
          return (
            <button
              type="button"
              aria-expanded={isOpen}
              aria-label={`${isOpen ? "Hide" : "Show"} details of ${row.event.action}`}
              onClick={() => {
                toggle(row.event.id);
              }}
              className="inline-flex size-11 items-center justify-center rounded-lg border border-border outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <ChevronDown
                aria-hidden
                className={cn("size-4 transition-transform", isOpen ? "rotate-180" : undefined)}
              />
            </button>
          );
        },
      }),
    ],
    data: rows,
    getRowId: (row) => row.event.id,
  });

  return (
    <div>
      <div className="surface hidden overflow-x-auto md:block">
        <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
          <caption className="sr-only">Audit events</caption>
          <thead className="bg-muted text-muted-foreground">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => (
                  <th key={header.id} scope="col" className="px-4 py-2.5 font-medium">
                    <table.FlexRender header={header} />
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => {
              const original = row.original;
              const isOpen = expanded.has(original.event.id);
              return (
                <Fragment key={row.id}>
                  <tr key={row.id} className="border-t border-border hover:bg-muted/50">
                    {row.getAllCells().map((cell) => (
                      <td
                        key={cell.id}
                        className="px-4 py-2.5 align-middle [overflow-wrap:anywhere]"
                      >
                        <table.FlexRender cell={cell} />
                      </td>
                    ))}
                  </tr>
                  {isOpen ? (
                    <tr key={`${row.id}-diff`}>
                      <td
                        colSpan={row.getAllCells().length}
                        className="border-t border-border px-4 py-2.5"
                      >
                        <DiffTable event={original.event} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="flex flex-col divide-y divide-border surface md:hidden">
        {rows.map((row) => {
          const isOpen = expanded.has(row.event.id);
          const href = entityHref(row.event);
          return (
            <li key={row.event.id} className="flex flex-col gap-1 p-4">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{row.event.action}</span>
                <span className="text-muted-foreground">· {row.actorName}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                <RelativeTime value={row.event.createdAt} />
                {href === null ? null : (
                  <>
                    {" · "}
                    <a
                      href={href}
                      className="underline underline-offset-4 outline-none hover:opacity-80 focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      Open record
                    </a>
                  </>
                )}
              </p>
              <ShowDetailsButton row={row} expanded={expanded} onToggle={toggle} />
              {isOpen ? <DiffTable event={row.event} /> : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ShowDetailsButton({
  row,
  expanded,
  onToggle,
}: {
  row: AuditRow;
  expanded: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  const isOpen = expanded.has(row.event.id);
  return (
    <button
      type="button"
      aria-expanded={isOpen}
      onClick={() => {
        onToggle(row.event.id);
      }}
      className="mt-1 inline-flex min-h-11 items-center self-start rounded-lg border border-border px-2 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {isOpen ? "Hide details" : "Show details"}
    </button>
  );
}
