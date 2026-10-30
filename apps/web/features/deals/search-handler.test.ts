import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { handleDealSearch } from "./search-handler";
import type { FetchDealNames } from "./search-handler";

const ORG = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";
const DEAL = "0b6f7a4e-5f0a-4b0e-8d0e-6a9a2f6a1111";

const page: Awaited<ReturnType<FetchDealNames>> = {
  items: [{ id: DEAL, name: "Acme", archivedAt: null }],
};

function fetcher(result: Awaited<ReturnType<FetchDealNames>> = page) {
  return vi.fn<FetchDealNames>().mockResolvedValue(result);
}

describe("handleDealSearch", () => {
  it("returns only id, name and archived, uncached", async () => {
    const fetchDeals = fetcher({
      items: [
        {
          id: DEAL,
          name: "Acme",
          archivedAt: null,
          // Anything else the API sends must not leak through.
          ...({ ownerId: "x", amount: "1000.00", version: 3 } as object),
        },
      ],
    });
    const res = await handleDealSearch({ orgId: ORG, q: "ac" }, fetchDeals);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ items: [{ id: DEAL, name: "Acme", archived: false }] });
    expect(fetchDeals).toHaveBeenCalledWith(ORG, "ac", 20);
  });

  it("trims the query and treats a missing one as empty", async () => {
    const fetchDeals = fetcher();
    await handleDealSearch({ orgId: ORG, q: "  acme  " }, fetchDeals);
    await handleDealSearch({ orgId: ORG, q: null }, fetchDeals);
    expect(fetchDeals).toHaveBeenNthCalledWith(1, ORG, "acme", 20);
    expect(fetchDeals).toHaveBeenNthCalledWith(2, ORG, "", 20);
  });

  it("never returns more than 20 items", async () => {
    const items = Array.from({ length: 30 }, (_, i) => ({
      id: DEAL,
      name: `C${String(i)}`,
      archivedAt: null,
    }));
    const res = await handleDealSearch({ orgId: ORG, q: "" }, fetcher({ items }));
    expect(((await res.json()) as { items: unknown[] }).items).toHaveLength(20);
  });

  it("rejects a bad organization id or an over-long query with 400 and no API call", async () => {
    const fetchDeals = fetcher();
    for (const input of [
      { orgId: "not-a-uuid", q: "x" },
      { orgId: ORG, q: "x".repeat(101) },
    ]) {
      const res = await handleDealSearch(input, fetchDeals);
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(await res.json()).toEqual({ error: { code: "VALIDATION_FAILED" } });
    }
    expect(fetchDeals).not.toHaveBeenCalled();
  });

  it("maps API errors to the same status with only a code and request id", async () => {
    const fetchDeals = vi.fn<FetchDealNames>().mockRejectedValue(
      new ApiError({
        status: 403,
        code: "FORBIDDEN",
        detail: "secret internal detail",
        requestId: "req_abc",
        errors: [{ path: "x", message: "leak" }],
      }),
    );
    const res = await handleDealSearch({ orgId: ORG, q: "" }, fetchDeals);
    expect(res.status).toBe(403);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "FORBIDDEN", requestId: "req_abc" } });
    expect(text).not.toContain("secret");
  });

  it("answers 502 when the API could not be reached or sent an unreadable body", async () => {
    for (const status of [0, 200]) {
      const fetchDeals = vi
        .fn<FetchDealNames>()
        .mockRejectedValue(new ApiError({ status, code: "NETWORK_ERROR" }));
      const res = await handleDealSearch({ orgId: ORG, q: "" }, fetchDeals);
      expect(res.status).toBe(502);
    }
  });

  it("does not swallow unexpected errors", async () => {
    const fetchDeals = vi.fn<FetchDealNames>().mockRejectedValue(new TypeError("boom"));
    await expect(handleDealSearch({ orgId: ORG, q: "" }, fetchDeals)).rejects.toThrow(
      "boom",
    );
  });
});
