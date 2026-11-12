# Tenant isolation suite (CRM-071)

Dedicated attack suite for the core security property: one tenant's signed-in user can
never read, change, or infer another tenant's rows — through PostgREST, RPCs, Storage
objects, or the API. It complements (not replaces) the pgTAP catalog tripwires
(`supabase/tests/00_catalog.test.sql`: RLS on every table, no `FOR ALL` policies,
single-command policies, pinned `search_path`) and the per-threat analysis in
`docs/security.md`.

## Adversary model

Two tenants built with **real signed-in users** (publishable key + JWT, no API in the
path): org A (owner, admin, manager) and org B (owner). B is the adversary — another
tenant's authenticated user, plus a buggy client that sends the wrong ids. A separate
file covers anonymous (no JWT) access over all tables and RPCs. Service-role paths are
_not_ attackable by construction (grants revoked; only the worker and the outbox
dispatcher hold the key — see D-009), so the suite asserts their _absence_ for signed-in
users instead.

## Layers

Each table is attacked at two layers:

1. **PostgREST + RLS directly** — raw `select/insert/update/delete` and RPC calls with
   real user JWTs. This proves the database enforces isolation even if application code
   is wrong (tenant-consistent composite FKs, `organization_id`-first indexes,
   server-owned columns).
2. **Through the API** (`apps/api/test/*.int.test.ts` and the `*_API` describes here) —
   outsiders get 404 (never 403, so existence is not confirmed — D-025), members without
   the capability get 403, and response bodies are identical across the boundary.

## Matrix

| File                           | Tables                                                 | Attack classes                                                                                                                                                                                      |
| ------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `anon.int.test.ts`             | all 17 tenant tables + every exposed RPC               | anonymous select/insert/update/delete → denied; RPC calls → denied (drift tripwire: a new table or RPC fails here until covered)                                                                    |
| `activities.int.test.ts`       | activities                                             | cross-org read by org/deal/id (0 rows), insert-as-other, update/delete, cross-org link via composite FK, API list + filters + SYSTEM rows                                                           |
| `audit.int.test.ts`            | audit_events                                           | direct reads hidden (own org readable), API serves own org only + rejects bad filters, reps see nothing                                                                                             |
| `automation-rules.int.test.ts` | automation_rules                                       | role gating (owner/admin only), cross-org read/update/delete, manager create denied, invalid payload at the DB boundary                                                                             |
| `companies.int.test.ts`        | companies                                              | list RPC scoping, insert-as-other (even as own owner), update/archive no-ops, org move refused (`organization_id` not updatable), no delete for anyone, server-owned columns                        |
| `contacts.int.test.ts`         | contacts                                               | same shape as companies, plus cross-org company link → 23503 and duplicate-email scoping per org                                                                                                    |
| `dashboard.int.test.ts`        | aggregates over tenant tables                          | API returns own org only (404 across), direct reads hidden                                                                                                                                          |
| `deals.int.test.ts`            | deals, deal_stage_history, audit_events, outbox_events | full matrix incl. stage moves into another org's pipeline (composite FK), cross-org link rejection, history/audit visibility by role, outbox unreadable/unwritable                                  |
| `imports.int.test.ts`          | import_jobs                                            | per-org reads, insert attribution (`created_by` server-owned), no client update/delete, `fail_import_job` creator-only + once                                                                       |
| `invitations.int.test.ts`      | organization_invitations                               | visibility by role, token_hash never selectable, direct writes denied, cross-org RPC → NOT_FOUND, manager FORBIDDEN-vs-404, accept by the wrong address, expiry, revoke, double-accept race, limits |
| `members.int.test.ts`          | organization_members                                   | read scoping, no direct writes (RPCs only), cross-org role change/remove → NOT_FOUND, self-promotion by id naming                                                                                   |
| `organizations.int.test.ts`    | organizations                                          | read scoping, no direct writes (RPCs only)                                                                                                                                                          |
| `pipelines.int.test.ts`        | pipelines, pipeline_stages                             | read scoping, no writes for anyone including the owner (pipeline API is read-only by design)                                                                                                        |
| `profiles.int.test.ts`         | profiles                                               | cross-user reads only with a shared org, no cross-user updates, only own display_name/avatar updatable                                                                                              |
| `search.int.test.ts`           | cross-table search                                     | direct reads hidden, API returns own org only (404 across)                                                                                                                                          |
| `storage.int.test.ts`          | import objects (`<orgId>/...` paths)                   | outsider download/sign/list/upload denied, member symmetry, overwrite/delete no-ops, traversal containment, bearer-scoped signed URLs                                                               |
| `tasks.int.test.ts`            | tasks                                                  | full matrix incl. cross-org link + assignee checks via composite FKs, complete/reopen RPC scoping, API 404s                                                                                         |

`fixture.ts` holds the shared harness: `createTenants()` (A + roles, B), `randomTokenHash()`,
`expectPgError` (asserts an exact SQLSTATE — "no error" is never isolation), and
`expectDomainError` (asserts a stable RPC code from `P0001`).

## Running it

Local Supabase + Redis must be up (`pnpm infra:start`, then `pnpm db:reset` once):

```bash
pnpm --filter @atlas/api exec vitest run --config vitest.integration.config.ts test/tenant-isolation/
```

One file at a time by appending its path. The full API integration run (`pnpm test:integration`)
includes this directory. CI runs it in the `integration` job.

## Extending it (checklist for a new tenant table or org route)

1. Migration: `enable row level security`, per-command policies, grants revoked/added —
   the catalog tripwires fail CI until this is right.
2. RLS policies through the `private.is_org_member` / `private.has_org_role` helpers.
3. A new or extended file here: positive control (own data visible), cross-org
   read/write/delete (0 rows / 42501 / unchanged), ID guessing (random uuid → 0 rows),
   reference attacks (cross-org links → 23503), server-owned columns, RPCs with swapped
   `p_org_id` → NOT_FOUND, and the API layer (outsider 404 with identical body).
4. Anon file: add the table (and any RPC) to the `TABLES`/call lists.
5. `docs/security/rls-audit.md` row for the new table.

## Known limits

- pgTAP and these suites each run in a single session, so concurrent-claim races
  (`FOR UPDATE SKIP LOCKED` double-claims) live in the API integration suite instead.
- Worker-internal tables (`outbox_events`, `event_deliveries`) are asserted as
  unreadable/unwritable; their cross-tenant correctness follows from system-written
  rows plus the service-role confinement (D-009).
