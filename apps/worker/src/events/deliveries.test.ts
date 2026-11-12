import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@atlas/database-types";
import { EventDeliveryRepository } from "./deliveries.js";

const RECORD = { jobId: "job-1", organizationId: "org-1", eventType: "deal.stage_changed" };

/** Minimal thenable query builder: select() resolves the canned { data, error }. */
function clientFor(result: { data: unknown[] | null; error: { message: string } | null }) {
  const select = vi.fn(() => Promise.resolve(result));
  const upsert = vi.fn(() => ({ select }));
  const from = vi.fn(() => ({ upsert }));
  const client = { from } as unknown as SupabaseClient<Database>;
  return { client, from, upsert, select };
}

describe("EventDeliveryRepository.recordDelivery", () => {
  it("reports first=true when the upsert inserts the row", async () => {
    const { client, from, upsert } = clientFor({ data: [{ job_id: "job-1" }], error: null });
    const repository = new EventDeliveryRepository(client);
    await expect(repository.recordDelivery(RECORD)).resolves.toEqual({ first: true });
    expect(from).toHaveBeenCalledWith("event_deliveries");
    expect(upsert).toHaveBeenCalledWith(
      { job_id: "job-1", organization_id: "org-1", event_type: "deal.stage_changed" },
      { onConflict: "job_id", ignoreDuplicates: true },
    );
  });

  it("reports first=false when a concurrent redelivery already owns the row", async () => {
    const { client } = clientFor({ data: [], error: null });
    const repository = new EventDeliveryRepository(client);
    await expect(repository.recordDelivery(RECORD)).resolves.toEqual({ first: false });
  });

  it("throws a coded error when the upsert itself fails", async () => {
    const { client } = clientFor({ data: null, error: { message: "connection reset" } });
    const repository = new EventDeliveryRepository(client);
    await expect(repository.recordDelivery(RECORD)).rejects.toThrow(
      "Failed to record event delivery: connection reset",
    );
  });
});
