# Database

Postgres via Supabase local (parity with production Postgres). 18 tables in
`public`, ~90 indexes, 23 RPC functions — the counts below were re-queried from a
migrated database while writing this; if they drift, the migrations win.
Conventions (naming, types, money, RLS helpers) are normative in `AGENTS.md` §7.

```mermaid
erDiagram
    organizations ||--o{ organization_members : "has"
    profiles ||--o{ organization_members : "is member as"
    organizations ||--o{ companies : "owns"
    organizations ||--o{ contacts : "owns"
    organizations ||--o{ deals : "owns"
    organizations ||--o{ tasks : "owns"
    organizations ||--o{ activities : "owns"
    organizations ||--o{ audit_events : "owns (append-only)"
    organizations ||--o{ organization_invitations : "owns"
    organizations ||--o{ automation_rules : "owns"
    organizations ||--o{ outbox_events : "owns"
    organizations ||--o{ import_jobs : "owns"
    pipelines ||--o{ pipeline_stages : "has"
    pipeline_stages ||--o{ deals : "stages"
    companies ||--o{ contacts : "employs"
    companies ||--o{ deals : "linked"
    contacts ||--o{ deals : "primary contact"
    deals ||--o{ tasks : "linked"
    deals ||--o{ activities : "about"
    deals ||--o{ deal_stage_history : "history"
    automation_rules ||--o{ automation_executions : "runs"
    outbox_events ||--o{ event_deliveries : "attempts"
    profiles ||--o{ organizations : "created_by"
```

Every edge out of an organization-owned table is a **composite FK**
`(organization_id, id)` on the parent side (e.g.
`deals_company_fkey (organization_id, company_id) → companies (organization_id, id)`).
A row can never point at another tenant's row, even if application code passes the
wrong id — the database rejects it. `on delete` behavior is explicit everywhere:
org cascade down, member removal nulls ownership, stages are `restrict`.

## RLS (summary)

Full policy text lives in `docs/security/rls-audit.md`; the shape:

- Enabled on every `public` table, no exceptions. Membership checks go through
  `private.is_org_member(org)` / `private.has_org_role(org, roles)` (`stable`,
  `security definer`, `set search_path = ''`), so policies never recurse into
  `organization_members`. Policies use `(select auth.uid())`, evaluated once per
  statement, with separate per-command policies.
- RPCs are `security invoker` (RLS applies to the caller) except where membership
  cannot exist yet (`accept_invitation`, invitation preview), which are narrowly
  `security definer` with an explicit authorization check inside. All RPCs set
  `search_path = ''`, schema-qualify everything, revoke `execute` from
  `public, anon`, and raise stable `P0001` domain codes the API maps to Problem
  Details — raw Postgres errors never reach clients.
- `audit_events` is append-only: no update/delete policies, RPCs and audit triggers are the only writers. Entity types cover deal, task, company, contact, member, invitation and organization (extended in stages; `\d audit_events` is authoritative).

## Indexes

Strategy, not a catalog (`\d <table>` is authoritative):

- Every organization-owned table leads with `(organization_id, …)`. List-keyset
  indexes match their `ORDER BY` exactly (e.g. `(org, created_at desc, id desc)`),
  or the planner cannot use them for the keyset pagination every list endpoint uses.
- Trigram GINs (`gin_trgm_ops`) on `companies.name`, `contacts.full_name`,
  `contacts.normalized_email`, `deals.name` back substring search
  (`docs/performance.md` CRM-077 measured them adequate at 10k rows/org).
- Partial indexes where the predicate is selective: outbox claim
  (`where published_at is null`), `SKIP LOCKED`-friendly dispatch order,
  `tasks_org_status_due_idx` with `coalesce(due_at, 'infinity')` so undated tasks
  sort last, import link FKs `where … is not null`.
- Lesson recorded in `docs/performance.md` F-076-1: an index the planner never
  picks under RLS misestimates is write amplification — new query shapes arrive
  with their `EXPLAIN`, measured as a member, or the index does not land.

## Constraints

- Keys and time: `uuid` PKs, every timestamp `timestamptz` with `created_at` default
  and `updated_at` maintained by a shared trigger.
- Money: `numeric(14,2)` + `char(3)` currency check; never floats. API contracts
  carry money as decimal strings; aggregates are computed in SQL (D-053).
- Enumerations are `text` + `check (col in (…))` (`role`, stage `type`, activity
  `type`, task `status`/`priority`, import `status`), mirrored as Zod enums in
  `@atlas/contracts`.
- Soft delete via `archived_at`; list queries exclude archived rows by default.
- Optimistic concurrency: `deals.version` (integer, default 1); mutating writes
  check `where id = $1 and version = $expected` and return 409 on mismatch.

## Transactions

Multi-table writes that must succeed or fail together live in RPC functions
(single statement round trip, single transaction):

| Function                               | Atomic unit                                                       |
| -------------------------------------- | ----------------------------------------------------------------- |
| `create_organization`                  | organization + creator OWNER membership + default pipeline/stages |
| `accept_invitation`                    | membership insert + invitation consume                            |
| `move_deal_to_stage`                   | deal update + version bump + stage history + audit + outbox event |
| `complete_task` / `reopen_task`        | task update + audit                                               |
| `claim_outbox_events`                  | exclusive claim (`SKIP LOCKED`, bounded batch) for the dispatcher |
| `insert_import_contacts`               | one import batch insert                                           |
| `execute_automation_actions`           | automation effects + execution settle                             |
| `change_member_role` / `remove_member` | membership write + audit                                          |

The outbox rule: a domain write and its `outbox_events` row commit together, so a
published event always reflects committed state and an unpublished row is always
retried — never the reverse. Anything that does not need atomicity stays out of
SQL functions and lives in the API service layer.
