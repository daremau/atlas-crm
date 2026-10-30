import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { GLOBAL_SEARCH_LIMIT } from "./search";
import { handleGlobalSearch } from "./search-handler";
import type { FetchGlobalSearch } from "./search-handler";

const ORG = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";
const ID = "0b6f7a4e-5f0a-4b0e-8d0e-6a9a2f6a1111";

const EMPTY = { companies: [], contacts: [], deals: [] };

function fetcher(result: Awaited<ReturnType<FetchGlobalSearch>> = EMPTY) {
  return vi.fn<FetchGlobalSearch>().mockResolvedValue(result);
}

describe("handleGlobalSearch", () => {
  it("returns the validated groups, uncached", async () => {
    const body = {
      ...EMPTY,
      deals: [{ id: ID, name: "Acme Renewal" }],
    };
    const res = await handleGlobalSearch({ orgId: ORG, q: "ac" }, fetcher(body));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual(body);
    const fetchSearch = fetcher(body);
    await handleGlobalSearch({ orgId: ORG, q: "  acme  " }, fetchSearch);
    expect(fetchSearch).toHaveBeenCalledWith(ORG, "acme", GLOBAL_SEARCH_LIMIT);
  });

  it("rejects a bad organization id, a blank query or an over-long one with 400", async () => {
    const fetchSearch = fetcher();
    for (const input of [
      { orgId: "not-a-uuid", q: "x" },
      { orgId: ORG, q: "   " },
      { orgId: ORG, q: null },
      { orgId: ORG, q: "x".repeat(101) },
    ]) {
      const res = await handleGlobalSearch(input, fetchSearch);
      expect(res.status, JSON.stringify(input)).toBe(400);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(await res.json()).toEqual({ error: { code: "VALIDATION_FAILED" } });
    }
    expect(fetchSearch).not.toHaveBeenCalled();
  });

  it("maps API errors to the same status with only a code and request id", async () => {
    const fetchSearch = vi.fn<FetchGlobalSearch>().mockRejectedValue(
      new ApiError({
        status: 403,
        code: "FORBIDDEN",
        detail: "secret internal detail",
        requestId: "req_abc",
        errors: [{ path: "x", message: "leak" }],
      }),
    );
    const res = await handleGlobalSearch({ orgId: ORG, q: "ac" }, fetchSearch);
    expect(res.status).toBe(403);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "FORBIDDEN", requestId: "req_abc" } });
    expect(text).not.toContain("secret");
  });

  it("answers 502 when the API could not be reached or sent an unreadable body", async () => {
    // "not-a-uuid" type-checks as a string but fails the contract's `z.uuid()`.
    const malformed = { ...EMPTY, deals: [{ id: "not-a-uuid", name: "X" }] };
    for (const broken of [
      vi
        .fn<FetchGlobalSearch>()
        .mockRejectedValue(new ApiError({ status: 0, code: "NETWORK_ERROR" })),
      vi.fn<FetchGlobalSearch>().mockResolvedValue(malformed),
    ]) {
      const res = await handleGlobalSearch({ orgId: ORG, q: "ac" }, broken);
      expect(res.status).toBe(502);
    }
  });

  it("does not swallow unexpected errors", async () => {
    const fetchSearch = vi.fn<FetchGlobalSearch>().mockRejectedValue(new TypeError("boom"));
    await expect(handleGlobalSearch({ orgId: ORG, q: "ac" }, fetchSearch)).rejects.toThrow("boom");
  });
});
