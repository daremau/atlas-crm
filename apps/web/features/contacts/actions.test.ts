import { beforeEach, describe, expect, it, vi } from "vitest";

const updateContactRequest = vi.fn();
const getContact = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("./api", () => ({
  createContactRequest: vi.fn(),
  getContact: (...args: unknown[]): unknown => getContact(...args),
  setContactArchivedRequest: vi.fn(),
  updateContactRequest: (...args: unknown[]): unknown => updateContactRequest(...args),
}));

import { ApiError } from "../../lib/api/errors";
import { updateContact } from "./actions";

const ORG = "7b1e8f3a-2d54-4c1e-9a3b-0f6d5e4c3b2a";
const ID = "0b8a6f2e-6a53-4f0a-8c5d-1d2e3f4a5b6c";
const conflict = () => new ApiError({ status: 409, code: "VERSION_CONFLICT" });

describe("updateContact conflict", () => {
  beforeEach(() => {
    updateContactRequest.mockReset();
    getContact.mockReset();
  });

  it("rejects bad input without calling the API", async () => {
    expect((await updateContact("nope", ID, { expectedVersion: 1, firstName: "x" })).ok).toBe(
      false,
    );
    expect((await updateContact(ORG, ID, { firstName: "x" })).ok).toBe(false);
    expect(updateContactRequest).not.toHaveBeenCalled();
    expect(getContact).not.toHaveBeenCalled();
  });

  it("returns the latest record with a conflict when the re-read succeeds", async () => {
    updateContactRequest.mockRejectedValue(conflict());
    getContact.mockResolvedValue({ id: ID, version: 4 });
    const result = await updateContact(ORG, ID, { expectedVersion: 2, firstName: "x" });
    expect(result).toMatchObject({ ok: false, conflict: true, latest: { id: ID, version: 4 } });
  });

  it("omits latest when the re-read fails", async () => {
    updateContactRequest.mockRejectedValue(conflict());
    getContact.mockRejectedValue(new ApiError({ status: 404, code: "NOT_FOUND" }));
    const result = await updateContact(ORG, ID, { expectedVersion: 2, firstName: "x" });
    expect(result.conflict).toBe(true);
    expect(result).not.toHaveProperty("latest");
  });

  it("does not re-read for other failures", async () => {
    updateContactRequest.mockRejectedValue(new ApiError({ status: 403, code: "FORBIDDEN" }));
    await updateContact(ORG, ID, { expectedVersion: 2, firstName: "x" });
    expect(getContact).not.toHaveBeenCalled();
  });
});
