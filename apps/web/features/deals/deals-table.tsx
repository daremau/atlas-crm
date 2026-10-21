"use client";

import {
  createColumnHelper,
  rowSortingFeature,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import type { SortingState } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { DealSort } from "@atlas/contracts";
import { Dash, RelativeTime } from "@/components/list-parts";
import { Badge } from "@/components/ui/badge";
import { cn } from "cn";
import { formatCloseDate } from "./deal-row";
import type { DealRow } from "./deal-row";
import { listHref, toggleSort } from "./list-params";
import type { DealListParams } from "./list-params";
import { formatMoney } from "./money";
import { StageBadge } from "./stage-badge";

const features = tableFeatures({ rowSortingFeature });
const helper = createColumnHelper<typeof features, DealRow>();

const SORTABLE: ReadonlySet<string> = new Set<DealSort>(["name", "value", "updatedAt"]);

function isSortable(id: string): id is DealSort {
  return SORTABLE.has(id);
}

const LINK =
  "underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 [overflow-wrap:anywhere]";

function NameCell({ row }: { row: DealRow }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <Link href={`/app/deals/${row.id}`} className={cn("font-medium", LINK)}>
        {row.name}
      </Link>
      {row.archivedAt === null ? null : <Badge variant="secondary">Archived</Badge>}
    </span>
  );
}

function ValueText({ row }: { row: DealRow }) {
  return (
    <span className="tabular-nums [overflow-wrap:anywhere] md:[overflow-wrap:normal]">
      {formatMoney(row.value, row.currency)}
    </span>
  );
}

function CompanyCell({ company }: { company: DealRow["company"] }) {
  if (company === null) return <Dash />;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <Link href={`/app/companies/${company.id}`} className={LINK}>
        {company.name}
      </Link>
      {company.archived ? <Badge variant="secondary">Archived</Badge> : null}
    </span>
  );
}

function CloseDate({ date }: { date: string | null }) {
  if (date === null) return <Dash />;
  return <time dateTime={date}>{formatCloseDate(date)}</time>;
}

const columns = helper.columns([
  helper.accessor("name", {
    id: "name",
    header: "Name",
    cell: (info) => <NameCell row={info.row.original} />,
  }),
  helper.accessor("value", {
    id: "value",
    header: "Value",
    cell: (info) => <ValueText row={info.row.original} />,
  }),
  helper.accessor("stage", {
    id: "stage",
    header: "Stage",
    cell: (info) => <StageBadge name={info.getValue().name} type={info.getValue().type} />,
  }),
  helper.accessor("company", {
    id: "company",
    header: "Company",
    cell: (info) => <CompanyCell company={info.getValue()} />,
  }),
  helper.accessor("ownerName", { id: "owner", header: "Owner" }),
  helper.accessor("expectedCloseDate", {
    id: "expectedCloseDate",
    header: "Expected close",
    cell: (info) => <CloseDate date={info.getValue()} />,
  }),
  helper.accessor("updatedAt", {
    id: "updatedAt",
    header: "Updated",
    cell: (info) => <RelativeTime value={info.getValue()} />,
  }),
]);

function ariaSort(direction: false | "asc" | "desc"): "ascending" | "descending" | "none" {
  if (direction === "asc") return "ascending";
  if (direction === "desc") return "descending";
  return "none";
}

/**
 * The deals list. TanStack Table renders it headlessly with manual (server-side) sorting: the sort
 * lives in the URL and the server returns rows already ordered. Below 768px the same rows are
 * shown as cards, so the page never scrolls sideways.
 */
export function DealsTable({ rows, params }: { rows: DealRow[]; params: DealListParams }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const sorting: SortingState = [{ id: params.sort, desc: params.dir === "desc" }];

  const table = useTable({
    features,
    columns,
    data: rows,
    manualSorting: true,
    state: { sorting },
    getRowId: (row) => row.id,
  });

  return (
    <div aria-busy={pending}>
      <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
        <table className="w-full min-w-[60rem] border-collapse text-left text-sm">
          <caption className="sr-only">Deals</caption>
          <thead className="bg-muted/50">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => {
                  const id = header.column.id;
                  const sortable = isSortable(id);
                  const direction = sortable ? header.column.getIsSorted() : false;
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      aria-sort={sortable ? ariaSort(direction) : undefined}
                      className={cn("px-3 py-2 font-medium", id === "value" ? "text-right" : "")}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => {
                            startTransition(() => {
                              router.push(listHref(toggleSort(params, id)));
                            });
                          }}
                          className="-mx-1 inline-flex min-h-9 items-center gap-1 rounded-md px-1 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                        >
                          <table.FlexRender header={header} />
                          {direction === "asc" ? (
                            <ArrowUp aria-hidden className="size-3.5" />
                          ) : direction === "desc" ? (
                            <ArrowDown aria-hidden className="size-3.5" />
                          ) : (
                            <ChevronsUpDown
                              aria-hidden
                              className="size-3.5 text-muted-foreground"
                            />
                          )}
                        </button>
                      ) : (
                        <table.FlexRender header={header} />
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id} className="border-t border-border">
                {row.getAllCells().map((cell) => (
                  <td
                    key={cell.id}
                    className={cn(
                      "px-3 py-2 align-middle [overflow-wrap:anywhere]",
                      cell.column.id === "name" ? "min-w-40" : undefined,
                      cell.column.id === "value" ? "text-right" : undefined,
                      // Never wrap a number or a stage name mid-word; the name column absorbs the squeeze.
                      cell.column.id === "value" || cell.column.id === "stage"
                        ? "whitespace-nowrap"
                        : undefined,
                    )}
                  >
                    <table.FlexRender cell={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="flex flex-col divide-y divide-border rounded-xl border border-border md:hidden">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-col gap-1 p-4">
            <NameCell row={row} />
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <ValueText row={row} />
              <StageBadge name={row.stage.name} type={row.stage.type} />
            </p>
            {row.company === null ? null : (
              <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                <CompanyCell company={row.company} />
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              {row.ownerName}
              {row.expectedCloseDate === null ? null : (
                <>
                  {" · Closes "}
                  <CloseDate date={row.expectedCloseDate} />
                </>
              )}
              {" · Updated "}
              <RelativeTime value={row.updatedAt} />
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
