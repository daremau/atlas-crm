# RLS audit (CRM-015, updated in CRM-021)

State of row-level security for every table in `public`, as of CRM-021. The catalog tripwires in
`supabase/tests/00_catalog.test.sql` (run by `pnpm db:test`, and in CI) keep the structural claims
below true: RLS on every table, no `FOR ALL` policies, `(select auth.uid())` only, pinned
`search_path`, no `anon` access, and an exact security-definer allow-list. Behaviour is proven by
the tenant-isolation suite (`apps/api/test/tenant-isolation/`) and the pgTAP suites next to the
catalog test. CRM-054 repeats this audit for the tables added in M1/M2.

Roles: `anon` (no JWT), `authenticated` (signed-in user, RLS applies), `service_role` (bypasses
RLS; used by tests and, later, the worker, see D-009).

## Tables

| Table                      | RLS | Policies (per command)                                                                                                                                                                                                                                                      | `anon` | `authenticated` grants                                                                                                                                                                                                                                                                             | Writers                                                                                                                                                                                                                                                    | Helpers used                                    |
| -------------------------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `profiles`                 | on  | select: own row, or co-member (`profiles_select_own`, `profiles_select_co_member`); update: own row (`profiles_update_own`); no insert/delete                                                                                                                               | none   | `select`; `update (display_name, avatar_url)` only                                                                                                                                                                                                                                                 | insert: `private.handle_new_user` trigger on `auth.users`; update: the owner directly (two columns); delete: cascade from `auth.users`                                                                                                                     | `private.shares_org_with`                       |
| `organizations`            | on  | select: members (`organizations_select_member`); no insert/update/delete                                                                                                                                                                                                    | none   | `select`                                                                                                                                                                                                                                                                                           | insert: `create_organization`                                                                                                                                                                                                                              | `private.is_org_member`                         |
| `organization_members`     | on  | select: members of the same organization (`organization_members_select_member`); no insert/update/delete                                                                                                                                                                    | none   | `select`                                                                                                                                                                                                                                                                                           | insert: `create_organization`, `accept_invitation`; update: `change_member_role`; delete: `remove_member`                                                                                                                                                  | `private.is_org_member`                         |
| `organization_invitations` | on  | select: OWNER/ADMIN of the organization (`organization_invitations_select_managers`); no insert/update/delete                                                                                                                                                               | none   | `select` on every column except `token_hash` (column-level grant)                                                                                                                                                                                                                                  | insert: `create_invitation`; update: `revoke_invitation`, `accept_invitation`, and `create_invitation` (retires an expired duplicate); no delete                                                                                                           | `private.has_org_role`                          |
| `companies`                | on  | select / insert / update: members of the organization (`companies_select_member`, `companies_insert_member`, `companies_update_member`, all `with check`); **no delete policy** (archive only)                                                                              | none   | `select`; `insert (organization_id, owner_id, name, domain, website, phone, industry, description)`; `update (owner_id, name, domain, website, phone, industry, description, archived_at)`                                                                                                         | the caller directly (D-043); `id`, `version`, timestamps are never client-writable and `organization_id` is insert-only                                                                                                                                    | `private.is_org_member`                         |
| `contacts`                 | on  | select / insert / update: members of the organization (`contacts_select_member`, `contacts_insert_member`, `contacts_update_member`, all `with check`); **no delete policy** (archive only)                                                                                 | none   | `select`; `insert (organization_id, company_id, owner_id, first_name, last_name, email, phone, job_title, notes)`; `update (company_id, owner_id, first_name, last_name, email, phone, job_title, notes, archived_at)`                                                                             | the caller directly (D-043); generated columns (`full_name`, `normalized_email`), `id`, `version`, timestamps are never client-writable and `organization_id` is insert-only                                                                               | `private.is_org_member`                         |
| `deals`                    | on  | select: members (`deals_select_member`); insert / update: members who are OWNER/ADMIN/MANAGER **or** own the row (`deals_insert_own_or_all`, `deals_update_own_or_all`, `using` on the old row and `with check` on the new one, D-054); **no delete policy** (archive only) | none   | `select`; `insert (organization_id, company_id, primary_contact_id, owner_id, pipeline_id, pipeline_stage_id, name, description, value, currency, expected_close_date)`; `update (company_id, primary_contact_id, owner_id, name, description, value, currency, expected_close_date, archived_at)` | the caller directly (D-043); `pipeline_id`, `pipeline_stage_id` and `closed_at` are not updatable (D-052; `closed_at` is set by `private.deals_set_closed_at`), `id`, `version`, timestamps are never client-writable and `organization_id` is insert-only | `private.is_org_member`, `private.has_org_role` |
| `pipelines`                | on  | select: members (`pipelines_select_member`); no insert/update/delete (D-050)                                                                                                                                                                                                | none   | `select`                                                                                                                                                                                                                                                                                           | insert: `create_organization` via `private.create_default_pipeline`; no client writes                                                                                                                                                                      | `private.is_org_member`                         |
| `pipeline_stages`          | on  | select: members (`pipeline_stages_select_member`); no insert/update/delete (D-050)                                                                                                                                                                                          | none   | `select`                                                                                                                                                                                                                                                                                           | insert: `create_organization` via `private.create_default_pipeline`; no client writes                                                                                                                                                                      | `private.is_org_member`                         |

`service_role` keeps Supabase's default full grants on every table (it bypasses RLS by design).

No table has a `FOR ALL` policy; there are no views, materialized views or foreign tables in `public`.

## RPC functions (callable through PostgREST by `authenticated` only)

`anon` and `PUBLIC` have no execute right on any function in `public` or `private`.

| Function                                                                                                                  | Security | Authorization inside                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `create_organization(name, slug)`                                                                                         | definer  | `auth.uid()` required; caller becomes OWNER; also creates the default pipeline and stages (D-002)                |
| `list_members(org, limit, after_name, after_id)`                                                                          | invoker  | RLS (co-members)                                                                                                 |
| `change_member_role(org, user, role)`, `remove_member(org, user)`                                                         | definer  | `private.authorize_member_change`: member (else `NOT_FOUND`), OWNER/ADMIN, owner rules                           |
| `create_invitation(...)`, `revoke_invitation(org, id)`                                                                    | definer  | member (else `NOT_FOUND`), OWNER/ADMIN (else `FORBIDDEN`), only OWNER touches OWNER invitations                  |
| `get_invitation_preview(token_hash)`, `accept_invitation(token_hash)`                                                     | definer  | `auth.uid()` required; token hash; accept also matches the caller's confirmed email                              |
| `list_invitations(org, limit, after_created_at, after_id)`                                                                | invoker  | RLS (OWNER/ADMIN)                                                                                                |
| `list_companies(org, limit, sort, dir, after_value, after_id, owner, industry, archived, q)`                              | invoker  | RLS (members); static `sort x dir` branches, no dynamic SQL                                                      |
| `list_contacts(org, limit, sort, dir, after_value, after_id, company, owner, archived, q)`                                | invoker  | RLS (members, also on the companies join); static `sort x dir` branches, no dynamic SQL                          |
| `list_deals(org, limit, sort, dir, after_value, after_id, pipeline, stage, status, owner, company, contact, archived, q)` | invoker  | RLS (members, also on the joins); static `sort x dir` branches, no dynamic SQL; `value` returned as text (D-053) |

Internal (not executable by any client role): `private.set_updated_at`, `private.bump_version`,
`private.handle_new_user`, `private.authorize_member_change`, `private.create_default_pipeline` (not definer; called only by `create_organization` and the CRM-020 backfill) and `private.assert_org_has_default_pipeline` (deferred constraint-trigger function, D-051; security definer, see below) and `private.deals_set_closed_at` (trigger function, D-052; not definer). The RLS helpers `private.is_org_member`, `private.has_org_role`
and `private.shares_org_with` are executable by `authenticated` only, because policies call them as
the caller. The `private` schema is not exposed by PostgREST (D-017).

## Security-definer functions

This list is the allow-list in `00_catalog.test.sql` (test 9). Adding a definer function means
adding it there with a one-line reason **and here**.

| Function                                  | Why it needs `security definer`                                                                                                           |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `private.assert_org_has_default_pipeline` | Deferred D-051 check at commit: must see the org and its pipelines regardless of the committing role's RLS. Read-only; no client execute. |
| `private.authorize_member_change`         | Reads and locks membership rows regardless of RLS; authenticates and authorizes the caller itself.                                        |
| `private.handle_new_user`                 | Auth trigger: the inserting role (`supabase_auth_admin`) has no rights on `public.profiles`.                                              |
| `private.has_org_role`                    | RLS helper: reads `organization_members` without recursing into its own policies.                                                         |
| `private.is_org_member`                   | RLS helper: same reason.                                                                                                                  |
| `private.shares_org_with`                 | RLS helper for co-member profile visibility; answers only a boolean about the caller's memberships.                                       |
| `public.accept_invitation`                | The invitee is not a member yet, so RLS hides the invitation; checks token hash and confirmed email.                                      |
| `public.change_member_role`               | Clients have no write grants on `organization_members` (D-029); authorizes via the helper above.                                          |
| `public.create_invitation`                | Clients have no write grants on `organization_invitations`; checks membership and role first.                                             |
| `public.create_organization`              | Clients cannot insert into `organizations`/`organization_members`; only ever makes the caller OWNER.                                      |
| `public.get_invitation_preview`           | The invitee is not a member yet; reveals a few fields, and only to the holder of the token hash.                                          |
| `public.remove_member`                    | Clients have no write grants on `organization_members` (D-029); authorizes via the helper above.                                          |
| `public.revoke_invitation`                | Clients have no write grants on `organization_invitations`; checks membership and role first.                                             |

## Domain tables: direct writes under RLS (D-043)

Membership and auth tables are RPC-only because a direct insert would let a user grant themselves
access (D-029). Domain tables such as `companies` are different: any member may create and edit
rows of their own organization, so they take direct writes through the caller's user-scoped client.
Safety is layered: per-command policies with `with check`, column-level grants (a client cannot
write `id`, `version`, timestamps, or change `organization_id`), a composite foreign key from
`(organization_id, owner_id)` to `organization_members` (an owner must belong to the same
organization), and no delete grant. Contacts follow the same pattern (D-048), plus a composite FK
`(organization_id, company_id)` to `companies`, so a contact can never link to another tenant's company.
`companies.read`/`write` and `contacts.read`/`write` are held by every role
today, so the policies use `private.is_org_member`; if `authz.ts` ever restricts
`companies.write` or `contacts.write`, switch the insert/update policies to `private.has_org_role` (a tripwire in
`packages/contracts/src/authz.test.ts` fails first). `pg_trgm` lives in the `extensions` schema;
its functions are extension-owned and outside the catalog tripwires by design.

## Pipelines and stages (D-050, D-051)

`pipelines` and `pipeline_stages` are read-only for clients, like a lookup table: `select` through
`private.is_org_member`, no write grants, no write policies. Stages reference pipelines through the
composite FK `(organization_id, pipeline_id)`, so a stage cannot join another tenant's pipeline.
"Exactly one default pipeline per organization" is a partial unique index (at most one) plus a
deferred constraint trigger (at least one, checked at commit), so every organization creation path
must go through `create_organization`. No new `security definer` function was added.

## Findings

No RLS defect was found in the tables that exist at CRM-016. Every cross-tenant read returned zero
rows, every direct write was denied with `42501`, and every RPC aimed at another tenant's
organization raised `NOT_FOUND` (see the tenant-isolation suite).

## Conventions every new tenant table must follow

See AGENTS.md section 7 and section 9. The tripwires fail the build if a new table lacks RLS or a
policy, grants anything to `anon`, uses a `FOR ALL` policy or a bare `auth.uid()`, or if a new
function lacks a pinned `search_path` or is executable by `anon`/`PUBLIC`.

Deals (D-052 to D-054) add two twists. Writes are **own vs all**: the insert and update policies let OWNER/ADMIN/MANAGER (`deals.write.all`) write any deal and everyone else only deals whose `owner_id` is themselves; because `using` checks the old row and `with check` the new one, a SALES_REP can neither edit a colleague's deal nor take one over by setting `owner_id` to themselves. The policies mirror `rolesWith("deals.write.all")`, pinned by a tripwire in `packages/contracts/src/authz.test.ts`. And the **stage is not client-updatable**: `pipeline_id`/`pipeline_stage_id` have no update grant until CRM-024's move RPC, and a composite FK `(organization_id, pipeline_id, pipeline_stage_id)` keeps the stage inside the deal's pipeline and organization.
