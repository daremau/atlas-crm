# Atlas CRM

Atlas CRM is a multi-tenant B2B CRM for small sales teams: organizations, members and roles, companies, contacts, deals in pipelines, tasks, activities, search, CSV import, dashboards, simple automations, and audit history.

It is a software-engineering portfolio project. The CRM is the vehicle; the real product is the engineering story behind it (tenant isolation, atomic transactions, concurrency control, async processing, observability, layered tests).

> 🚧 **Under active development.** See [PROGRESS.md](PROGRESS.md) and the [milestones](https://github.com/daremau/atlas-crm/milestones). The monorepo tooling and the three application shells (web, API, worker) exist; none of the application features below are built yet.

## Engineering highlights (planned)

None of these exist yet. They are the goals the build is working towards (see [the plan](docs/implementation-plan.md), section 62):

- **Multi-tenancy:** application-level RBAC plus PostgreSQL Row Level Security isolate organizations from each other.
- **Optimistic concurrency:** deal versions prevent silent overwrites and return `409` on conflict.
- **Transactions:** a deal stage move updates several tables atomically in one Postgres RPC.
- **Async processing:** CSV imports run in a worker, outside the HTTP request.
- **Reliability:** retries and idempotency keep workers safe to re-run.
- **Transactional outbox:** domain events cannot be lost between a database write and the queue.
- **Security:** JWT verification, capability-based authorization, Zod validation, rate limits, private Storage, and cross-tenant tests.
- **Observability:** request IDs, structured logs, traces, and metrics.
- **Testing:** unit, integration, RLS, worker, and browser tests, each covering a different class of failure.

## Tech stack

Versions that are installed today come from [PROGRESS.md D-012](PROGRESS.md) and the lockfile. Everything else is planned and will be pinned in the issue that introduces it (versions are re-verified then).

| Area                    | Technology                                                            | Status                                          |
| ----------------------- | --------------------------------------------------------------------- | ----------------------------------------------- |
| Language                | TypeScript 6.0.x (`~6.0.3`)                                           | installed                                       |
| Monorepo                | pnpm 10.32.1 workspaces + Turborepo 2.11.x (`^2.11.6`)                | installed                                       |
| Runtime                 | Node.js 24                                                            | required                                        |
| Lint / format           | ESLint 10.11.x, typescript-eslint 8.71.0, Prettier 3.9.x              | installed                                       |
| Web                     | Next.js 16.3.8, React 19.3.0, Tailwind CSS 4.3.3, shadcn/ui (Base UI) | installed                                       |
| API                     | NestJS 12.1.2 (ESM, built with the Nest CLI)                          | installed                                       |
| Validation              | Zod 4.6.x, shared via `packages/contracts`                            | planned                                         |
| Unit tests              | Vitest 5.0.x                                                          | planned (CRM-006)                               |
| Database, Auth, Storage | Supabase (Postgres with RLS), local via Supabase CLI 2.119            | local stack (CRM-004); schema planned (CRM-007) |
| Queue                   | Redis 8.4 (local via Compose) + BullMQ                                | Redis local (CRM-004); BullMQ planned (CRM-036) |
| Observability           | OpenTelemetry, Pino                                                   | planned (CRM-010, CRM-063)                      |

## Architecture

Target architecture (not yet built):

```text
Browser
  │  HTTPS
  ▼
Next.js (apps/web): UI, SSR session cookies, TanStack Query. No business rules.
  │  REST + Bearer JWT, /api/v1
  ▼
NestJS (apps/api): auth, org context, RBAC, validation, domain logic,
  │                error translation, logging, tracing
  │  user-scoped Supabase client (RLS applies)
  ▼
Supabase: Postgres (RLS, constraints, RPC functions, outbox, FTS), Auth, Storage
  │  outbox dispatcher → BullMQ / Redis
  ▼
Worker (apps/worker): CSV imports, domain events, automations, maintenance
```

It is a modular monolith: one API process, one worker process, with clear module boundaries.

## Repository layout

Present today:

```text
apps/
  web/                  Next.js app (@atlas/web), port 3000
  api/                  NestJS app (@atlas/api), port 4000
  worker/               Background worker (@atlas/worker)
packages/
  contracts/            Placeholder for shared Zod schemas and types (@atlas/contracts)
  eslint-config/        Shared ESLint config (@atlas/eslint-config)
  typescript-config/    Shared tsconfig bases (@atlas/typescript-config)
docs/
  implementation-plan.md  The full specification
supabase/               Local Supabase config (config.toml); migrations arrive in CRM-007
docker-compose.yml      Local Redis
AGENTS.md  CONTRIBUTING.md  PROGRESS.md  README.md
```

Planned (see [AGENTS.md §4](AGENTS.md)): more `packages/*`, `infrastructure/`, and more `docs/`.

## Getting started

Prerequisites:

- Node.js 24 (see `.nvmrc`; `nvm use` works).
- pnpm 10 via corepack: `corepack enable`. The exact version is pinned by `packageManager` in `package.json`.
- Docker, for the local Supabase and Redis stack (`pnpm infra:start`). The Supabase CLI is a devDependency, so no global install is needed.

Commands that work today:

```bash
pnpm install        # install the workspace
pnpm dev            # run web, api and worker together (Turborepo)
pnpm build          # build all packages (Turborepo)
pnpm lint           # ESLint
pnpm typecheck      # tsc --noEmit
pnpm format:check   # Prettier check (use `pnpm format` to fix)
```

Each app can also run alone, for example `pnpm --filter @atlas/api dev`. After `pnpm build`, `pnpm --filter <app> start` runs the production build.

Default ports are 3000 (web) and 4000 (API). Override them with environment variables, for example when something else already uses 3000:

```bash
WEB_PORT=3100 API_PORT=4100 pnpm dev
```

Check the API with `curl localhost:4000/health/live`, which returns `{"status":"ok"}`. (This endpoint is intentionally outside the `/api/v1` prefix.) Typed environment configuration replaces these variables in CRM-005.

### Local infrastructure

```bash
pnpm infra:start    # Redis (Docker Compose) + local Supabase (Supabase CLI)
pnpm infra:status   # container status and Supabase URLs/keys
pnpm infra:stop     # stop both; data is kept
```

The first `pnpm infra:start` pulls several Docker images and takes several minutes. Both `infra:start` and `infra:stop` are safe to run repeatedly. Data lives in Docker volumes and survives `infra:stop`. To wipe it, use `pnpm exec supabase stop --no-backup` for Supabase and `docker compose down -v` for Redis.

| Service                | URL / port               | Purpose                                       |
| ---------------------- | ------------------------ | --------------------------------------------- |
| Supabase API (gateway) | `http://127.0.0.1:54321` | PostgREST (`/rest/v1`), Auth, Storage         |
| Postgres               | `127.0.0.1:54322`        | Application database                          |
| Supabase Studio        | `http://127.0.0.1:54323` | Database and Auth admin UI                    |
| Mail inbox (Mailpit)   | `http://127.0.0.1:54324` | Captures emails sent by local Auth            |
| Redis 8.4              | `127.0.0.1:6379`         | Queues and rate limits (BullMQ, from CRM-036) |

Supabase realtime, edge runtime and analytics are disabled in `supabase/config.toml` (see D-014 in [PROGRESS.md](PROGRESS.md)). Redis has no password and listens on localhost only; set `REDIS_PORT` to change its host port. Run `pnpm infra:status` to see the local API keys; they are local-only and must never be committed.

More commands arrive with later issues: `pnpm db:*` (CRM-007), `pnpm test` (CRM-006). The full table with status is in [AGENTS.md §5](AGENTS.md).

## Documentation

- [AGENTS.md](AGENTS.md): operating manual, conventions, commands, definition of done.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to contribute (workflow, commits, pull requests).
- [PROGRESS.md](PROGRESS.md): current state, next issue, recorded decisions.
- [docs/implementation-plan.md](docs/implementation-plan.md): the full specification.

## License

TBD.
