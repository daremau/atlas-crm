import { describe, expect, it } from "vitest";
import { auditListQuerySchema, auditPageSchema } from "./audit.js";

describe("auditListQuerySchema", () => {
  it("defaults the page size and accepts every filter", () => {
    expect(
      auditListQuerySchema.parse({
        entityType: "deal",
        action: "deal.created",
        actorId: "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d",
        from: "2027-01-01T00:00:00Z",
        to: "2027-12-31T00:00:00Z",
      }),
    ).toMatchObject({ limit: 25, entityType: "deal" });
  });

  it("rejects unknown entities, bad uuids and bad instants", () => {
    for (const query of [
      { entityType: "spaceship" },
      { actorId: "nope" },
      { from: "yesterday" },
      { limit: "101" },
    ]) {
      expect(auditListQuerySchema.safeParse(query).success, JSON.stringify(query)).toBe(false);
    }
  });
});

describe("auditPageSchema", () => {
  it("requires items and a nullable cursor", () => {
    expect(auditPageSchema.parse({ items: [], nextCursor: null })).toEqual({
      items: [],
      nextCursor: null,
    });
    expect(auditPageSchema.safeParse({ items: [] }).success).toBe(false);
  });
});
