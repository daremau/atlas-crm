import { COMPANY_SORTS, defaultDirection } from "@atlas/contracts";
import type { COMPANY_ARCHIVED_FILTERS, CompanySort, SortDirection } from "@atlas/contracts";

/** The first page holds this many rows; there is no page count (keyset pagination, D-027). */
export const PAGE_SIZE = 25;

/** The `owner` filter value for "the signed-in user"; resolved to their id before calling the API. */
export const ME = "me";

/** Lists sort on these columns (companies and contacts share them). */
export type ListSort = CompanySort;
export function isListSort(value: string): value is ListSort {
  return COMPANY_SORTS.some((sort) => sort === value);
}
export type ArchivedFilter = (typeof COMPANY_ARCHIVED_FILTERS)[number];

export type RawSearchParams = Record<string, string | string[] | undefined>;

/** The list state every URL-driven list has (D-047). */
export interface BaseListParams {
  q: string | undefined;
  sort: ListSort;
  dir: SortDirection;
  archived: ArchivedFilter;
  cursor: string | undefined;
}

export function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Reads `keys` from `raw`, keeping a value only when `isValid` accepts it. Every value is judged
 * on its own, so one bad value never discards the others (and the URL never causes a 500).
 */
export function collectValid<K extends string>(
  raw: RawSearchParams,
  keys: readonly K[],
  isValid: (key: K, value: string, accepted: Record<string, string>) => boolean,
): Record<string, string> {
  const accepted: Record<string, string> = {};
  for (const key of keys) {
    const value = firstValue(raw[key]);
    if (value === undefined || value === "") continue;
    if (isValid(key, value, accepted)) accepted[key] = value;
  }
  return accepted;
}

/**
 * Applies a change to the list state. A cursor only means something for the sort, direction and
 * filters it was minted for, so any change other than `cursor` itself drops it. Changing the sort
 * column also resets the direction to that column's default.
 */
export function withChange<P extends BaseListParams>(params: P, change: Partial<P>): P {
  const next: P = { ...params, ...change };
  const dir =
    change.sort !== undefined && change.dir === undefined
      ? defaultDirection(change.sort)
      : next.dir;
  return { ...next, dir, cursor: "cursor" in change ? next.cursor : undefined };
}

/** Click on a sortable header: same column flips the direction, a new column starts at its default. */
export function toggleSort<P extends BaseListParams>(params: P, sort: ListSort): P {
  // `Partial<P>` cannot be built from literals for a generic P, hence the narrow casts.
  if (params.sort === sort) {
    return withChange(params, { dir: params.dir === "asc" ? "desc" : "asc" } as Partial<P>);
  }
  return withChange(params, { sort } as Partial<P>);
}
