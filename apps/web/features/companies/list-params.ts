import { companyListQuerySchema, defaultDirection } from "@atlas/contracts";
import type { COMPANY_ARCHIVED_FILTERS, CompanySort, SortDirection } from "@atlas/contracts";

/** The first page holds this many rows; there is no page count (keyset pagination, D-027). */
export const PAGE_SIZE = 25;

export type ArchivedFilter = (typeof COMPANY_ARCHIVED_FILTERS)[number];

/** The list state that lives in the URL. `owner` is a user id or the literal `me`. */
export interface CompanyListParams {
  q: string | undefined;
  sort: CompanySort;
  dir: SortDirection;
  owner: string | undefined;
  industry: string | undefined;
  archived: ArchivedFilter;
  cursor: string | undefined;
}

export type RawSearchParams = Record<string, string | string[] | undefined>;

const ME = "me";
const KEYS = ["q", "sort", "dir", "owner", "industry", "archived", "cursor"] as const;
type Key = (typeof KEYS)[number];

function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Validates one key on its own against the API's query schema; `owner` is checked here. */
function isValid(key: Key, value: string, accepted: Record<string, string>): boolean {
  if (key === "owner") {
    return value === ME || companyListQuerySchema.safeParse({ ownerId: value }).success;
  }
  return companyListQuerySchema.safeParse({ ...accepted, [key]: value }).success;
}

/**
 * Reads `searchParams` into list state. It is built on `companyListQuerySchema`, and every value
 * is validated on its own: a bad value falls back to its default (the URL never causes a 500, and
 * one bad value does not discard the others).
 */
export function parseListParams(raw: RawSearchParams): CompanyListParams {
  const accepted: Record<string, string> = {};
  for (const key of KEYS) {
    const value = firstValue(raw[key]);
    if (value === undefined || value === "") continue;
    if (isValid(key, value, accepted)) accepted[key] = value;
  }
  const { q, sort, dir, industry, archived } = companyListQuerySchema.parse({
    q: accepted["q"],
    sort: accepted["sort"],
    dir: accepted["dir"],
    industry: accepted["industry"],
    archived: accepted["archived"],
  });
  return {
    q,
    sort,
    dir,
    owner: accepted["owner"],
    industry,
    archived,
    cursor: accepted["cursor"],
  };
}

export const DEFAULT_PARAMS: CompanyListParams = parseListParams({});

/**
 * Builds the query string for `params`. Defaults are omitted so URLs stay short and canonical:
 * `parseListParams(new URLSearchParams(serializeListParams(p)))` round-trips.
 */
export function serializeListParams(params: CompanyListParams): string {
  const query = new URLSearchParams();
  if (params.q !== undefined) query.set("q", params.q);
  if (params.sort !== DEFAULT_PARAMS.sort) query.set("sort", params.sort);
  if (params.dir !== defaultDirection(params.sort)) query.set("dir", params.dir);
  if (params.owner !== undefined) query.set("owner", params.owner);
  if (params.industry !== undefined) query.set("industry", params.industry);
  if (params.archived !== DEFAULT_PARAMS.archived) query.set("archived", params.archived);
  if (params.cursor !== undefined) query.set("cursor", params.cursor);
  return query.toString();
}

/**
 * Applies a change to the list state. A cursor only means something for the sort, direction and
 * filters it was minted for, so any change other than `cursor` itself drops it. Changing the sort
 * column also resets the direction to that column's default.
 */
export function withChange(
  params: CompanyListParams,
  change: Partial<CompanyListParams>,
): CompanyListParams {
  const next = { ...params, ...change };
  if (change.sort !== undefined && change.dir === undefined) {
    next.dir = defaultDirection(change.sort);
  }
  if (!("cursor" in change)) next.cursor = undefined;
  return next;
}

/** Click on a sortable header: same column flips the direction, a new column starts at its default. */
export function toggleSort(params: CompanyListParams, sort: CompanySort): CompanyListParams {
  if (params.sort === sort) {
    return withChange(params, { dir: params.dir === "asc" ? "desc" : "asc" });
  }
  return withChange(params, { sort });
}

export function hasActiveFilters(params: CompanyListParams): boolean {
  return (
    params.q !== undefined ||
    params.owner !== undefined ||
    params.industry !== undefined ||
    params.archived !== DEFAULT_PARAMS.archived
  );
}

/** Same sort, no filters. */
export function clearFilters(params: CompanyListParams): CompanyListParams {
  return {
    ...params,
    q: undefined,
    owner: undefined,
    industry: undefined,
    archived: DEFAULT_PARAMS.archived,
    cursor: undefined,
  };
}

export function listHref(params: CompanyListParams): string {
  const query = serializeListParams(params);
  return query === "" ? "/app/companies" : `/app/companies?${query}`;
}

/** The query sent to the API; `me` is resolved to the caller's user id. */
export function toApiQuery(params: CompanyListParams, userId: string): URLSearchParams {
  const query = new URLSearchParams({
    limit: String(PAGE_SIZE),
    sort: params.sort,
    dir: params.dir,
    archived: params.archived,
  });
  if (params.q !== undefined) query.set("q", params.q);
  if (params.industry !== undefined) query.set("industry", params.industry);
  if (params.owner !== undefined) query.set("ownerId", params.owner === ME ? userId : params.owner);
  if (params.cursor !== undefined) query.set("cursor", params.cursor);
  return query;
}
