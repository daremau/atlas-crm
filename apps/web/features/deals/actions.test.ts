import { beforeEach, describe, expect, it, vi } from "vitest";

const moveDealRequest = vi.fn();
const updateDealRequest = vi.fn();
const getDeal = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("./api", () => ({
  moveDealRequest: (...args: unknown[]): unknown => moveDealRequest(...args),
  createDealRequest: vi.fn(),
  getDeal: (...args: unknown[]): unknown => getDeal(...args),
  setDealArchivedRequest: vi.fn(),
  updateDealRequest: (...args: unknown[]): unknown => updateDealRequest(...args),
}));

import { ApiError } from "../../lib/api/errors";
import { moveDeal, updateDeal } from "./actions";

const ORG = "7b1e8f3a-2d54-4c1e-9a3b-0f6d5e4c3b2a";
const DEAL = "0b8a6f2e-6a53-4f0a-8c5d-1d2e3f4a5b6c";
const STAGE = "5c4d3e2f-1a0b-4c9d-8e7f-6a5b4c3d2e1f";

describe("moveDeal", () => {
  beforeEach(() => {
    moveDealRequest.mockReset();
  });

  it("rejects a bad id without calling the API", async () => {
    const result = await moveDeal("nope", DEAL, STAGE, 1);
    expect(result.ok).toBe(false);
    await moveDeal(ORG, "nope", STAGE, 1);
    expect(moveDealRequest).not.toHaveBeenCalled();
  });

  it("rejects a bad stage id or version without calling the API", async () => {
    expect((await moveDeal(ORG, DEAL, "nope", 1)).ok).toBe(false);
    expect((await moveDeal(ORG, DEAL, STAGE, 0)).ok).toBe(false);
    expect((await moveDeal(ORG, DEAL, STAGE, 1.5)).ok).toBe(false);
    expect(moveDealRequest).not.toHaveBeenCalled();
  });

  it("returns the moved deal on success", async () => {
    moveDealRequest.mockResolvedValue({ id: DEAL });
    const result = await moveDeal(ORG, DEAL, STAGE, 3);
    expect(result).toEqual({ ok: true, deal: { id: DEAL } });
    expect(moveDealRequest).toHaveBeenCalledWith(ORG, DEAL, { stageId: STAGE, expectedVersion: 3 });
  });

  it("maps an API failure to a message and redirects on auth errors", async () => {
    moveDealRequest.mockRejectedValue(new ApiError({ status: 409, code: "VERSION_CONFLICT" }));
    const result = await moveDeal(ORG, DEAL, STAGE, 3);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/changed by someone else/);

    moveDealRequest.mockRejectedValue(new ApiError({ status: 401, code: "AUTH_REQUIRED" }));
    await expect(moveDeal(ORG, DEAL, STAGE, 3)).rejects.toThrow("redirect:/sign-in");
  });

  it("rethrows errors that are not API errors", async () => {
    moveDealRequest.mockRejectedValue(new TypeError("boom"));
    await expect(moveDeal(ORG, DEAL, STAGE, 3)).rejects.toThrow("boom");
  });
});

describe("updateDeal conflict", () => {
  beforeEach(() => {
    updateDealRequest.mockReset();
    getDeal.mockReset();
  });

  it("rejects bad input without calling the API", async () => {
    expect((await updateDeal("nope", DEAL, { expectedVersion: 1, name: "x" })).ok).toBe(false);
    expect((await updateDeal(ORG, DEAL, { name: "x" })).ok).toBe(false);
    expect(updateDealRequest).not.toHaveBeenCalled();
    expect(getDeal).not.toHaveBeenCalled();
  });

  it("returns the latest deal with a conflict when the re-read succeeds", async () => {
    updateDealRequest.mockRejectedValue(new ApiError({ status: 409, code: "VERSION_CONFLICT" }));
    getDeal.mockResolvedValue({ id: DEAL, version: 5 });
    const result = await updateDeal(ORG, DEAL, { expectedVersion: 3, name: "x" });
    expect(result).toMatchObject({ ok: false, conflict: true, latest: { id: DEAL, version: 5 } });
    expect(getDeal).toHaveBeenCalledWith(ORG, DEAL);
  });

  it("omits latest when the re-read fails with an API error", async () => {
    updateDealRequest.mockRejectedValue(new ApiError({ status: 409, code: "VERSION_CONFLICT" }));
    getDeal.mockRejectedValue(new ApiError({ status: 404, code: "NOT_FOUND" }));
    const result = await updateDeal(ORG, DEAL, { expectedVersion: 3, name: "x" });
    expect(result.ok).toBe(false);
    expect(result.conflict).toBe(true);
    expect(result).not.toHaveProperty("latest");
  });

  it("does not re-read for other failures", async () => {
    updateDealRequest.mockRejectedValue(new ApiError({ status: 403, code: "FORBIDDEN" }));
    const result = await updateDeal(ORG, DEAL, { expectedVersion: 3, name: "x" });
    expect(result.conflict).toBeUndefined();
    expect(getDeal).not.toHaveBeenCalled();
  });

  it("flags a move conflict so the page can word it", async () => {
    moveDealRequest.mockRejectedValue(new ApiError({ status: 409, code: "VERSION_CONFLICT" }));
    const result = await moveDeal(ORG, DEAL, STAGE, 3);
    expect(result).toMatchObject({ ok: false, conflict: true });
  });
});
