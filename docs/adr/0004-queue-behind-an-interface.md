# ADR 0004: Queue behind an interface, BullMQ first

Status: Accepted (interface CRM-036, adapter CRM-038, shared consumption CRM-037).

## Context

Two producers need a queue — the outbox dispatcher (domain events) and import
creation (`import.contacts` jobs) — and one consumer side (the worker) needs to
run handlers with retries, backoff and drain-on-shutdown. Importing BullMQ in
every module would scatter broker specifics (key prefixes, attempt semantics,
error mapping, connection lifecycle) across domain code and make every unit
test need Redis.

## Decision

`@atlas/queue` exports a `JobQueue` interface (`publish` / `consume` / `close`)
plus job/handler/consumer types; `BullMQJobQueue` is the first adapter:

- The envelope is owned by `@atlas/contracts` (`outboxRowToEnvelope` builds
  it): every job carries `jobId` (the idempotency key), `organizationId` (the
  tenant) and `type` (the handler). Producers and consumers never invent
  envelope fields.
- The adapter re-validates the envelope at the boundary: corrupt payloads and
  envelope/tenant mismatches throw `PermanentError` (mapped to BullMQ
  `UnrecoverableError`), which fails the job without consuming its attempts.
  A handler throw means "retry me" under the job's attempts/backoff.
- One BullMQ key prefix per deployment (CRM-038) isolates keyspaces on shared
  Redis; construction is lazy so unit tests build the adapter without a server.
- Shutdown is layered: `Queue.close()` stops publishing and closes
  connections, while each consumer's `close()` drains active jobs
  (`Worker.close()`); in-flight deliveries stay queued in Redis (D-077/D-078).
- Rate limiting rides the same Redis but stays a separate concern (fixed-window
  Lua script, fail-open on Redis errors — D-097), not a queue feature.

## Consequences

- Domain code (dispatcher, import creation, worker handlers) imports the
  interface, never BullMQ: unit tests run without Redis, and a second adapter
  would slot in without touching producers or consumers.
- Exactly-once effects still come from the consumers (ADR 0001), not the
  queue: delivery is at-least-once either way, so handlers stay idempotent on
  `jobId`.
- Cost: one thin abstraction to maintain; BullMQ-specific tuning (concurrency,
  attempts, backoff) passes through options, not around the interface.
- Trigger to revisit (named, not scheduled): a workload that outgrows a single
  Redis (throughput, payload size, ordering needs beyond per-job attempts) —
  then the interface is the seam, and the envelope contract does not change.
- Rejected: direct BullMQ imports in domain modules (broker specifics
  everywhere, Redis required for unit tests); a second broker now (no consumer
  of it — YAGNI, and Redis already covers queues plus rate limits).
