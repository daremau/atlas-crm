import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@atlas/database-types";

export interface DeliveryRecord {
  jobId: string;
  organizationId: string;
  eventType: string;
}

/**
 * Consumer-side idempotency log (CRM-038, D-079): one row per handled delivery, keyed on the
 * outbox id. `recordDelivery` is a single upsert that ignores conflicts, so concurrent
 * redeliveries of the same job race safely and exactly one caller observes `first: true`.
 * Every write carries the explicit `organization_id` (D-009).
 */
export class EventDeliveryRepository {
  constructor(private readonly client: SupabaseClient<Database>) {}

  async recordDelivery(record: DeliveryRecord): Promise<{ first: boolean }> {
    const { data, error } = await this.client
      .from("event_deliveries")
      .upsert(
        {
          job_id: record.jobId,
          organization_id: record.organizationId,
          event_type: record.eventType,
        },
        { onConflict: "job_id", ignoreDuplicates: true },
      )
      .select("job_id");
    if (error) {
      throw new Error(`Failed to record event delivery: ${error.message}`);
    }
    return { first: data.length > 0 };
  }
}
