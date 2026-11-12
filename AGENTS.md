# AGENTS.md — Atlas CRM

Operating manual for autonomous coding agents (and humans) working on this repository.

**Read order at the start of every session:**

1. `AGENTS.md` (this file): rules, conventions, definition of done.
2. `PROGRESS.md`: current state, next issue, recorded decisions, known issues.
3. `docs/implementation-plan.md`: the full specification. Read the section for your issue (§52) and every section it touches.

Precedence when documents disagree:

- **Scope** (what to build): `docs/implementation-plan.md`.
- **Process, rules, sequencing adjustments**: `AGENTS.md`.
- **Decisions made during the build**: `PROGRESS.md` → Architectural Decisions (and `docs/adr/` once they exist).

Write any deviation from the plan down in `PROGRESS.md` before or with the commit that introduces it.

## 0. Agent runtime

- **Claude Code**: follow §2 roles as written (supervisor + fresh `atlas-coder` / `atlas-tester` subagents per issue from `.claude/agents/`, Sonnet models) and §12 attribution as written.
- **OpenCode + Muse Spark 1.3 Contributor**: this model is cheap, so do **not** spawn subagents for role separation. Work single-agent inline: you perform the supervisor, coder, and tester phases yourself in one session. Ignore `.claude/agents/` definitions and any `model: sonnet` routing. Use parallel tool calls for exploration instead of delegating to `explore`/`general` subagents unless the task is independently parallelizable. All technical rules (§3–§11), verification commands (§5), definition of done (§13), and prohibited shortcuts (§14) still apply unchanged. Attribution follows the OpenCode variant in §12.

---

## 1. Product goal

Atlas CRM is a multi-tenant B2B CRM for small sales teams: organizations, members and roles, companies, contacts, deals in pipelines, tasks, activities, search, CSV import, dashboards, simple automations, and audit history.

It is a **software-engineering portfolio project**. The CRM is the vehicle; the real product is the engineering story: tenant isolation via RBAC + RLS, atomic multi-table transactions, optimistic concurrency, the transactional outbox, idempotent workers, observability, and layered tests. When choosing between "quick" and "demonstrably correct", choose demonstrably correct.

Non-goals (do not build): email inbox, calendar sync, SMS/WhatsApp, invoicing, custom report builders, arbitrary custom fields, AI features, microservices, Kubernetes, event sourcing, GraphQL, mobile apps, multi-region.

---

## 2. Roles and working loop

Work is tracked as GitHub issues in `daremau/atlas-crm`, where issue **#N is CRM-N** (for example #24 is CRM-024). Issues belong to milestones M0–M4 and carry `area:*` labels. `needs-human` marks external blockers.

There are three roles. The coder and tester are reusable Claude Code subagent definitions in `.claude/agents/` (`atlas-coder`, `atlas-tester`; both run Sonnet). Each issue gets a **fresh** coder; fix rounds on a PR go back to the same one. The supervisor's procedure is in [`docs/process/supervisor-playbook.md`](docs/process/supervisor-playbook.md). Under OpenCode + Muse Spark 1.3 Contributor, the three roles are phases of one session, not separate agents: plan the issue (supervisor phase), implement it (coder phase), then self-review against the plan and AGENTS.md plus run the tester checklist yourself (tester phase).

- **Supervisor**: picks the next issue and posts a detailed **implementation plan** as an issue comment. The plan lists files, schema, endpoints, tests and verification commands. The supervisor then hands the issue to a coder, reviews the PR against the plan and AGENTS.md, has the tester run a QA pass on UI-affecting PRs, requests fixes or fixes small things itself, and squash-merges.
- **Coder**: implements **one issue** from the supervisor's plan:
  1. `git checkout main && git pull`, then `git checkout -b crm-NNN-short-slug`.
  2. Implement the plan. If the plan is wrong, impossible, or needs a significant deviation, make the smallest sensible choice, keep going, and list it under **Deviations** in the PR. Never silently skip a plan item.
  3. Run the verification commands from the plan, at minimum §5's minimum set, and fix failures.
  4. Update docs and `PROGRESS.md`: tick the issue, update the Next line, and add any decisions.
  5. Commit (§12), push the branch, and open a PR with `gh pr create`. The body has: `Closes #N`, a summary, a verification section with the commands run and their results, and Deviations / Open questions.
  6. **Do not merge.** Report the PR URL plus anything unverified.
- **Tester**: exercises the running app in a real headless browser. It never edits product code.
  - **When:** on every PR that touches `apps/web` or user-visible API behavior, after the supervisor's code review passes and before merge. Also once per milestone as an acceptance pass over the plan §60 journeys that exist so far.
  - **Setup:** check out the PR branch, then run `pnpm install`, `pnpm infra:start`, `pnpm db:reset` and `pnpm dev` once those commands exist. Use the QA harness at `/home/darem/dev/upwork/atlas-qa`, which is outside this repo; see its README.
  - **Covers:** the PR's use cases end to end (happy path plus validation errors, empty, loading and error states, permission denials); responsiveness at 390 / 768 / 1440 px (no horizontal scroll, nothing clipped or overlapping, usable controls); keyboard-only operation and visible focus; serious and critical axe violations; console errors and 5xx responses.
  - **Output:** a PR comment titled `QA report`. It contains a PASS/FAIL verdict and a findings table (severity, viewport, steps to reproduce, expected vs actual, local screenshot path). Defects that block the PR's acceptance criteria → FAIL, and the coder fixes them. Defects outside the PR's scope → a new issue labeled `bug` + `qa`.

The general loop below applies to whoever is implementing:

```text
1. Read AGENTS.md and PROGRESS.md.
2. Inspect the repo: git status, git log --oneline -20, the relevant code.
   If PROGRESS.md disagrees with the repo, trust the repo and fix PROGRESS.md.
3. Take the issue under "Next" in PROGRESS.md (normally the lowest-numbered
   unchecked, unblocked issue). Move it to "In Progress".
4. Read the GitHub issue (`gh issue view N --comments`), including the
   supervisor's implementation plan. Read its spec in
   docs/implementation-plan.md §52, the sections it touches, and §6
   "Plan adjustments" in this file.
5. Implement the smallest coherent change that satisfies the issue.
6. Verify: relevant tests, then lint, typecheck, build (see §5).
7. Update affected docs (README, docs/*, .env.example, this file if a
   command or convention changed).
8. Update PROGRESS.md: check the issue off, set the next one, and record any
   decisions or known issues.
9. Commit (see §12), push the branch, open a PR.
10. Continue to the next issue without asking.
```

**Stop and ask a human only for genuine external blockers:** cloud credentials, DNS, billing, OAuth secrets, repository permissions, or a change that would contradict the plan's scope. Record the blocker under "Blocked" in `PROGRESS.md`, then continue with the next unblocked issue if one exists.

If you **cannot run a verification step**, for example because Docker is down or a local service will not start, the issue is not done. Leave it unchecked, describe exactly what is unverified in `PROGRESS.md`, and say so in your session summary. Never report unverified work as complete.

---

## 3. Architecture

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

Responsibilities:

| Layer         | Owns                                                                                                                 | Must not                                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `apps/web`    | Rendering, forms, client validation (UX only), optimistic UI, session cookies via `@supabase/ssr`                    | Hold business rules, call Postgres tables directly for CRM data, see the service-role key          |
| `apps/api`    | AuthN verification, org membership, capabilities, Zod validation, domain rules, Problem Details, logs/traces         | Trust client-supplied org IDs, owner IDs, or versions without checks; bypass RLS for user requests |
| Postgres RPC  | Atomic multi-table writes, such as `move_deal_to_stage`, `create_organization`, `accept_invitation`, `complete_task` | Become a dumping ground for logic that doesn't need atomicity                                      |
| `apps/worker` | Async jobs: import, outbox consumption, automation, maintenance                                                      | Run a query without an explicit `organization_id` scope                                            |

It is a modular monolith: one API process, one worker process, with clear module boundaries. The queue sits behind a `JobQueue` interface; BullMQ is the first adapter.

---

## 4. Repository structure

```text
apps/web        Next.js app (app/, components/, features/<domain>/, hooks/, lib/, tests/)
apps/api        NestJS app; one module per domain under src/<domain>/, shared in src/common/
apps/worker     Worker; src/jobs, src/events, src/imports, src/automation
packages/contracts          Zod schemas, DTO types, error codes, capability map, event & job contracts
packages/database-types     Generated Supabase types (never hand-edit)
packages/config             Typed env loading/validation (fail fast)
packages/logger             Pino setup + redaction
packages/testing            Test helpers: create users/orgs, signed-in clients, factories
packages/typescript-config  Shared tsconfig bases
packages/eslint-config      Shared ESLint config
supabase/       config.toml, migrations/, seed.sql
docs/           implementation-plan.md, architecture, database, security, ... , adr/
infrastructure/ docker/, otel/, monitoring/
```

Inside a NestJS domain module: **controller** (HTTP only) → **service** (application/domain logic) → **repository** (all Supabase calls). Controllers never touch Supabase directly. Services never build HTTP responses.

---

## 5. Commands

Target root commands, from plan §59. Each one becomes real in the issue noted. Until then it does not exist; don't fake it with a no-op script. **Status** reflects the root `package.json` scripts as of CRM-005: ✅ available means it exists and works; ⏳ planned means it does not exist yet. Update the Status column in the issue that introduces a command.

| Command                             | Purpose                                                                                      | Introduced                        | Status       |
| ----------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------- | ------------ |
| `pnpm install`                      | Install workspace                                                                            | CRM-001                           | ✅ available |
| `pnpm dev`                          | Run web + api + worker                                                                       | CRM-003                           | ✅ available |
| `pnpm build`                        | Build everything (Turborepo)                                                                 | CRM-001                           | ✅ available |
| `pnpm lint`                         | ESLint                                                                                       | CRM-001                           | ✅ available |
| `pnpm format` / `pnpm format:check` | Prettier write / check                                                                       | CRM-001                           | ✅ available |
| `pnpm typecheck`                    | `tsc --noEmit` everywhere                                                                    | CRM-001                           | ✅ available |
| `pnpm test` / `test:unit`           | Vitest unit tests                                                                            | CRM-005                           | ✅ available |
| `pnpm test:coverage`                | V8 coverage report (text + HTML); report-only, runs in CI (CRM-067)                          | CRM-067                           | ✅ available |
| `pnpm test:integration`             | Against local Supabase + Redis; runs in CI (CRM-015)                                         | CRM-010 (tenant harness: CRM-015) | ✅ available |
| `pnpm test:e2e`                     | Playwright (full suite in CI against the local stack; `E2E_PROD=1` serves production builds) | CRM-073 (smoke since CRM-009)     | ✅ available |
| `pnpm infra:start` / `infra:stop`   | Supabase local + Redis (Docker Compose)                                                      | CRM-004                           | ✅ available |
| `pnpm env:local`                    | Write per-app `.env` files from local Supabase                                               | CRM-005                           | ✅ available |
| `pnpm db:start` / `db:stop`         | Supabase local only                                                                          | CRM-007                           | ✅ available |
| `pnpm db:reset`                     | Recreate DB from migrations + seed                                                           | CRM-007                           | ✅ available |
| `pnpm db:migrate`                   | Apply pending migrations                                                                     | CRM-007                           | ✅ available |
| `pnpm db:new <name>`                | Create a new migration file                                                                  | CRM-007                           | ✅ available |
| `pnpm db:lint`                      | Lint SQL functions (warnings fail)                                                           | CRM-007                           | ✅ available |
| `pnpm db:test`                      | pgTAP tests (`supabase test db`); runs in CI                                                 | CRM-008                           | ✅ available |
| `pnpm db:types`                     | Regenerate `packages/database-types`                                                         | CRM-007                           | ✅ available |
| `pnpm seed`                         | Alias of `db:reset` (CLI has no seed-only cmd)                                               | CRM-087 (basic seed in CRM-007)   | ✅ available |

Minimum verification before every commit: `pnpm lint && pnpm typecheck && pnpm test:unit && pnpm build`. Add `pnpm test:integration` for any change touching migrations, RLS, RPC functions, repositories, guards, or the worker.

The Supabase CLI is a root devDependency (`supabase` npm package), always invoked through pnpm scripts or `pnpm exec supabase …`. Don't assume a global install.

---

## 6. Plan adjustments (binding)

The plan's issue order has a few dependency gaps. Follow these rules. Each one is also recorded in `PROGRESS.md` → Architectural Decisions.

1. **RLS ships with every table.** Every migration that creates a tenant table enables RLS and adds its policies in the same migration. CRM-015 builds the shared cross-tenant test harness and audits what exists; it is not where RLS first appears.
2. **Organization creation is atomic.** `create_organization()` RPC inserts the organization and the creator's OWNER membership in one transaction. From CRM-020 onward it also creates the default pipeline and its stages (Lead, Qualified, Proposal, Negotiation, Won, Lost). Default stages are not only seed data.
3. **Request IDs and logging start in CRM-010.** Problem Details responses need `requestId`, so a minimal request-ID middleware (`X-Request-ID`, generated if absent) and Pino logger land with API authentication. CRM-061/062 later extend propagation to DB, outbox, queue, and worker.
4. **`audit_events` and `outbox_events` tables are created in CRM-024**, because the stage-move RPC writes to them. CRM-033 adds audit coverage and the read API/UI. CRM-035 adds the dispatcher and publishing states.
5. **`GET /health/live` exists from CRM-003.** Readiness checks come in CRM-065.
6. **Problem Details + error-code registry land in CRM-010** (`packages/contracts`). Every later error uses them.
7. **Verify versions at CRM-001.** The plan names Next.js 16.3.x, React 19, NestJS 12, and Tailwind 4.3. Check them with `pnpm view <pkg> version` / `dist-tags` and use the latest stable, patched release of each. If a named major or minor does not exist, use the latest stable one and record that in PROGRESS.md. Don't guess version numbers.

---

## 7. Database conventions

- **Migrations**: `supabase/migrations/`, created with `pnpm db:new <snake_case_name>`. Once a migration is committed, never edit it; add a new one. `pnpm db:reset` must always succeed from an empty database.
- **Generated types**: after every schema change run `pnpm db:types` and commit the result in the same commit.
- **Keys and time**: `uuid` primary keys (`default gen_random_uuid()`), every timestamp `timestamptz`, `created_at default now()`, `updated_at` maintained by a shared trigger.
- **Tenant columns**: every organization-owned table has `organization_id uuid not null references organizations(id) on delete cascade`, and indexes begin with `organization_id`.
- **Tenant-consistent foreign keys**: parent tables expose `unique (organization_id, id)`. Child tables reference them with composite FKs, for example `foreign key (organization_id, company_id) references companies (organization_id, id)`. Then a row cannot point at another tenant's row, even if application code is wrong.
- **Constraints over app checks**: use `not null`, `check`, `unique`, and FKs with an explicit `on delete` behavior. Use `text` + `check (col in (...))` for enumerations (`role`, `stage type`, `activity type`, `task status/priority`, `import status`). Mirror the values as Zod enums in `packages/contracts`.
- **Money**: `numeric(14,2)` plus `currency char(3)` with a check. Never use floats. In API contracts, money is a decimal **string**. Never do JS `number` arithmetic on money. Aggregates are computed in SQL.
- **Soft delete**: `archived_at timestamptz` where the plan specifies it. List queries exclude archived rows by default.
- **Optimistic concurrency**: `deals.version integer not null default 1`. Every mutating write increments it and checks `where id = $1 and version = $expected`.
- **RPC functions** (callable through PostgREST):
  - `security invoker` by default, so RLS applies to the calling user.
  - Use `security definer` only when unavoidable, for example invitation acceptance before membership exists. It then needs an explicit authorization check inside, `set search_path = ''`, fully qualified names, and a comment justifying it.
  - Always `set search_path = ''` and schema-qualify everything.
  - Raise domain errors with a stable code in the message, for example `raise exception 'DEAL_VERSION_CONFLICT' using errcode = 'P0001'`. The API maps these codes to Problem Details. Never let raw Postgres errors reach clients.
  - `revoke execute … from public, anon`; grant only to `authenticated` (or `service_role` for worker-only functions).
- **Least-privilege grants**: revoke defaults from `anon`/`authenticated`, grant only the needed commands, and use column-level `update` grants for user-editable columns.
- **RLS**:
  - Enable it on every table in `public`, with no exceptions. Lookup tables are read-only through policy.
  - Membership checks go through helper functions in a non-exposed `private` schema, for example `private.is_org_member(org_id uuid)` and `private.has_org_role(org_id uuid, roles text[])`. Make them `stable security definer set search_path = ''` to avoid recursive policies on `organization_members`.
  - Write `(select auth.uid())`, not bare `auth.uid()`, in policies so it is evaluated once per statement.
  - Write separate policies per command (`select`, `insert`, `update`, `delete`), with `with check` on insert/update.
  - `audit_events` is append-only: no update/delete policies, and RPCs are the only writers.

---

## 8. Supabase clients and credentials

| Client              | Where                                                                                                  | Key                                                      | RLS                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- | --------------------------------------------------- |
| Browser/SSR client  | `apps/web`                                                                                             | publishable key only                                     | yes; used for **auth/session only**, not CRM data   |
| User-scoped client  | `apps/api`, created per request                                                                        | publishable key + caller's `Authorization: Bearer <jwt>` | yes; **default for every user-initiated operation** |
| Service-role client | `apps/worker`; in `apps/api` only for modules listed in PROGRESS.md decisions (e.g. outbox dispatcher) | service-role key                                         | **bypassed**                                        |

Rules:

- The API **verifies** JWTs (signature + expiry, via Supabase's JWKS or `auth.getClaims()`). Decoding alone is not verification. Missing or invalid tokens get `401` Problem Details.
- Service-role code paths have no RLS safety net. Every query in them must filter by an explicit `organization_id` taken from a trusted source: the job payload written by the system, never raw user input. Wrap the service-role client in a helper whose methods require an `organizationId` argument. Each new service-role use must be justified in PROGRESS.md.
- The service-role key never appears in `apps/web`, in any `NEXT_PUBLIC_*` variable, in logs, or in error responses.

---

## 9. Security and tenant-isolation rules

- The organization comes from the route: `/api/v1/organizations/:orgId/...`. An `OrganizationMembershipGuard` loads the caller's membership for `:orgId` on every org-scoped route. If there is no membership, respond `404` (preferred, to avoid confirming existence) or `403`. Choose once, record it, and apply it consistently.
- Authorization is by **capability**, not role. Roles map to capabilities in exactly one place, `packages/contracts` (`authz`). Endpoints declare a requirement such as `@RequireCapability('deals.write.all')`, or an any-of list for `*.write.all` / `*.write.own` pairs (`@RequireCapability(['deals.write.all', 'deals.write.own'])`, D-054). Any `role === 'ADMIN'` style check outside that map is a defect: a lint rule (`no-restricted-syntax`) rejects it, and `route-audit.test.ts` enforces a known capability on every `:orgId` route.
- `*.own` vs `*.all` capabilities (for example `deals.write.own`) are enforced in the service layer against the loaded record's `owner_id`. Add RLS restrictions on top where practical.
- **Mass assignment**: request schemas are explicit allow-lists. `organization_id`, `created_by`, `actor_id`, `version`, timestamps, and similar server-owned fields are never taken from request bodies. `expectedVersion` is a separate, explicit field.
- Every list endpoint is paginated with a server-enforced maximum page size. There are no unbounded queries.
- Every new tenant table or org-scoped endpoint gets cross-tenant tests in the same issue: an Org A user cannot read, update, or delete Org B data, through both the API and direct RLS.
- Logs never contain passwords, JWTs, refresh tokens, API keys, the service-role key, or full request bodies of auth endpoints. Configure Pino `redact`.
- Uploaded files go to private buckets under `<organization_id>/...` paths with Storage policies that check membership. Validate size, type, and filename server-side.

---

## 10. Code conventions

- **TypeScript strict** everywhere (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` where workable). Do not use `any`, `@ts-ignore`, or `@ts-expect-error`. Treat `eslint-disable` as a last resort: only per line, with `-- reason`, and never to silence a real type or security issue.
- **Contracts first**: request/response schemas, enums, error codes, event payloads, and job payloads live in `packages/contracts` as Zod schemas. API and web both import them. Types come from `z.infer`, not duplicated interfaces.
- **Validation**: the API validates every input (params, query, body) with Zod. Client-side validation is only for UX.
- **Errors**: throw typed domain errors that carry a stable `code`. One global exception filter maps them to Problem Details (`type`, `title`, `status`, `detail`, `code`, `requestId`). Never swallow an error. If you catch, either handle it meaningfully or rethrow with context.
- **Logging**: use only the `packages/logger` Pino instance, with structured fields (`requestId`, `userId`, `organizationId`, `operation`, entity IDs, `durationMs`). Don't commit `console.log`.
- **Dates**: send ISO 8601 UTC strings over the wire and format with `date-fns` in the UI.
- **Frontend**: list and detail screens are URL-driven Server Components (D-047): query state (search, sort, filters, cursor) lives in `searchParams`, the server fetches through `apiFetch`, and mutations are Server Actions that call the API. Tables render headlessly with TanStack Table (manual, server-side sorting and pagination). TanStack Query serves client-interactive server state (the async company combobox now, optimistic drag and drop later), with `orgId` in its query keys. Client-side reads go through read-only Next route handlers under `/app/api/…` (D-049); mutations are Server Actions. Forms use React Hook Form + `zodResolver`, shadcn/ui components in `components/ui`, and domain UI in `features/<domain>/`. Every substantial screen has loading, empty, error, and success states, keyboard access, visible focus, and confirmation for destructive actions.
- **Naming**: `snake_case` in SQL, `camelCase` in TS and JSON, kebab-case file names. Map between them in repositories.
- **Dependencies**: add only what an issue needs. Prefer the plan's stack, and record new runtime dependencies in PROGRESS.md decisions if they are significant.

---

## 11. Testing expectations

| Layer                                   | Tool             | Location / naming                 | Runs against                         |
| --------------------------------------- | ---------------- | --------------------------------- | ------------------------------------ |
| Unit                                    | Vitest           | `*.test.ts` next to the code      | Nothing external                     |
| Integration (DB, RLS, RPC, API, worker) | Vitest           | `*.int.test.ts`                   | Local Supabase + Redis               |
| DB (constraints, triggers, RLS, RPC)    | pgTAP            | `supabase/tests/*.test.sql`       | Local Supabase DB (`pnpm db:test`)   |
| Tenant isolation                        | Vitest           | `apps/api/test/tenant-isolation/` | Local Supabase, real signed-in users |
| E2E                                     | Playwright       | `apps/web/tests/e2e/`             | Full local stack                     |
| Accessibility                           | Playwright + axe | alongside E2E                     | Full local stack                     |

- RLS tests use **real users signed in through local Supabase Auth**, with publishable-key clients carrying their JWTs. That exercises the actual production path. Use `packages/testing` helpers to create users and orgs with unique, random identifiers.
- Tests are deterministic and independent: no ordering dependencies, and no reliance on demo seed data except in E2E demo journeys.
- Every bug fix comes with a regression test.
- Required per issue: unit tests for domain logic, integration tests for anything touching SQL/RLS/RPC/queues, and cross-tenant tests for anything tenant-scoped.
- Never commit `.only` or `.skip`. Never delete or weaken a failing test to make CI green. Fix the code, or, if the test is wrong, fix the test and explain why in the commit message.

---

## 12. Commit conventions

- Conventional Commits, scoped by area, with the issue ID:
  `feat(deals): add transactional stage move RPC (CRM-024)`
  Types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `ci`, `perf`, `build`.
- Prefer one issue per commit. Split large issues into a few coherent commits, each of which passes verification.
- The `PROGRESS.md` update goes in the same commit that completes the issue.
- Never commit `.env*` files (except `.env.example`), keys, tokens, or generated secrets. Check `git diff --staged` before committing.
- All work happens on short-lived branches named like `crm-024-stage-move` and lands on `main` through a PR that `Closes #N`. The supervisor squash-merges. Never push directly to `main`, except supervisor-only edits to docs and process files.
- **Disclose AI authorship** (owner rule, 2026-10-21; it replaces the earlier no-attribution rule and applies from then on; earlier commits and comments are left as they are). Agents act through the owner's GitHub account, so their work must say who wrote it:
  - Every issue or PR comment an agent posts starts with an italic line naming the role, for example `_Written by the supervisor agent (Claude), posted via the owner's account._` (supervisor, atlas-coder, atlas-tester) under Claude Code, or `_Written by the OpenCode agent (Muse Spark 1.3 Contributor), posted via the owner's account._` under OpenCode.

---

## 13. Definition of done

An issue is complete only when every **applicable** item holds and has been **verified**:

- [ ] Implementation complete, with no required TODO placeholders
- [ ] Input validated (Zod) at the API boundary
- [ ] Authorization enforced (membership + capability)
- [ ] Tenant scope enforced in queries, with RLS on any new tables
- [ ] Errors mapped to Problem Details with stable codes
- [ ] Tests written and passing (unit / integration / cross-tenant as relevant)
- [ ] UI has loading, empty, error, and success states where applicable
- [ ] Structured logging on significant operations
- [ ] Docs updated (README, `docs/*`, `.env.example`, AGENTS.md if commands or conventions changed)
- [ ] `pnpm lint`, `pnpm typecheck`, tests, and `pnpm build` pass
- [ ] `PROGRESS.md` updated, and changes committed

---

## 14. Prohibited shortcuts

- **Never remove, skip, or weaken failing tests to make CI green.**
- **Never bypass authorization for convenience.**
- **Never use service-role Supabase credentials in browser code** (or any `NEXT_PUBLIC_*` variable).
- **Never disable RLS to fix an application bug.**
- **Never silently swallow failures.**
- **Never introduce cross-tenant queries.**
- **Never commit secrets.**
- **Never call an issue complete without verification.**
- Never edit a committed migration; add a new one.
- Never hand-edit `packages/database-types`.
- Never load a whole CSV into memory, or filter whole tables in JavaScript (search, dashboards).
- Never use floating point for money.
- Never silently overwrite another user's edits; use version checks and return 409.
- Never invent benchmark numbers. Performance claims must come from recorded measurements (environment, dataset, runtime).
- Never stop processes by name pattern (`pkill`, `killall`, `pkill -f …`). Other people's processes and containers share the machine. Record the PIDs you start and stop exactly those (or their process group).
- Never add non-goal features (§1) or new infrastructure (microservices, k8s, GraphQL) without a recorded decision.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
