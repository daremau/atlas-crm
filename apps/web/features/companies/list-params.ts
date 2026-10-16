import { companyListQuerySchema, defaultDirection } from "@atlas/contracts";
import type { CompanySort, SortDirection } from "@atlas/contracts";
import { ME, PAGE_SIZE, collectValid, toggleSort, withChange } from "@/features/shared/list-params";
import type { ArchivedFilter, RawSearchParams } from "@/features/shared/list-params";

export { PAGE_SIZE, toggleSort, withChange };
export type { ArchivedFilter, RawSearchParams };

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

const KEYS = ["q", "sort", "dir", "owner", "industry", "archived", "cursor"] as const;
type Key = (typeof KEYS)[number];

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
  const accepted = collectValid(raw, KEYS, isValid);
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
