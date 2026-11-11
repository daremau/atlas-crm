# Security (CRM-054; threat model CRM-060)

How Atlas CRM keeps one sales team's data away from another's, and where each layer is proven.
The per-table detail lives in [`security/rls-audit.md`](security/rls-audit.md) and the per-endpoint
detail in [`authorization.md`](authorization.md); this page is the overview, the threat model, the
coverage map, and the findings log of the CRM-054 full RLS audit.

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

## Threats (CRM-060)

Each threat below names its mitigations with the code and the tests that prove them. Residual
risks are stated, not buried.

- **IDOR (one tenant's object id used against another's).** The organization always comes from
  the route, never the body (D-005); non-members get `404` without confirming existence (D-025);
  composite FKs make cross-tenant references fail at the schema level (D-010); `*.own` pairs are
  enforced in services on the loaded record and repeated in RLS. Proven by the tenant-isolation
  suites (every domain reads/updates/deletes another tenant's ids) and the deals/tasks
  rep-vs-colleague matrix sections.
- **Cross-tenant access (lists, search, RPCs, Storage).** Same layers plus: invoker RPCs run RLS
  as the caller, definer RPCs repeat the checks in a fixed order, service-role paths carry an
  explicit `organization_id` (D-009), and Storage keys on the path's first segment (D-099).
  Proven by the tenant-isolation suite, the pgTAP catalog tripwires, and the CRM-058 Storage
  attack suite (overwrite/delete/traversal/signed-URL probes).
- **Session theft.** Session cookies are `httpOnly` (always), `Secure` in production, `SameSite:
Lax` (`apps/web/lib/supabase/server.ts`, `proxy.ts`; F-060-1 hardened the library default,
  which leaves cookies JavaScript-readable). JWTs live 1 hour with refresh rotation on
  (`supabase/config.toml`); the proxy refreshes and validates claims, never trusting `getSession`
  on the server. Tokens travel in JSON bodies, never URLs or logs (D-036), and invite pages send
  `Referrer-Policy: no-referrer`. Proven by `security-headers.spec.ts` (cookie flags), the auth
  e2e specs, and the token-absence log test.
- **Credential stuffing.** Authentication is Supabase Auth, not custom code: `sign_in_sign_ups`
  limited to 30 per 5 minutes per IP, minimum password length 8 (`supabase/config.toml`), no
  password handling in the repo to get wrong. Pinned by config review; no CAPTCHA/Turnstile is
  configured (future work for a public deployment).
- **CSRF.** The API takes Bearer tokens, so it has no ambient credentials to forge with; the
  browser mutates only through same-origin Server Actions; cookies are `SameSite: Lax`; and no
  state-changing GET exists (the generated inventory in `authorization.md` proves the method
  split, and the route audit fails on new unclassified routes).
- **XSS.** User content renders only through React escaping — `dangerouslySetInnerHTML` appears
  nowhere, pinned by `apps/web/tests/no-dangerous-html.test.ts`. Defence in depth: global
  `DENY`/`nosniff` headers plus a script/style-free CSP (`security-headers.spec.ts` asserts the
  headers with a clean console), control-character stripping in filenames, and formula escaping
  in reject reports (`reject-report.test.ts`). Residual risk: no script/style CSP nonces yet.
- **Malicious uploads.** 10 MiB enforced three times (multer, file validation, bucket limit);
  extension/MIME/content checks, NUL rejection and strict UTF-8 at the API gate; storage paths
  generated server-side with sanitized display names; the private bucket is RLS-gated; the worker
  streams with a 1 MiB per-record bound and validates every row. Proven by `file.test.ts`,
  `imports.int.test.ts` (including hostile filenames and latin-1 bytes) and the worker
  csv/validation suites (D-100).
- **Mass assignment.** Request schemas are strict allow-lists — unknown keys are `400`, and
  server-owned fields (`organization_id` from the route, `created_by`/`actor_id` from auth,
  versions via `expectedVersion`) are never taken from bodies; column grants repeat the rule.
  Proven by "rejects extra keys" controller tests and the 409 conflict suites.
- **Secret leakage.** The service-role key never appears in web code or `NEXT_PUBLIC_*` variables
  (pinned by `no-service-role.test.ts`); Pino redacts passwords, tokens and keys (redaction
  tests); `ConfigError` names variables without values; invite tokens travel in bodies and never
  reach logs (asserted by an integration log-capture test).

## Findings

Verified live (database, installed packages, running behavior), not just against the docs.
F-054 items are the CRM-054 audit; F-060-1 is this issue's.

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
- **F-060-1 — session cookies were JavaScript-readable (fixed).** `@supabase/ssr` defaults
  (`DEFAULT_COOKIE_OPTIONS` in the installed package) are `httpOnly: false` with no `secure`
  flag, and the app passed no `cookieOptions`. Both construction sites now set `httpOnly: true`,
  `Secure` in production and `SameSite: Lax`; nothing client-side reads cookies, so sign-in,
  refresh and BFF calls are unaffected (proven by the auth e2e specs and the new cookie-flags
  assertion in `security-headers.spec.ts`).

## Conventions for new tenant tables

AGENTS.md sections 7 and 9 are binding; the tripwires fail the build on violations. In short: RLS
on in the same migration, one policy per command with `with check` on writes, membership through
the `private` helpers, `(select auth.uid())` form, composite FKs, insert-only `organization_id`,
minimal column grants, service-role-only tables get per-command allow-policies, and every new
exposed RPC joins the anon drift tripwire.
