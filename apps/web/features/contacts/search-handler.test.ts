import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { handleContactSearch } from "./search-handler";
import type { FetchContactNames } from "./search-handler";

const ORG = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";
const COMPANY = "0b6f7a4e-5f0a-4b0e-8d0e-6a9a2f6a1111";
const CONTACT = "1c7f7a4e-5f0a-4b0e-8d0e-6a9a2f6a2222";

const page: Awaited<ReturnType<FetchContactNames>> = {
  items: [{ id: CONTACT, fullName: "Ada Lovelace", email: "ada@example.com", company: null }],
};

function fetcher(result: Awaited<ReturnType<FetchContactNames>> = page) {
  return vi.fn<FetchContactNames>().mockResolvedValue(result);
}

const input = (over: Partial<Parameters<typeof handleContactSearch>[0]> = {}) => ({
  orgId: ORG,
  q: "ad",
  companyId: null,
  ...over,
});

describe("handleContactSearch", () => {
  it("returns only the picker fields, uncached", async () => {
    const fetchContacts = fetcher({
      items: [
        {
          id: CONTACT,
          fullName: "Ada Lovelace",
          email: "ada@example.com",
          company: { name: "Acme" },
          // Anything else the API sends must not leak through.
          ...({ ownerId: "x", phone: "+1 555 0100", version: 3 } as object),
        },
      ],
    });
    const res = await handleContactSearch(input(), fetchContacts);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({
      items: [
        { id: CONTACT, fullName: "Ada Lovelace", email: "ada@example.com", companyName: "Acme" },
      ],
    });
    expect(fetchContacts).toHaveBeenCalledWith(ORG, { q: "ad", companyId: undefined }, 20);
  });

  it("passes the company filter and trims the query", async () => {
    const fetchContacts = fetcher();
    await handleContactSearch(input({ q: "  ada  ", companyId: COMPANY }), fetchContacts);
    await handleContactSearch(input({ q: null }), fetchContacts);
    expect(fetchContacts).toHaveBeenNthCalledWith(1, ORG, { q: "ada", companyId: COMPANY }, 20);
    expect(fetchContacts).toHaveBeenNthCalledWith(2, ORG, { q: "", companyId: undefined }, 20);
  });

  it("never returns more than 20 items", async () => {
    const items = Array.from({ length: 30 }, (_, i) => ({
      id: CONTACT,
      fullName: `C${String(i)}`,
      email: null,
      company: null,
    }));
    const res = await handleContactSearch(input({ q: "" }), fetcher({ items }));
    expect(((await res.json()) as { items: unknown[] }).items).toHaveLength(20);
  });

  it("rejects bad input with 400 and no API call", async () => {
    const fetchContacts = fetcher();
    for (const bad of [
      input({ orgId: "not-a-uuid" }),
      input({ q: "x".repeat(101) }),
      input({ companyId: "nope" }),
    ]) {
      const res = await handleContactSearch(bad, fetchContacts);
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(await res.json()).toEqual({ error: { code: "VALIDATION_FAILED" } });
    }
    expect(fetchContacts).not.toHaveBeenCalled();
  });

  it("maps API errors to the same status with only a code and request id", async () => {
    const fetchContacts = vi.fn<FetchContactNames>().mockRejectedValue(
      new ApiError({
        status: 403,
        code: "FORBIDDEN",
        detail: "secret internal detail",
        requestId: "req_abc",
        errors: [{ path: "x", message: "leak" }],
      }),
    );
    const res = await handleContactSearch(input(), fetchContacts);
    expect(res.status).toBe(403);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "FORBIDDEN", requestId: "req_abc" } });
    expect(text).not.toContain("secret");
  });

  it("answers 502 when the API could not be reached or sent an unreadable body", async () => {
    for (const status of [0, 200]) {
      const fetchContacts = vi
        .fn<FetchContactNames>()
        .mockRejectedValue(new ApiError({ status, code: "NETWORK_ERROR" }));
      const res = await handleContactSearch(input(), fetchContacts);
      expect(res.status).toBe(502);
    }
  });

  it("does not swallow unexpected errors", async () => {
    const fetchContacts = vi.fn<FetchContactNames>().mockRejectedValue(new TypeError("boom"));
    await expect(handleContactSearch(input(), fetchContacts)).rejects.toThrow("boom");
  });
});
