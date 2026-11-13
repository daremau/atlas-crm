# ADR 0002: Modular monolith, not microservices

Status: Accepted (architecture since CRM-001; boundaries enforced throughout).

## Context

Atlas CRM is a multi-tenant B2B CRM for small sales teams, built as a
software-engineering portfolio project where the engineering story is tenant
isolation, atomic multi-table writes, optimistic concurrency, the transactional
outbox and idempotent workers. The team is one owner plus agents; there is a
single Postgres, a single Redis, and no operations staff. §1 non-goals already
exclude microservices, Kubernetes, event sourcing and GraphQL.

## Decision

One deployable API process plus one worker process, with hard module boundaries
inside each:

- `apps/api/src/<domain>/` — controller (HTTP only) → service (domain logic) →
  repository (all Supabase calls). Controllers never touch Supabase; services
  never build HTTP responses (AGENTS.md §3, §10).
- `apps/worker/src/{automations,events,imports}` plus the outbox dispatcher
  (`dispatcher.ts`) and lifecycle management — every query carries an explicit
  `organization_id` (no RLS safety net on the service-role client).
- The queue sits behind the `JobQueue` interface (`@atlas/queue`); BullMQ is
  the first adapter, not the architecture. The interface is the seam a split
  would follow.
- One Postgres is the transactional boundary: cross-entity invariants
  (membership + org + pipeline creation, deal move + history + audit + outbox)
  commit atomically in RPC functions instead of sagas.

## Consequences

- Single build, single deploy, single database to reason about; cross-module
  refactors stay mechanical; the outbox works because writer and rows share a
  transaction.
- The discipline is conventional, not physical: nothing stops a service from
  importing another domain's repository except review and the layer tests. The
  cost of that discipline is far below the cost of versioned inter-service
  contracts, distributed tracing across services, and per-service data
  ownership for a product at this scale.
- Trigger for a split (named, not scheduled): a worker workload with
  independent scaling or failure-domain needs (e.g. sustained import throughput
  that must not share the API's event loop or memory) — and then the split
  follows the existing seams (worker first, behind the `JobQueue` interface),
  not a rewrite.
- Rejected: microservices and Kubernetes now (no independent scaling, deploy or
  team-boundary need); event sourcing (outbox is a transport per ADR 0001, not
  the source of truth); GraphQL (REST + Zod contracts suffice).
