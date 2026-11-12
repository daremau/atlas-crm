import { HttpException } from "@nestjs/common";
import type { ArgumentsHost } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import type { PinoLogger } from "nestjs-pino";
import { ProblemDetailsFilter } from "./problem-details.filter.js";

/** Runs the filter against fake Express objects and returns what it wrote. */
function run(exception: unknown): { status: number; body: Record<string, unknown> } {
  const logger = { error: vi.fn() } as unknown as PinoLogger;
  let status = 0;
  let body = "";
  const res = {
    status(value: number) {
      status = value;
      return res;
    },
    type: () => res,
    send(value: string) {
      body = value;
    },
  };
  const req = { id: "req_test", headers: {} };
  const host = {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
  } as unknown as ArgumentsHost;
  new ProblemDetailsFilter(logger).catch(exception, host);
  return { status, body: JSON.parse(body) as Record<string, unknown> };
}

describe("ProblemDetailsFilter status mapping", () => {
  it.each([
    // 403 now has its own generic code (CRM-012); it used to fall through to MALFORMED_REQUEST.
    [403, 403, "FORBIDDEN"],
    [405, 400, "MALFORMED_REQUEST"],
    [415, 400, "MALFORMED_REQUEST"],
    [429, 429, "RATE_LIMITED"],
    // Regression: a framework 409 must not be reported as the domain code ORGANIZATION_SLUG_TAKEN.
    [409, 400, "MALFORMED_REQUEST"],
    [500, 500, "INTERNAL_ERROR"],
    [413, 413, "PAYLOAD_TOO_LARGE"],
    [404, 404, "NOT_FOUND"],
    [401, 401, "AUTH_REQUIRED"],
  ])("HttpException %i becomes %i %s, never a 500", (httpStatus, status, code) => {
    const result = run(new HttpException("nope", httpStatus));
    expect(result.status).toBe(status);
    expect(result.body["code"]).toBe(code);
  });

  it("maps body-parser errors by their type", () => {
    const tooLarge = Object.assign(new Error("too big"), { type: "entity.too.large", status: 413 });
    expect(run(tooLarge).body["code"]).toBe("PAYLOAD_TOO_LARGE");
    const bad = Object.assign(new SyntaxError("bad"), { type: "entity.parse.failed", status: 400 });
    expect(run(bad).body["code"]).toBe("MALFORMED_REQUEST");
  });

  it("hides internals on unexpected failures (the prod error shape, CRM-057)", () => {
    const failure = new Error("database password hunter2 exploded");
    failure.stack = "Error: database password hunter2 exploded\n    at Secret.leak (app.ts:1:1)";
    const result = run(failure);
    expect(result.status).toBe(500);
    expect(result.body).toEqual({
      type: "https://atlas.local/problems/internal-error",
      title: "Internal server error",
      status: 500,
      code: "INTERNAL_ERROR",
      requestId: "req_test",
      detail: "An unexpected error occurred.",
    });
  });

  it("maps a thrown non-object to INTERNAL_ERROR without touching it", () => {
    const result = run("string failure");
    expect(result.status).toBe(500);
    expect(result.body["code"]).toBe("INTERNAL_ERROR");
    expect(result.body["detail"]).toBe("An unexpected error occurred.");
  });
});
