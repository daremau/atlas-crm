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

The optional `observability` Compose profile (CRM-066) runs the whole telemetry backend —
OTel Collector, Prometheus, Grafana and Jaeger — with one command. It never starts by
default and never runs in CI:

```bash
docker compose --profile observability up -d
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 pnpm dev
```

| UI         | Address                               | What                                         |
| ---------- | ------------------------------------- | -------------------------------------------- |
| Jaeger     | `http://localhost:16686`              | traces (`atlas-api` → `atlas-worker`)        |
| Prometheus | `http://localhost:9090`               | raw metrics + ad-hoc PromQL                  |
| Grafana    | `http://localhost:3001` (admin/admin) | provisioned **Atlas CRM overview** dashboard |

Topology: apps export OTLP traces + metrics to the collector (`:4318`); the collector
forwards traces to Jaeger (`:4317`, gRPC) and exposes metrics for Prometheus to scrape
(`otel-collector:8889`, 15s interval). Direct Jaeger `docker run` from earlier revisions is
superseded — stop any standalone Jaeger first, since it would clash on `:4318`.

Manual end-to-end check (CRM-063 acceptance, unchanged):

1. Move a deal (`POST /api/v1/organizations/:orgId/deals/:dealId/move`).
2. The outbox row's `traceparent` matches `00-<32 hex>-<16 hex>-0[01]`.
3. The dispatched envelope carries the identical string (covered by
   `apps/api/test/tracing.int.test.ts`, which also asserts the worker rebuilds the same trace id).
4. In Jaeger, one trace contains `deals.move` → `job.deal.stage_changed` (and
   `automations.execute` when a rule fired); in Grafana, the overview dashboard's HTTP,
   worker, automation and outbox panels fill in.

## Not traced

No web spans, no auto-instrumented HTTP/DB spans, no sampling config.
`extractTraceContext` treats corrupt stored values as absent (root span) rather than failing the
delivery; span creation never changes control flow (exceptions are recorded and rethrown).

## Metrics (CRM-064)

Application instruments live in `@atlas/tracing` (`createMetrics`), recorded against meters
that resolve lazily: module singletons stay live once `initTracing` boots the SDK, and tests
pass explicit meters from their own providers. Labels are deliberately low-cardinality —
method, route template, queue, job type, outcome, status — never org, rule, deal, user or
request ids (D-105).

| Instrument                                       | Kind             | Labels                                  | Where                              |
| ------------------------------------------------ | ---------------- | --------------------------------------- | ---------------------------------- |
| `http.requests`                                  | counter          | method, route, status_code              | API middleware (every response)    |
| `http.request.errors`                            | counter          | method, route, status_code              | API middleware (5xx only)          |
| `http.request.duration`                          | histogram (ms)   | method, route                           | API middleware                     |
| `worker.jobs.started` / `.completed` / `.failed` | counters         | queue, type                             | worker `dispatchJob` (known types) |
| `worker.job.duration`                            | histogram (ms)   | queue, type                             | worker `dispatchJob`               |
| `worker.import.rows`                             | counter          | outcome (`inserted`/`rejected`)         | import handler, at completion      |
| `outbox.dispatch.published` / `.failed`          | counters         | —                                       | outbox dispatcher, per row         |
| `outbox.unpublished`                             | observable gauge | —                                       | dispatcher, head-count query       |
| `automation.executions`                          | counter          | outcome (`executed`/`skipped`/`failed`) | executor sweep totals              |

`route` is the Express template (`req.route.path`), so `/api/v1/organizations/:orgId/deals`
stays one series; Nest's wildcard 404 handler surfaces as the constant `"*path"`, and
requests matching nothing record `"unmatched"`.

## Export

Both processes push OTLP metrics to `<OTEL_EXPORTER_OTLP_ENDPOINT>/v1/metrics` when set, and
serve Prometheus scrapes when `METRICS_PORT` is set (`9464` API / `9465` worker in
`.env.example`; unset by default, so tests and CI open nothing). The gauge callback never
throws — a dead database leaves the previous value standing rather than failing the export.

Local check (drive traffic first — a deal move exercises HTTP + outbox + worker + automation
spans in one go):

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 METRICS_PORT=9464 pnpm --filter @atlas/api dev
METRICS_PORT=9465 pnpm --filter @atlas/worker dev
curl -s localhost:9464/metrics | grep -E "^http_requests_total|^http_request_duration"
curl -s localhost:9465/metrics | grep -E "^worker_jobs_started_total|^outbox_unpublished"
```

## Health

- `GET /health/live` → 200 `{status:"ok"}`. Process alive, no dependency checks. Public and
  excluded from the `/api/v1` prefix.
- `GET /health/ready` → 200 `{status:"ok", checks:{postgres:{status,latencyMs},
redis:{status,latencyMs}}}` when both answer; 503 `{status:"unavailable", ...}` otherwise.
  Public and prefix-excluded so load balancers can probe it without credentials. Each check
  runs in parallel with a 2s budget. Postgres is probed through PostgREST with the anon key:
  any HTTP answer — rows, an RLS-empty set, even a 401 for a bad key — is _up_ (reachability
  is what readiness asserts; auth failures surface on real routes and in logs). Only a 5xx
  or no answer at all is _down_. Redis gets a short-lived `PING`. Error details stay in
  server logs, never in the probe body. Probe `/health/ready`, not `/health/live`, from
  orchestration.
- Worker: no HTTP surface by design. Its health signal is the `worker heartbeat` log (every
  30s via `startLifecycle`), plus per-delivery `Job started` / `Job completed` logs and the
  `worker_jobs_*` counters. A silent worker is one with no heartbeat, no completions, and no
  outbox backlog drain (`outbox.unpublished`).
