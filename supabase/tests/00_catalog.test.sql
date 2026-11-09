-- Catalog tripwires (CRM-015, D-042). These read the system catalogs, so they cover tables and
-- functions that do not exist yet: a future migration that breaks a rule fails CI here until it is
-- fixed (or, for security definer, until a human justifies it in the allow-list below).
-- Each assertion compares the list of offenders with an empty array, so a failure names them.
-- Keep docs/security/rls-audit.md in step with the allow-list.
begin;
select plan(10);

-- Functions owned by an extension are not ours to police.
create temp view app_functions as
select p.oid, n.nspname as schema_name, p.proname, n.nspname || '.' || p.proname as qualified_name, p.prosecdef, p.proconfig, p.proacl
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public', 'private')
  and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');

create temp view public_tables as
select c.oid, c.relname
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p');

-- 1. RLS is enabled on every table in public.
select is(
  array(select relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity order by 1),
  array[]::text[],
  'RLS is enabled on every table in public (offenders listed)'
);

-- 2. Nothing in public bypasses RLS through a view, materialized view or foreign table.
select is(
  array(select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('v', 'm', 'f') order by 1),
  array[]::text[],
  'public has no views, materialized views or foreign tables (they would bypass RLS)'
);

-- 3. No FOR ALL policies: every policy names exactly one command.
select is(
  array(select tablename || '.' || policyname from pg_policies
        where schemaname = 'public' and cmd = 'ALL' order by 1),
  array[]::text[],
  'no FOR ALL policies in public (one policy per command)'
);

-- 4. auth.uid() / auth.jwt() appear in policies only as `( SELECT auth.uid() AS uid)` so they are
-- evaluated once per statement, not once per row.
select is(
  array(select tablename || '.' || policyname from pg_policies
        where schemaname = 'public'
          and replace(replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                '( SELECT auth.uid() AS uid)', ''), '( SELECT auth.jwt() AS jwt)', '') ~ 'auth\.(uid|jwt)\(\)'
        order by 1),
  array[]::text[],
  'policies call auth.uid()/auth.jwt() only inside (select ...)'
);

-- 5. Every function in public and private pins search_path to the empty path.
select is(
  array(select qualified_name::text from app_functions
        where not coalesce(proconfig @> array['search_path=""'] or proconfig @> array['search_path='], false)
        order by 1),
  array[]::text[],
  'every function in public/private has search_path pinned to empty'
);

-- 6. No function in public or private is executable by anon (directly or through PUBLIC).
select is(
  array(select qualified_name::text from app_functions
        where has_function_privilege('anon', oid, 'execute') order by 1),
  array[]::text[],
  'anon cannot execute any function in public/private'
);

-- 7. ...and none is granted to PUBLIC itself (grantee 0), which would also reach every future role.
select is(
  array(select f.qualified_name::text from app_functions f
        where exists (select 1 from aclexplode(coalesce(f.proacl, acldefault('f', (select proowner from pg_proc where oid = f.oid)))) a
                      where a.grantee = 0 and a.privilege_type = 'EXECUTE')
        order by 1),
  array[]::text[],
  'no function in public/private is executable by PUBLIC'
);

-- 8. anon holds no privilege (table- or column-level) on any table in public.
select is(
  array(select relname::text from public_tables
        where has_any_column_privilege('anon', oid, 'select, insert, update, references')
           or has_table_privilege('anon', oid, 'delete, truncate, trigger')
        order by 1),
  array[]::text[],
  'anon has no privileges on any table in public'
);

-- 9. The security definer allow-list is exact: a new definer function fails until someone justifies
-- it here (and in docs/security/rls-audit.md); a removed one fails until it is deleted from here.
select is(
  array(select qualified_name::text from app_functions where prosecdef order by 1),
  array[
    -- Deferred constraint-trigger check (D-051): must see the org and its pipelines regardless of
    -- the committing role's RLS; read-only, not executable by any client role.
    'private.assert_org_has_default_pipeline',
    -- Audit trigger helper (D-076): must insert into audit_events, on which clients have no write
    -- grant; records auth.uid() plus OLD/NEW whitelists, and the outer statement's RLS already
    -- authorized the mutation. Not executable by any client role.
    'private.audit_write',
    -- Acts on rows the caller cannot read or write directly; authenticates via auth.uid() and checks role.
    'private.authorize_member_change',
    -- Auth trigger: the inserting role (supabase_auth_admin) has no rights on public.profiles.
    'private.handle_new_user',
    -- RLS helper: must read organization_members without recursing into its own policies.
    'private.has_org_role',
    -- RLS helper: must read organization_members without recursing into its own policies.
    'private.is_org_member',
    -- RLS helper for profiles co-member visibility; returns only a boolean about the caller.
    'private.shares_org_with',
    -- The invitee is not a member yet, so RLS would hide the invitation; checks token hash and email.
    'public.accept_invitation',
    -- No client write grants on organization_members (D-029); authorizes via authorize_member_change.
    'public.change_member_role',
    -- No client update grant on tasks.status/completed_at, audit or activity metadata (D-068); the
    -- only completion path, it authorizes the caller itself (membership, assignee, version).
    'public.complete_task',
    -- No client write grants on organization_invitations; checks caller membership and role first.
    'public.create_invitation',
    -- Callers have no insert rights on organizations/members; only ever makes the caller OWNER.
    'public.create_organization',
    -- No client update grant on import_jobs.status; the API marks an unstartable import FAILED,
    -- authorizing the creator itself (D-081).
    'public.fail_import_job',
    -- The invitee is not a member yet; reveals limited fields only to the holder of the token hash.
    'public.get_invitation_preview',
    -- No client write grants on deals.pipeline_stage_id, history, audit or outbox (D-052); the RPC is the
    -- only stage change and authorizes the caller itself (membership, ownership, version) (D-057).
    'public.move_deal_to_stage',
    -- No client write grants on organization_members (D-029); authorizes via authorize_member_change.
    'public.remove_member',
    -- Mirror of complete_task: the only way to reopen a task (D-068).
    'public.reopen_task',
    -- No client write grants on organization_invitations; checks caller membership and role first.
    'public.revoke_invitation'
  ]::text[],
  'security definer functions exactly match the justified allow-list'
);

-- 10. Every public table is covered: at least one policy per table (RLS with no policy denies all,
-- which is safe but almost always a forgotten table; require an explicit decision).
select is(
  array(select t.relname::text from public_tables t
        where not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.relname)
        order by 1),
  array[]::text[],
  'every table in public has at least one RLS policy'
);

select * from finish();
rollback;
