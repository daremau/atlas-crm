import { describe, expect, it, vi } from "vitest";
import { contactSearchPath } from "./search";
import { ContactSearchError, fetchContactSearch } from "./search-client";

const ORG = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";
const COMPANY = "0b6f7a4e-5f0a-4b0e-8d0e-6a9a2f6a1111";
const CONTACT = "1c7f7a4e-5f0a-4b0e-8d0e-6a9a2f6a2222";

function respond(body: unknown, status = 200) {
  return vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status }));
}

describe("contactSearchPath", () => {
  it("encodes the query and omits empty parts", () => {
    const base = `/app/api/organizations/${ORG}/contacts/search`;
    expect(contactSearchPath(ORG, "")).toBe(base);
    expect(contactSearchPath(ORG, "a&b c")).toBe(`${base}?q=a%26b+c`);
    expect(contactSearchPath(ORG, "", COMPANY)).toBe(`${base}?companyId=${COMPANY}`);
    expect(contactSearchPath(ORG, "ad", COMPANY)).toBe(`${base}?q=ad&companyId=${COMPANY}`);
  });
});

describe("fetchContactSearch", () => {
  it("returns the parsed items", async () => {
    const items = [{ id: CONTACT, fullName: "Ada", email: null, companyName: "Acme" }];
    await expect(
      fetchContactSearch(ORG, "ad", undefined, undefined, respond({ items })),
    ).resolves.toEqual(items);
  });

  it("turns error statuses, bad bodies and network failures into ContactSearchError", async () => {
    await expect(
      fetchContactSearch(ORG, "", undefined, undefined, respond({ error: { code: "X" } }, 500)),
    ).rejects.toBeInstanceOf(ContactSearchError);
    await expect(
      fetchContactSearch(ORG, "", undefined, undefined, respond({ items: [{ id: "nope" }] })),
    ).rejects.toBeInstanceOf(ContactSearchError);
    const down = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"));
    await expect(fetchContactSearch(ORG, "", undefined, undefined, down)).rejects.toBeInstanceOf(
      ContactSearchError,
    );
  });

  it("lets an aborted request through as an abort", async () => {
    const aborted = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException("aborted", "AbortError"));
    await expect(fetchContactSearch(ORG, "", undefined, undefined, aborted)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
