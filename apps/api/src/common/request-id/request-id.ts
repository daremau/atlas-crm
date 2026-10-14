import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const REQUEST_ID_HEADER = "X-Request-ID";

/** Incoming IDs end up in logs and response headers, so only a safe character set is accepted. */
const VALID_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export function generateRequestId(): string {
  return `req_${randomUUID().replaceAll("-", "")}`;
}

/** Returns the caller's `X-Request-ID` if it is well-formed, otherwise a generated one. */
export function resolveRequestId(header: string | string[] | undefined): string {
  if (typeof header === "string" && VALID_REQUEST_ID.test(header)) {
    return header;
  }
  return generateRequestId();
}

/**
 * Must be the first middleware: it sets `req.id` and the response header so that every response,
 * including 404s and errors raised by later middleware, carries the request ID.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const id = resolveRequestId(req.headers["x-request-id"]);
  req.id = id;
  res.setHeader(REQUEST_ID_HEADER, id);
  next();
}

/**
 * The request ID as a string. `req.id` is typed `ReqId` (string | number | object) by pino-http's
 * `IncomingMessage` augmentation, but the middleware above always sets a string.
 */
export function getRequestId(req: { id?: unknown }): string {
  return typeof req.id === "string" ? req.id : "unknown";
}
