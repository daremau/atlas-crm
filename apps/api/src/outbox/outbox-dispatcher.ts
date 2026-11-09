import { Inject, Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { PinoLogger } from "nestjs-pino";
import { JOB_QUEUE } from "@atlas/queue";
import type { JobQueue } from "@atlas/queue";
import { jobEnvelopeSchema } from "@atlas/contracts";
import type { JobEnvelope } from "@atlas/contracts";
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
  ) {}

  async dispatchOnce(limit: number = DISPATCH_BATCH_SIZE): Promise<DispatchCounts> {
    const rows = await this.outbox.claim(limit);
    let published = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        await this.publish(row);
        published += 1;
      } catch (error) {
        // One poison row must not abort the batch; attempts/backoff/dead live in SQL.
        const dead = await this.outbox.markFailed(row.id, messageOf(error));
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
    const parsed = jobEnvelopeSchema.safeParse({
      jobId: row.id,
      requestId: generateRequestId(),
      organizationId: row.organization_id,
      type: row.event_type,
      payload: row.payload,
      createdAt: new Date().toISOString(),
    });
    if (!parsed.success) {
      throw new Error("Outbox payload failed contract validation");
    }
    const envelope: JobEnvelope = parsed.data;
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
