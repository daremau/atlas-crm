# Security (CRM-054)

How Atlas CRM keeps one sales team's data away from another's, and where each layer is proven.
The per-table detail lives in [`security/rls-audit.md`](security/rls-audit.md); this page is the
overview, the coverage map, and the findings log of the CRM-054 full RLS audit.

## Threat model

Small sales teams share one database. Every signed-in user belongs to one or more organizations;
every CRM row belongs to exactly one. The adversary is another tenant's authenticated user (and,
secondarily, a buggy client or a leaked publishable key): they must never read, change, or infer
another organization's rows — including through RPCs, Storage objects, and error messages. The
service-role key bypasses everything by design and never leaves the server (worker, API outbox
module, tests).

## Enforcement layers

Each layer repeats the tenant check, so a bug in one is caught by the next:

1. **Route membership** (`OrganizationMembershipGuard`): every `:orgId` route loads the caller's
   membership; non-members get `404`, never `403` (D-025), so organization existence is not
   confirmed. Proven by `route-audit.test.ts` and the endpoint × role matrix.
2. **Capabilities** (`CapabilityGuard` + `packages/contracts/src/authz.ts`, the only place roles
   map to permissions): members without the capability get `403` (D-032). Audited in CRM-055.
3. **Row-level security**: every `public` table has RLS with per-command policies (D-001); tenant
   tables filter `organization_id` through `private.is_org_member` / `private.has_org_role`
   (stable definers, no recursive policies); writes the client must never do go through RPCs that
   repeat the checks (D-057). Proven by the pgTAP catalog tripwires (`00_catalog.test.sql`) and
   the tenant-isolation suite with real signed-in users.
4. **Constraints**: composite FKs (`organization_id` + id, D-010) make cross-tenant references
   impossible at the schema level even if application code is wrong; `organization_id` is
   insert-only on every tenant table, so a row can never change tenant.

Service-role code paths (worker, outbox dispatcher) have no RLS safety net: every query carries an
explicit `organization_id` from a trusted, system-written source (D-009).

## Coverage map

| Area                                 | Tables                                                                          | Proven by                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Orgs, members, invitations, profiles | `organizations`, `organization_members`, `organization_invitations`, `profiles` | tenant-isolation `organizations/members/invitations/profiles` + pgTAP        |
| Companies, contacts                  | `companies`, `contacts`                                                         | tenant-isolation `companies/contacts/search` + pgTAP                         |
| Pipelines, deals, history            | `pipelines`, `pipeline_stages`, `deals`, `deal_stage_history`                   | tenant-isolation `pipelines/deals` (history asserted with moves) + pgTAP     |
| Tasks, activities                    | `tasks`, `activities`                                                           | tenant-isolation `tasks/activities` + pgTAP                                  |
| Search, dashboard                    | (read-only over the above)                                                      | tenant-isolation `search/dashboard` + pgTAP                                  |
| Audit                                | `audit_events`                                                                  | tenant-isolation `audit` + pgTAP                                             |
| Imports (+ Storage objects)          | `import_jobs`, `storage.objects` (`crm-imports`)                                | tenant-isolation `imports/storage` + pgTAP (`import_jobs`, `storage`)        |
| Automations                          | `automation_rules`                                                              | tenant-isolation `automation-rules` + pgTAP                                  |
| Service-role-only tables             | `outbox_events`, `event_deliveries`, `automation_executions`                    | pgTAP grant tests + anon drift tripwire (no client access exists to isolate) |

## Findings (CRM-054 audit)

Verified live against the database (`pg_policies`, grants, indexes, function volatility/grants),
not just against the docs. `F-054-1` corrects a standing decision; the rest were fixed in-issue.

- **F-054-1 — D-093 mis-stated the assignee FK (corrected, no code change).** `tasks.assigned_to`
  does have a composite FK to `organization_members` (`tasks_assignee_fkey`, `ON DELETE SET NULL`),
  so a stale assignee (removed member) fails the automation RPC with `23503` and the executor
  marks FAILED — it never dangles. Proven by a new pgTAP assertion; D-095 records the correction.
- **F-054-2 — RLS audit doc mislabeled invoker functions (fixed).** `claim_outbox_events`,
  `fail_outbox_event` and `execute_automation_actions` are `security invoker`, but sat in the
  "Security-definer functions" table. Moved to a labeled service-role-invokers paragraph; the
  catalog allow-list was already correct.
- **F-054-3 — RLS audit doc drift (fixed).** Added the missing `get_dashboard` RPC row, corrected
  "only writer of SYSTEM activities" (three writers now), and bumped the header to CRM-054.
- **F-054-4 — Missing sweep index (fixed with a migration).** The executor claims executions by
  `(organization_id, event_id)`, but the only index led with `rule_id`. Added
  `automation_executions_org_event_idx`. Every other policy qual already has org-first index
  support (verified table by table); helper lookups hit `organization_members_pkey`,
  `organization_members_user_id_idx` and `organization_members_org_role_idx`.
- **F-054-5 — `activities` has no plain org-first index (deferred to CRM-075/076).** Policy checks
  don't need one (the helpers are indexed), but org-scoped timeline scans may want
  `(organization_id, occurred_at)`; that is query optimization, explicitly those issues' scope.

## Conventions for new tenant tables

AGENTS.md sections 7 and 9 are binding; the tripwires fail the build on violations. In short: RLS
on in the same migration, one policy per command with `with check` on writes, membership through
the `private` helpers, `(select auth.uid())` form, composite FKs, insert-only `organization_id`,
minimal column grants, service-role-only tables get per-command allow-policies, and every new
exposed RPC joins the anon drift tripwire.
