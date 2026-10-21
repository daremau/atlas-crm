import { dealListQuerySchema } from "@atlas/contracts";
import { ME, collectValid } from "@/features/shared/list-params";
import type { RawSearchParams } from "@/features/shared/list-params";
import { DEFAULT_PARAMS, listHref } from "./list-params";
import type { DealListParams } from "./list-params";

/** The board state that lives in the URL (D-047). `owner` is a user id or the literal `me`. */
export interface BoardParams {
  pipelineId: string | undefined;
  owner: string | undefined;
  q: string | undefined;
}

const KEYS = ["pipelineId", "owner", "q"] as const;
type Key = (typeof KEYS)[number];

function isValid(key: Key, value: string): boolean {
  if (key === "owner") {
    return value === ME || dealListQuerySchema.safeParse({ ownerId: value }).success;
  }
  return dealListQuerySchema.safeParse({ [key]: value }).success;
}

/**
 * Reads `searchParams` into board state. Every value is judged on its own: a bad one falls back
 * to its default (`pipelineId` unset means the default pipeline) and never causes a 500. An
 * unknown but well-formed pipeline id is resolved by the page.
 */
export function parseBoardParams(raw: RawSearchParams): BoardParams {
  const accepted = collectValid(raw, KEYS, isValid);
  return { pipelineId: accepted["pipelineId"], owner: accepted["owner"], q: accepted["q"] };
}

export function hasBoardFilters(params: BoardParams): boolean {
  return params.owner !== undefined || params.q !== undefined;
}

/** Same pipeline, no owner or search filter. */
export function clearBoardFilters(params: BoardParams): BoardParams {
  return { ...params, owner: undefined, q: undefined };
}

export function boardHref(params: BoardParams): string {
  const query = new URLSearchParams();
  if (params.pipelineId !== undefined) query.set("pipelineId", params.pipelineId);
  if (params.owner !== undefined) query.set("owner", params.owner);
  if (params.q !== undefined) query.set("q", params.q);
  const text = query.toString();
  return text === "" ? "/app/deals/board" : `/app/deals/board?${text}`;
}

/** The list-view state that corresponds to a board (for the List link and "View all"). */
export function toListParams(params: BoardParams, stageId?: string): DealListParams {
  return {
    ...DEFAULT_PARAMS,
    pipelineId: params.pipelineId,
    owner: params.owner,
    q: params.q,
    stageId,
  };
}

export function listHrefForBoard(params: BoardParams, stageId?: string): string {
  return listHref(toListParams(params, stageId));
}

/** The board state that corresponds to a list (for the Board link). */
export function fromListParams(params: DealListParams): BoardParams {
  return { pipelineId: params.pipelineId, owner: params.owner, q: params.q };
}

/** The query for one column: its deals, most recently updated first. */
export const COLUMN_LIMIT = 50;
