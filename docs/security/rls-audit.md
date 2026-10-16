# RLS audit (CRM-015)

State of row-level security for every table in `public`, as of CRM-015. The catalog tripwires in
`supabase/tests/00_catalog.test.sql` (run by `pnpm db:test`, and in CI) keep the structural claims
below true: RLS on every table, no `FOR ALL` policies, `(select auth.uid())` only, pinned
`search_path`, no `anon` access, and an exact security-definer allow-list. Behaviour is proven by
the tenant-isolation suite (`apps/api/test/tenant-isolation/`) and the pgTAP suites next to the
catalog test. CRM-054 repeats this audit for the tables added in M1/M2.

Roles: `anon` (no JWT), `authenticated` (signed-in user, RLS applies), `service_role` (bypasses
RLS; used by tests and, later, the worker, see D-009).

## Tables

| Table                      | RLS | Policies (per command)                                                                                                                        | `anon` | `authenticated` grants                                            | Writers                                                                                                                                          | Helpers used              |
| -------------------------- | --- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| `profiles`                 | on  | select: own row, or co-member (`profiles_select_own`, `profiles_select_co_member`); update: own row (`profiles_update_own`); no insert/delete | none   | `select`; `update (display_name, avatar_url)` only                | insert: `private.handle_new_user` trigger on `auth.users`; update: the owner directly (two columns); delete: cascade from `auth.users`           | `private.shares_org_with` |
| `organizations`            | on  | select: members (`organizations_select_member`); no insert/update/delete                                                                      | none   | `select`                                                          | insert: `create_organization`                                                                                                                    | `private.is_org_member`   |
| `organization_members`     | on  | select: members of the same organization (`organization_members_select_member`); no insert/update/delete                                      | none   | `select`                                                          | insert: `create_organization`, `accept_invitation`; update: `change_member_role`; delete: `remove_member`                                        | `private.is_org_member`   |
| `organization_invitations` | on  | select: OWNER/ADMIN of the organization (`organization_invitations_select_managers`); no insert/update/delete                                 | none   | `select` on every column except `token_hash` (column-level grant) | insert: `create_invitation`; update: `revoke_invitation`, `accept_invitation`, and `create_invitation` (retires an expired duplicate); no delete | `private.has_org_role`    |

`service_role` keeps Supabase's default full grants on every table (it bypasses RLS by design).

No table has a `FOR ALL` policy; there are no views, materialized views or foreign tables in `public`.

## RPC functions (callable through PostgREST by `authenticated` only)

`anon` and `PUBLIC` have no execute right on any function in `public` or `private`.

| Function                                                              | Security | Authorization inside                                                                            |
| --------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `create_organization(name, slug)`                                     | definer  | `auth.uid()` required; caller becomes OWNER                                                     |
| `list_members(org, limit, after_name, after_id)`                      | invoker  | RLS (co-members)                                                                                |
| `change_member_role(org, user, role)`, `remove_member(org, user)`     | definer  | `private.authorize_member_change`: member (else `NOT_FOUND`), OWNER/ADMIN, owner rules          |
| `create_invitation(...)`, `revoke_invitation(org, id)`                | definer  | member (else `NOT_FOUND`), OWNER/ADMIN (else `FORBIDDEN`), only OWNER touches OWNER invitations |
| `get_invitation_preview(token_hash)`, `accept_invitation(token_hash)` | definer  | `auth.uid()` required; token hash; accept also matches the caller's confirmed email             |
| `list_invitations(org, limit, after_created_at, after_id)`            | invoker  | RLS (OWNER/ADMIN)                                                                               |

Internal (not executable by any client role): `private.set_updated_at`, `private.handle_new_user`,
`private.authorize_member_change`. The RLS helpers `private.is_org_member`, `private.has_org_role`
and `private.shares_org_with` are executable by `authenticated` only, because policies call them as
the caller. The `private` schema is not exposed by PostgREST (D-017).

## Security-definer functions

This list is the allow-list in `00_catalog.test.sql` (test 9). Adding a definer function means
adding it there with a one-line reason **and here**.

| Function                          | Why it needs `security definer`                                                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `private.authorize_member_change` | Reads and locks membership rows regardless of RLS; authenticates and authorizes the caller itself.   |
| `private.handle_new_user`         | Auth trigger: the inserting role (`supabase_auth_admin`) has no rights on `public.profiles`.         |
| `private.has_org_role`            | RLS helper: reads `organization_members` without recursing into its own policies.                    |
| `private.is_org_member`           | RLS helper: same reason.                                                                             |
| `private.shares_org_with`         | RLS helper for co-member profile visibility; answers only a boolean about the caller's memberships.  |
| `public.accept_invitation`        | The invitee is not a member yet, so RLS hides the invitation; checks token hash and confirmed email. |
| `public.change_member_role`       | Clients have no write grants on `organization_members` (D-029); authorizes via the helper above.     |
| `public.create_invitation`        | Clients have no write grants on `organization_invitations`; checks membership and role first.        |
| `public.create_organization`      | Clients cannot insert into `organizations`/`organization_members`; only ever makes the caller OWNER. |
| `public.get_invitation_preview`   | The invitee is not a member yet; reveals a few fields, and only to the holder of the token hash.     |
| `public.remove_member`            | Clients have no write grants on `organization_members` (D-029); authorizes via the helper above.     |
| `public.revoke_invitation`        | Clients have no write grants on `organization_invitations`; checks membership and role first.        |

## Findings

No RLS defect was found in the tables that exist at CRM-015. Every cross-tenant read returned zero
rows, every direct write was denied with `42501`, and every RPC aimed at another tenant's
organization raised `NOT_FOUND` (see the tenant-isolation suite).

## Conventions every new tenant table must follow

See AGENTS.md section 7 and section 9. The tripwires fail the build if a new table lacks RLS or a
policy, grants anything to `anon`, uses a `FOR ALL` policy or a bare `auth.uid()`, or if a new
function lacks a pinned `search_path` or is executable by `anon`/`PUBLIC`.
