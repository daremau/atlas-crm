import { describe, expect, it } from "vitest";
import { BullMQJobQueue, DEFAULT_ATTEMPTS } from "./bullmq-queue.js";

/**
 * Construction-only tests (no Redis): BullMQ connects lazily, so building the adapter and
 * closing it never touches the network. Anything that publishes needs the integration suite.
 */
describe("BullMQJobQueue", () => {
  it("documents the default delivery contract", () => {
    expect(DEFAULT_ATTEMPTS).toBe(5);
  });

  it("closes an unconnected instance without touching Redis", async () => {
    const queue = new BullMQJobQueue({ redisUrl: "redis://localhost:1" });
    await expect(queue.close()).resolves.toBeUndefined();
    await expect(
      queue.publish("domain-events", {
        jobId: "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d",
        requestId: "req_x",
        organizationId: "7d1f4f4e-3a3e-4c55-9d38-0f5f1a0b1c2d",
        type: "deal.stage_changed",
        payload: {},
        createdAt: "2027-03-01T00:00:00.000Z",
      }),
    ).rejects.toThrow("JobQueue is closed");
  });
});
