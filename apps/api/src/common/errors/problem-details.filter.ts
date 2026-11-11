import { Catch, HttpException, Inject } from "@nestjs/common";
import type { ArgumentsHost, ExceptionFilter } from "@nestjs/common";
import { ERROR_CODES, problemType } from "@atlas/contracts";
import type { ErrorCode, ProblemDetails } from "@atlas/contracts";
import { PinoLogger } from "nestjs-pino";
import type { Request, Response } from "express";
import { ZodError } from "zod";
import { getRequestId } from "../request-id/request-id.js";
import { DomainError } from "./domain-error.js";
import type { FieldError } from "./domain-error.js";

const GENERIC_DETAIL = "An unexpected error occurred.";

/**
 * Generic codes an `HttpException` may be mapped to by status alone. Domain-specific codes (for
 * example ORGANIZATION_SLUG_TAKEN, also 409) are only ever raised explicitly, so a framework error
 * that happens to share a status must not be reported as one of them.
 */
const GENERIC_CODE_BY_STATUS: ReadonlyMap<number, ErrorCode> = new Map<number, ErrorCode>([
  [400, "MALFORMED_REQUEST"],
  [401, "AUTH_REQUIRED"],
  [403, "FORBIDDEN"],
  [404, "NOT_FOUND"],
  [413, "PAYLOAD_TOO_LARGE"],
  [429, "RATE_LIMITED"],
]);

/**
 * Maps an `HttpException` status to a generic registry code.
 *
 * - Statuses in GENERIC_CODE_BY_STATUS use that code.
 * - Every other 4xx has no generic code yet, so it becomes MALFORMED_REQUEST (HTTP 400): the
 *   client sent something the API cannot process. It must never surface as a 500.
 * - 5xx is INTERNAL_ERROR.
 */
export function codeForStatus(status: number): ErrorCode {
  const generic = GENERIC_CODE_BY_STATUS.get(status);
  if (generic !== undefined) return generic;
  return status >= 400 && status < 500 ? "MALFORMED_REQUEST" : "INTERNAL_ERROR";
}

/**
 * Errors raised by Express body parsers (`body-parser`) before any Nest handler runs. They carry
 * a `type` such as `entity.parse.failed` and a 4xx `status`; Nest wraps some but not all of them.
 */
function bodyParserCode(exception: unknown): ErrorCode | null {
  if (typeof exception !== "object" || exception === null) return null;
  const { type } = exception as { type?: unknown };
  if (type === "entity.too.large") return "PAYLOAD_TOO_LARGE";
  if (typeof type === "string" && type.startsWith("entity.")) return "MALFORMED_REQUEST";
  return null;
}

export function zodErrorsToFieldErrors(error: ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: issue.message,
  }));
}

interface Translated {
  code: ErrorCode;
  detail?: string;
  errors?: FieldError[];
}

function translate(exception: unknown): Translated | null {
  if (exception instanceof DomainError) {
    const result: Translated = { code: exception.code };
    if (exception.detail !== undefined) result.detail = exception.detail;
    if (exception.errors !== undefined) result.errors = exception.errors;
    return result;
  }
  if (exception instanceof ZodError) {
    return { code: "VALIDATION_FAILED", errors: zodErrorsToFieldErrors(exception) };
  }
  if (exception instanceof HttpException) {
    // Nest's own message is never echoed: it can leak internals and is not part of the contract.
    return { code: codeForStatus(exception.getStatus()) };
  }
  const parserCode = bodyParserCode(exception);
  if (parserCode !== null) return { code: parserCode };
  return null;
}

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  constructor(@Inject(PinoLogger) private readonly logger: PinoLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const translated = translate(exception);
    const code: ErrorCode = translated?.code ?? "INTERNAL_ERROR";
    const entry = ERROR_CODES[code];

    if (translated === null || entry.status >= 500) {
      this.logger.error(
        { err: exception, requestId: getRequestId(req), userId: req.user?.id },
        "Unhandled error while processing request",
      );
    }

    const body: ProblemDetails = {
      type: problemType(code),
      title: entry.title,
      status: entry.status,
      code,
      requestId: getRequestId(req),
    };
    if (entry.status >= 500) {
      body.detail = GENERIC_DETAIL;
    } else if (translated?.detail !== undefined) {
      body.detail = translated.detail;
    }
    if (translated?.errors !== undefined) body.errors = translated.errors;

    res.status(entry.status).type("application/problem+json").send(JSON.stringify(body));
  }
}
