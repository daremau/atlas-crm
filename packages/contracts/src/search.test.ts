import { describe, expect, it } from "vitest";
import {
  GLOBAL_SEARCH_DEFAULT_LIMIT,
  GLOBAL_SEARCH_MAX_LIMIT,
  globalSearchQuerySchema,
  globalSearchResponseSchema,
} from "./search.js";

describe("globalSearchQuerySchema", () => {
  it("trims the query and defaults the per-group limit", () => {
    expect(globalSearchQuerySchema.parse({ q: "  acme  " })).toEqual({
      q: "acme",
      limit: GLOBAL_SEARCH_DEFAULT_LIMIT,
    });
  });

  it("rejects a blank query", () => {
    expect(globalSearchQuerySchema.safeParse({ q: "   " }).success).toBe(false);
  });

  it("rejects an over-long query", () => {
    expect(globalSearchQuerySchema.safeParse({ q: "x".repeat(101) }).success).toBe(false);
  });

  it("rejects a per-group limit outside 1..10", () => {
    expect(globalSearchQuerySchema.safeParse({ q: "ac", limit: 0 }).success).toBe(false);
    expect(globalSearchQuerySchema.safeParse({ q: "ac", limit: 11 }).success).toBe(false);
    expect(globalSearchQuerySchema.parse({ q: "ac", limit: "3" }).limit).toBe(3);
  });

  it("pins the documented bounds", () => {
    expect(GLOBAL_SEARCH_MAX_LIMIT).toBe(10);
  });
});

describe("globalSearchResponseSchema", () => {
  it("accepts grouped hits with nullable subtitles", () => {
    expect(
      globalSearchResponseSchema.parse({
        companies: [{ id: "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d", name: "Acme", domain: null }],
        contacts: [
          {
            id: "0b6f7a4e-5f0a-4b0e-8d0e-6a9a2f6a1111",
            fullName: "Alice Smith",
            email: "alice@example.com",
          },
        ],
        deals: [],
      }),
    ).toBeDefined();
  });

  it("strips unknown keys but requires every group", () => {
    expect(
      globalSearchResponseSchema.parse({ companies: [], contacts: [], deals: [], tasks: [] }),
    ).toEqual({ companies: [], contacts: [], deals: [] });
    expect(globalSearchResponseSchema.safeParse({ companies: [] }).success).toBe(false);
  });
});
