# Atlas CRM Progress

> Single source of truth for build state. Update this file in the same commit that completes an issue.
> A checked box means **implemented and verified** (see AGENTS.md §13). Specs: `docs/implementation-plan.md` §52.

## Current milestone

M1 — Functional CRM (CRM-016 → CRM-032). M0 is complete.

## In Progress

None

## Blocked

None

## Next

CRM-026 Activities

---

## Issues

### M0 — Foundation

- [x] CRM-001 Repository bootstrap: pnpm workspace, Turborepo, `.nvmrc`/`engines`, strict TS, ESLint, Prettier, `.editorconfig`, `.gitignore`, version verification (see D-007)
- [x] CRM-002 Documentation foundation: README.md, CONTRIBUTING.md (AGENTS.md and PROGRESS.md already exist; refresh their command tables once real)
- [x] CRM-003 Scaffold apps/web, apps/api, apps/worker; each runs independently; `GET /health/live`
- [x] CRM-004 Local infrastructure: Supabase CLI (devDependency), Redis via Docker Compose, `pnpm infra:start/stop`
- [x] CRM-005 Environment validation: `packages/config`, fail fast, `.env.example` with descriptions
- [x] CRM-006 Initial CI: format, lint, typecheck, unit tests, build (Vitest introduced in CRM-005, D-015)
- [x] CRM-007 Supabase setup: migrations, seed, `pnpm db:*` scripts, type generation into `packages/database-types`
- [x] CRM-008 Profiles linked to `auth.users` (trigger on sign-up), with RLS
- [x] CRM-009 Auth UI: sign up, sign in, sign out, session handling, protected routes
- [x] CRM-010 NestJS auth: JWT verification, request user context, 401s, request IDs, Pino, Problem Details (D-003, D-006)
- [x] CRM-011 Organizations: create (atomic RPC, D-002), list, select
- [x] CRM-012 Memberships: `organization_members`, roles, membership APIs
- [x] CRM-013 Invitations: create, accept, expiry, role assignment
- [x] CRM-014 RBAC: central capability map, NestJS guards/decorators
- [x] CRM-015 RLS foundation: cross-tenant test harness + audit of all existing tables (D-001)

### M1 — Functional CRM

- [x] CRM-016 Companies database/API
- [x] CRM-017 Companies UI
- [x] CRM-018 Contacts database/API
- [x] CRM-019 Contacts UI
- [x] CRM-020 Pipelines + stages; default pipeline created with each org (D-002)
- [x] CRM-021 Deals database/API
- [x] CRM-022 Deals UI
- [x] CRM-023 Pipeline board (dnd-kit)
- [x] CRM-024 Transactional stage change; creates `audit_events` + `outbox_events` tables (D-004)
- [x] CRM-025 Optimistic concurrency (version, expectedVersion, 409, UI handling)
- [ ] CRM-026 Activities
- [ ] CRM-027 Activity timeline
- [ ] CRM-028 Tasks
- [ ] CRM-029 Task UI
- [ ] CRM-030 Global search (Postgres-backed)
- [ ] CRM-031 Filtering
- [ ] CRM-032 Dashboard

### M2 — Engineering Depth

- [ ] CRM-033 Audit infrastructure
- [ ] CRM-034 Audit UI
- [ ] CRM-035 Transactional outbox dispatcher
- [ ] CRM-036 Redis/BullMQ behind `JobQueue` interface
- [ ] CRM-037 Worker application
- [ ] CRM-038 Domain event consumer (`deal.stage_changed`)
- [ ] CRM-039 Supabase Storage (`crm-imports` private bucket)
- [ ] CRM-040 Import API
- [ ] CRM-041 Streaming CSV parser
- [ ] CRM-042 Contact row validation
- [ ] CRM-043 Duplicate handling
- [ ] CRM-044 Batch persistence
- [ ] CRM-045 Import progress
- [ ] CRM-046 Reject report
- [ ] CRM-047 Import UI
- [ ] CRM-048 Automation model
- [ ] CRM-049 Automation API
- [ ] CRM-050 Automation UI
- [ ] CRM-051 Automation evaluator
- [ ] CRM-052 Automation idempotency
- [ ] CRM-053 Create-task action
- [ ] CRM-054 Full RLS audit
- [ ] CRM-055 Authorization audit
- [ ] CRM-056 Rate limits
- [ ] CRM-057 HTTP hardening
- [ ] CRM-058 Storage security tests
- [ ] CRM-059 CSV security tests
- [ ] CRM-060 Security documentation

### M3 — Production Quality

- [ ] CRM-061 Request IDs everywhere (extends D-003)
- [ ] CRM-062 Pino logging (extends D-003)
- [ ] CRM-063 OpenTelemetry
- [ ] CRM-064 Metrics
- [ ] CRM-065 Health checks (readiness)
- [ ] CRM-066 Observability local environment
- [ ] CRM-067 Unit test completion
- [ ] CRM-068 Database integration tests
- [ ] CRM-069 API integration tests
- [ ] CRM-070 Worker integration tests
- [ ] CRM-071 Tenant isolation suite
- [ ] CRM-072 Concurrent update tests
- [ ] CRM-073 Playwright E2E
- [ ] CRM-074 Accessibility tests
- [ ] CRM-075 Query review
- [ ] CRM-076 Index review (EXPLAIN ANALYZE)
- [ ] CRM-077 Search optimization
- [ ] CRM-078 Dashboard optimization
- [ ] CRM-079 Import stress test (measured, not invented)
- [ ] CRM-080 Application navigation
- [ ] CRM-081 Loading states
- [ ] CRM-082 Empty states
- [ ] CRM-083 Error states
- [ ] CRM-084 Responsive pass
- [ ] CRM-085 Keyboard pass
- [ ] CRM-086 Visual consistency
- [ ] CRM-087 Deterministic seed
- [ ] CRM-088 Realistic deal distribution
- [ ] CRM-089 Demo credentials (local only)
- [ ] CRM-090 Architecture documentation
- [ ] CRM-091 Database documentation
- [ ] CRM-092 Authorization documentation
- [ ] CRM-093 Outbox ADR
- [ ] CRM-094 Modular monolith ADR
- [ ] CRM-095 Supabase ADR
- [ ] CRM-096 Queue ADR
- [ ] CRM-097 Concurrency ADR
- [ ] CRM-098 Testing documentation
- [ ] CRM-099 Deployment documentation
- [ ] CRM-100 Final CI
- [ ] CRM-101 Production Dockerfile API
- [ ] CRM-102 Production Dockerfile Worker
- [ ] CRM-103 Deployment configuration _(likely needs human: cloud credentials)_
- [ ] CRM-104 Database migration deployment
- [ ] CRM-105 Production smoke test

### M4 — Portfolio Release

- [ ] CRM-106 Screenshots
- [ ] CRM-107 Architecture diagram
- [ ] CRM-108 Final README
- [ ] CRM-109 Repository cleanup
- [ ] CRM-110 Final engineering audit

---

## Architectural Decisions

Binding unless superseded by a later entry. Promote significant ones to `docs/adr/` during CRM-093 → CRM-097.

- **D-001 RLS ships with every table.** Each migration that creates a tenant table enables RLS and adds its policies. CRM-015 adds the shared cross-tenant harness and audits; it is not the first appearance of RLS.
- **D-002 Atomic organization creation.** The `create_organization()` RPC inserts the org and the creator's OWNER membership in one transaction. From CRM-020 it also creates the default pipeline with stages Lead, Qualified, Proposal, Negotiation, Won, Lost.
- **D-003 Request IDs + Pino from CRM-010.** Problem Details need `requestId`. CRM-061/062 extend propagation to DB, outbox, queue, and worker.
- **D-004 `audit_events` and `outbox_events` tables are created in CRM-024**, because the stage-move RPC writes them. CRM-033 adds broader audit coverage and read APIs. CRM-035 adds the dispatcher.
- **D-005 Org context in the route:** `/api/v1/organizations/:orgId/...`. Membership is verified server-side on every request.
- **D-006 Problem Details + error-code registry** live in `packages/contracts` from CRM-010. Postgres RPCs raise stable codes (`raise exception 'CODE' using errcode = 'P0001'`), which the API maps.
- **D-007 Versions are verified at CRM-001.** The plan names Next.js 16.3.x, React 19, NestJS 12, and Tailwind 4.3. Use the latest stable, patched releases confirmed via the npm registry, and record the actual versions here.
- **D-008 Supabase CLI is a root devDependency** (`supabase` npm package), invoked via pnpm scripts. It is not installed globally on the dev machine.
- **D-009 Service-role usage is confined.** It is allowed in `apps/worker`. In `apps/api` it is allowed only for modules listed here (none yet; as of CRM-010 the API has no service-role client at all, only the user-scoped `SupabaseClientFactory`). Every service-role query filters by an explicit, trusted `organization_id`.
- **D-010 Tenant-consistent composite FKs.** Parents expose `unique (organization_id, id)`. Children reference them with `(organization_id, <fk>)`, so cross-tenant references are impossible at the schema level.
- **D-011 Money as decimal strings in API contracts.** The DB uses `numeric(14,2)` + `currency char(3)`. There is no JS float arithmetic on money.
- **D-012 Verified tool versions (CRM-001, checked against the npm registry 2026-10-01).**

  | Package      | Version | Note                                                                                                                                                                                                         |
  | ------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | typescript   | ~6.0.3  | TS 7.0.2 is the latest, but `typescript-eslint@8.71` peer-requires `<6.1.0` and `@nestjs/cli@12` uses `~6.0.2`. Stay on 6.0.x until typescript-eslint supports 7. Do not install TS 7.                       |
  | turbo        | ^2.11   | Installed 2.11.6.                                                                                                                                                                                            |
  | eslint       | ^10.11  | Installed 10.11.0. `@eslint/js` 10.0.1, `typescript-eslint` 8.71.0, `eslint-config-prettier` 10.1.8 and `@eslint-community/eslint-plugin-eslint-comments` 4.8.1 all work with it.                            |
  | prettier     | ^3.9    | Installed 3.9.9.                                                                                                                                                                                             |
  | Later issues |         | next 16.3.8, react 19.3.0, @nestjs/core 12.1.x (12.1.2 exists), tailwindcss 4.3.3, vitest 5.0.x, zod 4.6.x. Recorded only; install in the issue that needs them and re-verify with `pnpm view` at that time. |

- **D-013 ESM API, Nest CLI build, tsx only for the worker.** API and shared packages are ESM (`"type": "module"`, NodeNext, `.js` extensions on relative imports). The API builds and runs through the Nest CLI with the `tsc` builder (`nest build`, `nest start --watch`) because DI needs `emitDecoratorMetadata`, which tsx/esbuild drops. The worker has no decorators, so it uses `tsx watch` in dev and `tsc` for builds. Ports come from `WEB_PORT` (default 3000) and `API_PORT` (default 4000) (`API_PORT` is now read through `@atlas/config`, D-015); `turbo.json` passes both through to `dev` tasks. `GET /health/live` is excluded from the `/api/v1` prefix.
- **D-014 Local infrastructure.** Local Supabase runs without realtime, edge runtime and analytics; Redis 8.4 runs via Compose bound to localhost; `supabase` postinstall allowed via `onlyBuiltDependencies` in pnpm-workspace.yaml.
- **D-015 Typed config via `@atlas/config` (Zod 4); per-app `.env` files generated by `pnpm env:local`; Vitest introduced in CRM-005.** `packages/config` exports `loadApiConfig`, `loadWorkerConfig`, `loadWebConfig` (subpath `@atlas/config/web`, free of Node-only imports so client code can use it), `ConfigError` (lists variable names and reasons, never values) and `loadEnvFileIfPresent`. Apps call it first in `main.ts` and exit 1 before booting on `ConfigError`. Configs are camelCase, frozen objects. Node's `process.loadEnvFile` never overwrites variables already in the real environment (verified), so real env beats the `.env` file; blank values count as unset. Vitest (`pnpm test` / `pnpm test:unit` → Turbo `test` task, `dependsOn: ["^build"]`) arrived here instead of CRM-006 because this issue's acceptance criteria need unit tests; CRM-006 only adds CI and wires further packages. `next build` now requires `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (validated by `apps/web/lib/env.ts`, imported from the root layout), so CI must provide placeholders. Turbo `dev` now depends on `^build` because apps import the built `@atlas/config`.
- **D-016 Nest unit tests run on Vitest + unplugin-swc for decorator metadata.** esbuild (Vitest's default) drops `emitDecoratorMetadata`, which Nest DI needs, so `apps/api/vitest.config.ts` compiles with SWC (`decoratorMetadata`, `legacyDecorator`). `@swc/core` works from its prebuilt optional binary, so its postinstall is listed in `ignoredBuiltDependencies`. `apps/api/tsconfig.json` now includes `vitest.config.ts` (rootDir `.`); `tsconfig.build.json` restores `rootDir: src` so `nest build` output is unchanged. CI is `.github/workflows/ci.yml`: one `checks` job (format, lint, typecheck, unit tests, build) with placeholder `NEXT_PUBLIC_*` values.
- **D-017 Database workflow (CRM-007).** The `private` schema holds RLS helpers and internal functions; it is not in `[api] schemas`, so PostgREST does not serve it (verified: `Accept-Profile: private` returns 406). `authenticated` and `service_role` get `usage` on it so policies can call helpers. Types are generated by `pnpm db:types` (`scripts/gen-db-types.mjs`) into `@atlas/database-types`, prefixed with a generated-file header and formatted with Prettier; the file is committed and removed from `.prettierignore` (so `format:check` covers it) but ignored by ESLint. CI has no database and builds from the committed file. The Supabase CLI has no seed-only command, so `pnpm seed` is an alias of `db:reset`. `supabase/seed.sql` is a stub until CRM-087.
- **D-018 DB behaviour is tested with pgTAP via `supabase test db`** (`pnpm db:test`, tests in `supabase/tests/*.test.sql`): constraints, triggers, RLS and RPCs. The JS cross-tenant harness through real Auth sessions still arrives in CRM-015; the two complement each other. `db:test` runs in CI since CRM-015 (D-042).
- **D-019 Profiles are created by a security-definer trigger on `auth.users`** (`private.handle_new_user`, execute revoked from public/anon/authenticated). Users may only update `display_name` and `avatar_url` (column grants + RLS); no insert/delete policies. `private.set_updated_at()` execute is revoked from public/anon/authenticated (trigger functions are not execute-checked at fire time).

- **D-020 Web auth.** `@supabase/ssr` cookie sessions; `apps/web/proxy.ts` refreshes the session (`getClaims()`) and does optimistic redirects; the `/app` layout re-checks with `getClaims()`; auth mutations are Server Actions that re-validate with the shared Zod schemas in `features/auth/schemas.ts`; the `next` redirect param is restricted to `/app` paths (`safeNext`). Local Auth: `site_url` is `http://localhost:3000`, minimum password length 8, email confirmations off. `tests/no-service-role.test.ts` permanently asserts the web app never mentions service-role or secret keys. Playwright smoke tests (`pnpm test:e2e`) are not in CI until CRM-073.
- **D-021 JWT verification.** The API verifies Supabase access tokens locally with `jose` (`jwtVerify` + `createRemoteJWKSet` on `<SUPABASE_URL>/auth/v1/.well-known/jwks.json`; keys cached, no Auth call per request). Constraints: `algorithms: [ES256, RS256]` (never HS256/none), issuer `<SUPABASE_URL>/auth/v1`, audience `authenticated`, and `sub` (uuid) plus `role === "authenticated"` required, which rejects the publishable/anon key and service-role tokens as Bearer. Local Supabase signs with an ES256 key generated by `scripts/ensure-signing-keys.mjs` (run by `infra:start` and `infra:stop`) into the gitignored `supabase/signing_keys.json` (`signing_keys_path` in `config.toml`), so local mirrors production. A real local token has `iss = http://127.0.0.1:54321/auth/v1`, equal to `SUPABASE_URL + /auth/v1`, so no `SUPABASE_JWT_ISSUER` variable was needed. `AuthGuard` is global (`APP_GUARD`); `@Public()` opts out. Only token-specific jose errors map to 401; a JWKS timeout, unreachable endpoint or any other failure maps to 500 `INTERNAL_ERROR` so an outage never signs users out. `createRemoteJWKSet` uses `timeoutDuration` 5s and `cooldownDuration` 30s (jose defaults, set explicitly).
- **D-022 Problem Details.** Error-code registry (`ERROR_CODES`, `problemType()`) and `problemDetailsSchema` live in `@atlas/contracts`; `type` is `https://atlas.local/problems/<kebab-case-code>`. One global `ProblemDetailsFilter` always answers `application/problem+json` with `requestId`. `DomainError`, `ZodError` (via `ZodValidationPipe`) and `HttpException` are mapped; anything else is a 500 `INTERNAL_ERROR` with a generic detail, and 5xx never echo internal messages (the real error is logged with its stack). Unknown routes return 404 Problem Details for everyone, because guards only run on matched routes.
- **D-023 Request IDs.** `X-Request-ID` is accepted only if it matches `^[A-Za-z0-9._:-]{1,128}$`, otherwise `req_<uuid without dashes>` is generated. The middleware is registered first (`configureApp`) so every response, including 404 and `/health/live`, carries the header. Propagation beyond the API is CRM-061/062.
- **D-024 Logging.** `@atlas/logger` (pino, `REDACT_PATHS`, injectable destination) plus `nestjs-pino`. The request serializer logs only `{ id, method, url }` and the response only `{ statusCode }`, so headers never reach logs; redaction stays as defence in depth. `RequestUser.accessToken` is non-enumerable so it cannot be serialized by accident. `/health/live` is not logged. nestjs-pino keeps one process-wide pino-http instance, so API tests create one Nest app per test file.

- **D-025 Non-members get 404, never 403.** `GET /organizations/:orgId` answers `404 NOT_FOUND` for an unknown id and for an organization the caller does not belong to, with identical bodies, so existence is not confirmed. CRM-014's `OrganizationMembershipGuard` must keep this.
- **D-026 Web data fetching.** Server state is fetched in Server Components and changed through Server Actions that call the API (`apps/web/lib/api/server.ts`, server-only; typed `ApiError` from Problem Details). The browser never calls Supabase for CRM data. TanStack Query was expected with CRM-017; D-047 instead reserves it for client-interactive features and keeps lists URL-driven.
- **D-027 Pagination contract.** Every list endpoint takes `?limit` (1-100, default 25, server-enforced) and an opaque `cursor`, and returns `{ items, nextCursor }` (`nextCursor` is null on the last page). Cursors are base64url JSON of the keyset (organizations: `(name, id)`), validated on decode (`apps/api/src/common/pagination/cursor.ts`); the service fetches `limit + 1` rows to detect a next page.
- **D-028 Organization selection is UX only.** The web app remembers the current org in an `atlas_org` cookie (httpOnly, sameSite lax). It is never trusted for authorization; a stale or forged value falls back to the first org. `selectOrganization` re-checks membership via the API before writing it.
- **D-029 RLS helper and RPC patterns (CRM-011).** `private.is_org_member(org_id)` and `private.has_org_role(org_id, roles[])` are `stable security definer set search_path = ''`, executable by `authenticated` only. Tenant tables grant `select` only and have no write policies; writes go through RPCs. `create_organization` is `security definer` (callers have no insert rights), authenticates via `auth.uid()` and raises `AUTH_REQUIRED`, `ORGANIZATION_SLUG_TAKEN`, `VALIDATION_FAILED` as `P0001`. Repositories map PostgREST errors with `mapPostgrestError` (P0001 + registry code becomes that DomainError; anything else is logged and becomes `INTERNAL_ERROR`).
- **D-030 Body parsing and 4xx mapping.** The JSON body limit is an explicit `100kb`. Body-parser failures reach `ProblemDetailsFilter`: bad JSON becomes `400 MALFORMED_REQUEST`, oversized bodies `413 PAYLOAD_TOO_LARGE`, and any other `HttpException` 4xx without its own registry code becomes `400 MALFORMED_REQUEST` instead of a 500.
- **D-031 Capability map pulled forward (CRM-012).** Member management needs authorization, and AGENTS.md section 9 forbids role checks outside the central map. `packages/contracts/src/authz.ts` now holds `CAPABILITIES`, `ROLE_CAPABILITIES` and `hasCapability` for `organization.read`, `members.read`, `members.manage` and `members.manage_owners` only. CRM-014 adds the domain capabilities, the full endpoint x role matrix test, and audits every endpoint. The DB RPCs mirror the map in SQL; keep them in sync.
- **D-032 403 vs 404.** Non-members get `404 NOT_FOUND` (unchanged, D-025); members lacking a capability get `403 FORBIDDEN`. `OrganizationMembershipGuard` (validates `:orgId`, loads the caller's membership with their user-scoped client, sets `req.membership`) and `CapabilityGuard` (`@RequireCapability`, fails closed when a handler declares none) are applied with `@OrgScoped()`. `FORBIDDEN` is also the generic code for any framework 403.
- **D-033 Test-only service role.** Until invitations exist, tests seed members with a service-role client built from `supabase status -o json` at run time (`apps/api/test/support/members.ts`, `apps/web/tests/e2e/helpers.ts`). The key is never in app config, env files or logs, and no app code uses it (D-009 unchanged). CRM-015 moved this into `packages/testing` (D-041).
- **D-034 Owner rules and last-owner lock.** `public.change_member_role` and `public.remove_member` are `security definer` (no write grants, D-029) and share `private.authorize_member_change`: caller must be a member (else `NOT_FOUND`), OWNER/ADMIN (else `FORBIDDEN`); only an OWNER may grant, revoke or remove ownership; an invalid role is `VALIDATION_FAILED`. Before checking the last-owner rule the function locks the organization's owner rows (`for update`, ordered by `user_id`) and re-reads the caller's and target's roles under the lock, so concurrent demotions serialize and an organization can never reach zero owners. Consequence: when two owners demote each other simultaneously, exactly one succeeds and the other gets `403 FORBIDDEN` (it lost ownership while waiting) or `409 LAST_OWNER`, depending on interleaving; simultaneous self-demotions deterministically give one `409 LAST_OWNER`. `list_members` (security invoker SQL function) keeps the `(display_name, user_id)` keyset in SQL because PostgREST cannot order or filter a parent by an embedded column. Co-members see each other's memberships and profiles (`organization_members_select_member`, `profiles_select_co_member` via `private.shares_org_with`).
- **D-035 Invite links are returned to the inviter.** `POST .../invitations` returns `acceptUrl` once; the members page shows it with a Copy button ("shown once"). There is no email sending (non-goal), so this is the only delivery channel and it applies in every environment.
- **D-036 Token handling.** The API generates 32 random bytes (base64url, 43 chars). Postgres stores only `token_hash = sha256(token)` (lowercase hex), and no client role can select that column (column-level grant). The raw token travels to the API only in JSON bodies (`/invitations/preview`, `/invitations/accept`), never in an API URL (pino-http logs URLs), and is never logged (an integration test captures logs and asserts neither token nor hash appears). The web page `/invite?token=...` (also `/sign-in` and `/sign-up`, which carry it in `next`) is served with `Referrer-Policy: no-referrer`. Tokens are single-use and expire after 7 days; `create_invitation` retires an expired pending invitation for the same address so it can be re-invited. Max 100 pending invitations per organization.
- **D-037 Email match.** `accept_invitation` (security definer) compares the invitation address with the caller's own `auth.users.email`, requires `email_confirmed_at is not null`, and is case-insensitive; the address is never client-supplied. The preview does not reveal the invited address, and the mismatch message does not either. The accept row lock (`for update`) makes concurrent accepts of one token yield one success.
- **D-038 Generalised keyset cursors.** `common/pagination/cursor.ts` supports `{ name, id }` (members) and `{ createdAt, id }` (invitations) with one typed decode path per shape. `list_invitations` is a security invoker SQL function so the `(created_at, id)` comparison keeps full microsecond precision.

- **D-039 Role map (CRM-014).** `authz.ts` holds 17 capabilities. OWNER has all; ADMIN all except `members.manage_owners`; MANAGER: `organization.read`, `members.read`, `companies.*`, `contacts.*`, `deals.read.all`, `deals.write.all`, `tasks.read.all`, `tasks.write.all`, `audit.read`; SALES_REP: `organization.read`, `members.read`, `companies.*`, `contacts.*`, `deals.read.all`, `deals.write.own`, `tasks.read.all`, `tasks.write.own`. Deviations from plan section 13: reps read all deals (small teams need pipeline visibility), so there is no `deals.read.own`; `tasks.write.own` exists for symmetry with deals. The only role-target logic lives in `authz.ts` helpers: `capabilitiesFor`, `hasCapability`, `can`, `rolesWith`, `assignableRoles`, `canManageMember`, `canWriteOwned` (the `*.own`/`*.all` check services use from CRM-016). `GET /organizations/:orgId/me` returns `{ organizationId, role, capabilities }`; the web gates controls on that list and never derives capabilities from a role.
- **D-040 Enforcement (CRM-014).** Four layers keep D-039 honest: (1) an ESLint `no-restricted-syntax` rule in `@atlas/eslint-config` bans comparing to the role literals (and `switch` cases on them) outside test files, covered by a unit test; (2) `route-audit.test.ts` boots the real `AppModule` and asserts every `:orgId` route has `OrganizationMembershipGuard`, `CapabilityGuard` and a known `@RequireCapability`, that no other route declares one, and that `AuthGuard` is global; (3) `authz-matrix.int.test.ts` probes every org-scoped endpoint as all four roles plus an outsider (403 / 404) and cross-checks the table against `hasCapability`; (4) a DB-mirror tripwire in `authz.test.ts` pins `rolesWith("members.manage")` to OWNER, ADMIN and `members.manage_owners` to OWNER, because `authorize_member_change`, `create_invitation`, `revoke_invitation` and `organization_invitations_select_managers` hard-code those lists. If the web finds the membership gone (`/me` 404) it clears the remembered organization via `/app/reset-organization` once and re-resolves.
- **D-041 `@atlas/testing` contract (CRM-015).** One test-only package replaces the duplicated API and e2e helpers. `getLocalSupabase()` reads `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SERVICE_ROLE_KEY` from the environment and falls back to `supabase status -o json` (cached, never logged) and throws if `NODE_ENV=production`. `createTestUser()` signs up a random user through real local Auth and returns a publishable-key client carrying the user's JWT, which is exactly the production RLS path; `createTestOrg(user)` calls `create_organization` as that user. Everything that bypasses RLS (service-role client, `adminAddMember`, `adminRemoveMember`, `adminExpireInvitation`, `adminCountRows`, `adminCreateUser`, ...) is named `admin*` and is for setup and out-of-band assertions only; isolation is always exercised through a user's own client. `cleanupTestUsers()` (called from `afterAll`) deletes the organizations the test users created (users deleting does not remove organizations: `created_by` is `on delete set null`) and then the auth users, which cascades to profiles and memberships. No application code may import the package; it is a devDependency of `apps/api` and `apps/web` only. D-009 is unchanged.
- **D-042 Catalog tripwires and the CI integration job (CRM-015).** `supabase/tests/00_catalog.test.sql` reads the system catalogs and fails on: a public table without RLS (or without any policy), a view/matview/foreign table in `public`, a `FOR ALL` policy, a bare `auth.uid()`/`auth.jwt()` in a policy, a function in `public`/`private` without a pinned `search_path`, executable by `anon` or `PUBLIC`, any `anon` privilege on a public table, and a `security definer` function missing from the justified allow-list (kept in step with `docs/security/rls-audit.md`). The tenant-isolation suite lives in `apps/api/test/tenant-isolation/` and talks to PostgREST directly with real users, asserting exact outcomes (counts, `42501`, domain codes) with a positive control for each "0 rows". CI has a second job, `integration` (parallel to `checks`): it starts local Supabase on the runner (minus studio, imgproxy, edge runtime, logflare, vector, mailpit, supavisor, postgres-meta and storage-api), runs `pnpm db:test`, `pnpm env:local --force` and `pnpm test:integration`, and never prints keys (start output is filed and shown only filtered on failure). Playwright e2e is still local-only (CRM-073).

- **D-043 Domain CRUD tables use direct writes under RLS (CRM-016).** This refines D-029: membership and auth tables stay RPC-only, because there self-granting is the risk. Domain tables (`companies`, then contacts, deals, tasks) get per-command policies (`select`, `insert`, `update`, all `with check`; no delete policy, archive only), column-level `insert`/`update` grants (`id`, `version` and timestamps are never client-writable; `organization_id` is insert-only so a row can never change tenant), and writes through the user-scoped client. `companies` policies use `private.is_org_member` because every role holds `companies.write`; if `authz.ts` ever restricts it, switch them to `has_org_role` (tripwire in `authz.test.ts`). RPCs remain for multi-table atomic operations (AGENTS.md section 3).
- **D-044 Optimistic concurrency on every mutable domain record (CRM-016).** `version integer not null default 1` is bumped by the generic `private.bump_version()` before-update trigger (not security definer). Clients send `expectedVersion`; the repository updates `where id = $1 and organization_id = $2 and version = $3`; zero rows triggers a re-select: missing is 404, otherwise `409 VERSION_CONFLICT`. Archive/unarchive are version-checked updates, but are idempotent when the record is already in the requested state (200, current record, no version bump, `expectedVersion` not compared). Deals get the full UI treatment in CRM-025.
- **D-045 OpenAPI (CRM-016).** Resolves the Zod-to-OpenAPI question with no new dependency: the document is OpenAPI 3.1, generated from the `@atlas/contracts` Zod schemas with Zod 4's native `z.toJSONSchema()` (draft 2020-12), driven by a typed route registry (`apps/api/src/openapi/registry.ts`). It is served at `GET /api/v1/docs` as JSON, `@Public()`, 404 when `NODE_ENV=production`. `openapi.test.ts` asserts the registry equals the real controller routes (method, path, capability, public) using the same discovery helper as the route audit (`apps/api/test/support/routes.ts`), plus structural checks (3.1, every `$ref` resolves).
- **D-046 Companies conventions that contacts and deals copy (CRM-016).** `list_companies` is a security-invoker plpgsql function: six static branches (sort x dir), each a plain `order by <col>, id` so nothing is built from input; `q` is an `ilike` with `%`, `_`, `\` escaped once, in SQL, backed by a `pg_trgm` GIN index (extension in the `extensions` schema; extension-owned functions are outside the catalog tripwires, which still pass unchanged). Keyset cursors are `{ sort, dir, value, id }` (`encodeSortedCursor`); the value is the name or the database's own microsecond timestamp text, cast back in SQL, and a cursor for another `sort`/`dir` or with a non-timestamp value is `400`. Constraint violations are mapped in the repository by constraint name (`companies_org_domain_active_key` is `COMPANY_DOMAIN_TAKEN` 409, `companies_owner_fkey` is `OWNER_NOT_MEMBER` 422); everything else goes through `mapPostgrestError`. Every repository statement filters by the route's `organization_id` explicitly, in addition to RLS. The owner FK is `(organization_id, owner_id) -> organization_members` with `on delete set null (owner_id)`, so removing a member unowns their companies without touching `organization_id`.
- **D-047 URL-driven Server Component lists; TanStack Table for rendering (CRM-017).** This refines D-026 and AGENTS.md section 10. List and detail pages are Server Components: query state (`q`, `sort`, `dir`, filters, `cursor`) lives in `searchParams` (parsed by a web-side parser built on the contract's list-query schema; invalid values drop to defaults, never a 500), the server fetches through `apiFetch`, and mutations are Server Actions that call the API; the browser never calls the API or Supabase. Tables use `@tanstack/react-table` v9 headlessly in client components with `manualSorting` driven by the URL. Changing sort or filters drops the cursor (a cursor is only valid for the sort and filters it was minted for); a rejected cursor redirects to the first page. TanStack Query is reserved for client-interactive server state (optimistic drag and drop on the board in CRM-023, async comboboxes) and arrives with the first such feature. Search and industry inputs debounce (300ms) into `router.replace`; discrete filter and sort changes use `router.push` so back/forward works. Version conflicts on edit keep the user's input and offer an explicit "Load latest version" (no auto-overwrite); the field-level diff is CRM-025.
- **D-048 Contacts: email dedupe, company link, name rules (CRM-018).** Copies D-043 to D-046. `normalized_email` is a stored generated column `lower(btrim(email))`, never client-writable and never set by the API. It is unique per organization among ACTIVE contacts (partial unique index `contacts_org_email_active_key`, `409 CONTACT_EMAIL_TAKEN`); an archived duplicate does not block a new contact and unarchiving into a clash is the same 409. Email is optional and the `email` check requires an already trimmed address (the API trims; the display keeps the user's casing). CRM-043's import dedupe uses the same rule: active contacts only, matched on `normalized_email`. The company link is the composite FK `(organization_id, company_id) -> companies (organization_id, id)` with `on delete set null (company_id)`; another tenant's company and a nonexistent one fail the FK identically (the check runs as the table owner), so the API answers `422 COMPANY_NOT_FOUND` with the same body and nothing leaks. Linking to an archived company is allowed; responses carry `company: { id, name, archived }`. `first_name` and `last_name` are each optional but one must be non-blank (`contacts_name_present`, mapped to 400 on update when it would blank both); `full_name` is a stored generated column used for display, sorting (`sort=name`) and `q`, so the keyset stays `(value, id)`. `q` matches `full_name` or `normalized_email`. `list_contacts` returns `table (...)` with `company_name` and `company_archived_at` from a left join on `companies` (RLS applies to the join); single-row reads embed the company via `companies!contacts_company_fkey`. Generated columns reject writes with `428C9` (before the column-grant `42501`).
- **D-049 TanStack Query and read-only route handlers for client reads (CRM-019).** The first client-interactive read, the async company combobox (contact form and contacts filter), adds `@tanstack/react-query` (exact `5.104.3`) with one `QueryClientProvider` in the `/app` layout (`retry: false`, `staleTime` 30s). Query keys start with `["org", orgId, ...]`. The browser still never calls the API or Supabase: the query function calls `GET /app/api/organizations/[orgId]/companies/search?q=`, a narrow BFF route handler under `/app` that validates `orgId` (uuid) and `q` (at most 100 characters) with Zod, calls `apiFetch` server-side with the session token, and answers only `{ items: [{ id, name, archived }] }` (20 active companies by name) with `Cache-Control: private, no-store`. Errors are `{ error: { code, requestId } }` with the API's status (502 when the API was unreachable or unreadable), never the raw body. GET only; mutations stay Server Actions; there is no generic proxy. `proxy.ts` answers `401` JSON (not a sign-in redirect) for signed-out calls under `/app/api/`. The combobox is the shadcn base-nova `combobox` (Base UI) with `modal` set: a non-modal typeable Base UI combobox marks the rest of the page `aria-hidden` while it still holds focusable controls, which fails axe `aria-hidden-focus`. Shared list, detail and conflict components were extracted for the second caller (`components/list-filters`, `list-parts`, `detail-parts`, `entity-actions`, `conflict-notice`, `owner-select`; `features/shared/*`).
- **D-050 Pipelines and stages are read-only for clients (CRM-020).** `select` only through RLS (`private.is_org_member`), with no write grants and no write policies, like a lookup table. The only writer is `create_organization` through `private.create_default_pipeline` (not security definer; the definer allow-list is unchanged). When a management feature arrives it adds RPCs or grants and a `version` column (D-044) together; until then a version column would be dead weight. Stages carry `unique (organization_id, id)` (the deals parent key, D-010), a composite FK to their pipeline, `unique (pipeline_id, position) deferrable initially deferred` (future reorders can swap positions in one transaction) and a case-insensitive unique name per pipeline. `GET /pipelines` embeds each pipeline's stages (bounded by construction) ordered by `position`, paginated by `(name, id)`.
- **D-051 Exactly one default pipeline per organization is a database invariant (CRM-020).** At most one: partial unique index `pipelines_one_default_per_org`. At least one: deferred constraint triggers on `organizations` (insert) and `pipelines` (delete, update of `is_default` / `organization_id`) call `private.assert_org_has_default_pipeline()`, which raises `DEFAULT_PIPELINE_REQUIRED` (P0001, registered as 409) at commit; it passes when the organization is gone (cascade). Consequence: every path that creates an organization must go through `create_organization` (D-002 is now fully implemented: org + OWNER + default pipeline and stages, atomically). No test helper or seed inserted organizations directly, so none needed changing. The migration redefines `create_organization` with `create or replace` (same behaviour, error codes and security) and backfills a default pipeline for existing organizations.

- **D-052 Deal stage and pipeline are not editable through PATCH (CRM-021).** `pipeline_id`, `pipeline_stage_id` and `closed_at` have no update grant, and the update request schema has no such keys (a strict object answers 400). The stage will change only through CRM-024's `move_deal_to_stage` RPC, so every move gets history, audit and outbox rows. Create may set the initial pipeline and stage; they default to the organization's default pipeline and its first `OPEN` stage by `position` (a stage alone is resolved inside the default pipeline). `deals_stage_fkey (organization_id, pipeline_id, pipeline_stage_id) -> pipeline_stages (organization_id, pipeline_id, id)` guarantees the stage belongs to the deal's pipeline in the same organization (`on delete restrict`; it needed `unique (organization_id, pipeline_id, id)` on `pipeline_stages`). The API looks up the pipeline and stage first, for a precise `422 PIPELINE_NOT_FOUND` / `STAGE_NOT_IN_PIPELINE`; the FKs stay the backstop and are mapped by constraint name. `closed_at` is maintained by `private.deals_set_closed_at` (before insert or update of the stage; WON/LOST sets `now()`, OPEN clears it; not definer, execute revoked). New error codes: `CONTACT_NOT_FOUND`, `PIPELINE_NOT_FOUND`, `STAGE_NOT_IN_PIPELINE` (all 422). Version conflicts use the generic `VERSION_CONFLICT` (D-044); the plan's `DEAL_VERSION_CONFLICT` example (section 22) maps to it.
- **D-053 Money is never a JS number (CRM-021).** Refines D-011. The database has `value numeric(14,2) not null default 0 check (value >= 0)` and `currency char(3) check (currency ~ '^[A-Z]{3}$')`. In contracts `value` is a decimal string matching `^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$` (no sign, exponent or leading zero; at most 999999999999.99), normalised to two decimals by pure string helpers (`normalizeMoney`); a JSON number or three decimals is a 400 with "Enter an amount like 1250 or 1250.50". PostgREST returns `numeric` as a JSON number, so every read selects `value::text` and `list_deals` returns `value` as text; writes send the validated string, and `DealsRepository` bridges the generated `number` type for the payload only. The value sort keysets on `(value, id)` with the cursor value cast back to numeric in SQL; cursors for that sort must carry an exact money string. No code path may use `parseFloat`, `Number(` or arithmetic on money: `apps/api/src/deals/money-guard.test.ts` greps `money.ts`, `deal.ts` and the deals module for it. Totals are SQL-only (CRM-032). Logs carry `dealId` but never the value or description.
- **D-054 Own vs all for deals (CRM-021).** OWNER/ADMIN/MANAGER hold `deals.write.all`, SALES_REP `deals.write.own`, everyone `deals.read.all`. `@RequireCapability` now accepts an any-of list (`["deals.write.all", "deals.write.own"]`): `CapabilityGuard` admits a caller holding any of them (an empty list fails closed), the route audit requires every listed capability to be known, and the OpenAPI registry emits `x-required-capability` as an array when there are several (a string for one). The service then enforces ownership on the LOADED deal with `canWriteOwned` -> `403 FORBIDDEN`: a rep can change or archive only deals they own, may create deals owned by themselves only (another `ownerId`, or `null`, is 403), and cannot reassign a deal away from themselves in a PATCH (403). RLS mirrors it (defence in depth): `deals_insert_own_or_all` and `deals_update_own_or_all` require membership and (`private.has_org_role(org, array['OWNER','ADMIN','MANAGER'])` or `owner_id = (select auth.uid())`), in `using` and `with check`, so a rep can neither edit a colleague's deal nor take one over. An authz tripwire pins `rolesWith("deals.write.all")` to those three roles. `CurrentMembership` decorator exposes the verified role to controllers; services derive capabilities with `capabilitiesFor`. An RLS refusal reaching the repository (a race) maps to 403, never a raw error.
- **D-055 CRM-024 runs before CRM-023, and CRM-025 after both.** CRM-023's issue text has the board "initially call a simple move endpoint". That would need an update grant on `deals.pipeline_stage_id`, which D-052 forbids: a stage change could then skip its history, audit and outbox rows. So CRM-024 ships `move_deal_to_stage` and `POST /organizations/:orgId/deals/:dealId/move { stageId, expectedVersion }`, and the board (CRM-023) calls it from the start. Plan and notes: #24, #23, #25.
- **D-056 The SYSTEM activity is added by CRM-026 (CRM-024).** The `activities` table does not exist yet, so `move_deal_to_stage` writes history, audit and outbox rows only. CRM-026 extends the function with `create or replace` to also insert the SYSTEM activity in the same transaction.
- **D-057 `move_deal_to_stage` is security definer (CRM-024).** Supersedes the "move RPC is security invoker too" remark in the deals migration (not edited). Clients have no write grants on `deals.pipeline_stage_id` (D-052), `deal_stage_history`, `audit_events` or `outbox_events`, so the RPC is the only way to change a stage and every move is atomic with its three rows. Because definer bypasses RLS, it repeats RLS's job, in this order: `AUTH_REQUIRED` (no `auth.uid()`), `NOT_FOUND` (not a member of `p_org_id`, so the org's existence is not confirmed), `NOT_FOUND` (no such deal; the row is locked `for update`), `FORBIDDEN` (not OWNER/ADMIN/MANAGER and not the owner, mirroring D-054), `DEAL_ARCHIVED` (409), `STAGE_NOT_IN_PIPELINE` (422; the stage must be in the deal's own pipeline, cross-pipeline moves are out of scope), `VERSION_CONFLICT`. Moving to the stage the deal is already in is an idempotent no-op after the version check (no version bump, no rows), like archive (D-044). Concurrent moves serialize on the row lock, so exactly one wins a given `expectedVersion`. It returns `(out_deal_id, out_version, out_moved, out_from_stage_id)`; the API re-reads the deal through the normal getter (one deal mapping). The service does not pre-check ownership: the RPC is authoritative (one round trip, no TOCTOU). Added to the catalog allow-list and `docs/security/rls-audit.md`. New error code `DEAL_ARCHIVED` (409).
- **D-058 Outbox event contract v1 (CRM-024).** `outbox_events` (`aggregate_type`, `aggregate_id`, `event_type`, `payload`, `published_at`, `attempts`, `last_error`; partial index on unpublished rows for the CRM-035 dispatcher) is invisible to clients (no grants) and has service-role-only policies, one per command because the catalog test forbids `FOR ALL`. `deal.stage_changed` payload: `{ schemaVersion: 1, organizationId, dealId, pipelineId, fromStageId, toStageId, fromStageType, toStageType, actorId, dealVersion, occurredAt }`, never the amount or description; `dealStageChangedEventSchema` in `packages/contracts/src/events.ts` is the Zod mirror and an integration test parses a real row. The outbox row `id` is the idempotency key for consumers (CRM-038, CRM-052). Service-role use for the outbox is justified when CRM-035 adds the dispatcher. `audit_events` (append-only; `entity_type` check limited to `deal` for now, extend with later issues) is readable by OWNER/ADMIN/MANAGER only, mirroring `audit.read` (tripwire in `authz.test.ts`); `deal_stage_history.actor_id` and `audit_events.actor_id` reference `auth.users` with `on delete set null`, so removing a membership does not erase who acted. Audit `before_data`/`after_data` hold `{ pipelineStageId, stageType, closedAt, version }` only.
- **D-059 The pipeline board uses `useOptimistic` + a Server Action, not TanStack Query (CRM-023).** Refines D-047, which reserved TanStack Query for "optimistic drag and drop on the board". Columns are server-rendered (one `listDeals` per stage, 50 newest-updated each, filtered by pipeline, owner, `q`); the client board applies the move with `useOptimistic` inside a standalone `startTransition`, awaits the `moveDeal` Server Action (which calls `POST .../deals/:dealId/move` with the card's `version`), and the action's `refresh()` replaces the optimistic value with server data (a failed move simply drops it and shows a banner). The browser still never calls the API, no client read route or cache is needed, and it is the pattern in the bundled Next docs. TanStack Query stays for async comboboxes. Dependencies: `@dnd-kit/core` 6.3.1 and `@dnd-kit/utilities` 3.2.2 (exact; `@dnd-kit/react` is pre-1.0, `@dnd-kit/sortable` is not needed because columns are not ordered by hand), and the shadcn base-nova `dropdown-menu` (Base UI Menu) for the "Move to" menu. Cards are draggable only by a dedicated grip handle so the name link keeps working; the server decides `movable` per card with `canEditDeal` (D-054). Keyboard dragging uses a custom coordinate getter (Left/Right jump a column) because dnd-kit's default nudges 25px. A column is cut at 50 cards with a "View all" link; per-column money totals are deliberately absent (SQL-only, D-053; CRM-032). Lesson: `sr-only` text is `position: absolute` and escapes an `overflow-x-auto` scroller unless the scroller is `relative`, which made the page scroll sideways.
- **D-060 Conflict review is a client-side three-way merge (CRM-025).** Completes the field-level diff deferred in D-047. On a save that returns 409 `VERSION_CONFLICT`, the deal, company and contact Server Actions re-read the record and return it as `latest` (omitted when the re-read fails with an API error, e.g. the record is gone; the form then falls back to the old "Load latest version" notice). The form compares form-value strings (money stays a decimal string): `base` (the version opened), `latest`, and `mine` (validated form output) through `mergeOnConflict` (`features/shared/conflict.ts`). Fields only they changed take their value, fields only I changed keep mine, fields both changed keep mine and are flagged, equal edits are not a conflict. The shared `ConflictReview` panel lists them in text (owner, company and contact ids resolved to names, money formatted) and offers "Apply my changes to the latest version" (resets the form onto `latest` with the merged values; it never saves, and the next PATCH carries `latest.version` and only the fields that differ) or "Discard my changes and load the latest version". Nothing auto-saves. Archive and unarchive conflicts keep refresh plus a message saying the page now shows the latest version. The "Move to" menu moved to `features/deals/move-menu.tsx` and is also on the deal page (hidden while editing); a stale move there refreshes and says so. Board banner: focus moves to it after a failed move and it has a Dismiss button (CRM-023 QA F1, F2).

## Open Questions (decide in the named issue, then record as a decision)

None open.

## Known Issues

- `eslint-plugin-react@7.37.5` (pulled in by `eslint-config-next@16.3.8`) crashes under ESLint 10 while auto-detecting the React version (`context.getFilename` was removed). `apps/web/eslint.config.js` sets `settings.react.version` explicitly as a workaround. Remove it once the plugin supports ESLint 10.

- CRM-017: the API's `industry` filter is an exact, case-sensitive match, so the web industry filter says "Exact name". A friendlier match (case-insensitive, or suggestions from existing values) belongs with CRM-031 (Filtering). The owner filter lists the first 100 members (noted in the UI). The "Clear filters" button disappears once clicked, so keyboard focus falls to the page; revisit in CRM-085 (keyboard pass).
- CRM-017: Next serves an unknown company id with HTTP 200 and the not-found page, because the route streams behind `loading.tsx` (the status line is sent before the lookup). The page carries the not-found content and Next's `noindex` meta; the HTTP status is not asserted.

- QA follow-ups from CRM-003 (tester):
  - **F5:** the theme follows the `.dark` class only, not `prefers-color-scheme`. Decide on theming (e.g. system preference + toggle) in CRM-086.
  - **F6:** the landing description leaves an orphan word at 390px. Use `text-balance` in CRM-086.
  - (F2, the `/sign-in` prefetch 404, was confirmed gone in the CRM-009 QA pass.)

- QA follow-ups from CRM-009 (tester, PR #119):
  - **F-1:** touch targets under 44px at 390px on `/sign-in`, `/sign-up` and `/app`: 32px inputs, 36px submit button, 18px text links and a 32px "Sign out" button. Fix globally (input and button sizes on touch, padded inline links) in CRM-084 (responsive pass). The CRM-011 QA pass (Q-4) found the same on `/onboarding` and in the org switcher: 36px trigger and menu items, 32px inputs, 20px Cancel link.
  - **F-2 (nit):** Chromium logs `net::ERR_ABORTED` for in-flight `/sign-in?_rsc=` prefetches when a navigation follows immediately. This is browser noise, not an error and not a 4xx/5xx. No action.

- QA follow-ups from CRM-012 (tester, PR #122):
  - **E (nit):** after a successful member removal, keyboard focus falls to `<body>` because the row that opened the dialog is gone. Move focus to the next row or the list heading. Fix in CRM-085 (keyboard pass).
  - The dialog focus trap briefly passes through a Base UI focus-guard span when Tab is pressed with no delay. It never rests outside the dialog. Re-check after Base UI upgrades.

- QA follow-ups from CRM-013 (tester, PR #123):
  - **Q-1 (minor):** after Enter on "Create invitation", the submit button is disabled while pending, so focus falls to `<body>`. The live region still announces the link. Move focus to the copy-link box or the result heading on success. Fix in CRM-085 (keyboard pass), together with CRM-012 finding E.
  - **Q-2 (nit):** the invite form keeps the last chosen role after a submit, so an Owner invite leaves Owner selected for the next one. Reset it to the default role after success.

- QA follow-ups from CRM-017 (tester, PR #132):
  - **Q17-1 (minor):** at 768px the six-column companies table is cramped and wraps domains and industries mid-word. There is no overflow. Revisit the column set or breakpoint in CRM-084 (responsive pass).
  - **Q17-2 (nit):** when the API is unreachable, `ApiErrorPanel` replaces the whole `/app` shell, so Sign out and the nav disappear. Render the panel inside the shell in CRM-083 (error states).

- QA follow-ups from CRM-019 (tester, PR #134):
  - **N-1 (nit):** while the company combobox shows "Searching…", the previous non-matching options stay listed and selectable. Clear them, or mark them stale, while a new query is pending.
  - **N-2 (nit):** an invalid `companyId` or `ownerId` in the contacts list URL is silently dropped, so the list is unfiltered while the URL keeps the bad value. Normalise the URL, or show a notice, in CRM-031 (filtering).

- QA follow-ups from CRM-022 (tester, PR #137). F1, F2, F3 and F5 were fixed in the PR; the re-test passed.
  - **F4 (minor):** touch targets under 44px at 390px on the deal form: 40px inputs and selects, 36px buttons, 24px combobox clear/chevron buttons, 16px "any company" checkbox. Same issue as CRM-009 F-1; fix in CRM-084 (responsive pass).
  - **F6 (nit):** the deal detail page title is the generic "Deal · Atlas CRM" (use the deal name). A list URL with a pipeline plus a stage from a different pipeline shows "Any stage" but returns zero rows; normalise the URL in CRM-031 (filtering), like CRM-019 N-2.
  - **F7 (nit):** at 1440px a long deal name squeezes the Owner column so "Mia Manager" wraps mid-word. Revisit the deals table column widths in CRM-084, with CRM-017 Q17-1.
  - Note: a blank value on create saves `$0.00` (the database default). Intended for now.
  - **N-3 (nit):** at 768px the contacts Email column wraps addresses mid-word, making rows three lines tall. Handle it together with Q17-1 in CRM-084.
  - Touch targets at 390px on the contacts screens (the combobox toggle is 24px, card links 18–24px) are the same as known issue F-1, for CRM-084.

- QA follow-ups from CRM-023 (tester, PR #139; PASS):
  - **F1 (minor):** after a conflict revert on the board, keyboard focus falls to `<body>` (a successful menu move returns it to the Move button). Fixed in CRM-025.
  - **F2 (minor):** board error banners have no dismiss control and push the columns down. Fixed in CRM-025.
  - **F3 (nit):** at 390px the List/Board switch and "Create deal" are 36px tall and card title links 21px. Same as CRM-009 F-1; fix in CRM-084.
  - Supervisor nit: "Create deal" on the board does not preselect the pipeline being viewed. Fix in CRM-031 (filtering).
  - Not tested: real touch drag (200ms hold) and screen-reader speech.

- QA follow-ups from CRM-025 (tester, PR #140; PASS):
  - **F2 (nit):** a stale "Move stage" on the deal page shows plain alert text and focus stays on the Move stage button (announced via `role="alert"`). Consider moving focus to the message in CRM-085 (keyboard pass).
  - F1 (archive/unarchive with a stale version succeeds when the record is already in the requested state) is the documented idempotent behaviour of D-044. No action.

- E2E tests that sign users up through the UI do not clean them up (only users created through `@atlas/testing` are removed). Local-only noise until CRM-073.
- `supabase start` publishes local ports 54321–54324 on `0.0.0.0` (CLI behaviour, not configurable). Acceptable on a trusted dev network; Redis is bound to localhost.

- The worker's generated `.env` uses the legacy `service_role` JWT (`SUPABASE_SERVICE_ROLE_KEY`). When the worker first uses Supabase (CRM-037), evaluate switching to the newer `sb_secret_…` secret key and rename the variable consistently.
- Required checks: not available on current plan. `gh api repos/daremau/atlas-crm/branches/main/protection` and `/rulesets` return 403 ("Upgrade to GitHub Pro or make this repository public"). The supervisor must wait for green CI before merging.

- The org switcher lists at most the first 100 organizations (`limit=100`); a searchable switcher is not built yet.
- Server Component errors reach the browser without their message in production, so `app/app/error.tsx` can only show the Next.js `digest`; expected API failures in the `/app` layout are rendered with the API `requestId` (`ApiErrorPanel`).
- `supabase/signing_keys.json` is now in `.prettierignore` (the generated key file made `format:check` fail locally).

## Environment Notes

Checked 2026-10-01 on the primary dev machine: Node v24.15.0, pnpm 10.32.1, Docker 29.8.1. Supabase CLI not installed globally (see D-008).

## Session Log

- 2026-10-01: Repository initialized (`git init`, no commits). Added `docs/implementation-plan.md` (original spec, verbatim), `AGENTS.md`, `PROGRESS.md`, and `CLAUDE.md` (imports AGENTS.md). No application code yet.
- 2026-10-01: Created private GitHub repo `daremau/atlas-crm`; created milestones M0–M4, `area:*` labels and issues #1–#110 (#N == CRM-N). Adopted supervisor (plans + review + merge) / coder subagent (implements via PR) workflow (AGENTS.md §2).
- 2026-10-01: CRM-001 implemented on branch `crm-001-repo-bootstrap`: pnpm workspace, Turborepo, Node 24 pin, `@atlas/typescript-config`, `@atlas/eslint-config`, placeholder `@atlas/contracts`, Prettier/EditorConfig/gitignore. Versions recorded as D-012. Deviation from plan: `library.json` sets `outDir`/`rootDir` via `${configDir}` because plain relative paths resolve against the shared config package, not the consuming package.
- 2026-10-01: CRM-002 implemented on branch `crm-002-docs-foundation`: added README.md, CONTRIBUTING.md and `.github/pull_request_template.md`; added a Status column (available/planned) to the AGENTS.md §5 command table. Docs only; `pnpm dev` is marked planned because it runs zero tasks until CRM-003.
- 2026-10-01: CRM-003 implemented on branch `crm-003-scaffold-apps`: `apps/web` (Next 16.3.8, Tailwind 4.3.3, shadcn Base UI button, landing page), `apps/api` (NestJS 12.1.2, `GET /health/live`), `apps/worker` (heartbeat + SIGTERM/SIGINT shutdown), new `nestjs`/`nextjs`/`node-app` tsconfig variants, shared `nest` ESLint export. `pnpm dev` is now real.
- 2026-10-01: CRM-004 implemented on branch `crm-004-local-infra`: `supabase` CLI 2.119 as root devDependency, `supabase/config.toml` (project_id `atlas-crm`), root `docker-compose.yml` (Redis 8.4), `pnpm infra:start/stop/status`. Verified start (twice) and stop (twice) against real Docker; infra left stopped. See D-014.
- 2026-10-01: CRM-005 implemented on branch `crm-005-env-config`: `packages/config` (`@atlas/config`, Zod 4.6.5), fail-fast config in api and worker, validated public env in web, `.env.example` per app, `pnpm env:local` generator, Vitest 5.0.3 with 27 unit tests, Turbo `test` task. Verified fail-fast (exit 1, names only), real api/worker start against local Supabase + Redis, and `next build` failing without `NEXT_PUBLIC_*`.
- 2026-10-01: Added reusable subagent definitions `.claude/agents/atlas-coder.md` and `atlas-tester.md`, plus `docs/process/supervisor-playbook.md`. Knowledge learned during the build now lives in these files, not in agent context.
- 2026-10-14: CRM-006 implemented on branch `crm-006-initial-ci`: Vitest wired into api (SWC), worker (`lifecycle.ts` extracted from `main.ts`), web and contracts; GitHub Actions workflow `ci.yml`; CI badge in README. See D-016.
- 2026-10-14: CRM-007 implemented on branch `crm-007-db-setup`: `db:*`/`seed` scripts, `private` schema + `set_updated_at()` base migration, stub seed, `@atlas/database-types` with `pnpm db:types` (D-017). Verified db:reset, db:lint, types diff-stable, private schema not exposed.
- 2026-10-14: CRM-008 implemented on branch `crm-008-profiles`: `profiles` table + sign-up trigger + RLS + column grants, pgTAP suite (22 tests) and `pnpm db:test`, regenerated database types. See D-018, D-019.
- 2026-10-14: CRM-009 implemented on branch `crm-009-auth-ui`: sign-up/sign-in/sign-out pages and Server Actions, `proxy.ts` session refresh and route protection, `/app` placeholder, shadcn input/label/card/field, Vitest unit tests and 4 Playwright smoke tests. See D-020.
- 2026-10-14: CRM-010 implemented on branch `crm-010-api-auth`: ES256 local signing key, `@atlas/contracts` error registry/Problem Details/`/me` schema, `@atlas/logger`, API request IDs, global `AuthGuard` with JWKS verification, `ProblemDetailsFilter`, nestjs-pino, `GET /api/v1/me`, unit and integration tests (`pnpm test:integration`). See D-021 to D-024.
- 2026-10-14: CRM-011 implemented on branch `crm-011-organizations`: `organizations`/`organization_members` tables, RLS helpers, `create_organization` RPC (pgTAP, 30 tests), contracts (errors, organization, pagination), API organizations module with PostgREST error mapping, cursor helper and body-limit/4xx handling, web onboarding, org switcher and server-only API client. See D-025 to D-030.
- 2026-10-14: CRM-012 implemented on branch `crm-012-memberships`: capability map and guards (`@OrgScoped`, `@RequireCapability`), co-member RLS, `list_members` / `change_member_role` / `remove_member` with last-owner row lock (pgTAP 49 tests), members API and `/app/settings/members` UI, date-fns, concurrency integration tests, Playwright specs. See D-031 to D-034.
- 2026-10-15: CRM-013 implemented on branch `crm-013-invitations`: `organization_invitations` (hash-only tokens, column-grant hides `token_hash`), create/revoke/preview/accept/list RPCs with pgTAP, invitations API module, `/invite` page, invite form with copy-once link, pending list with revoke, `next` plumbing through sign-in/sign-up, Playwright + axe specs. See D-035 to D-038.
- 2026-10-15: CRM-014 implemented on branch `crm-014-rbac`: full capability map and helpers, role-comparison lint rule, `GET /organizations/:orgId/me`, route audit and endpoint x role matrix tests, web gating via `/me`. See D-039, D-040.
- 2026-10-15: CRM-015 implemented on branch `crm-015-rls-harness`: `@atlas/testing` package (helpers migrated from api and web), tenant-isolation suite against PostgREST, pgTAP catalog tripwires, `docs/security/rls-audit.md`, CI `integration` job, e2e spec for the `/me` 404 recovery. See D-041, D-042. M0 complete.
- 2026-10-15: M0 acceptance pass (#128): all 7 journeys pass. Fixed #126 (destructive button contrast: `--destructive` darkened in light, lightened in dark; dark tint 8%/12%) and #127 (visible Copied / copy-failed feedback on the invite link), with axe regression tests that run with the confirm dialogs open.
- 2026-10-16: CRM-016 implemented on branch `crm-016-companies-api`: `companies` table (RLS, column grants, version trigger, trigram search), `list_companies` RPC, pgTAP suite, company contracts and error codes, companies API module, OpenAPI registry and `GET /api/v1/docs` with drift test, tenant-isolation and integration suites, authz matrix extended. See D-043 to D-046.
- 2026-10-16: CRM-017 implemented on branch `crm-017-companies-ui`: app shell (sidebar, menu sheet), `/app/companies` list (URL-driven, TanStack Table, keyset paging), create, detail with inline edit, conflict handling and archive/unarchive, Playwright + axe specs. See D-047.

- 2026-10-16: CRM-018 implemented on branch `crm-018-contacts-api`: `contacts` table (RLS, column grants, generated `full_name`/`normalized_email`, active-email unique index, composite company/owner FKs), `list_contacts` RPC, pgTAP suite, contact contracts and error codes, contacts API module and OpenAPI entries, tenant-isolation, integration and authz-matrix coverage. See D-048.

- 2026-10-16: CRM-019 implemented on branch `crm-019-contacts-ui`: shared list/detail/conflict components extracted from companies, TanStack Query + read-only company search route handler + shadcn combobox (D-049), `/app/contacts` list, create, detail/edit/archive, company detail contacts section, Contacts nav link, unit and Playwright + axe specs.
- 2026-10-16: CRM-020 implemented on branch `crm-020-pipelines`: `pipelines` / `pipeline_stages` (RLS select-only, composite FKs, deferrable stage positions), default pipeline in `create_organization` plus backfill and the deferred "one default" constraint (pgTAP 35 tests), pipeline contracts, read-only pipelines API module with OpenAPI, tenant-isolation and integration coverage. See D-050, D-051.
- 2026-10-16: CRM-021 implemented on branch `crm-021-deals-api`: `deals` table (RLS own/all, column grants without stage/pipeline/closed_at, composite stage-in-pipeline FK, `closed_at` trigger, money as numeric(14,2)), `list_deals` RPC (8 static branches, value as text), pgTAP suite (86 tests), deal and money contracts with three new error codes, any-of `@RequireCapability`, deals API module and OpenAPI entries, integration, tenant-isolation, authz-matrix (rep rows) and money-guard tests. See D-052 to D-054.
- 2026-10-21: CRM-022 implemented on branch `crm-022-deals-ui`: contacts search route handler and `ContactCombobox`, `/app/deals` list (filters, value sort, keyset paging), create, detail/edit/archive with `expectedVersion` and conflict handling, owner-only edit gating, Deals sections on company and contact pages, Deals nav link, money helpers (`formatMoney`, input cleaning; D-053) with the money guard extended to the web deals code, unit tests and `deals.spec.ts` (16 Playwright + axe tests).
- 2026-10-21: CRM-024 implemented on branch `crm-024-stage-move`: migration `deal_stage_move` (`deal_stage_history`, `audit_events`, `outbox_events` with RLS; security-definer `move_deal_to_stage`), `DEAL_ARCHIVED` error code, `dealStageChangedEventSchema` and `moveDealRequestSchema` contracts, `POST /organizations/:orgId/deals/:dealId/move` with OpenAPI entry, pgTAP suite (60 tests, incl. atomicity under a forced failure), integration (incl. concurrent moves), tenant-isolation, anon and authz-matrix coverage. See D-055 to D-058.
- 2026-10-21: CRM-023 implemented on branch `crm-023-pipeline-board`: `/app/deals/board` (server-rendered columns, owner/search/pipeline filters, 50-card cap with View all), dnd-kit drag (pointer, touch, keyboard) plus a "Move to" menu, `useOptimistic` + `moveDeal` Server Action with conflict/archived/forbidden messages, List | Board switch, unit tests and `deal-board.spec.ts` (Playwright + axe). See D-059.
- 2026-10-22: CRM-025 implemented on branch `crm-025-optimistic-concurrency`: conflict review (three-way merge helper, `latest` returned on a 409, shared `ConflictReview` panel on deal, company and contact edit forms), shared `MoveMenu` with a stage move on the deal page, board banner focus and Dismiss, extra API conflict integration tests and `deal-conflict.spec.ts` (two-context journeys, axe, keyboard). See D-060.
