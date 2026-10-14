import type { PostgrestError } from "@supabase/supabase-js";
import { ERROR_CODES } from "@atlas/contracts";
import type { ErrorCode } from "@atlas/contracts";
import type { PinoLogger } from "nestjs-pino";
import { DomainError } from "../errors/domain-error.js";

/** Postgres `raise exception '<CODE>' using errcode = 'P0001'` surfaces with this code. */
const DOMAIN_ERRCODE = "P0001";

function isErrorCode(value: string): value is ErrorCode {
  return Object.hasOwn(ERROR_CODES, value);
}

/**
 * Translates a PostgREST/Postgres error into a `DomainError` (D-006). Every repository uses this
 * for every Supabase call, so raw database errors never reach a client.
 *
 * - An RPC that raised a stable code (errcode P0001, message = a registry code) becomes that code.
 * - Anything else is logged with its details and becomes `INTERNAL_ERROR` (cause attached for logs,
 *   never echoed in the response).
 */
export function mapPostgrestError(
  error: PostgrestError,
  logger: PinoLogger,
  operation: string,
): DomainError {
  if (error.code === DOMAIN_ERRCODE && isErrorCode(error.message)) {
    return new DomainError(error.message, { cause: error });
  }
  logger.error({ operation, err: error }, "Database request failed");
  return new DomainError("INTERNAL_ERROR", { cause: error });
}
