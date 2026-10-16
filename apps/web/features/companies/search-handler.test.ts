import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { handleCompanySearch } from "./search-handler";
import type { FetchCompanyNames } from "./search-handler";

const ORG = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";
const COMPANY = "0b6f7a4e-5f0a-4b0e-8d0e-6a9a2f6a1111";

const page: Awaited<ReturnType<FetchCompanyNames>> = {
  items: [{ id: COMPANY, name: "Acme", archivedAt: null }],
};

function fetcher(result: Awaited<ReturnType<FetchCompanyNames>> = page) {
  return vi.fn<FetchCompanyNames>().mockResolvedValue(result);
}

describe("handleCompanySearch", () => {
  it("returns only id, name and archived, uncached", async () => {
    const fetchCompanies = fetcher({
      items: [
        {
          id: COMPANY,
          name: "Acme",
          archivedAt: null,
          // Anything else the API sends must not leak through.
          ...({ ownerId: "x", domain: "acme.com", version: 3 } as object),
        },
      ],
    });
    const res = await handleCompanySearch({ orgId: ORG, q: "ac" }, fetchCompanies);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ items: [{ id: COMPANY, name: "Acme", archived: false }] });
    expect(fetchCompanies).toHaveBeenCalledWith(ORG, "ac", 20);
  });

  it("trims the query and treats a missing one as empty", async () => {
    const fetchCompanies = fetcher();
    await handleCompanySearch({ orgId: ORG, q: "  acme  " }, fetchCompanies);
    await handleCompanySearch({ orgId: ORG, q: null }, fetchCompanies);
    expect(fetchCompanies).toHaveBeenNthCalledWith(1, ORG, "acme", 20);
    expect(fetchCompanies).toHaveBeenNthCalledWith(2, ORG, "", 20);
  });

  it("never returns more than 20 items", async () => {
    const items = Array.from({ length: 30 }, (_, i) => ({
      id: COMPANY,
      name: `C${String(i)}`,
      archivedAt: null,
    }));
    const res = await handleCompanySearch({ orgId: ORG, q: "" }, fetcher({ items }));
    expect(((await res.json()) as { items: unknown[] }).items).toHaveLength(20);
  });

  it("rejects a bad organization id or an over-long query with 400 and no API call", async () => {
    const fetchCompanies = fetcher();
    for (const input of [
      { orgId: "not-a-uuid", q: "x" },
      { orgId: ORG, q: "x".repeat(101) },
    ]) {
      const res = await handleCompanySearch(input, fetchCompanies);
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(await res.json()).toEqual({ error: { code: "VALIDATION_FAILED" } });
    }
    expect(fetchCompanies).not.toHaveBeenCalled();
  });

  it("maps API errors to the same status with only a code and request id", async () => {
    const fetchCompanies = vi.fn<FetchCompanyNames>().mockRejectedValue(
      new ApiError({
        status: 403,
        code: "FORBIDDEN",
        detail: "secret internal detail",
        requestId: "req_abc",
        errors: [{ path: "x", message: "leak" }],
      }),
    );
    const res = await handleCompanySearch({ orgId: ORG, q: "" }, fetchCompanies);
    expect(res.status).toBe(403);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "FORBIDDEN", requestId: "req_abc" } });
    expect(text).not.toContain("secret");
  });

  it("answers 502 when the API could not be reached or sent an unreadable body", async () => {
    for (const status of [0, 200]) {
      const fetchCompanies = vi
        .fn<FetchCompanyNames>()
        .mockRejectedValue(new ApiError({ status, code: "NETWORK_ERROR" }));
      const res = await handleCompanySearch({ orgId: ORG, q: "" }, fetchCompanies);
      expect(res.status).toBe(502);
    }
  });

  it("does not swallow unexpected errors", async () => {
    const fetchCompanies = vi.fn<FetchCompanyNames>().mockRejectedValue(new TypeError("boom"));
    await expect(handleCompanySearch({ orgId: ORG, q: "" }, fetchCompanies)).rejects.toThrow(
      "boom",
    );
  });
});
