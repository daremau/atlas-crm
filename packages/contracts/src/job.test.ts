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
      { ...valid, traceparent: "not-a-traceparent" },
      { ...valid, traceparent: "00-tooshort-00-00" },
    ]) {
      expect(jobEnvelopeSchema.safeParse(envelope).success, JSON.stringify(envelope)).toBe(false);
    }
  });

  it("accepts a valid traceparent and omits it by default", () => {
    const traceparent = "00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01";
    expect(jobEnvelopeSchema.parse({ ...valid, traceparent }).traceparent).toBe(traceparent);
    expect(jobEnvelopeSchema.parse(valid).traceparent).toBeUndefined();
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

  it("passes a valid row traceparent into the envelope and skips nullish ones", () => {
    const traceparent = "00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01";
    const base = {
      id: ID,
      organization_id: ID,
      event_type: "deal.stage_changed",
      payload: { a: 1 },
    };
    expect(outboxRowToEnvelope(base, "req_abc123", traceparent).traceparent).toBe(traceparent);
    expect(outboxRowToEnvelope(base, "req_abc123", null).traceparent).toBeUndefined();
    expect(outboxRowToEnvelope(base, "req_abc123").traceparent).toBeUndefined();
    expect(() => outboxRowToEnvelope(base, "req_abc123", "not-a-traceparent")).toThrow();
  });
});
