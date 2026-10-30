import { describe, expect, it, vi } from "vitest";
import { globalSearchPath } from "./search";
import { GlobalSearchError, fetchGlobalSearch } from "./search-client";

const ORG = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";
const ID = "0b6f7a4e-5f0a-4b0e-8d0e-6a9a2f6a1111";

const EMPTY = { companies: [], contacts: [], deals: [] };

function respond(body: unknown, status = 200) {
  return vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status }));
}

describe("globalSearchPath", () => {
  it("encodes the organization and the query", () => {
    expect(globalSearchPath(ORG, "a&b c")).toBe(`/app/api/organizations/${ORG}/search?q=a%26b+c`);
  });
});

describe("fetchGlobalSearch", () => {
  it("returns the parsed groups", async () => {
    const body = {
      ...EMPTY,
      companies: [{ id: ID, name: "Acme", domain: null }],
    };
    await expect(fetchGlobalSearch(ORG, "ac", undefined, respond(body))).resolves.toEqual(body);
  });

  it("turns error statuses, bad bodies and network failures into GlobalSearchError", async () => {
    await expect(
      fetchGlobalSearch(ORG, "ac", undefined, respond({ error: { code: "X" } }, 500)),
    ).rejects.toBeInstanceOf(GlobalSearchError);
    await expect(
      fetchGlobalSearch(ORG, "ac", undefined, respond({ companies: [] })),
    ).rejects.toBeInstanceOf(GlobalSearchError);
    const down = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"));
    await expect(fetchGlobalSearch(ORG, "ac", undefined, down)).rejects.toBeInstanceOf(
      GlobalSearchError,
    );
  });

  it("lets an aborted request through as an abort", async () => {
    const aborted = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException("aborted", "AbortError"));
    await expect(fetchGlobalSearch(ORG, "ac", undefined, aborted)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
