import { describe, expect, it } from "vitest";
import { activityListQuerySchema, activitySchema, createActivityRequestSchema } from "./index.js";

const ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const OTHER = "1f0e0d0c-0b0a-4908-8706-050403020100";

describe("createActivityRequestSchema", () => {
  it("trims the body and needs only a type, a body and one link", () => {
    expect(createActivityRequestSchema.parse({ type: "CALL", body: "  Hi  ", dealId: ID })).toEqual(
      {
        type: "CALL",
        body: "Hi",
        dealId: ID,
      },
    );
  });

  it("refuses SYSTEM and unknown types", () => {
    expect(
      createActivityRequestSchema.safeParse({ type: "SYSTEM", body: "x", dealId: ID }).success,
    ).toBe(false);
    expect(
      createActivityRequestSchema.safeParse({ type: "TASK", body: "x", dealId: ID }).success,
    ).toBe(false);
  });

  it("requires at least one link, but accepts several", () => {
    expect(createActivityRequestSchema.safeParse({ type: "NOTE", body: "x" }).success).toBe(false);
    expect(
      createActivityRequestSchema.safeParse({
        type: "NOTE",
        body: "x",
        companyId: ID,
        contactId: OTHER,
        dealId: ID,
      }).success,
    ).toBe(true);
  });

  it("refuses blank and oversized bodies", () => {
    expect(
      createActivityRequestSchema.safeParse({ type: "NOTE", body: "  ", dealId: ID }).success,
    ).toBe(false);
    expect(
      createActivityRequestSchema.safeParse({ type: "NOTE", body: "x".repeat(10001), dealId: ID })
        .success,
    ).toBe(false);
    expect(
      createActivityRequestSchema.safeParse({ type: "NOTE", body: "x".repeat(10000), dealId: ID })
        .success,
    ).toBe(true);
  });

  it.each(["actorId", "organizationId", "metadata", "id", "createdAt"])(
    "rejects the server-owned key %s",
    (key) => {
      expect(
        createActivityRequestSchema.safeParse({ type: "NOTE", body: "x", dealId: ID, [key]: ID })
          .success,
      ).toBe(false);
    },
  );

  it("rejects an occurredAt more than five minutes ahead, and says to use a task", () => {
    const soon = new Date(Date.now() + 60_000).toISOString();
    const later = new Date(Date.now() + 10 * 60_000).toISOString();
    expect(
      createActivityRequestSchema.safeParse({
        type: "NOTE",
        body: "x",
        dealId: ID,
        occurredAt: soon,
      }).success,
    ).toBe(true);
    const refused = createActivityRequestSchema.safeParse({
      type: "NOTE",
      body: "x",
      dealId: ID,
      occurredAt: later,
    });
    expect(refused.success).toBe(false);
    expect(refused.error?.issues[0]?.message).toMatch(/task/);
  });

  it("requires an offset on occurredAt", () => {
    expect(
      createActivityRequestSchema.safeParse({
        type: "NOTE",
        body: "x",
        dealId: ID,
        occurredAt: "2026-01-01T10:00:00",
      }).success,
    ).toBe(false);
  });
});

describe("activityListQuerySchema", () => {
  it("needs exactly one of dealId, companyId and contactId", () => {
    expect(activityListQuerySchema.safeParse({}).success).toBe(false);
    expect(activityListQuerySchema.safeParse({ dealId: ID, companyId: OTHER }).success).toBe(false);
    expect(activityListQuerySchema.safeParse({ type: "NOTE" }).success).toBe(false);
    expect(activityListQuerySchema.parse({ contactId: ID })).toMatchObject({
      contactId: ID,
      limit: 25,
    });
  });

  it("bounds the page size and accepts a type filter including SYSTEM", () => {
    expect(activityListQuerySchema.safeParse({ dealId: ID, limit: "101" }).success).toBe(false);
    expect(activityListQuerySchema.safeParse({ dealId: ID, limit: "0" }).success).toBe(false);
    expect(activityListQuerySchema.parse({ dealId: ID, type: "SYSTEM", limit: "100" }).limit).toBe(
      100,
    );
    expect(activityListQuerySchema.safeParse({ dealId: ID, type: "TASK" }).success).toBe(false);
  });
});

describe("activitySchema", () => {
  const base = {
    id: ID,
    type: "SYSTEM",
    body: null,
    occurredAt: "2026-01-01T10:00:00.000Z",
    createdAt: "2026-01-01T10:00:00.000Z",
    actorId: null,
    companyId: null,
    contactId: null,
    dealId: ID,
  };

  it("parses the stage-changed metadata", () => {
    const metadata = {
      kind: "deal.stage_changed",
      fromStageId: ID,
      toStageId: OTHER,
      fromStageName: "Lead",
      toStageName: "Won",
    };
    expect(activitySchema.parse({ ...base, metadata }).metadata).toEqual(metadata);
  });

  it("rejects metadata of an unknown kind", () => {
    expect(activitySchema.safeParse({ ...base, metadata: { kind: "other" } }).success).toBe(false);
  });
});
