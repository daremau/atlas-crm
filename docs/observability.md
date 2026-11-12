# Observability — tracing (CRM-063)

Manual spans with W3C trace-context propagation from the API through the queue to the worker.
Metrics arrive in CRM-064; this page covers traces only.

## What is traced

All spans are manual (no auto-instrumentation) and created with `withSpan` from
`@atlas/tracing`:

| Span                  | Where                                | Parent                                            |
| --------------------- | ------------------------------------ | ------------------------------------------------- |
| `deals.move`          | `DealsService.move`                  | request scope (root when no incoming context)     |
| `imports.create`      | `ImportsService.create`              | request scope                                     |
| `job.<type>`          | worker `dispatchJob`, every delivery | envelope `traceparent` when valid, else root      |
| `automations.execute` | `AutomationExecutor.executeDue`      | the dispatch span when reached through a delivery |

Span attributes are ids only (`organizationId`, `dealId`, `jobId`, `requestId`, `type`); values,
descriptions and secrets never enter attributes or logs (D-053, D-103).

## Propagation (D-104)

One trace crosses the async boundary as a W3C `traceparent` string:

1. The API wraps the operation in `withSpan` and reads `currentTraceparent()` inside it.
2. `move_deal_to_stage(p_traceparent)` stores it on the outbox row (`outbox_events.traceparent`,
   CHECK-pinned to the 55-char W3C shape); imports put it directly on the inline envelope.
3. The dispatcher forwards the row's value verbatim (`outboxRowToEnvelope(row, requestId,
traceparent)`); rows that predate tracing publish without one.
4. The worker rebuilds the remote context (`extractTraceContext`, undefined for missing/corrupt
   values) and starts `job.<type>` under it, so the whole delivery — including
   `automations.execute` — shares the HTTP request's trace id.

No SDK (or no active span) never breaks the chain: `currentTraceparent()` returns undefined and
callers omit the field; the worker then starts a root span.

## Configuration

`OTEL_EXPORTER_OTLP_ENDPOINT` (optional, API and worker; see `.env.example`). With it, both
services batch to `<endpoint>/v1/traces` as `atlas-api` / `atlas-worker`. Without it, `@atlas/tracing`
installs a `NoopSpanProcessor`: spans are still created with valid contexts (propagation and tests
work identically) but nothing leaves the process. Sampling and propagators are the SDK defaults
(W3C trace-context, parent-based always-on).

Tests initialize their own SDK per file (`TracerProvider` + `W3CTraceContextPropagator` +
`AsyncLocalStorageContextManager`, flushed with `forceFlush`); the global API registers once per
process, so suites never share a provider across files.

## Running it locally

OTLP/HTTP needs a backend; Jaeger is docs-only (not in Compose, not in CI):

```bash
docker run -d --name jaeger -p 4318:4318 -p 16686:16686 jaegertracing/all-in-one:latest
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 pnpm dev
```

Manual end-to-end check (CRM-063 acceptance):

1. Move a deal (`POST /api/v1/organizations/:orgId/deals/:dealId/move`).
2. The outbox row's `traceparent` matches `00-<32 hex>-<16 hex>-0[01]`.
3. The dispatched envelope carries the identical string (covered by
   `apps/api/test/tracing.int.test.ts`, which also asserts the worker rebuilds the same trace id).
4. In Jaeger (`http://localhost:16686`, service `atlas-api` → `atlas-worker`), one trace contains
   `deals.move` → `job.deal.stage_changed` (and `automations.execute` when a rule fired).

## Not traced

No web spans, no auto-instrumented HTTP/DB spans, no metrics (CRM-064), no sampling config.
`extractTraceContext` treats corrupt stored values as absent (root span) rather than failing the
delivery; span creation never changes control flow (exceptions are recorded and rethrown).
