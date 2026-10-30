import { DEAL_SORTS, dealListQuerySchema, defaultDealDirection } from "@atlas/contracts";
import type { DealSort, DealStatus, SortDirection } from "@atlas/contracts";
import { ME, PAGE_SIZE, collectValid } from "@/features/shared/list-params";
import type { ArchivedFilter, RawSearchParams } from "@/features/shared/list-params";

/** The list state that lives in the URL. `owner` is a user id or the literal `me`. */
export interface DealListParams {
  q: string | undefined;
  sort: DealSort;
  dir: SortDirection;
  pipelineId: string | undefined;
  stageId: string | undefined;
  status: DealStatus;
  owner: string | undefined;
  companyId: string | undefined;
  contactId: string | undefined;
  archived: ArchivedFilter;
  minValue: string | undefined;
  maxValue: string | undefined;
  closeFrom: string | undefined;
  closeTo: string | undefined;
  cursor: string | undefined;
}

const KEYS = [
  "q",
  "sort",
  "dir",
  "pipelineId",
  "stageId",
  "status",
  "owner",
  "companyId",
  "contactId",
  "archived",
  "minValue",
  "maxValue",
  "closeFrom",
  "closeTo",
  "cursor",
] as const;
type Key = (typeof KEYS)[number];

export function isDealSort(value: string): value is DealSort {
  return DEAL_SORTS.some((sort) => sort === value);
}

/** Validates one key on its own against the API's query schema; `owner` is checked here. */
function isValid(key: Key, value: string, accepted: Record<string, string>): boolean {
  if (key === "owner") {
    return value === ME || dealListQuerySchema.safeParse({ ownerId: value }).success;
  }
  return dealListQuerySchema.safeParse({ ...accepted, [key]: value }).success;
}

/**
 * Reads `searchParams` into list state, built on `dealListQuerySchema`. Every value is validated
 * on its own: a bad value falls back to its default and never causes a 500. A stage without its
 * pipeline is kept: the API filters on the stage alone.
 */
export function parseListParams(raw: RawSearchParams): DealListParams {
  const accepted = collectValid(raw, KEYS, isValid);
  const { q, sort, dir, status, archived } = dealListQuerySchema.parse({
    q: accepted["q"],
    sort: accepted["sort"],
    dir: accepted["dir"],
    status: accepted["status"],
    archived: accepted["archived"],
  });
  return {
    q,
    sort,
    dir,
    pipelineId: accepted["pipelineId"],
    stageId: accepted["stageId"],
    status,
    owner: accepted["owner"],
    companyId: accepted["companyId"],
    contactId: accepted["contactId"],
    archived,
    minValue: accepted["minValue"],
    maxValue: accepted["maxValue"],
    closeFrom: accepted["closeFrom"],
    closeTo: accepted["closeTo"],
    cursor: accepted["cursor"],
  };
}

export const DEFAULT_PARAMS: DealListParams = parseListParams({});

/** Builds the query string; defaults are omitted so URLs stay short and canonical. */
export function serializeListParams(params: DealListParams): string {
  const query = new URLSearchParams();
  if (params.q !== undefined) query.set("q", params.q);
  if (params.sort !== DEFAULT_PARAMS.sort) query.set("sort", params.sort);
  if (params.dir !== defaultDealDirection(params.sort)) query.set("dir", params.dir);
  if (params.pipelineId !== undefined) query.set("pipelineId", params.pipelineId);
  if (params.stageId !== undefined) query.set("stageId", params.stageId);
  if (params.status !== DEFAULT_PARAMS.status) query.set("status", params.status);
  if (params.owner !== undefined) query.set("owner", params.owner);
  if (params.companyId !== undefined) query.set("companyId", params.companyId);
  if (params.contactId !== undefined) query.set("contactId", params.contactId);
  if (params.archived !== DEFAULT_PARAMS.archived) query.set("archived", params.archived);
  if (params.minValue !== undefined) query.set("minValue", params.minValue);
  if (params.maxValue !== undefined) query.set("maxValue", params.maxValue);
  if (params.closeFrom !== undefined) query.set("closeFrom", params.closeFrom);
  if (params.closeTo !== undefined) query.set("closeTo", params.closeTo);
  if (params.cursor !== undefined) query.set("cursor", params.cursor);
  return query.toString();
}

export function hasActiveFilters(params: DealListParams): boolean {
  return (
    params.q !== undefined ||
    params.pipelineId !== undefined ||
    params.stageId !== undefined ||
    params.status !== DEFAULT_PARAMS.status ||
    params.owner !== undefined ||
    params.companyId !== undefined ||
    params.contactId !== undefined ||
    params.archived !== DEFAULT_PARAMS.archived ||
    params.minValue !== undefined ||
    params.maxValue !== undefined ||
    params.closeFrom !== undefined ||
    params.closeTo !== undefined
  );
}

/** Same sort, no filters. */
export function clearFilters(params: DealListParams): DealListParams {
  return {
    ...params,
    q: undefined,
    pipelineId: undefined,
    stageId: undefined,
    status: DEFAULT_PARAMS.status,
    owner: undefined,
    companyId: undefined,
    contactId: undefined,
    archived: DEFAULT_PARAMS.archived,
    minValue: undefined,
    maxValue: undefined,
    closeFrom: undefined,
    closeTo: undefined,
    cursor: undefined,
  };
}

/**
 * Applies a change to the list state. A cursor only means something for the sort, direction and
 * filters it was minted for, so any change other than `cursor` itself drops it. Changing the sort
 * column resets the direction to that column's default, and changing the pipeline drops a stage
 * that belonged to the old one.
 */
export function withChange(
  params: DealListParams,
  change: Partial<DealListParams>,
): DealListParams {
  const next: DealListParams = { ...params, ...change };
  const dir =
    change.sort !== undefined && change.dir === undefined
      ? defaultDealDirection(change.sort)
      : next.dir;
  const stageId = "pipelineId" in change && !("stageId" in change) ? undefined : next.stageId;
  return { ...next, dir, stageId, cursor: "cursor" in change ? next.cursor : undefined };
}

/** Click on a sortable header: same column flips the direction, a new column starts at its default. */
export function toggleSort(params: DealListParams, sort: DealSort): DealListParams {
  if (params.sort === sort) {
    return withChange(params, { dir: params.dir === "asc" ? "desc" : "asc" });
  }
  return withChange(params, { sort });
}

export function listHref(params: DealListParams): string {
  const query = serializeListParams(params);
  return query === "" ? "/app/deals" : `/app/deals?${query}`;
}

/** The query sent to the API; `me` is resolved to the caller's user id. */
export function toApiQuery(
  params: DealListParams,
  userId: string,
  limit: number = PAGE_SIZE,
): URLSearchParams {
  const query = new URLSearchParams({
    limit: String(limit),
    sort: params.sort,
    dir: params.dir,
    status: params.status,
    archived: params.archived,
  });
  if (params.q !== undefined) query.set("q", params.q);
  if (params.pipelineId !== undefined) query.set("pipelineId", params.pipelineId);
  if (params.stageId !== undefined) query.set("stageId", params.stageId);
  if (params.companyId !== undefined) query.set("companyId", params.companyId);
  if (params.contactId !== undefined) query.set("contactId", params.contactId);
  if (params.owner !== undefined) query.set("ownerId", params.owner === ME ? userId : params.owner);
  if (params.minValue !== undefined) query.set("minValue", params.minValue);
  if (params.maxValue !== undefined) query.set("maxValue", params.maxValue);
  if (params.closeFrom !== undefined) query.set("closeFrom", params.closeFrom);
  if (params.closeTo !== undefined) query.set("closeTo", params.closeTo);
  if (params.cursor !== undefined) query.set("cursor", params.cursor);
  return query;
}
