# Atlas CRM

![CI](https://github.com/daremau/atlas-crm/actions/workflows/ci.yml)

Atlas CRM is a multi-tenant B2B CRM for small sales teams: organizations, members and roles, companies, contacts, deals in pipelines, tasks, activities, search, CSV import, dashboards, simple automations, and audit history.

It is a software-engineering portfolio project. The CRM is the vehicle; the real product is the engineering story behind it: tenant isolation via RBAC + RLS, atomic multi-table transactions, optimistic concurrency, the transactional outbox, idempotent workers, observability, and layered tests. The decisions are recorded in [PROGRESS.md](PROGRESS.md) (D-001…) and [docs/adr/](docs/adr/).

## Demo

Run the demo locally (see [Local Setup](#local-setup)):

```bash
pnpm infra:start && pnpm env:local && pnpm seed && pnpm dev
```

`pnpm seed` loads the deterministic demo dataset ([supabase/seed.sql](supabase/seed.sql)): the Atlas Demo organization with 25 companies, 120 contacts, 60 deals across every pipeline stage, 50 tasks, 200 activities and 2 automation rules. Log in at `http://localhost:3000` with a local-only account (all password `Demo1234!`):

| Email               | Role      |
| ------------------- | --------- |
| owner@atlas.local   | Owner     |
| admin@atlas.local   | Admin     |
| manager@atlas.local | Manager   |
| rep@atlas.local     | Sales rep |

These accounts exist only against the local stack and must never be used anywhere else ([CRM-089](https://github.com/daremau/atlas-crm/issues/89)).

Use the sun or moon button in the header to switch between light and dark mode. Atlas remembers your choice in the browser.

## Screenshots

Seeded demo, owner view:

![Dashboard with pipeline figures, deal counts by stage, and monthly revenue](docs/images/01-dashboard.png)
![Deal board with opportunities grouped by pipeline stage](docs/images/02-board.png)
![Deal detail with related records, tasks, and activity logging](docs/images/03-deal-detail.png)

More: [import form](docs/images/04-imports.png) · [automations](docs/images/05-automations.png) · [audit log](docs/images/06-audit.png).

## Engineering highlights

Built, not planned — each backed by its decision record:

- **Multi-tenancy:** RBAC capabilities plus PostgreSQL Row Level Security isolate organizations; cross-tenant tests attack every table ([D-095](PROGRESS.md), [docs/security/rls-audit.md](docs/security/rls-audit.md)).
- **Optimistic concurrency:** deal versions prevent silent overwrites and return `409` with a review UI ([D-113](PROGRESS.md), [docs/adr/0005-optimistic-concurrency.md](docs/adr/0005-optimistic-concurrency.md)).
- **Transactions:** a stage move updates deal, history, audit and outbox atomically in one Postgres RPC ([D-052](PROGRESS.md), [docs/database.md](docs/database.md)).
- **Async processing:** CSV imports stream through a worker in 500-row batches, never loading the file ([D-082](PROGRESS.md), [docs/performance.md](docs/performance.md)).
- **Reliability:** claim-and-complete execution plus idempotent consumers make redelivery safe ([D-093](PROGRESS.md), [docs/adr/0001-transactional-outbox.md](docs/adr/0001-transactional-outbox.md)).
- **Transactional outbox:** domain writes and outbox rows commit together; the dispatcher claims via `SKIP LOCKED` ([D-077](PROGRESS.md)).
- **Security:** JWT verification, capability-based authorization, Zod validation, Redis rate limits, private Storage, and cross-tenant tests ([docs/security.md](docs/security.md)).
- **Observability:** request IDs end to end, structured logs, W3C traces, OTel metrics, readiness probe ([docs/observability.md](docs/observability.md)).
- **Testing:** unit, pgTAP, integration, tenant-isolation, E2E and contract tests, each covering a different class of failure ([docs/testing.md](docs/testing.md)).

## Architecture

![Atlas CRM architecture: browser → Next.js → NestJS → Supabase/Redis → worker, plus shared packages](docs/images/architecture.svg)

High-level view — the full story with request, async and deployment flows is in [docs/architecture.md](docs/architecture.md). The short version: a modular monolith (one API + one worker, [ADR 0002](docs/adr/0002-modular-monolith.md)). The browser talks only to Next.js; every CRM operation goes REST → NestJS → a user-scoped Supabase client, so RLS always applies ([ADR 0003](docs/adr/0003-supabase-and-nestjs.md)). The shared queue interface keeps BullMQ an adapter detail ([ADR 0004](docs/adr/0004-queue-behind-an-interface.md)).

## Tech stack

Versions below were verified when introduced (see [PROGRESS.md D-012](PROGRESS.md)) and pinned in the lockfile.

| Area                    | Technology                                                           |
| ----------------------- | -------------------------------------------------------------------- |
| Runtime                 | Node.js 24, pnpm 10, TypeScript 6, Turborepo 2                       |
| Web                     | Next.js 16, React 19, Tailwind CSS 4, shadcn/ui (Base UI)            |
| API                     | NestJS 12 (ESM, built with the Nest CLI)                             |
| Validation              | Zod 4 (`@atlas/contracts` is the single source of schemas)           |
| Unit tests              | Vitest 5, runs in CI                                                 |
| Database, Auth, Storage | Supabase (Postgres with RLS), local via Supabase CLI                 |
| Queue                   | Redis 8 (local via Compose) + BullMQ 6                               |
| Observability           | OpenTelemetry, Pino                                                  |
| Production images       | Multi-stage Dockerfiles for API and worker (non-root, healthchecked) |

## Local Setup

Prerequisites: Node (see `.nvmrc`), pnpm, Docker.

```bash
pnpm install
pnpm infra:start     # Supabase local + Redis
pnpm env:local       # per-app .env files from local Supabase (gitignored, never commit)
pnpm db:reset        # recreate DB from migrations + deterministic seed (also: pnpm seed)
pnpm dev             # web :3000 + api :4000 + worker
```

Useful commands: `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:integration`, `pnpm test:e2e` (`E2E_PROD=1` for production builds, the CI path), `pnpm db:test` (pgTAP), `pnpm db:new <name>`, `pnpm db:types` (regenerate after schema changes). Full command reference and the minimum bar before every commit: [AGENTS.md §5](AGENTS.md) and [docs/testing.md](docs/testing.md).

API reference: `GET /api/v1/docs` serves OpenAPI 3.1 generated from the `@atlas/contracts` Zod schemas (drift-tested against the real routes); request/response types come from `z.infer`, never duplicated.

Each app validates its environment at startup through `@atlas/config` (Zod): a missing or malformed variable prints every offender by name and reason (never the value) and exits before doing any work. See `.env.example` in each app for the variable list.

## Database Design

18 tables in `public`, tenant-first composite foreign keys (a row can never point at another tenant's row), RLS on everything, tenant-leading indexes, `numeric(14,2)` money (never floats), text+check enums mirrored as Zod schemas, soft deletes, and `deals.version` for optimistic concurrency. Multi-table writes that must succeed together live in RPC functions. Details, ER diagram and the transactions table: [docs/database.md](docs/database.md).

## Multi-Tenancy

Three layers, all enforced in CI: pgTAP catalog tripwires (RLS everywhere, no bare `auth.uid()`, pinned `search_path`), the tenant-isolation suite (real users, PostgREST + API, Org A vs Org B), and the endpoint×role authorization matrix. The organization comes from the route; non-members get `404`, members without the capability get `403`. Full coverage map: [docs/security/rls-audit.md](docs/security/rls-audit.md).

## Security

Threat model, coverage map and hardening live in [docs/security.md](docs/security.md): capability-based authorization ([docs/authorization.md](docs/authorization.md), generated inventory with drift test), fixed-window Redis rate limits (fail-open), hardened HTTP surface, private Storage buckets, hostile-CSV handling, and hardened session cookies. No service-role key ever reaches the browser (build-time test), and no production credentials exist anywhere in the repo ([CRM-089](https://github.com/daremau/atlas-crm/issues/89)).

## Async Processing

Side effects go through a transactional outbox ([ADR 0001](docs/adr/0001-transactional-outbox.md)): domain RPCs write `outbox_events` in the same transaction, the dispatcher claims via `SKIP LOCKED` and publishes through the `JobQueue` interface, and idempotent consumers (deliveries table, claim-and-complete executions) make redelivery safe. CSV imports stream in 500-row batches (10 MiB cap, ~6.6k rows/s sustained, batch-bounded memory — [docs/performance.md](docs/performance.md)).

## Testing

Unit, pgTAP, integration, tenant-isolation, E2E (Playwright on dev and production builds) and contract-guard tests; RLS tests use real signed-in users, never `.only`, every bug ships a regression test. Strategy, layers and copy-paste commands: [docs/testing.md](docs/testing.md).

## Observability

One request ID traces HTTP → outbox row → queue envelope → worker log; structured Pino logs (pretty locally, JSON in production); W3C traceparent propagation with Jaeger locally; OTel metrics (Prometheus scrape + OTLP push); readiness probe checking Postgres and Redis. Details and the local stack: [docs/observability.md](docs/observability.md).

## Deployment

Local deployment is fully working: `pnpm infra:start` (Supabase + Redis), `pnpm dev`, and multi-stage production Dockerfiles for the API and worker (non-root, pruned `node_modules`, healthchecked where an HTTP surface exists). Managed production (host, Supabase project, Redis, Vercel, migrations-before-deploy, smoke tests) is tracked in CRM-099/103/104/105 and needs cloud accounts — deliberately not documented here until that deployment exists, so nothing here is invented.

## Tradeoffs

The big ones, each with context, decision and consequences:

- [Transactional outbox](docs/adr/0001-transactional-outbox.md) — at-least-once delivery + idempotent consumers instead of distributed transactions.
- [Modular monolith](docs/adr/0002-modular-monolith.md) — one API + worker with seams, not microservices.
- [Supabase + NestJS](docs/adr/0003-supabase-and-nestjs.md) — data plane vs authorization plane, no browser CRUD.
- [Queue behind an interface](docs/adr/0004-queue-behind-an-interface.md) — BullMQ is the first adapter, not the architecture.
- [Optimistic concurrency](docs/adr/0005-optimistic-concurrency.md) — deal-scoped versions, losers resolve explicitly.

## Future Work

Non-goals by design (§1): email inbox, calendar sync, SMS/WhatsApp, invoicing, custom report builders, arbitrary custom fields, AI features, microservices, Kubernetes, event sourcing, GraphQL, mobile apps, multi-region. Blocked on cloud accounts: managed deployment (CRM-099/103), migration rollout (CRM-104), production smoke test (CRM-105).

## Documentation

- [AGENTS.md](AGENTS.md): operating manual, conventions, commands, definition of done.
- [PROGRESS.md](PROGRESS.md): build state, decisions D-001…, known issues.
- [docs/implementation-plan.md](docs/implementation-plan.md): the full specification.
- [docs/architecture.md](docs/architecture.md), [docs/database.md](docs/database.md), [docs/authorization.md](docs/authorization.md), [docs/testing.md](docs/testing.md), [docs/observability.md](docs/observability.md), [docs/security.md](docs/security.md), [docs/performance.md](docs/performance.md), [docs/adr/](docs/adr/).
- [CONTRIBUTING.md](CONTRIBUTING.md): how to contribute (workflow, commits, pull requests).
