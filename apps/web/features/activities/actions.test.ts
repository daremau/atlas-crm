import { beforeEach, describe, expect, it, vi } from "vitest";

const createActivityRequest = vi.fn();
const refresh = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: (): unknown => refresh() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("./api", () => ({
  createActivityRequest: (...args: unknown[]): unknown => createActivityRequest(...args),
}));

import { ApiError } from "../../lib/api/errors";
import { createActivity } from "./actions";

const ORG = "7b1e8f3a-2d54-4c1e-9a3b-0f6d5e4c3b2a";
const DEAL = "0b8a6f2e-6a53-4f0a-8c5d-1d2e3f4a5b6c";
const valid = { type: "NOTE", body: "Called back", dealId: DEAL };

describe("createActivity", () => {
  beforeEach(() => {
    createActivityRequest.mockReset();
    refresh.mockReset();
  });

  it("rejects bad input without calling the API", async () => {
    expect((await createActivity("nope", valid)).ok).toBe(false);
    const empty = await createActivity(ORG, { ...valid, body: "   " });
    expect(empty).toEqual({ ok: false, fieldErrors: { body: "Enter some text" } });
    const noLink = await createActivity(ORG, { type: "NOTE", body: "x" });
    expect(noLink.ok).toBe(false);
    const system = await createActivity(ORG, { ...valid, type: "SYSTEM" });
    expect(system.ok).toBe(false);
    expect(createActivityRequest).not.toHaveBeenCalled();
  });

  it("refuses a time in the future before calling the API", async () => {
    const future = new Date(Date.now() + 3_600_000).toISOString();
    const result = await createActivity(ORG, { ...valid, occurredAt: future });
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.occurredAt).toBeDefined();
    expect(createActivityRequest).not.toHaveBeenCalled();
  });

  it("calls the API and refreshes on success", async () => {
    createActivityRequest.mockResolvedValue({});
    expect(await createActivity(ORG, valid)).toEqual({ ok: true });
    expect(createActivityRequest).toHaveBeenCalledWith(ORG, valid);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("redirects to sign-in on an auth error", async () => {
    createActivityRequest.mockRejectedValue(new ApiError({ status: 401, code: "AUTH_REQUIRED" }));
    await expect(createActivity(ORG, valid)).rejects.toThrow("redirect:/sign-in");
  });

  it("maps a missing link to a form error", async () => {
    createActivityRequest.mockRejectedValue(new ApiError({ status: 422, code: "DEAL_NOT_FOUND" }));
    const result = await createActivity(ORG, valid);
    expect(result).toEqual({
      ok: false,
      formError: "That deal no longer exists. Reload the page.",
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("maps API validation errors to fields", async () => {
    createActivityRequest.mockRejectedValue(
      new ApiError({
        status: 400,
        code: "VALIDATION_FAILED",
        errors: [
          {
            path: "occurredAt",
            message:
              "An activity records something that already happened. Use a task for future work",
          },
        ],
      }),
    );
    const result = await createActivity(ORG, valid);
    expect(result.fieldErrors?.occurredAt).toBe(
      "That time is in the future. Use a task for upcoming work.",
    );
  });

  it("gives the generic message and request id for anything else", async () => {
    createActivityRequest.mockRejectedValue(
      new ApiError({ status: 500, code: "INTERNAL_ERROR", requestId: "req-1" }),
    );
    const result = await createActivity(ORG, valid);
    expect(result.formError).toContain("Please try again.");
    expect(result.formError).toContain("req-1");
  });

  it("rethrows what is not an ApiError", async () => {
    createActivityRequest.mockRejectedValue(new TypeError("boom"));
    await expect(createActivity(ORG, valid)).rejects.toThrow("boom");
  });
});
