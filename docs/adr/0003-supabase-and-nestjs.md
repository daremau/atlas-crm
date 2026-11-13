# ADR 0003: Supabase for data, NestJS in front, no browser CRUD

Status: Accepted (stack since CRM-001; boundaries enforced by tests).

## Context

The project needs Postgres rigor (constraints, transactions, RLS), real
authentication, and private file storage — without operating any of them. The
obvious Supabase shortcut is direct browser CRUD through PostgREST with RLS as
the only server. That leaves authorization as bare row filters (no capability
model, no `*.own` vs `*.all` distinction), validation as table constraints
only (no problem-shaped errors, no request IDs), and every future domain rule
with nowhere to live except triggers and policies.

## Decision

Supabase provides the data plane; NestJS owns everything the browser may do:

- Postgres carries constraints, composite tenant FKs, RPC functions and RLS —
  the last line of defence, never the only one (docs/database.md, ADR 0001).
- Auth issues the JWTs; the browser/SSR client uses the publishable key for
  auth/session only. Web route handlers under `/app/api/…` are read-only,
  validate `orgId`, and call the API server-side with the session token (D-049).
- Every CRM read and write goes REST → NestJS → user-scoped Supabase client:
  JWT verification, membership guard (404 for outsiders), capability guard
  (`@RequireCapability`, fails closed), Zod validation, service + repository
  layers, Problem Details with stable codes and request IDs. RLS then repeats
  the tenant rule on the rows themselves.
- The service-role key never appears in `apps/web`, any `NEXT_PUBLIC_*`
  variable, logs or error responses — pinned by
  `apps/web/tests/no-service-role.test.ts`, which fails the build on violation.

## Consequences

- Authorization lives in one capability map (`@atlas/contracts`), not scattered
  across policies; `*.own` enforcement happens in services against the loaded
  record, with RLS as the backstop rather than the whole story.
- The API is a stable contract for the UI (and for the demo seed, e2e and
  tenant-isolation suites that drive it); swapping the data plane later would
  not move the browser.
- Cost: an extra hop and a NestJS process to run for what PostgREST could serve
  directly — accepted because the portfolio product is the correctness story
  (RBAC + RLS, atomic writes, outbox), which needs a place to live.
- Trigger to revisit (named, not scheduled): realtime/collaborative editing
  needs where a direct Supabase channel demonstrably beats polling — and then
  only for reads already authorized, never as a CRUD bypass.
- Rejected: direct browser CRUD (no capability layer, no error contract, domain
  logic stranded in SQL); self-run Postgres + custom auth/storage (operations
  with no upside at this scale); Firebase-style BaaS without Postgres RLS and
  transactional RPCs.
