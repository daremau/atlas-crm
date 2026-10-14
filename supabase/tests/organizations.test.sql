begin;
select plan(30);

-- Fixtures (inserted as the test superuser; the auth trigger creates the profiles).
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob@example.com');

select is((select relrowsecurity from pg_class where oid = 'public.organizations'::regclass), true, 'RLS enabled on organizations');
select is((select relrowsecurity from pg_class where oid = 'public.organization_members'::regclass), true, 'RLS enabled on organization_members');

-- Alice creates an organization
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);

select is(
  (select created_by from public.create_organization('  Acme  ', ' ACME ')),
  '00000000-0000-0000-0000-0000000000a1'::uuid,
  'create_organization returns the row with created_by = caller (name/slug normalized)'
);
select results_eq(
  $$select m.user_id, m.role from public.organization_members m join public.organizations o on o.id = m.organization_id where o.slug = 'acme'$$,
  $$values ('00000000-0000-0000-0000-0000000000a1'::uuid, 'OWNER'::text)$$,
  'exactly one membership: the creator as OWNER'
);

-- Remember Alice's org id (as superuser) so other users can be probed against the real id.
reset role;
select set_config('test.acme_id', (select id::text from public.organizations where slug = 'acme'), true);

-- Atomicity: a failure while inserting the membership must roll the organization back too.
create function public.tmp_fail_membership() returns trigger language plpgsql as $$
begin
  raise exception 'boom' using errcode = 'XX001';
end;
$$;
create trigger tmp_fail_membership before insert on public.organization_members
  for each row execute function public.tmp_fail_membership();

set local role authenticated;
select throws_ok($$select public.create_organization('Atomic', 'atomic-co')$$, 'XX001', 'boom', 'membership failure aborts create_organization');
reset role;
select is((select count(*) from public.organizations where slug = 'atomic-co'), 0::bigint, 'organization row rolled back with the failed membership insert');
drop trigger tmp_fail_membership on public.organization_members;
drop function public.tmp_fail_membership();

-- Bob
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000b2', 'role', 'authenticated')::text, true);

select throws_ok($$select public.create_organization('Other Acme', 'acme')$$, 'P0001', 'ORGANIZATION_SLUG_TAKEN', 'duplicate slug raises ORGANIZATION_SLUG_TAKEN');
select throws_ok($$select public.create_organization('Bad', 'A B')$$, 'P0001', 'VALIDATION_FAILED', 'slug with a space rejected');
select throws_ok($$select public.create_organization('Bad', 'ab')$$, 'P0001', 'VALIDATION_FAILED', 'too-short slug rejected');
select throws_ok($$select public.create_organization('Bad', '-x-')$$, 'P0001', 'VALIDATION_FAILED', 'slug with leading/trailing hyphen rejected');
select throws_ok($$select public.create_organization('   ', 'blank-name')$$, 'P0001', 'VALIDATION_FAILED', 'blank name rejected');

-- Cross-tenant: Bob cannot see Alice's organization or membership
select is((select count(*) from public.organizations), 0::bigint, 'bob sees no organizations');
select is((select count(*) from public.organization_members), 0::bigint, 'bob sees no memberships');
select is(private.is_org_member(current_setting('test.acme_id')::uuid), false, 'is_org_member is false for a non-member of the real org');

-- Direct writes are impossible for authenticated users
select throws_ok($$insert into public.organizations (name, slug) values ('X', 'xxx')$$, '42501', null, 'authenticated cannot insert organizations');
select throws_ok($$insert into public.organization_members (organization_id, user_id, role) values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000b2', 'OWNER')$$, '42501', null, 'authenticated cannot insert memberships');
select throws_ok($$update public.organizations set name = 'Hacked'$$, '42501', null, 'authenticated cannot update organizations');
select throws_ok($$update public.organization_members set role = 'OWNER'$$, '42501', null, 'authenticated cannot update memberships');
select throws_ok($$delete from public.organizations$$, '42501', null, 'authenticated cannot delete organizations');
select throws_ok($$delete from public.organization_members$$, '42501', null, 'authenticated cannot delete memberships');

-- No sub claim: not authenticated
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$select public.create_organization('Nobody', 'nobody-co')$$, 'P0001', 'AUTH_REQUIRED', 'missing sub raises AUTH_REQUIRED');

-- Alice: member and role helpers
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select is(private.is_org_member(current_setting('test.acme_id')::uuid), true, 'is_org_member is true for the owner');
select is(private.has_org_role(current_setting('test.acme_id')::uuid, array['OWNER']), true, 'has_org_role true for OWNER');
select is(private.has_org_role(current_setting('test.acme_id')::uuid, array['ADMIN']), false, 'has_org_role false when the role does not match');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000b2', 'role', 'authenticated')::text, true);
select is(private.has_org_role(current_setting('test.acme_id')::uuid, array['OWNER']), false, 'has_org_role false for a non-member');
reset role;

-- Function privileges
select is(has_function_privilege('anon', 'public.create_organization(text, text)', 'execute'), false, 'anon cannot execute create_organization');
select is(has_function_privilege('anon', 'private.is_org_member(uuid)', 'execute'), false, 'anon cannot execute is_org_member');
select is(has_function_privilege('anon', 'private.has_org_role(uuid, text[])', 'execute'), false, 'anon cannot execute has_org_role');
select is(has_function_privilege('authenticated', 'private.is_org_member(uuid)', 'execute'), true, 'authenticated can execute is_org_member');
select is(has_function_privilege('authenticated', 'private.has_org_role(uuid, text[])', 'execute'), true, 'authenticated can execute has_org_role');

select * from finish();
rollback;
