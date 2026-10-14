import type { ErrorCode } from "@atlas/contracts";

export interface FieldError {
  path: string;
  message: string;
}

/** A failure with a stable code. The global filter turns it into Problem Details. */
export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly detail: string | undefined;
  readonly errors: FieldError[] | undefined;

  constructor(
    code: ErrorCode,
    options: { detail?: string; errors?: FieldError[]; cause?: unknown } = {},
  ) {
    super(
      options.detail ?? code,
      options.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "DomainError";
    this.code = code;
    this.detail = options.detail;
    this.errors = options.errors;
  }
}
