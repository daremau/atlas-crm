import { describe, expect, it, vi } from "vitest";
import { dealSearchPath } from "./search";
import { DealSearchError, fetchDealSearch } from "./search-client";

const ORG = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";
const DEAL = "0b6f7a4e-5f0a-4b0e-8d0e-6a9a2f6a1111";

function respond(body: unknown, status = 200) {
  return vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status }));
}

describe("dealSearchPath", () => {
  it("encodes the query and omits it when empty", () => {
    expect(dealSearchPath(ORG, "")).toBe(`/app/api/organizations/${ORG}/deals/search`);
    expect(dealSearchPath(ORG, "a&b c")).toBe(
      `/app/api/organizations/${ORG}/deals/search?q=a%26b+c`,
    );
  });
});

describe("fetchDealSearch", () => {
  it("returns the parsed items", async () => {
    const items = [{ id: DEAL, name: "Acme", archived: false }];
    await expect(fetchDealSearch(ORG, "ac", undefined, respond({ items }))).resolves.toEqual(
      items,
    );
  });

  it("turns error statuses, bad bodies and network failures into DealSearchError", async () => {
    await expect(
      fetchDealSearch(ORG, "", undefined, respond({ error: { code: "X" } }, 500)),
    ).rejects.toBeInstanceOf(DealSearchError);
    await expect(
      fetchDealSearch(ORG, "", undefined, respond({ items: [{ id: "nope" }] })),
    ).rejects.toBeInstanceOf(DealSearchError);
    const down = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"));
    await expect(fetchDealSearch(ORG, "", undefined, down)).rejects.toBeInstanceOf(
      DealSearchError,
    );
  });

  it("lets an aborted request through as an abort", async () => {
    const aborted = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException("aborted", "AbortError"));
    await expect(fetchDealSearch(ORG, "", undefined, aborted)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
