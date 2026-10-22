import { beforeEach, describe, expect, it, vi } from "vitest";

const updateCompanyRequest = vi.fn();
const getCompany = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("./api", () => ({
  createCompanyRequest: vi.fn(),
  getCompany: (...args: unknown[]): unknown => getCompany(...args),
  setCompanyArchivedRequest: vi.fn(),
  updateCompanyRequest: (...args: unknown[]): unknown => updateCompanyRequest(...args),
}));

import { ApiError } from "../../lib/api/errors";
import { updateCompany } from "./actions";

const ORG = "7b1e8f3a-2d54-4c1e-9a3b-0f6d5e4c3b2a";
const ID = "0b8a6f2e-6a53-4f0a-8c5d-1d2e3f4a5b6c";
const conflict = () => new ApiError({ status: 409, code: "VERSION_CONFLICT" });

describe("updateCompany conflict", () => {
  beforeEach(() => {
    updateCompanyRequest.mockReset();
    getCompany.mockReset();
  });

  it("rejects bad input without calling the API", async () => {
    expect((await updateCompany("nope", ID, { expectedVersion: 1, name: "x" })).ok).toBe(false);
    expect((await updateCompany(ORG, ID, { name: "x" })).ok).toBe(false);
    expect(updateCompanyRequest).not.toHaveBeenCalled();
    expect(getCompany).not.toHaveBeenCalled();
  });

  it("returns the latest record with a conflict when the re-read succeeds", async () => {
    updateCompanyRequest.mockRejectedValue(conflict());
    getCompany.mockResolvedValue({ id: ID, version: 4 });
    const result = await updateCompany(ORG, ID, { expectedVersion: 2, name: "x" });
    expect(result).toMatchObject({ ok: false, conflict: true, latest: { id: ID, version: 4 } });
  });

  it("omits latest when the re-read fails", async () => {
    updateCompanyRequest.mockRejectedValue(conflict());
    getCompany.mockRejectedValue(new ApiError({ status: 404, code: "NOT_FOUND" }));
    const result = await updateCompany(ORG, ID, { expectedVersion: 2, name: "x" });
    expect(result.conflict).toBe(true);
    expect(result).not.toHaveProperty("latest");
  });

  it("does not re-read for other failures", async () => {
    updateCompanyRequest.mockRejectedValue(new ApiError({ status: 403, code: "FORBIDDEN" }));
    await updateCompany(ORG, ID, { expectedVersion: 2, name: "x" });
    expect(getCompany).not.toHaveBeenCalled();
  });
});
