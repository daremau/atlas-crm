// This is the only logger the repository uses (AGENTS.md section 10): no `console.*`, no other
// logging library. Apps create it with `createLogger` and inject it.
import { pino } from "pino";
import type { DestinationStream, Logger, LoggerOptions } from "pino";

const SENSITIVE_KEYS = [
  "password",
  "token",
  "accessToken",
  "refreshToken",
  "access_token",
  "refresh_token",
  "apiKey",
  "secret",
  "serviceRoleKey",
  "authorization",
  "cookie",
] as const;

/**
 * Fields that must never reach a log line. Pino wildcards match exactly one level, so each key
 * is listed at the top level and one and two levels deep, next to the HTTP header paths.
 */
export const REDACT_PATHS: readonly string[] = [
  "req.headers.authorization",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
  ...SENSITIVE_KEYS.flatMap((key) => [key, `*.${key}`, `*.*.${key}`]),
];

export const REDACT_CENSOR = "[Redacted]";

export interface CreateLoggerOptions {
  level: string;
  name?: string;
  /** Where log lines go. Defaults to stdout; tests inject an in-memory stream. */
  destination?: DestinationStream;
  /**
   * Human-readable single-line output for local dev (CRM-062). Only applies without an
   * injected `destination` (tests always inject one, so they never spawn the pretty worker
   * thread); production stays JSON.
   */
  pretty?: boolean;
}

export function createLogger(options: CreateLoggerOptions): Logger {
  const loggerOptions: LoggerOptions = {
    level: options.level,
    redact: { paths: [...REDACT_PATHS], censor: REDACT_CENSOR },
  };
  if (options.name !== undefined) {
    loggerOptions.name = options.name;
  }
  if (options.destination !== undefined) {
    return pino(loggerOptions, options.destination);
  }
  if (options.pretty === true) {
    return pino({
      ...loggerOptions,
      transport: {
        target: "pino-pretty",
        options: { colorize: true, singleLine: true },
      },
    });
  }
  return pino(loggerOptions);
}

export type { Logger } from "pino";
