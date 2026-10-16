"use client";

import {
  createColumnHelper,
  rowSortingFeature,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import type { SortingState } from "@tanstack/react-table";
import { format, formatDistanceToNow } from "date-fns";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { CompanySort } from "@atlas/contracts";
import { Badge } from "@/components/ui/badge";
import { cn } from "cn";
import type { CompanyRow } from "./company-row";
import { listHref, toggleSort } from "./list-params";
import type { CompanyListParams } from "./list-params";

const features = tableFeatures({ rowSortingFeature });
const helper = createColumnHelper<typeof features, CompanyRow>();

const SORTABLE: ReadonlySet<string> = new Set<CompanySort>(["name", "createdAt", "updatedAt"]);

function isSortable(id: string): id is CompanySort {
  return SORTABLE.has(id);
}

function Dash() {
  return (
    <span aria-label="None" className="text-muted-foreground">
      –
    </span>
  );
}

/** Relative time with the absolute time in `title`. Server and browser time zones may differ. */
function When({ value }: { value: string }) {
  const date = new Date(value);
  return (
    <time
      dateTime={value}
      title={format(date, "d MMM yyyy, HH:mm")}
      suppressHydrationWarning
      className="whitespace-nowrap"
    >
      {formatDistanceToNow(date, { addSuffix: true })}
    </time>
  );
}

function NameCell({ row }: { row: CompanyRow }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <Link
        href={`/app/companies/${row.id}`}
        className="font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 [overflow-wrap:anywhere]"
      >
        {row.name}
      </Link>
      {row.archivedAt === null ? null : <Badge variant="secondary">Archived</Badge>}
    </span>
  );
}

const columns = helper.columns([
  helper.accessor("name", {
    id: "name",
    header: "Name",
    cell: (info) => <NameCell row={info.row.original} />,
  }),
  helper.accessor("domain", {
    id: "domain",
    header: "Domain",
    cell: (info) => info.getValue() ?? <Dash />,
  }),
  helper.accessor("industry", {
    id: "industry",
    header: "Industry",
    cell: (info) => info.getValue() ?? <Dash />,
  }),
  helper.accessor("ownerName", { id: "owner", header: "Owner" }),
  helper.accessor("createdAt", {
    id: "createdAt",
    header: "Created",
    cell: (info) => <When value={info.getValue()} />,
  }),
  helper.accessor("updatedAt", {
    id: "updatedAt",
    header: "Updated",
    cell: (info) => <When value={info.getValue()} />,
  }),
]);

function ariaSort(direction: false | "asc" | "desc"): "ascending" | "descending" | "none" {
  if (direction === "asc") return "ascending";
  if (direction === "desc") return "descending";
  return "none";
}

/**
 * The companies list. TanStack Table renders it headlessly with manual (server-side) sorting: the
 * sort lives in the URL and the server returns rows already ordered. Below 768px the same rows are
 * shown as cards, so the page never scrolls sideways.
 */
export function CompaniesTable({
  rows,
  params,
}: {
  rows: CompanyRow[];
  params: CompanyListParams;
}) {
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
        <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
          <caption className="sr-only">Companies</caption>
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
                      className="px-3 py-2 font-medium"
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
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
              {[row.domain, row.industry].filter((part) => part !== null).join(" · ") ||
                "No domain or industry"}
            </p>
            <p className="text-sm text-muted-foreground">
              {row.ownerName} · Updated <When value={row.updatedAt} />
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
