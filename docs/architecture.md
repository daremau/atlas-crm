# Architecture

Atlas CRM is a modular monolith: one Next.js web app, one NestJS API process, one
worker process, backed by Supabase Postgres (RLS, constraints, RPC functions) and
Redis (BullMQ queues, rate limits). The queue sits behind the `JobQueue` interface
(`@atlas/queue`); BullMQ is the first adapter.

```mermaid
flowchart TB
    Browser["Browser"]
    Web["apps/web — Next.js\nSSR pages, Server Actions\nread-only route handlers"]
    API["apps/api — NestJS\none module per domain\ncontroller → service → repository"]
    Worker["apps/worker — automations,\nevents, imports, dispatcher"]
    PG[("Supabase Postgres\nRLS, constraints, RPC")]
    Auth[("Supabase Auth\nJWT, cookies")]
    Storage[("Supabase Storage\nprivate buckets")]
    Redis[("Redis\nBullMQ, rate limits")]

    Browser -->|"HTTPS, session cookie"| Web
    Web -->|"REST + Bearer JWT, /api/v1"| API
    API -->|"user-scoped client (RLS applies)"| PG
    API -->|"verify via JWKS"| Auth
    Web -->|"auth/session only"| Auth
    Worker -->|"service-role (explicit org scope)"| PG
    Worker -->|"private buckets"| Storage
    API -->|"outbox rows → enqueue"| Redis
    Redis -->|"jobs"| Worker
    API -->|"fixed-window limits"| Redis
```

Shared code lives in `packages/`: `contracts` (Zod schemas, error codes, capability
map, event/job payloads — the single source of truth for API and web),
`database-types` (generated, never hand-edited), `config`, `logger`, `tracing`,
`queue`, `testing`, plus `typescript-config` and `eslint-config`.

## Request flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Web (SSR / Server Action)
    participant A as API (NestJS)
    participant DB as Postgres (RLS)

    B->>W: navigation / mutation (cookie session)
    W->>W: read session token
    W->>A: apiFetch GET/POST /api/v1/... (Bearer JWT)
    A->>A: verify signature + expiry (JWKS)
    A->>A: OrganizationMembershipGuard (404 if no membership)
    A->>A: capability guard (403 if lacking)
    A->>A: Zod validation (400 on failure)
    A->>DB: repository via user-scoped client
    DB->>A: rows (RLS applies as the caller)
    A->>W: 200 JSON or Problem Details + requestId
    W->>B: rendered page / redirect
```

Conventions (enforced by tests, not just docs): controllers never touch Supabase
(they are HTTP-only), services never build HTTP responses, repositories own all
Supabase calls. Every list is keyset-paginated with a server-enforced maximum.
Single-record web getters are React-`cache()`-wrapped (`docs/performance.md` F-075-1).
Errors are typed domain errors mapped by one exception filter to
`application/problem+json` with a stable `code` and `requestId`.

## Async flow

Writes that need side effects go through the transactional outbox: the same RPC
that mutates domain rows inserts `outbox_events` rows in the same transaction.

```mermaid
flowchart LR
    RPC["domain RPC\n(e.g. move_deal_to_stage)"] -->|"same transaction"| OUT[("outbox_events\nPENDING")]
    OUT -->|"dispatcher claims (SKIP LOCKED)"| Q["BullMQ job\n(traceparent envelope)"]
    Q --> WH["worker handler\n(imports / events / automations)"]
    WH -->|"idempotent effect\n(redelivery-safe)"| EFF["contacts / tasks /\nexecutions"]
    WH -->|"SYSTEM activity + audit"| AUD[("activities /\naudit_events")]
```

Exactly-once effects come from atomic claim-and-complete RPCs plus handlers that
tolerate redelivery (D-093, D-094); a failed automation execution fails only its
own execution (D-111). The worker also runs maintenance sweeps on a schedule.

## Deployment view

```mermaid
flowchart TB
    subgraph Local ["local dev (docker compose + supabase)"]
        W2["web :3000 (next dev)"]
        A2["api :4000 (nest)"]
        WK["worker (tsx)"]
        SB["supabase local (DB, Auth, Storage)"]
        RD["redis :6379"]
    end
    subgraph CI ["GitHub Actions (3 jobs)"]
        C["checks: format, lint, typecheck,\nunit, build, coverage report"]
        I["integration: db:reset → db:test,\nintegration suites, tenant isolation"]
        E["e2e: prod builds (E2E_PROD=1),\nfull Playwright suite"]
    end
    W2 --> A2 --> SB
    A2 <--> RD
    WK <--> SB
    WK <--> RD
```

`pnpm dev` runs web + api + worker. `pnpm infra:start` brings up Supabase local +
Redis; the `observability` compose profile adds the OTel collector, Prometheus,
Grafana and Jaeger (see `docs/observability.md`). Production builds are exercised
in CI (`E2E_PROD=1`); there is no production environment in this repo.

## Further reading

- `docs/security.md` + `docs/security/rls-audit.md` — tenant isolation, RLS, capabilities.
- `docs/observability.md` — request IDs, logging, tracing, metrics, health.
- `docs/performance.md` — query review, index decisions, search/dashboard/import measurements.
- `supabase/seed.sql` — deterministic local demo data (CRM-087/088/089).
- `docs/process/supervisor-playbook.md` — how work flows through issues, plans and PRs.
