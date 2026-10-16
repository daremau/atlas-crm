import { contactListQuerySchema, defaultDirection } from "@atlas/contracts";
import { ME, PAGE_SIZE, collectValid } from "@/features/shared/list-params";
import type {
  ArchivedFilter,
  BaseListParams,
  RawSearchParams,
} from "@/features/shared/list-params";

/** The list state that lives in the URL. `owner` is a user id or the literal `me`. */
export interface ContactListParams extends BaseListParams {
  owner: string | undefined;
  companyId: string | undefined;
}

const KEYS = ["q", "sort", "dir", "owner", "companyId", "archived", "cursor"] as const;
type Key = (typeof KEYS)[number];

/** Validates one key on its own against the API's query schema; `owner` is checked here. */
function isValid(key: Key, value: string, accepted: Record<string, string>): boolean {
  if (key === "owner") {
    return value === ME || contactListQuerySchema.safeParse({ ownerId: value }).success;
  }
  return contactListQuerySchema.safeParse({ ...accepted, [key]: value }).success;
}

/**
 * Reads `searchParams` into list state, built on `contactListQuerySchema`. Every value is
 * validated on its own: a bad value falls back to its default and never causes a 500.
 */
export function parseListParams(raw: RawSearchParams): ContactListParams {
  const accepted = collectValid(raw, KEYS, isValid);
  const { q, sort, dir, archived } = contactListQuerySchema.parse({
    q: accepted["q"],
    sort: accepted["sort"],
    dir: accepted["dir"],
    archived: accepted["archived"],
  });
  return {
    q,
    sort,
    dir,
    owner: accepted["owner"],
    companyId: accepted["companyId"],
    archived,
    cursor: accepted["cursor"],
  };
}

export const DEFAULT_PARAMS: ContactListParams = parseListParams({});

/** Builds the query string; defaults are omitted so URLs stay short and canonical. */
export function serializeListParams(params: ContactListParams): string {
  const query = new URLSearchParams();
  if (params.q !== undefined) query.set("q", params.q);
  if (params.sort !== DEFAULT_PARAMS.sort) query.set("sort", params.sort);
  if (params.dir !== defaultDirection(params.sort)) query.set("dir", params.dir);
  if (params.owner !== undefined) query.set("owner", params.owner);
  if (params.companyId !== undefined) query.set("companyId", params.companyId);
  if (params.archived !== DEFAULT_PARAMS.archived) query.set("archived", params.archived);
  if (params.cursor !== undefined) query.set("cursor", params.cursor);
  return query.toString();
}

export function hasActiveFilters(params: ContactListParams): boolean {
  return (
    params.q !== undefined ||
    params.owner !== undefined ||
    params.companyId !== undefined ||
    params.archived !== DEFAULT_PARAMS.archived
  );
}

/** Same sort, no filters. */
export function clearFilters(params: ContactListParams): ContactListParams {
  return {
    ...params,
    q: undefined,
    owner: undefined,
    companyId: undefined,
    archived: DEFAULT_PARAMS.archived,
    cursor: undefined,
  };
}

export function listHref(params: ContactListParams): string {
  const query = serializeListParams(params);
  return query === "" ? "/app/contacts" : `/app/contacts?${query}`;
}

/** The query sent to the API; `me` is resolved to the caller's user id. */
export function toApiQuery(params: ContactListParams, userId: string): URLSearchParams {
  const query = new URLSearchParams({
    limit: String(PAGE_SIZE),
    sort: params.sort,
    dir: params.dir,
    archived: params.archived,
  });
  if (params.q !== undefined) query.set("q", params.q);
  if (params.companyId !== undefined) query.set("companyId", params.companyId);
  if (params.owner !== undefined) query.set("ownerId", params.owner === ME ? userId : params.owner);
  if (params.cursor !== undefined) query.set("cursor", params.cursor);
  return query;
}

export type { ArchivedFilter };
