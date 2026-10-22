import { describe, expect, it } from "vitest";
import type { Activity } from "@atlas/contracts";
import { actorName, describeActivity, FORMER_MEMBER } from "./describe";

const ID = "0b8a6f2e-6a53-4f0a-8c5d-1d2e3f4a5b6c";

function make(overrides: Partial<Activity>): Activity {
  return {
    id: ID,
    type: "NOTE",
    body: "hi",
    metadata: null,
    occurredAt: "2026-03-05T09:07:00.000Z",
    createdAt: "2026-03-05T09:07:00.000Z",
    actorId: ID,
    companyId: null,
    contactId: null,
    dealId: ID,
    ...overrides,
  };
}

describe("describeActivity", () => {
  it.each([
    ["NOTE", "Alice added a note"],
    ["CALL", "Alice logged a call"],
    ["MEETING", "Alice logged a meeting"],
    ["EMAIL", "Alice logged an email"],
  ] as const)("%s", (type, expected) => {
    expect(describeActivity(make({ type }), "Alice")).toBe(expected);
  });

  it("describes a stage move with the snapshotted names", () => {
    const activity = make({
      type: "SYSTEM",
      body: null,
      metadata: {
        kind: "deal.stage_changed",
        fromStageId: ID,
        toStageId: ID,
        fromStageName: "Qualified",
        toStageName: "Proposal",
      },
    });
    expect(describeActivity(activity, "Alice")).toBe(
      "Alice moved the deal from Qualified to Proposal",
    );
  });

  it("describes a completed task with the snapshotted title", () => {
    const activity = make({
      type: "SYSTEM",
      body: null,
      metadata: { kind: "task.completed", taskId: ID, title: "Send proposal" },
    });
    expect(describeActivity(activity, "Alice")).toBe(
      "Alice completed the task \u201cSend proposal\u201d",
    );
  });

  it("copes with a SYSTEM entry without metadata", () => {
    expect(describeActivity(make({ type: "SYSTEM", body: null }), "Alice")).toBe(
      "Alice updated the deal",
    );
  });
});

describe("actorName", () => {
  const names = new Map([[ID, "Alice"]]);

  it("uses the member's name", () => {
    expect(actorName(ID, names)).toBe("Alice");
  });

  it("falls back for a null or unknown author", () => {
    expect(actorName(null, names)).toBe(FORMER_MEMBER);
    expect(actorName("00000000-0000-0000-0000-000000000000", names)).toBe(FORMER_MEMBER);
    expect(describeActivity(make({ actorId: null }), actorName(null, names))).toBe(
      "A former member added a note",
    );
  });
});
