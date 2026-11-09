import { describe, expect, it } from "vitest";
import { QUEUE_NAMES, jobEnvelopeSchema, outboxRowToEnvelope } from "./job.js";

const ID = "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d";

const valid = {
  jobId: ID,
  requestId: "req_abc123",
  organizationId: ID,
  type: "deal.stage_changed",
  payload: { dealId: ID },
  createdAt: "2027-03-01T00:00:00.000Z",
};

describe("jobEnvelopeSchema", () => {
  it("accepts a full envelope and pins the queue names", () => {
    expect(jobEnvelopeSchema.parse(valid)).toEqual(valid);
    expect([...QUEUE_NAMES]).toEqual(["imports", "domain-events", "maintenance"]);
  });

  it("rejects bad ids, blank types and non-object payloads", () => {
    for (const envelope of [
      { ...valid, jobId: "nope" },
      { ...valid, organizationId: "nope" },
      { ...valid, type: "  " },
      { ...valid, payload: [1, 2] },
      { ...valid, createdAt: "yesterday" },
    ]) {
      expect(jobEnvelopeSchema.safeParse(envelope).success, JSON.stringify(envelope)).toBe(false);
    }
  });
});

describe("outboxRowToEnvelope", () => {
  it("builds the dispatcher's envelope from the outbox row", () => {
    const envelope = outboxRowToEnvelope(
      { id: ID, organization_id: ID, event_type: "deal.stage_changed", payload: { a: 1 } },
      "req_abc123",
    );
    expect(envelope).toMatchObject({
      jobId: ID,
      requestId: "req_abc123",
      organizationId: ID,
      type: "deal.stage_changed",
      payload: { a: 1 },
    });
  });

  it("throws on rows that cannot form an envelope", () => {
    expect(() =>
      outboxRowToEnvelope(
        { id: ID, organization_id: ID, event_type: "deal.stage_changed", payload: [1, 2, 3] },
        "req_abc123",
      ),
    ).toThrow();
  });
});
