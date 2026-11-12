import { metrics } from "@opentelemetry/api";
import type { Counter, Histogram, Meter, ObservableGauge } from "@opentelemetry/api";

/**
 * Application instruments (CRM-064). Created once per process through `createMetrics()`; the
 * OTel API hands out proxy instruments that delegate to whichever `MeterProvider` is
 * registered later, so module-level singletons stay live once `initTracing` boots the SDK.
 * Tests pass an explicit `Meter` from their own `MeterProvider` instead.
 *
 * Cardinality rule: labels are method/route/queue/type/outcome/status only — never org, rule,
 * deal, user or request ids.
 */
export interface AtlasMetrics {
  /** Every finished HTTP response, labeled by route template (D-105). */
  readonly httpRequests: Counter;
  /** The 5xx subset of `httpRequests` (same labels). */
  readonly httpErrors: Counter;
  /** HTTP handler duration in milliseconds. */
  readonly httpDuration: Histogram;
  /** Worker deliveries handed to a known handler. */
  readonly jobsStarted: Counter;
  /** Deliveries whose handler resolved. */
  readonly jobsCompleted: Counter;
  /** Deliveries whose handler threw (BullMQ retries). */
  readonly jobsFailed: Counter;
  /** Handler duration in milliseconds. */
  readonly jobDuration: Histogram;
  /** CSV rows settled by the import handler (`inserted` vs `rejected`). */
  readonly importRows: Counter;
  /** Outbox rows published by the dispatcher. */
  readonly outboxPublished: Counter;
  /** Outbox rows that burned an attempt. */
  readonly outboxFailed: Counter;
  /** Automation executions settled by a sweep (`executed` | `skipped` | `failed`). */
  readonly automationExecutions: Counter;
}

/** All instruments against one meter; pass a test provider's meter in tests. */
export function createMetrics(
  meter: Meter | (() => Meter) = () => metrics.getMeter("atlas-crm"),
): AtlasMetrics {
  // The meter is resolved on every access, not once here: module singletons are created at
  // import time, before `initTracing` boots the SDK, and OTel meters bind to the provider
  // that is registered when they are made. Resolving late keeps production singletons live
  // while tests with an explicit meter behave exactly as before (same instance every time).
  const resolve = typeof meter === "function" ? meter : (): Meter => meter;
  let cached: { meter: Meter; all: AtlasMetrics } | undefined;
  const all = (): AtlasMetrics => {
    const current = resolve();
    if (cached?.meter !== current) {
      cached = { meter: current, all: createEagerMetrics(current) };
    }
    return cached.all;
  };
  return {
    get httpRequests() {
      return all().httpRequests;
    },
    get httpErrors() {
      return all().httpErrors;
    },
    get httpDuration() {
      return all().httpDuration;
    },
    get jobsStarted() {
      return all().jobsStarted;
    },
    get jobsCompleted() {
      return all().jobsCompleted;
    },
    get jobsFailed() {
      return all().jobsFailed;
    },
    get jobDuration() {
      return all().jobDuration;
    },
    get importRows() {
      return all().importRows;
    },
    get outboxPublished() {
      return all().outboxPublished;
    },
    get outboxFailed() {
      return all().outboxFailed;
    },
    get automationExecutions() {
      return all().automationExecutions;
    },
  };
}

function createEagerMetrics(meter: Meter): AtlasMetrics {
  return {
    httpRequests: meter.createCounter("http.requests", {
      description: "Finished HTTP responses.",
    }),
    httpErrors: meter.createCounter("http.request.errors", {
      description: "Finished HTTP responses with a 5xx status.",
    }),
    httpDuration: meter.createHistogram("http.request.duration", {
      description: "HTTP handler duration in milliseconds.",
      unit: "ms",
    }),
    jobsStarted: meter.createCounter("worker.jobs.started", {
      description: "Worker deliveries handed to a known handler.",
    }),
    jobsCompleted: meter.createCounter("worker.jobs.completed", {
      description: "Worker deliveries whose handler resolved.",
    }),
    jobsFailed: meter.createCounter("worker.jobs.failed", {
      description: "Worker deliveries whose handler threw.",
    }),
    jobDuration: meter.createHistogram("worker.job.duration", {
      description: "Worker handler duration in milliseconds.",
      unit: "ms",
    }),
    importRows: meter.createCounter("worker.import.rows", {
      description: "CSV rows settled by the import handler.",
    }),
    outboxPublished: meter.createCounter("outbox.dispatch.published", {
      description: "Outbox rows published by the dispatcher.",
    }),
    outboxFailed: meter.createCounter("outbox.dispatch.failed", {
      description: "Outbox rows that burned an attempt.",
    }),
    automationExecutions: meter.createCounter("automation.executions", {
      description: "Automation executions settled by a sweep.",
    }),
  };
}

/**
 * Current unpublished-outbox backlog as an observable gauge. The callback runs on every
 * export/scrape; it must never throw (a metrics failure must not break telemetry), so errors
 * are swallowed and the previous value stands.
 */
export function observeOutboxUnpublished(
  meter: Meter,
  countUnpublished: () => Promise<number>,
): ObservableGauge {
  const gauge = meter.createObservableGauge("outbox.unpublished", {
    description: "Outbox rows awaiting publish (unpublished and not dead).",
  });
  gauge.addCallback(async (result) => {
    try {
      result.observe(await countUnpublished());
    } catch {
      // Swallowed by design: gauge staleness beats a failed export.
    }
  });
  return gauge;
}
