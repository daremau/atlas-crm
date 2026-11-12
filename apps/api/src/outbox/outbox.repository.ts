import { Injectable } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { DomainError } from "../common/errors/domain-error.js";
import { mapPostgrestError } from "../common/supabase/map-postgrest-error.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PostgrestError } from "@supabase/supabase-js";
import type { Database } from "@atlas/database-types";
import { OutboxServiceRoleClient } from "./service-role-client.js";

/** An unpublished outbox row as claimed (all columns; payload validated at publish time). */
export interface OutboxClaim {
  id: string;
  organization_id: string;
  aggregate_type: string;
  aggregate_id: string;
  event_type: string;
  payload: unknown;
  /** The originating HTTP request id, when the writer passed one (CRM-061). */
  request_id: string | null;
  /** W3C traceparent continuing the originating HTTP trace (CRM-063). */
  traceparent: string | null;
  attempts: number;
}

/**
 * Outbox reads and marks through the confined service-role client (see
 * `OutboxServiceRoleClient`). Claiming is exclusive per row (`FOR UPDATE SKIP LOCKED` in
 * `claim_outbox_events`); marking addresses rows by primary key.
 */
@Injectable()
export class OutboxRepository {
  constructor(
    private readonly serviceRole: OutboxServiceRoleClient,
    private readonly logger: PinoLogger,
  ) {}

  private get client(): SupabaseClient<Database> {
    return this.serviceRole.get();
  }

  async claim(limit: number): Promise<OutboxClaim[]> {
    const { data, error } = await this.client.rpc("claim_outbox_events", { p_limit: limit });
    if (error) throw this.mapError(error, "outbox.claim");
    return data.map((row) => ({
      id: row.id,
      organization_id: row.organization_id,
      aggregate_type: row.aggregate_type,
      aggregate_id: row.aggregate_id,
      event_type: row.event_type,
      payload: row.payload,
      request_id: row.request_id,
      traceparent: row.traceparent,
      attempts: row.attempts,
    }));
  }

  /** True when the row was still there to mark (an org deleted mid-dispatch cascades its rows). */
  async markPublished(id: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("outbox_events")
      .update({ published_at: new Date().toISOString() })
      .eq("id", id)
      .select("id");
    if (error) throw this.mapError(error, "outbox.markPublished");
    return data.length > 0;
  }

  /**
   * Burns one attempt with exponential backoff in SQL (single source for the schedule) and
   * returns whether the row went dead. Null when the row vanished mid-dispatch.
   */
  async markFailed(id: string, message: string): Promise<boolean | null> {
    const { data, error } = await this.client.rpc("fail_outbox_event", {
      p_id: id,
      p_error: message.slice(0, 1000),
    });
    if (error) throw this.mapError(error, "outbox.markFailed");
    const row = data[0];
    if (row === undefined) return null;
    return row.failed_at !== null;
  }

  /**
   * Rows still awaiting dispatch (unpublished and not dead): the `outbox.unpublished` gauge
   * (CRM-064). Head-count only — no rows cross the wire.
   */
  async countUnpublished(): Promise<number> {
    const { count, error } = await this.client
      .from("outbox_events")
      .select("id", { count: "exact", head: true })
      .is("published_at", null)
      .is("failed_at", null);
    if (error) throw this.mapError(error, "outbox.countUnpublished");
    return count ?? 0;
  }

  private mapError(error: PostgrestError, operation: string): DomainError {
    return mapPostgrestError(error, this.logger, operation);
  }
}
