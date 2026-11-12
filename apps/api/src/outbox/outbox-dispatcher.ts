import { Inject, Injectable, Optional, type OnApplicationShutdown } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { metrics } from "@opentelemetry/api";
import { JOB_QUEUE } from "@atlas/queue";
import type { JobQueue } from "@atlas/queue";
import { outboxRowToEnvelope } from "@atlas/contracts";
import { createMetrics, observeOutboxUnpublished } from "@atlas/tracing";
import type { AtlasMetrics } from "@atlas/tracing";
import { generateRequestId } from "../common/request-id/request-id.js";
import { OutboxRepository } from "./outbox.repository.js";
import type { OutboxClaim } from "./outbox.repository.js";

export const DISPATCH_POLL_INTERVAL_MS = 5000;
export const DISPATCH_BATCH_SIZE = 100;

export interface DispatchCounts {
  claimed: number;
  published: number;
  failed: number;
}

export interface DispatchLoopOptions {
  intervalMs?: number;
  batchSize?: number;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Outbox dispatcher (CRM-035, D-077): polls due unpublished rows, claims them exclusively,
 * publishes each as a `domain-events` job, and marks the outcome — all through the confined
 * service-role client. A crash between publish and mark republishes on the next tick; consumers
 * stay idempotent on the outbox id (`jobId`, D-058). The loop never overlaps itself, and
 * shutdown drains the in-flight tick. Started explicitly from `main.ts` (never from tests, which
 * boot `AppModule` directly and drive `dispatchOnce` instead).
 */
@Injectable()
export class OutboxDispatcher implements OnApplicationShutdown {
  private timer: NodeJS.Timeout | undefined;
  private inFlight: Promise<void> | null = null;
  private stopped = false;

  constructor(
    private readonly outbox: OutboxRepository,
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    private readonly logger: PinoLogger,
    // Interfaces carry no runtime token, so Nest cannot inject this: @Optional lets the
    // module instantiate without a provider (defaulting below), while tests and future
    // callers may still pass an explicit meter.
    @Optional() instruments?: AtlasMetrics,
  ) {
    this.dispatchMetrics = instruments ?? createMetrics();
    // Backlog gauge (CRM-064): observed on every export/scrape, never throws (a dead
    // database leaves the previous value standing). Registered per dispatcher; the
    // instrument deduplicates by name, so test instances stay free.
    observeOutboxUnpublished(metrics.getMeter("atlas-crm"), () => this.outbox.countUnpublished());
  }

  private readonly dispatchMetrics: AtlasMetrics;

  async dispatchOnce(limit: number = DISPATCH_BATCH_SIZE): Promise<DispatchCounts> {
    const rows = await this.outbox.claim(limit);
    let published = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        await this.publish(row);
        published += 1;
        this.dispatchMetrics.outboxPublished.add(1, {});
      } catch (error) {
        // One poison row must not abort the batch; attempts/backoff/dead live in SQL.
        const dead = await this.outbox.markFailed(row.id, messageOf(error));
        this.dispatchMetrics.outboxFailed.add(1, {});
        if (dead === null) {
          this.logger.warn(
            { operation: "outbox.dispatch", outboxId: row.id },
            "Outbox row vanished mid-dispatch (organization deleted); skipping",
          );
        } else {
          failed += 1;
          this.logger.warn(
            { operation: "outbox.dispatch", outboxId: row.id, dead },
            "Outbox publish failed; attempt recorded",
          );
        }
      }
    }
    if (rows.length > 0) {
      this.logger.info(
        {
          operation: "outbox.dispatch",
          claimed: rows.length,
          published,
          failed,
        },
        "Outbox dispatch tick completed",
      );
    }
    return { claimed: rows.length, published, failed };
  }

  private async publish(row: OutboxClaim): Promise<void> {
    // One shared helper builds the envelope (CRM-038); a row that cannot form one throws and
    // burns an attempt through the per-row catch in dispatchOnce, like any publish failure.
    // The envelope reuses the originating HTTP request id and trace (CRM-061, CRM-063);
    // rows written before either existed get minted fallbacks, so the chain never breaks.
    const envelope = outboxRowToEnvelope(
      row,
      row.request_id ?? generateRequestId(),
      row.traceparent,
    );
    await this.queue.publish("domain-events", envelope);
    const marked = await this.outbox.markPublished(row.id);
    if (!marked) {
      this.logger.warn(
        { operation: "outbox.dispatch", outboxId: row.id },
        "Outbox row vanished after publish (organization deleted); skipping mark",
      );
    }
  }

  start(options: DispatchLoopOptions = {}): void {
    if (this.timer !== undefined) return;
    const intervalMs = options.intervalMs ?? DISPATCH_POLL_INTERVAL_MS;
    const batchSize = options.batchSize ?? DISPATCH_BATCH_SIZE;
    this.stopped = false;
    this.timer = setInterval(() => {
      void this.tick(batchSize);
    }, intervalMs);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    await this.inFlight;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  private async tick(batchSize: number): Promise<void> {
    if (this.stopped || this.inFlight !== null) return;
    const current: Promise<void> = (async () => {
      try {
        await this.dispatchOnce(batchSize);
      } catch (error) {
        // Claim-level failure (the database itself is down): back off to the next tick.
        this.logger.error({ operation: "outbox.dispatch", err: error }, "Outbox tick failed");
      }
    })();
    this.inFlight = current;
    try {
      await current;
    } finally {
      if (this.inFlight === current) this.inFlight = null;
    }
  }
}
