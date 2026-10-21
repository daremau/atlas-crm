import { describe, expect, it } from "vitest";
import { DOMAIN_EVENT_TYPES, dealStageChangedEventSchema } from "./index.js";

const ID = "5b1f7f0e-6a55-4d0a-9d4b-6f0a5d6f3b11";

const event = {
  schemaVersion: 1,
  organizationId: ID,
  dealId: ID,
  pipelineId: ID,
  fromStageId: ID,
  toStageId: ID,
  fromStageType: "OPEN",
  toStageType: "WON",
  actorId: ID,
  dealVersion: 2,
  occurredAt: "2026-10-21T21:00:00.123456Z",
};

describe("dealStageChangedEventSchema", () => {
  it("parses a v1 payload with microsecond timestamps", () => {
    expect(dealStageChangedEventSchema.parse(event)).toEqual(event);
  });

  it("rejects another schema version, unknown keys and bad stage types", () => {
    expect(dealStageChangedEventSchema.safeParse({ ...event, schemaVersion: 2 }).success).toBe(
      false,
    );
    expect(dealStageChangedEventSchema.safeParse({ ...event, value: "10.00" }).success).toBe(false);
    expect(dealStageChangedEventSchema.safeParse({ ...event, toStageType: "DONE" }).success).toBe(
      false,
    );
  });

  it("registers the event type", () => {
    expect(DOMAIN_EVENT_TYPES).toContain("deal.stage_changed");
  });
});
