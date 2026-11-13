# Atlas CRM

![CI](https://github.com/daremau/atlas-crm/actions/workflows/ci.yml/badge.svg)

Atlas CRM is a multi-tenant B2B CRM for small sales teams: organizations, members and roles, companies, contacts, deals in pipelines, tasks, activities, search, CSV import, dashboards, simple automations, and audit history.

It is a software-engineering portfolio project. The CRM is the vehicle; the real product is the engineering story behind it (tenant isolation, atomic transactions, concurrency control, async processing, observability, layered tests).

## Screenshots

Seeded demo data (`pnpm seed`, `owner@atlas.local`):

![Dashboard with pipeline figures, stage funnel and revenue chart](docs/images/01-dashboard.png)
![Deal board with funnel-shaped columns](docs/images/02-board.png)
![Deal detail with breadcrumb, tasks and activity timeline](docs/images/03-deal-detail.png)

More: [import form](docs/images/04-imports.png) · [automations](docs/images/05-automations.png) · [audit log](docs/images/06-audit.png).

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
| Validation              | Zod 4.6.x (`@atlas/config` now; `packages/contracts` planned)         | installed (config)                              |
| Unit tests              | Vitest 5.0.x                                                          | installed, runs in CI                           |
| Database, Auth, Storage | Supabase (Postgres with RLS), local via Supabase CLI 2.119            | local stack (CRM-004); schema planned (CRM-007) |
| Queue                   | Redis 8.4 (local via Compose) + BullMQ                                | Redis local (CRM-004); BullMQ planned (CRM-036) |
| Observability           | OpenTelemetry, Pino                                                   | planned (CRM-010, CRM-063)                      |

## Architecture

![Atlas CRM architecture: browser → Next.js → NestJS → Supabase/Redis → worker, plus shared packages](docs/images/architecture.svg)

High-level view — the full story with request, async and deployment flows is in [docs/architecture.md](docs/architecture.md).

Target architecture (not yet built):

```text
Browser
  │  HTTPS
  ▼
Next.js (apps/web): UI, SSR session cookies. No business rules.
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
  config/               Typed environment loading and validation, fail fast (@atlas/config)
  contracts/            Placeholder for shared Zod schemas and types (@atlas/contracts)
  database-types/       Generated Supabase types (@atlas/database-types)
  eslint-config/        Shared ESLint config (@atlas/eslint-config)
  testing/              Test-only helpers: real signed-in users, orgs, service-role setup (@atlas/testing)
  typescript-config/    Shared tsconfig bases (@atlas/typescript-config)
docs/
  implementation-plan.md  The full specification
  security/rls-audit.md   RLS audit: policies, grants, writers, security-definer list
supabase/               Local Supabase config, migrations, seed
docker-compose.yml      Local Redis
scripts/                Repo tooling (write-local-env.mjs, gen-db-types.mjs)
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
pnpm test           # Vitest unit tests (also `pnpm test:unit`)
pnpm env:local      # write per-app .env files from local Supabase (see Configuration)
```

Each app can also run alone, for example `pnpm --filter @atlas/api dev`. After `pnpm build`, `pnpm --filter <app> start` runs the production build.

Default ports are 3000 (web) and 4000 (API). Override them with environment variables, for example when something else already uses 3000:

```bash
WEB_PORT=3100 API_PORT=4100 pnpm dev
```

Check the API with `curl localhost:4000/health/live`, which returns `{"status":"ok"}`. (This endpoint is intentionally outside the `/api/v1` prefix.) The apps read their port and other settings through typed configuration; see [Configuration](#configuration).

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

The optional observability profile adds the local telemetry stack (OTel Collector, Prometheus, Grafana, Jaeger): `docker compose --profile observability up -d` — see [docs/observability.md](docs/observability.md). It never starts by default and never runs in CI.

`pnpm infra:start` (and `pnpm db:start`) also generates a local ES256 JWT signing key in `supabase/signing_keys.json` the first time it runs (via `scripts/ensure-signing-keys.mjs`). The file is gitignored, is never printed and must never be committed; Supabase then signs access tokens asymmetrically, like production, and the API verifies them against the JWKS endpoint. If you started the stack before this change, run `pnpm infra:stop && pnpm infra:start` once.

`pnpm test:integration` runs the API integration tests against the local stack (`pnpm infra:start` and `pnpm env:local` first). CI runs them, and `pnpm db:test`, in an `integration` job against a local Supabase started on the runner. The full table with status is in [AGENTS.md §5](AGENTS.md).

### Database workflow

With local infrastructure running (`pnpm infra:start`):

1. `pnpm db:new add_something` creates `supabase/migrations/<timestamp>_add_something.sql`. Write the SQL, with RLS in the same migration for any tenant table.
2. `pnpm db:reset` recreates the local database from all migrations plus `supabase/seed.sql`. `pnpm db:migrate` applies only pending migrations.
3. `pnpm db:types` regenerates `packages/database-types/src/database.ts` (formatted with Prettier, so reruns are diff-stable). CI has no database, so this file is committed.
4. Commit the migration and the regenerated types together. Never edit a committed migration or the generated file by hand.

`pnpm db:lint` checks SQL functions. `pnpm seed` is an alias of `db:reset`, because the Supabase CLI has no seed-only command. The `private` schema (RLS helpers) is not exposed through the API.

### How tenant isolation is tested

Three layers, all in CI (the `integration` job): (1) pgTAP catalog tripwires (`supabase/tests/00_catalog.test.sql`) fail the build if any table in `public` lacks RLS, a `FOR ALL` policy or a bare `auth.uid()` appears, a function lacks a pinned `search_path`, `anon` gains any access, or a new `security definer` function is not in the justified allow-list; (2) the tenant-isolation suite (`apps/api/test/tenant-isolation/`) signs in real users through local Supabase Auth and talks to PostgREST directly, asserting exact outcomes (row counts, `42501`, domain codes) for Org B against Org A's data; (3) the API endpoint-by-role authorization matrix (`authz-matrix.int.test.ts`). The current state of every table is in [docs/security/rls-audit.md](docs/security/rls-audit.md). Test helpers live in `@atlas/testing` (test-only; its service-role helpers bypass RLS and are named `admin*`).

### Authentication (local)

Sign-up and sign-in use email and password through Supabase Auth, with cookie sessions via `@supabase/ssr` (`apps/web/proxy.ts` refreshes the session; `/app` is protected). Locally, email confirmations are off (`enable_confirmations = false`), so signing up signs you in immediately, and the minimum password length is 8. Open the app at `http://localhost:3000`, not `127.0.0.1`: the Auth `site_url` is `localhost`, and cookies differ between the two hosts. After changing `supabase/config.toml`, restart with `pnpm infra:stop && pnpm infra:start`.

### Demo accounts (local only)

`pnpm seed` (an alias of `pnpm db:reset`) loads the deterministic demo dataset (`supabase/seed.sql`): the Atlas Demo organization with 25 companies, 120 contacts, 60 deals, 50 tasks, 200 activities and 2 automation rules. It also creates four login-ready accounts, one per role — usable only against the local stack, never production:

| Email               | Role      | Password    |
| ------------------- | --------- | ----------- |
| owner@atlas.local   | Owner     | `Demo1234!` |
| admin@atlas.local   | Admin     | `Demo1234!` |
| manager@atlas.local | Manager   | `Demo1234!` |
| rep@atlas.local     | Sales rep | `Demo1234!` |

There are no production credentials anywhere in this repo: the seed password above and the local Supabase keys exist only for `localhost` development (CI uses placeholders), `.env*` files are gitignored and never committed, and a dedicated test (`apps/web/tests/no-service-role.test.ts`) fails the build if a service-role key ever reaches browser code.

`pnpm test:e2e` runs the Playwright smoke tests (`apps/web/tests/e2e`). It needs `pnpm infra:start` and `pnpm env:local` first. Playwright starts the API (`pnpm --filter @atlas/api dev`) and the web app (`pnpm dev`) itself, and stops what it started, unless servers are already running on ports 4000 and 3000 (set `API_PORT` / `WEB_PORT` for others). The first run may need `pnpm --filter @atlas/web exec playwright install chromium`.

### API authentication (local)

Every `/api/v1` route requires `Authorization: Bearer <access token>` unless it is marked `@Public()` (only `GET /health/live` is). The API verifies the Supabase access token locally (ES256 via JWKS, issuer, audience `authenticated`, `role = authenticated`), and every response carries an `X-Request-ID` header. Errors are `application/problem+json` with a stable `code` and the same `requestId` (see D-021 to D-024 in [PROGRESS.md](PROGRESS.md)).

Try `GET /api/v1/me` without printing the token (replace the credentials with an account you created in the web app):

```bash
set -a; . apps/api/.env; set +a
TOKEN=$(curl -s "$SUPABASE_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $SUPABASE_PUBLISHABLE_KEY" -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"your-password"}' \
  | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).access_token')
curl -s -H "Authorization: Bearer $TOKEN" localhost:4000/api/v1/me   # with the API running
curl -si localhost:4000/api/v1/me                                    # 401 problem+json
```

### Organizations (API)

| Method and path                    | Description                                                              |
| ---------------------------------- | ------------------------------------------------------------------------ |
| `GET /api/v1/organizations`        | The caller's organizations, keyset-paginated (`?limit=1..100&cursor=`)   |
| `POST /api/v1/organizations`       | Create an organization (body `{ name, slug }`); the caller becomes OWNER |
| `GET /api/v1/organizations/:orgId` | One organization; `404` for non-members (never `403`, D-025)             |

Lists return `{ items, nextCursor }`; pass `nextCursor` back as `cursor` until it is `null` (D-027). Creation calls the `create_organization` RPC, which inserts the organization and the OWNER membership in one transaction (D-002); a taken slug is `409 ORGANIZATION_SLUG_TAKEN`. In the web app, the current organization is remembered in an `atlas_org` cookie. That is a UX convenience only: it is never an authorization input, and the API checks membership on every request (D-028).

### Authorization

Roles map to capabilities in exactly one place, `authz` in `packages/contracts` (D-039); everything else asks for a capability, never a role. Every `:orgId` route uses `@OrgScoped()` (membership guard, then capability guard) plus `@RequireCapability("<capability>")`. A caller who is not a member of the organization gets `404` (existence is not confirmed); a member lacking the capability gets `403 FORBIDDEN`; a handler that declares no capability fails closed with `403`.

`GET /api/v1/organizations/:orgId/me` returns `{ organizationId, role, capabilities }` for the caller. The web uses it to show or hide controls (`can`, `assignableRoles`, `canManageMember`); the API and database still enforce every rule.

Three guards keep this honest (D-040): an ESLint rule rejects comparing against role names such as `"OWNER"` outside tests ("Compare capabilities, not roles"), a route-audit test asserts every `:orgId` route declares a known capability, and an endpoint x role integration matrix runs against local Supabase.

### API rate limits

Expensive endpoints are Redis-backed fixed windows (CRM-056, D-097): search and dashboard admit 60 requests per minute per user, import uploads 30 per hour per user. Denials answer `429 RATE_LIMITED` Problem Details with a `Retry-After` header (seconds until reset). Keys are per-user-per-route (client IP for unauthenticated callers); the import polling GETs stay unlimited. A Redis outage fails open with a warning — limits are defence in depth, never availability. Auth endpoints are limited by Supabase itself (`sign_in_sign_ups = 30` per 5 min per IP in `supabase/config.toml`).

### Members (API)

Organization-scoped routes (`/api/v1/organizations/:orgId/...`) go through `OrganizationMembershipGuard` (malformed id: `400`; non-member: `404`, D-025) and `CapabilityGuard` (member without the capability: `403 FORBIDDEN`, D-032). Roles map to capabilities in one place, `packages/contracts/src/authz.ts`.

| Method and path                                       | Capability       | Description                                                           |
| ----------------------------------------------------- | ---------------- | --------------------------------------------------------------------- |
| `GET /api/v1/organizations/:orgId/members`            | `members.read`   | Members with display name and role, ordered by name, keyset-paginated |
| `PATCH /api/v1/organizations/:orgId/members/:userId`  | `members.manage` | Change a role (body `{ role }`); returns the member                   |
| `DELETE /api/v1/organizations/:orgId/members/:userId` | `members.manage` | Remove a member; `204`                                                |

Only owners grant, revoke or remove ownership (`members.manage_owners`, otherwise `403`), and an organization always keeps at least one owner (`409 LAST_OWNER`). The database re-checks all of this in the `change_member_role` / `remove_member` RPCs and serializes ownership changes with a row lock (D-034). The web UI lives at `/app/settings/members`. New members join through invitations (below).

### Invitations (API)

| Method and path                                       | Capability       | Description                                                                        |
| ----------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------- |
| `POST /api/v1/organizations/:orgId/invitations`       | `members.manage` | Body `{ email, role }`; `201 { invitation, acceptUrl }`                            |
| `GET /api/v1/organizations/:orgId/invitations`        | `members.manage` | Pending invitations (`status` `pending` or `expired`), keyset-paginated            |
| `DELETE /api/v1/organizations/:orgId/invitations/:id` | `members.manage` | Revoke; `204`                                                                      |
| `POST /api/v1/invitations/preview`                    | signed in        | Body `{ token }`; organization, role, inviter, expiry and status (never the email) |
| `POST /api/v1/invitations/accept`                     | signed in        | Body `{ token }`; creates the membership; `{ organizationId, role }`               |

There is no email sending (non-goal): the inviter gets `acceptUrl` once, shown in the members page with a Copy button, and shares it. The link is `/invite?token=...` on the web origin and expires after 7 days. Only the sha256 hash of the token is stored; the token travels only in JSON bodies and the `/invite` URL, which is served with `Referrer-Policy: no-referrer` (D-036). Accepting requires the signed-in user's confirmed address to match the invited one (case-insensitive, D-037); a signed-out invitee is sent through sign-in or sign-up and returned to the invitation. Error codes: `INVITATION_NOT_FOUND` (404), `INVITATION_EXPIRED` (410), `INVITATION_ALREADY_USED` and `INVITATION_ALREADY_PENDING` and `INVITATION_LIMIT_REACHED` and `ALREADY_MEMBER` (409), `INVITATION_EMAIL_MISMATCH` (403). Two simultaneous accepts of one token yield one success and one `409`.

### Companies (API)

| Method and path                                           | Capability        | Description                                                                 |
| --------------------------------------------------------- | ----------------- | --------------------------------------------------------------------------- |
| `GET /api/v1/organizations/:orgId/companies`              | `companies.read`  | Keyset-paginated list with sorting and filters (below)                      |
| `POST /api/v1/organizations/:orgId/companies`             | `companies.write` | Create; `201`. The caller owns the company unless `ownerId` is given        |
| `GET /api/v1/organizations/:orgId/companies/:companyId`   | `companies.read`  | One company; `404` if missing or in another organization                    |
| `PATCH /api/v1/organizations/:orgId/companies/:companyId` | `companies.write` | Partial update; body needs `expectedVersion` (below)                        |
| `POST .../companies/:companyId/archive` and `/unarchive`  | `companies.write` | Body `{ expectedVersion }`; soft delete and restore (no hard delete exists) |

Fields: `name` (required, 1-200), `domain` (normalised: `https://www.Acme.com/` becomes `acme.com`; unique among the organization's active companies, else `409 COMPANY_DOMAIN_TAKEN`), `website`, `phone`, `industry`, `description`, `ownerId` (must be a member of the organization, else `422 OWNER_NOT_MEMBER`). Empty strings and `null` clear an optional field. Request bodies are strict allow-lists: `organizationId`, `id`, `version` and timestamps are rejected with `400`.

List query: `limit` (1-100, default 25), `cursor`, `sort` (`name` | `createdAt` | `updatedAt`, default `name`), `dir` (`asc` | `desc`; default `asc` for name, `desc` for dates), `ownerId`, `industry`, `archived` (`active` default | `archived` | `all`), `q` (case-insensitive name substring, at most 100 characters; `%`, `_` and `\` are literal). A cursor is only valid for the `sort` and `dir` it came from (`400` otherwise).

Writes are version-checked (D-044): send the `version` you read as `expectedVersion`. If somebody changed the record first, the answer is `409 VERSION_CONFLICT` and nothing is written; reload and retry. Archiving an already archived company (or unarchiving an active one) is an idempotent no-op that returns the current record. Companies use direct, RLS-protected writes with column-level grants rather than RPCs (D-043).

### Companies (web)

The companies screens live under `/app/companies` (D-047). Lists are Server Components driven by the URL, so every view is shareable and back/forward works:

- `/app/companies`: search (`q`), owner (`owner`, a member or `me`), industry (exact match), status (`archived`), sortable Name / Created / Updated headers (`sort`, `dir`) and keyset "Next page" (`cursor`; there is no page count). Below 768px the table becomes cards with a sort menu.
- `/app/companies/new`: create form (the owner defaults to you).
- `/app/companies/:companyId`: details, inline edit (sends only changed fields plus `expectedVersion`), and archive / unarchive behind a confirmation. If somebody else saved first, your edits stay on screen with a conflict message and a "Load latest version" button; nothing is overwritten.
- The company page also lists its first 10 active contacts (name, job title, email) with "View all" (`/app/contacts?companyId=...`) and "Add contact" (`/app/contacts/new?companyId=...`); if that fetch fails, only the section shows an error.

The contacts screens live under `/app/contacts` and follow the same patterns:

- `/app/contacts`: search (`q`, name or email), owner (`owner`), company (`companyId`, an async combobox), status (`archived`), sortable Name / Created / Updated headers and keyset paging. Rows show the email as `mailto:` and the company as a link (with an "Archived" badge when the company is archived).
- `/app/contacts/new`: create form with a type-to-search company picker. `?companyId=` preselects the company. A duplicate email (compared without regard to case) shows on the email field.
- `/app/contacts/:contactId`: details (`mailto:` and, for plain numbers, `tel:` links), inline edit with the same conflict handling as companies, and archive / unarchive behind a confirmation. Restoring a contact whose email is now used by an active contact explains that the email must change first.

The deals screens live under `/app/deals`:

- `/app/deals`: search (`q`), pipeline, stage (follows the chosen pipeline), status (Open / Won / Lost / All), owner, company and contact (async comboboxes), archive state, sortable Name / Value / Updated headers and keyset paging. The stage is shown read-only as a badge; stages change on the board. A "List | Board" switch in the header carries pipeline, owner and search across.
- `/app/deals/board`: the pipeline board (CRM-023), one column per stage of the chosen pipeline (default pipeline unless `pipelineId` says otherwise), filtered by owner (`owner=me|<id>`) and search (`q`). Each column shows the 50 most recently updated active deals and a "View all" link into the list when there are more. Move a deal by dragging its grip handle (mouse or touch; hold briefly on a touch screen), or with the **Move** button on the card, which opens a "Move to" menu of the other stages and is the path for keyboard and screen-reader users. Keyboard dragging also works: Tab to the grip handle, Space to lift, Left/Right to choose a stage, Space to drop, Escape to cancel. The card moves at once and reverts with a message if the API refuses (for example when someone else changed the deal first). A sales rep gets handles and menus only on their own deals.
- `/app/deals/new`: create form with pipeline, initial stage (first OPEN stage by default), company and primary contact pickers (the contact search starts inside the chosen company, with a toggle to search everywhere), owner (fixed to "Me" for sales reps) and expected close date. `?companyId=` / `?contactId=` preselect.
- `/app/deals/:dealId`: details, inline edit (sends only the changed fields plus `expectedVersion`; a stale save shows the conflict banner and keeps the input), archive / unarchive behind a confirmation. Reps can edit only deals they own; other deals show a note instead of the controls. The company and contact pages list their first 10 deals with "View all" and "Add deal".

**Activity timeline (CRM-027).** Deal, contact and company pages end with an "Activity" section (anchor `#activity`): a form to add a note or log a call, meeting or email, and the newest 20 entries grouped by day, with "Show older activity" / "Back to latest" links (`?activityCursor=`). Entries are append-only: a correction is a new note (D-065). Stage moves appear on the deal's timeline as "<name> moved the deal from X to Y", written by the same transaction as the move (D-063; stage moves made before CRM-026 were backfilled by a migration).

How links work (D-064): an entry is linked when it is written, so each timeline needs no fan-out query. Logging on a **deal** links the deal plus its current company and primary contact; on a **contact**, the contact plus its company; on a **company**, the company only. A company's timeline therefore shows what was logged on the company, its contacts and its deals, while a contact's shows its own entries and its deals' entries only where the contact was the deal's primary contact. Later re-linking a deal does not rewrite earlier entries. Stage-move entries link the deal only, so they appear on deal timelines.

Time zones (D-066): the server does not know the viewer's zone, so the server HTML shows times in UTC (`14:05 UTC`, day headings by UTC date). Right after hydration the timeline switches to the browser's zone ("Today" and "Yesterday" then follow the viewer). The "When" field is read in the browser's zone and converted to UTC before it is sent; leave it blank for now, and a time more than 5 minutes ahead is refused.

**Money display rule (D-053).** An amount is a decimal string from the API to the screen. It is formatted with `Intl.NumberFormat` given that string (`formatMoney` in `apps/web/features/deals/money.ts`), never through a JS number, so `"999999999999.99"` shows exactly as `$999,999,999,999.99`. The amount input is validated with the contracts `moneyAmountSchema`; typed grouping commas are stripped and the amount is padded to two decimals with string helpers only. The currency select lists ten common codes (UX only; the API accepts any three upper-case letters). A unit test forbids `parseFloat`, `Number(`, `toFixed` and similar in the deals UI.

**Client-side reads (D-049).** The browser never calls the API. The one client-interactive read so far, the company picker, uses TanStack Query against a read-only route handler: `GET /app/api/organizations/:orgId/companies/search?q=` (at most 20 active companies by name; answers only `{ items: [{ id, name, archived }] }` with `Cache-Control: private, no-store`; failures are `{ error: { code, requestId } }` with the same status). Mutations stay Server Actions. Future client reads follow this pattern; there is no generic proxy.

Editing and archiving need `companies.write`; the controls are hidden without it. The signed-in app has a sidebar (menu sheet below 1024px) with Companies and Settings.

### Contacts (API)

| Method and path                                          | Capability       | Description                                                                 |
| -------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------- |
| `GET /api/v1/organizations/:orgId/contacts`              | `contacts.read`  | Keyset-paginated list with sorting and filters (below)                      |
| `POST /api/v1/organizations/:orgId/contacts`             | `contacts.write` | Create; `201`. The caller owns the contact unless `ownerId` is given        |
| `GET /api/v1/organizations/:orgId/contacts/:contactId`   | `contacts.read`  | One contact; `404` if missing or in another organization                    |
| `PATCH /api/v1/organizations/:orgId/contacts/:contactId` | `contacts.write` | Partial update; body needs `expectedVersion`                                |
| `POST .../contacts/:contactId/archive` and `/unarchive`  | `contacts.write` | Body `{ expectedVersion }`; soft delete and restore (no hard delete exists) |

Fields (all optional except that one name is required): `firstName`, `lastName` (at least one non-blank, else `400`), `email`, `phone`, `jobTitle`, `notes`, `companyId`, `ownerId`. Responses add `fullName` and `company: { id, name, archived } | null`. The email is trimmed, keeps its casing, and must be unique among the organization's **active** contacts compared case-insensitively, else `409 CONTACT_EMAIL_TAKEN`; archived contacts do not block it, and unarchiving into a clash is the same `409` (D-048). A `companyId` that is not a company of this organization (another tenant's, or nonexistent) is `422 COMPANY_NOT_FOUND`; linking an archived company is allowed. `ownerId` must be a member (`422 OWNER_NOT_MEMBER`). Bodies are strict allow-lists: `normalizedEmail`, `fullName`, `organizationId`, `id`, `version` and timestamps are rejected with `400`. Deleting a company unlinks its contacts.

List query: `limit` (1-100, default 25), `cursor`, `sort` (`name` | `createdAt` | `updatedAt`, default `name`; `name` sorts by full name), `dir`, `companyId`, `ownerId`, `archived` (`active` default | `archived` | `all`), `q` (case-insensitive substring of the full name or email, at most 100 characters; `%`, `_` and `\` are literal). Versioning, archive idempotency and cursors work exactly as for companies.

### Activities (API)

An append-only log of interactions (D-061, D-062). No UI yet (CRM-027).

| Route                                          | Capability         | Notes                                                                         |
| ---------------------------------------------- | ------------------ | ----------------------------------------------------------------------------- |
| `GET /api/v1/organizations/:orgId/activities`  | `activities.read`  | Newest first, keyset paged; exactly one of `dealId`, `companyId`, `contactId` |
| `POST /api/v1/organizations/:orgId/activities` | `activities.write` | Log a `NOTE`, `CALL`, `MEETING` or `EMAIL`; `201`                             |

Create body (strict): `type`, `body` (1 to 10000 characters), optional `occurredAt` (ISO 8601 with offset; defaults to now, at most 5 minutes in the future) and at least one of `companyId`, `contactId`, `dealId`. `actorId`, `organizationId` and `metadata` are rejected with `400`, and so is `SYSTEM`: only the database writes those (a deal stage move adds one, with `body: null` and `metadata: { kind: "deal.stage_changed", fromStageId, toStageId, fromStageName, toStageName }`; completing a linked task adds one with `metadata: { kind: "task.completed", taskId, title }`). A link to a record that is not in the organization (another tenant's, or nonexistent) is `422 COMPANY_NOT_FOUND`, `CONTACT_NOT_FOUND` or `DEAL_NOT_FOUND`. The list takes `type`, `limit` (1 to 100, default 25) and `cursor`; filtering by none or by more than one owner returns `400`. A list shows only activities linked to that record; the web app links contact and deal entries to their company as well at write time (D-064), so no fan-out is needed. There is no edit or delete.

### Deals (API)

| Method and path                                    | Capability                             | Description                                                                       |
| -------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------- |
| `GET /api/v1/organizations/:orgId/deals`           | `deals.read.all`                       | Keyset-paginated list with sorting and filters (below)                            |
| `POST /api/v1/organizations/:orgId/deals`          | `deals.write.all` or `deals.write.own` | Create; `201`. The caller owns the deal unless `ownerId` is given                 |
| `GET /api/v1/organizations/:orgId/deals/:dealId`   | `deals.read.all`                       | One deal; `404` if missing or in another organization                             |
| `PATCH /api/v1/organizations/:orgId/deals/:dealId` | `deals.write.all` or `deals.write.own` | Partial update; body needs `expectedVersion`; cannot change the stage or pipeline |
| `POST .../deals/:dealId/move`                      | `deals.write.all` or `deals.write.own` | Body `{ stageId, expectedVersion }`; the only way to change the stage (below)     |
| `POST .../deals/:dealId/archive` and `/unarchive`  | `deals.write.all` or `deals.write.own` | Body `{ expectedVersion }`; soft delete and restore (no hard delete exists)       |

Fields: `name` (required), `description`, `value`, `currency`, `expectedCloseDate` (`YYYY-MM-DD`), `companyId`, `primaryContactId`, `ownerId`; create also takes `pipelineId` and `stageId`, which default to the organization's default pipeline and its first open stage (`422 PIPELINE_NOT_FOUND`, `422 STAGE_NOT_IN_PIPELINE`; a company, contact or owner outside the organization is `422 COMPANY_NOT_FOUND`, `CONTACT_NOT_FOUND` or `OWNER_NOT_MEMBER`). Responses embed `company`, `primaryContact`, `pipeline` and `stage`, plus `closedAt`, which the database sets while the deal sits in a won or lost stage. The stage changes only through the move endpoint added in CRM-024 (D-052); `pipelineId`, `stageId` and `closedAt` in a PATCH are `400`. Bodies are strict allow-lists.

**Moving a deal (CRM-024, D-057).** `POST .../deals/:dealId/move` with `{ stageId, expectedVersion }` returns the moved deal (`200`). One database transaction updates the stage, bumps `version`, sets or clears `closedAt` (won/lost stage), and writes a `deal_stage_history` row, an `audit_events` row and a `deal.stage_changed` outbox event, so either all of it happens or none. Errors: `409 VERSION_CONFLICT` (stale version, also when two moves race; exactly one wins), `409 DEAL_ARCHIVED`, `422 STAGE_NOT_IN_PIPELINE` (a stage of another pipeline or organization), `403 FORBIDDEN` (a sales rep on someone else's deal), `404` (unknown deal or not a member), `400` (extra keys or a bad uuid). Moving to the stage the deal is already in is an idempotent no-op (no new version or rows) once the version matches.

**Money is a decimal string, never a number (D-053).** `value` is sent and returned as text with up to two decimals (`"1250.5"` is stored and returned as `"1250.50"`; the largest amount is `"999999999999.99"`). Exponents, signs, leading zeros, a third decimal and JSON numbers are `400` ("Enter an amount like 1250 or 1250.50"). Clients must keep it a string; the API never converts it to a floating-point number, and totals are computed in SQL.

**Own vs all (D-054).** Everyone in the organization can read every deal. Owners, admins and managers (`deals.write.all`) can change any deal; a sales rep (`deals.write.own`) only deals they own: another rep's deal is `403 FORBIDDEN`, as is creating a deal for someone else, leaving it unowned, or handing their own deal to someone else. Row-level security repeats the rule.

List query: `limit` (1-100, default 25), `cursor`, `sort` (`name` | `createdAt` | `updatedAt` | `value`, default `createdAt`; `value` sorts numerically), `dir`, `pipelineId`, `stageId`, `status` (`open` | `won` | `lost` | `all`, default `all`, by stage type), `ownerId`, `companyId`, `contactId` (the primary contact), `archived` (`active` default | `archived` | `all`), `q` (substring of the name; `%`, `_` and `\` are literal). A cursor is only valid for the `sort`/`dir` it came from (`400` otherwise). Stale edits get `409 VERSION_CONFLICT` (the plan's `DEAL_VERSION_CONFLICT` example maps to it).

### Tasks (API)

Follow-up work assigned to a member (CRM-028, D-067 to D-069). No UI yet (CRM-029).

| Method and path                                    | Capability                             | Description                                                                     |
| -------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------- |
| `GET /api/v1/organizations/:orgId/tasks`           | `tasks.read.all`                       | Keyset-paginated list with sorting and filters (below)                          |
| `POST /api/v1/organizations/:orgId/tasks`          | `tasks.write.all` or `tasks.write.own` | Create; `201`. Assigned to the caller unless `assignedTo` is given              |
| `GET /api/v1/organizations/:orgId/tasks/:taskId`   | `tasks.read.all`                       | One task; `404` if missing or in another organization                           |
| `PATCH /api/v1/organizations/:orgId/tasks/:taskId` | `tasks.write.all` or `tasks.write.own` | Partial update; body needs `expectedVersion`; cannot change the status          |
| `POST .../tasks/:taskId/complete` and `/reopen`    | `tasks.write.all` or `tasks.write.own` | Body `{ expectedVersion }`; the only way to change the status (below)           |
| `POST .../tasks/:taskId/archive` and `/unarchive`  | `tasks.write.all` or `tasks.write.own` | Body `{ expectedVersion }`; archive is how a task is cancelled (no hard delete) |

Fields: `title` (required, 1 to 200 characters), `description` (up to 5000), `priority` (`LOW` | `MEDIUM` default | `HIGH`), `dueAt` (ISO 8601 with offset, or `null`; the past is allowed), `assignedTo`, `companyId`, `contactId`, `dealId` (all optional; a task may stand alone). Responses add `status` (`OPEN` | `COMPLETED`), `completedAt`, `createdBy`, `version` and embedded `company`, `contact` (`fullName`) and `deal` objects `{ id, name, archived }`. A link outside the organization is `422 COMPANY_NOT_FOUND`, `CONTACT_NOT_FOUND` or `DEAL_NOT_FOUND`; an assignee who is not a member is `422 ASSIGNEE_NOT_MEMBER`. Bodies are strict allow-lists: `status`, `completedAt`, `createdBy`, `organizationId`, `version` and timestamps are `400`.

**Completing and reopening (D-068).** `POST .../complete` sets `status: COMPLETED` and `completedAt`, and in the same transaction writes an `audit_events` row (`task.completed`) and, when the task links to a company, contact or deal, a SYSTEM activity on those records with `metadata: { kind: "task.completed", taskId, title }` (the title as it was then), so the completion shows on their timelines. `POST .../reopen` clears both and writes a `task.reopened` audit row only. Errors: `409 VERSION_CONFLICT` (stale version; of two racing completions exactly one wins), `409 TASK_ARCHIVED`, `403 FORBIDDEN`, `404`. Completing a completed task, or reopening an open one, is a no-op (no new version or rows) once the version matches.

**Own vs all (D-069).** Everyone reads every task. Owners, admins and managers (`tasks.write.all`) change any task; a sales rep (`tasks.write.own`) only tasks assigned to them: creating a task for someone else or for nobody, changing or completing a colleague's task, or handing their own away is `403 FORBIDDEN`. Row-level security and the complete/reopen functions repeat the rule.

List query: `limit` (1-100, default 25), `cursor`, `sort` (`dueAt` default | `createdAt` | `updatedAt`), `dir` (default `asc` for `dueAt`, else `desc`), `assignedTo` (`me` | `unassigned` | a member id), `status` (`open` default | `completed` | `all`), `archived` (`active` default | `archived` | `all`), `dueBefore` (exclusive) and `dueAfter` (inclusive) as ISO instants, `overdue=true` (open tasks due before now), `companyId`, `contactId`, `dealId`, `q` (substring of the title; `%`, `_` and `\` are literal). Sorting by `dueAt` puts undated tasks last in both directions. A cursor is only valid for the `sort`/`dir` it came from (`400` otherwise).

### CSV imports (API)

A contact CSV upload becomes an `import_jobs` row, a private object in the `crm-imports` bucket and an `import.contacts` queue job (CRM-040, D-081). The worker that parses it arrives in CRM-041.

| Method and path                                      | Capability      | Description                                                                                    |
| ---------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------- |
| `POST /api/v1/organizations/:orgId/imports`          | `imports.write` | `multipart/form-data`, field `file`; `201` with the job. At most 10 MB, `.csv`, CSV MIME types |
| `GET /api/v1/organizations/:orgId/imports`           | `imports.read`  | Newest first, keyset paginated (`limit`, `cursor`)                                             |
| `GET /api/v1/organizations/:orgId/imports/:importId` | `imports.read`  | One job; `404` if missing or in another organization                                           |

The record is created first, then the file is uploaded to `<organizationId>/imports/<importId>/source.csv` with the caller's JWT (the Storage policies in CRM-039 apply a second tenant check), then the job is enqueued with the full envelope (`jobId` is the import id, so a redelivery is idempotent). If the upload or the enqueue fails, the API marks the job `FAILED` through `fail_import_job` and answers `502 IMPORT_START_FAILED`, so there is no PENDING job with no file and no work. Validation happens before anything is stored: extension, MIME type, non-empty content and NUL-free bytes; multer enforces the 10 MB limit before the handler runs (`413 PAYLOAD_TOO_LARGE`), and the rest answers `400 IMPORT_FILE_INVALID`. The display filename is sanitized (last path segment, control characters removed, 200 characters); the storage key never includes it.

A job is `{ id, organizationId, createdBy, filename, status, totalRows, processedRows, successfulRows, failedRows, rejectPath, error, createdAt, startedAt, completedAt }`. `status` moves `PENDING` (queued) → `PROCESSING` (running) → `COMPLETED` or `FAILED`; the counters and timestamps are the worker's (CRM-045) and are never client-writable. While streaming, `processedRows`, `successfulRows` and `failedRows` are updated every 500 processed rows, so polling `GET .../imports/:id` shows live progress; `totalRows` and `completedAt` are fixed when the job reaches `COMPLETED`. `rejectPath` is the private path of `rejected-rows.csv` once one exists (CRM-046).

**Streaming parser (CRM-041).** The worker downloads the object through a short-lived signed URL and parses it with `csv-parse` in stream mode, row by row — it never holds the file or the row list in memory (measured: a ~9 MB file of 136,000 unique rows retains +0.8 MiB after an explicit GC, and a synthetic 20 MB stream adds none; the pre-GC peak is V8 heap growth, not retention — see `PROGRESS.md` D-083 and D-084). Header cells are case-insensitive and ignore `_`, `-` and extra spaces; the accepted spellings are:

| Canonical column | Aliases                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| `firstName`      | `first_name`, `firstname`, `first name`, `given name`, `given_name`                                 |
| `lastName`       | `last_name`, `lastname`, `last name`, `surname`, `family name`, `family_name`                       |
| `email`          | `email`, `e-mail`, `email address`, `email_address`, `mail`                                         |
| `phone`          | `phone`, `phone number`, `phone_number`, `telephone`, `tel`, `mobile`                               |
| `jobTitle`       | `job_title`, `jobtitle`, `job title`, `title`, `position`, `role`                                   |
| `companyName`    | `company_name`, `companyname`, `company name`, `company`, `organization`, `organisation`, `account` |

Unknown columns are ignored; a header with none of these or a duplicate canonical column is an error. A malformed file (unclosed quote, inconsistent column count, empty file) marks the job `FAILED` with a message naming the line and is not retried. Until persistence lands (CRM-042 to CRM-044), a parsed job stays `PROCESSING` with `totalRows`/`processedRows` set.

**Row validation (CRM-042).** Every data row is normalised and validated independently with the same field schemas as the contacts API: names are trimmed (at most 100 characters, at least one present), the email is required, trimmed, format-checked and lowercased (imports need a duplicate/idempotency key), the phone is compacted to `+`/digits when it consists only of phone formatting, the job title is at most 150 characters and the company name at most 200. An invalid row is counted in `failedRows` with the reasons collected (the reject report in CRM-046 names the row and the reasons); it never fails the whole import. A header row with no data, or an empty file, is handled by the parser (`0` rows versus a clear error).

**Persistence (CRM-044).** Accepted rows are written per 500-row batch by one `insert_import_contacts` RPC, never one round trip per row. Companies resolve by case-insensitive name among **active** companies (an archived one is ignored): exactly one match is linked, zero creates one unowned company, and several matches link the oldest — documented so a repeated import converges instead of piling up companies. Contacts insert with `on conflict` against the active-email unique index, so a retried batch inserts nothing new and reports those rows as skipped; `successfulRows` advances by the real inserts only. The job stays `PROCESSING` until the reject report exists (CRM-046).

**Web screens (CRM-047).** `/app/imports` lists imports with status badges, counters and keyset paging; `/app/imports/new` has a labelled CSV picker with an immediate size/extension/MIME pre-check (the API repeats every rule); `/app/imports/:id` polls a read-only BFF route every two seconds while the job is queued or running (TanStack Query, D-049), refreshes into the final result, and offers the 60-second reject-report download through a Server Action. The browser still never calls the API or Supabase directly.

**Reject report (CRM-046).** Every rejected row (invalid or duplicate) is streamed to `<organizationId>/imports/<importId>/rejected-rows.csv` while the import runs — the upload starts with the first reject, so an import with none creates no object. Columns: `row` (file line), `reason`, `first_name`, `last_name`, `email`, `phone`, `job_title`, `company_name`. Cells whose first character is `=`, `+`, `-`, `@`, a tab or a carriage return get a leading `'` before CSV quoting, which defuses spreadsheet formula injection (plan §32). The report is private: only members can ask the API for a signed 60-second URL, and the job's `rejectPath` is fixed when it completes.

**Duplicates (CRM-043).** A row is a duplicate when its normalized (lowercased) email is already in the file — the first valid occurrence wins — or belongs to an **active** contact of the same organization, exactly matching the contacts API's uniqueness rule (an archived contact never blocks). One `find_import_duplicates` lookup per 500-row batch keeps this off the per-row path; duplicates are counted in `failedRows` with the reason `duplicate email` and are never written or overwritten.

### Pipelines (API)

| Method and path                                          | Capability          | Description                                                                         |
| -------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------- |
| `GET /api/v1/organizations/:orgId/pipelines`             | `organization.read` | Keyset-paginated (`limit` 1-100, `cursor`), ordered by name; each embeds its stages |
| `GET /api/v1/organizations/:orgId/pipelines/:pipelineId` | `organization.read` | One pipeline; `404` if missing or in another organization                           |

A pipeline is `{ id, name, isDefault, stages: [{ id, name, position, type }] }`, with stages ordered by `position` and `type` one of `OPEN`, `WON`, `LOST`. Every organization gets one default "Sales pipeline" from `create_organization` (D-002) with the stages Lead, Qualified, Proposal, Negotiation (open), Won and Lost. Pipelines are read-only for clients (D-050): there are no write endpoints yet. The database guarantees exactly one default pipeline per organization (D-051).

### Automations (API)

Deal-stage automation rules (CRM-049, D-090). Every route requires `automations.manage` (OWNER/ADMIN); managers, reps and outsiders are denied by the capability guard, and RLS repeats the rule.

| Method and path                                        | Description                                                                                     |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `GET /api/v1/organizations/:orgId/automations`         | Newest-first keyset list (`limit`, `cursor`)                                                    |
| `POST /api/v1/organizations/:orgId/automations`        | Create; `201`. `conditions` (1-5, AND) and `actions` (1-5) are strict Zod objects               |
| `GET /api/v1/organizations/:orgId/automations/:ruleId` | One rule; `404` if missing or in another organization                                           |
| `PATCH .../automations/:ruleId`                        | Partial update; body needs `expectedVersion`; stale → `409 VERSION_CONFLICT`                    |
| `POST .../automations/:ruleId/enable` and `/disable`   | Body `{ expectedVersion }`; idempotent when the rule is already in that state (no version bump) |
| `DELETE .../automations/:ruleId`                       | `204`; hard delete of configuration, executions cascade                                         |

A rule is `{ id, organizationId, name, enabled, triggerType: 'deal.stage_changed', conditions, actions, createdBy, version, createdAt, updatedAt }`. Conditions: `{ field: 'stage', operator: 'equals', value: <stageId> }` (the stage the deal moved **to**) and `{ field: 'value', operator: 'gt' | 'gte', value: <decimal string> }`. Actions: `{ type: 'create_task', title, description?, assignee: 'deal_owner' | 'rule_creator', priority, dueInDays }`; defaults are `rule_creator`, `MEDIUM`, 3 days. The database repeats the payload rules in a CHECK constraints, so invalid JSON is refused even by a direct write.

**Execution (CRM-051–053, D-092–D-094).** The worker evaluates enabled rules on each `deal.stage_changed` and records one PENDING execution per match, then claims each execution exactly once: performing its actions and marking COMPLETED happens in a single `execute_automation_actions` transaction, so redeliveries and concurrent sweeps can never create a duplicate task. Assignees resolve at execution time — `deal_owner` is the deal's current owner, `rule_creator` is the rule's creator — and either may be null (unowned deal, deleted creator), leaving the task unassigned. Every automation-created task links the triggering deal and arrives with a `task.created` audit row and a SYSTEM timeline activity (actor: the rule creator) in the same transaction.

**Web screens (CRM-050).** `/app/automations` lists rules with a plain-language summary, an enabled/disabled badge and per-rule Enable/Disable and Delete (confirmation); `/app/automations/new` and `/app/automations/:ruleId` share one form for WHEN (deal stage change), IF (optional stage and value threshold, at least one) and THEN (create_task title, description, assignee, priority, due days). The Automations navigation item and all controls are hidden without `automations.manage`; managers who open the URL get an access panel. Saves are version-checked (a stale edit explains the conflict and offers a reload) and deletion redirects with a status message.

### OpenAPI

`GET /api/v1/docs` serves an OpenAPI 3.1 document (JSON) generated from the `@atlas/contracts` Zod schemas (D-045), with bearer auth, Problem Details for every error status and an `x-required-capability` per operation. It needs no token and answers `404` when `NODE_ENV=production`. The routes are listed in `apps/api/src/openapi/registry.ts`; a test fails if that list and the real routes ever differ.

## Configuration

Each app validates its environment at startup through `@atlas/config` (Zod). If anything is missing or malformed, the process prints every offending variable by **name and reason** (never the value, since values may be secrets) and exits with code 1 before doing any work. `next build` fails the same way when a `NEXT_PUBLIC_*` variable is missing.

Quick start for local development:

```bash
pnpm infra:start && pnpm env:local
```

`pnpm env:local` reads `supabase status` and writes `apps/api/.env`, `apps/worker/.env` and `apps/web/.env.local` with the local Supabase URL and keys, `REDIS_URL=redis://localhost:6379`, and the defaults. It refuses to overwrite existing files unless you pass `--force` (`pnpm env:local --force`). These files are gitignored and must never be committed. Each app also has a committed `.env.example` with a one-line explanation per variable.

Precedence: variables already set in the real environment win over the `.env` file (verified by a unit test), so `API_PORT=4100 pnpm --filter @atlas/api start` overrides the file. Blank values count as unset. Next.js loads `apps/web/.env.local` itself.

`apps/api` (`.env`):

| Variable                   | Required | Default                 | Meaning                                                |
| -------------------------- | -------- | ----------------------- | ------------------------------------------------------ |
| `NODE_ENV`                 | no       | `development`           | `development`, `test` or `production`                  |
| `API_PORT`                 | no       | `4000`                  | Listen port (1-65535)                                  |
| `LOG_LEVEL`                | no       | `info`                  | `fatal`, `error`, `warn`, `info`, `debug` or `trace`   |
| `WEB_ORIGIN`               | no       | `http://localhost:3000` | Browser origin allowed by CORS (enforced from CRM-057) |
| `SUPABASE_URL`             | yes      |                         | Supabase API URL (http or https)                       |
| `SUPABASE_PUBLISHABLE_KEY` | yes      |                         | Publishable key; RLS applies via the caller's JWT      |

`apps/worker` (`.env`):

| Variable                    | Required | Default       | Meaning                                                                     |
| --------------------------- | -------- | ------------- | --------------------------------------------------------------------------- |
| `NODE_ENV`                  | no       | `development` | `development`, `test` or `production`                                       |
| `LOG_LEVEL`                 | no       | `info`        | Same levels as the API                                                      |
| `REDIS_URL`                 | yes      |               | `redis://` or `rediss://` URL                                               |
| `SUPABASE_URL`              | yes      |               | Supabase API URL                                                            |
| `SUPABASE_SERVICE_ROLE_KEY` | yes      |               | **Secret.** Bypasses RLS; worker only (D-009); never in the web app or logs |

`apps/web` (`.env.local`). All of these are public: Next.js inlines them into the browser bundle at build time, so they must be set when you run `next build`, and they must never hold a secret.

| Variable                               | Required | Default                 | Meaning                   |
| -------------------------------------- | -------- | ----------------------- | ------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | yes      |                         | Supabase API URL          |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | yes      |                         | Supabase publishable key  |
| `NEXT_PUBLIC_API_URL`                  | no       | `http://localhost:4000` | Base URL of the Atlas API |

The web app has no server-side secrets. `apps/web/lib/env.ts` reads each `NEXT_PUBLIC_*` variable literally (`process.env.NEXT_PUBLIC_X`), because Next.js only inlines variables it can see referenced by name; passing `process.env` as a whole would leave them empty in the browser.

## Documentation

- [AGENTS.md](AGENTS.md): operating manual, conventions, commands, definition of done.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to contribute (workflow, commits, pull requests).
- [PROGRESS.md](PROGRESS.md): current state, next issue, recorded decisions.
- [docs/security/rls-audit.md](docs/security/rls-audit.md): RLS state of every table.
- [docs/implementation-plan.md](docs/implementation-plan.md): the full specification.

## License

TBD.
