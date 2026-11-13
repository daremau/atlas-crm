# ADR 0001: Transactional outbox for side effects

Status: Accepted (implemented CRM-035 through CRM-053).

## Context

Domain writes need side effects: moving a deal must be able to create automation
tasks, finishing an import must notify, stage changes feed the activity timeline.
The API and the worker are separate processes with no shared transaction, and the
queue (BullMQ over Redis) delivers at least once — redelivery and
publish-then-crash windows are normal operation, not edge cases. Sending the side
effect twice (duplicate tasks, double imports) is user-visible corruption, while
losing it silently is data loss. The product is a modular monolith (§1 non-goals
exclude event sourcing, microservices and message brokers beyond one Redis).

## Decision

Side effects go through a transactional outbox in Postgres:

- The same RPC that mutates domain rows inserts `outbox_events` rows in the same
  transaction (`move_deal_to_stage`, `execute_automation_actions`, import
  completion). A published event always reflects committed state; an unpublished
  row is always retried (D-077).
- The dispatcher claims due rows exclusively (`claim_outbox_events`, `FOR UPDATE
SKIP LOCKED`, bounded batch) and publishes through the `JobQueue` interface
  with the envelope validated before publish (`outboxRowToEnvelope` in
  `@atlas/contracts` is the single envelope shape, carrying `jobId`,
  `organizationId` and the traceparent). A crash between publish and mark
  republishes under the same `jobId` (D-077, D-111).
- Consumers are idempotent: one `event_deliveries` row per handled delivery, PK
  on the outbox `jobId` — the upsert conflict is "already handled", race-free,
  exactly one winner (D-079). Automation executions use the same idea one level
  up: claim-and-complete inside the perform transaction, so a concurrent claimer
  or a redelivery sees a non-PENDING row and does nothing (D-093).
- Failures are SQL-owned: `fail_outbox_event` bumps `attempts`, stores
  `last_error`, backs `next_attempt_at` off as `least(2 ^ attempts * 1s, 1h)`
  and dead-marks at 10 attempts in one statement, so a crash between claim and
  mark never strands a row (D-077). Corrupt payloads and envelope/tenant
  mismatches throw `PermanentError` (no retry can fix them); only codeless
  errors propagate for BullMQ retry (D-079, D-093).
- Related writes stay in the same transaction where they must be atomic:
  automation-created tasks arrive with their `task.created` audit row and SYSTEM
  activity together (D-094). A failed automation execution fails only its own
  execution, never the sweep (D-111).

Service-role access follows D-009: the dispatcher is the API's first service-role
module because one dispatcher serves all tenants and the claim query is
org-agnostic by necessity — safe because outbox rows are system-written, never
user input, and every event is handled under its row's `organization_id`.

## Consequences

- Effectively-once side effects on at-least-once delivery, without distributed
  transactions and without a broker beyond the Redis the queue already needs.
- Operational surface: the dispatcher tick, `attempts`/`next_attempt_at` backoff,
  dead-marked rows at 10 attempts. No separate dead-letter queue to run.
- Cost: every side-effecting write pays one outbox row and one claim; consumers
  must stay idempotent (new handlers inherit the `event_deliveries` pattern, new
  claim-style effects inherit claim-and-complete).
- Rejected: publish-then-commit (loses events on crash between the two),
  commit-then-publish without a claim table (duplicates on redelivery), full
  event sourcing (§1 non-goal — the outbox is a transport, not the source of
  truth; domain tables remain authoritative).
