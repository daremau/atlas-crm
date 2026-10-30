import { AUDIT_ENTITY_TYPES, auditListQuerySchema } from "@atlas/contracts";
import type { AuditEntityType } from "@atlas/contracts";
import { ME, PAGE_SIZE, collectValid } from "@/features/shared/list-params";
import type { RawSearchParams } from "@/features/shared/list-params";

/** The audit list state that lives in the URL. `actor` is a user id or the literal `me`. */
export interface AuditListParams {
  entityType: AuditEntityType | undefined;
  action: string | undefined;
  actor: string | undefined;
  from: string | undefined;
  to: string | undefined;
  cursor: string | undefined;
}

const KEYS = ["entityType", "action", "actor", "from", "to", "cursor"] as const;
type Key = (typeof KEYS)[number];

function isAuditEntity(value: string): value is AuditEntityType {
  return AUDIT_ENTITY_TYPES.some((entity) => entity === value);
}

/** Validates one key on its own against the API's query schema; `actor` is checked here. */
function isValid(key: Key, value: string, accepted: Record<string, string>): boolean {
  if (key === "actor") {
    return value === ME || auditListQuerySchema.safeParse({ actorId: value }).success;
  }
  return auditListQuerySchema.safeParse({ ...accepted, [key]: value }).success;
}

/**
 * Reads `searchParams` into list state, built on `auditListQuerySchema`. Every value is validated
 * on its own: a bad value falls back to its default and never causes a 500. `from`/`to` are full
 * ISO instants (the UI edits them as UTC days).
 */
export function parseListParams(raw: RawSearchParams): AuditListParams {
  const accepted = collectValid(raw, KEYS, isValid);
  return {
    entityType:
      accepted["entityType"] !== undefined && isAuditEntity(accepted["entityType"])
        ? accepted["entityType"]
        : undefined,
    action: accepted["action"],
    actor: accepted["actor"],
    from: accepted["from"],
    to: accepted["to"],
    cursor: accepted["cursor"],
  };
}

export const DEFAULT_PARAMS: AuditListParams = parseListParams({});

/** Builds the query string; unset filters are omitted so URLs stay short and canonical. */
export function serializeListParams(params: AuditListParams): string {
  const query = new URLSearchParams();
  if (params.entityType !== undefined) query.set("entityType", params.entityType);
  if (params.action !== undefined) query.set("action", params.action);
  if (params.actor !== undefined) query.set("actor", params.actor);
  if (params.from !== undefined) query.set("from", params.from);
  if (params.to !== undefined) query.set("to", params.to);
  if (params.cursor !== undefined) query.set("cursor", params.cursor);
  return query.toString();
}

export function hasActiveFilters(params: AuditListParams): boolean {
  return (
    params.entityType !== undefined ||
    params.action !== undefined ||
    params.actor !== undefined ||
    params.from !== undefined ||
    params.to !== undefined
  );
}

/** No filters (cursor is handled separately, like the other lists). */
export function clearFilters(params: AuditListParams): AuditListParams {
  return {
    ...params,
    entityType: undefined,
    action: undefined,
    actor: undefined,
    from: undefined,
    to: undefined,
    cursor: undefined,
  };
}

/**
 * Applies a change to the list state. A cursor only means something for the filters it was
 * minted for, so any change other than `cursor` itself drops it.
 */
export function withChange(
  params: AuditListParams,
  change: Partial<AuditListParams>,
): AuditListParams {
  const next: AuditListParams = { ...params, ...change };
  return { ...next, cursor: "cursor" in change ? next.cursor : undefined };
}

export function listHref(params: AuditListParams): string {
  const query = serializeListParams(params);
  return query === "" ? "/app/audit" : `/app/audit?${query}`;
}

/** The query sent to the API; `me` is resolved to the caller's user id. */
export function toApiQuery(
  params: AuditListParams,
  userId: string,
  limit: number = PAGE_SIZE,
): URLSearchParams {
  const query = new URLSearchParams({ limit: String(limit) });
  if (params.entityType !== undefined) query.set("entityType", params.entityType);
  if (params.action !== undefined) query.set("action", params.action);
  if (params.actor !== undefined) query.set("actorId", params.actor === ME ? userId : params.actor);
  if (params.from !== undefined) query.set("from", params.from);
  if (params.to !== undefined) query.set("to", params.to);
  if (params.cursor !== undefined) query.set("cursor", params.cursor);
  return query;
}
