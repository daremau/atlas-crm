import { describe, expect, it, vi } from "vitest";
import { companySearchPath } from "./search";
import { CompanySearchError, fetchCompanySearch } from "./search-client";

const ORG = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";
const COMPANY = "0b6f7a4e-5f0a-4b0e-8d0e-6a9a2f6a1111";

function respond(body: unknown, status = 200) {
  return vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status }));
}

describe("companySearchPath", () => {
  it("encodes the query and omits it when empty", () => {
    expect(companySearchPath(ORG, "")).toBe(`/app/api/organizations/${ORG}/companies/search`);
    expect(companySearchPath(ORG, "a&b c")).toBe(
      `/app/api/organizations/${ORG}/companies/search?q=a%26b+c`,
    );
  });
});

describe("fetchCompanySearch", () => {
  it("returns the parsed items", async () => {
    const items = [{ id: COMPANY, name: "Acme", archived: false }];
    await expect(fetchCompanySearch(ORG, "ac", undefined, respond({ items }))).resolves.toEqual(
      items,
    );
  });

  it("turns error statuses, bad bodies and network failures into CompanySearchError", async () => {
    await expect(
      fetchCompanySearch(ORG, "", undefined, respond({ error: { code: "X" } }, 500)),
    ).rejects.toBeInstanceOf(CompanySearchError);
    await expect(
      fetchCompanySearch(ORG, "", undefined, respond({ items: [{ id: "nope" }] })),
    ).rejects.toBeInstanceOf(CompanySearchError);
    const down = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"));
    await expect(fetchCompanySearch(ORG, "", undefined, down)).rejects.toBeInstanceOf(
      CompanySearchError,
    );
  });

  it("lets an aborted request through as an abort", async () => {
    const aborted = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException("aborted", "AbortError"));
    await expect(fetchCompanySearch(ORG, "", undefined, aborted)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
