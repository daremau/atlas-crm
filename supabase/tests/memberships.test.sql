begin;
select plan(49);

-- Fixtures: org X (A owner, B admin, C manager, D sales rep), org Y (E owner).
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.com'),
  ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd@example.com'),
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e@example.com');
update public.profiles set display_name = 'Ann' where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set display_name = 'Bob' where id = '00000000-0000-0000-0000-0000000000b2';
update public.profiles set display_name = 'Cat' where id = '00000000-0000-0000-0000-0000000000c3';
update public.profiles set display_name = 'Dan' where id = '00000000-0000-0000-0000-0000000000d4';
update public.profiles set display_name = 'Eve' where id = '00000000-0000-0000-0000-0000000000e5';
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select public.create_organization('Org X', 'org-x-members');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000e5', 'role', 'authenticated')::text, true);
select public.create_organization('Org Y', 'org-y-members');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-members'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-members'), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'ADMIN'), (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000c3', 'MANAGER'), (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', 'SALES_REP');

set local role authenticated;

-- Visibility
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select is((select count(*) from public.organization_members where organization_id = current_setting('test.org_x')::uuid), 4::bigint, 'a: sees all 4 memberships of X');
select is((select count(*) from public.profiles where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-0000000000d4')), 4::bigint, 'a: sees the 4 co-member profiles');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000b2', 'role', 'authenticated')::text, true);
select is((select count(*) from public.organization_members where organization_id = current_setting('test.org_x')::uuid), 4::bigint, 'b: sees all 4 memberships of X');
select is((select count(*) from public.profiles where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-0000000000d4')), 4::bigint, 'b: sees the 4 co-member profiles');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000c3', 'role', 'authenticated')::text, true);
select is((select count(*) from public.organization_members where organization_id = current_setting('test.org_x')::uuid), 4::bigint, 'c: sees all 4 memberships of X');
select is((select count(*) from public.profiles where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-0000000000d4')), 4::bigint, 'c: sees the 4 co-member profiles');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000d4', 'role', 'authenticated')::text, true);
select is((select count(*) from public.organization_members where organization_id = current_setting('test.org_x')::uuid), 4::bigint, 'd: sees all 4 memberships of X');
select is((select count(*) from public.profiles where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-0000000000d4')), 4::bigint, 'd: sees the 4 co-member profiles');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000d4', 'role', 'authenticated')::text, true);
select is((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000e5'), 0::bigint, 'd: cannot see the profile of a user in another org');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000e5', 'role', 'authenticated')::text, true);
select is((select count(*) from public.organization_members where organization_id = current_setting('test.org_x')::uuid), 0::bigint, 'e: sees no memberships of X');
select is((select count(*) from public.profiles where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000c3','00000000-0000-0000-0000-0000000000d4')), 0::bigint, 'e: sees no profiles of X members');
select is((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000e5'), 1::bigint, 'e: still sees own profile');

-- list_members
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select results_eq($$select display_name, role from public.list_members(current_setting('test.org_x')::uuid, 10) $$, $$values ('Ann'::text,'OWNER'::text),('Bob','ADMIN'),('Cat','MANAGER'),('Dan','SALES_REP')$$, 'list_members returns members ordered by name');
select results_eq($$select display_name from public.list_members(current_setting('test.org_x')::uuid, 2, 'Bob', '00000000-0000-0000-0000-0000000000b2') $$, $$values ('Cat'::text),('Dan')$$, 'list_members keyset: after (Bob, id) returns Cat, Dan');
select is((select count(*) from public.list_members(current_setting('test.org_x')::uuid, 2)), 2::bigint, 'list_members honours the limit');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000e5', 'role', 'authenticated')::text, true);
select is((select count(*) from public.list_members(current_setting('test.org_x')::uuid, 10)), 0::bigint, 'list_members returns nothing to an outsider');

-- Role changes
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000b2', 'role', 'authenticated')::text, true);
select is((select role from public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', 'MANAGER')), 'MANAGER'::text, 'b (ADMIN) changes d to MANAGER');
select throws_ok($$select public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', 'OWNER')$$, 'P0001', 'FORBIDDEN', 'ADMIN cannot promote to OWNER');
select throws_ok($$select public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', 'ADMIN')$$, 'P0001', 'FORBIDDEN', 'ADMIN cannot demote an OWNER');
select throws_ok($$select public.remove_member(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1')$$, 'P0001', 'FORBIDDEN', 'ADMIN cannot remove an OWNER');
select throws_ok($$select public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', 'GOD')$$, 'P0001', 'VALIDATION_FAILED', 'invalid role rejected');
select throws_ok($$select public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000e5', 'ADMIN')$$, 'P0001', 'NOT_FOUND', 'changing a non-member is NOT_FOUND');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000c3', 'role', 'authenticated')::text, true);
select throws_ok($$select public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', 'SALES_REP')$$, 'P0001', 'FORBIDDEN', 'MANAGER cannot change roles');
select throws_ok($$select public.remove_member(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4')$$, 'P0001', 'FORBIDDEN', 'MANAGER cannot remove members');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000e5', 'role', 'authenticated')::text, true);
select throws_ok($$select public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', 'ADMIN')$$, 'P0001', 'NOT_FOUND', 'outsider change is NOT_FOUND');
select throws_ok($$select public.remove_member(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4')$$, 'P0001', 'NOT_FOUND', 'outsider remove is NOT_FOUND');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$select public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', 'ADMIN')$$, 'P0001', 'AUTH_REQUIRED', 'no sub raises AUTH_REQUIRED');

-- Last owner
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select throws_ok($$select public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', 'ADMIN')$$, 'P0001', 'LAST_OWNER', 'sole owner cannot demote self');
select throws_ok($$select public.remove_member(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1')$$, 'P0001', 'LAST_OWNER', 'sole owner cannot remove self');
select is((select role from public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', 'OWNER')), 'OWNER'::text, 'owner re-asserting OWNER is a no-op, not LAST_OWNER');
select is((select role from public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'OWNER')), 'OWNER'::text, 'owner promotes b to OWNER');
select is((select role from public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', 'ADMIN')), 'ADMIN'::text, 'owner demotes self once a second owner exists');
-- b is now the sole owner; a is ADMIN.
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select throws_ok($$select public.change_member_role(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'ADMIN')$$, 'P0001', 'FORBIDDEN', 'former owner (ADMIN) cannot touch the owner');

-- Removal
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000b2', 'role', 'authenticated')::text, true);
select lives_ok($$select public.remove_member(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4')$$, 'b removes d');
select is((select count(*) from public.organization_members where organization_id = current_setting('test.org_x')::uuid), 3::bigint, 'membership row is gone');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000d4', 'role', 'authenticated')::text, true);
select is((select count(*) from public.organization_members where organization_id = current_setting('test.org_x')::uuid), 0::bigint, 'd can no longer see X');
select throws_ok($$select public.remove_member(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000c3')$$, 'P0001', 'NOT_FOUND', 'removed member is treated as an outsider');

-- Direct writes are impossible
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000b2', 'role', 'authenticated')::text, true);
select throws_ok($$update public.organization_members set role = 'OWNER'$$, '42501', null, 'authenticated cannot update memberships directly');
select throws_ok($$delete from public.organization_members$$, '42501', null, 'authenticated cannot delete memberships directly');
reset role;

-- Function privileges
select is(has_function_privilege('anon', 'public.change_member_role(uuid, uuid, text)', 'execute'), false, 'anon cannot execute public.change_member_role(uuid, uuid, text)');
select is(has_function_privilege('authenticated', 'public.change_member_role(uuid, uuid, text)', 'execute'), true, 'authenticated can execute public.change_member_role(uuid, uuid, text)');
select is(has_function_privilege('anon', 'public.remove_member(uuid, uuid)', 'execute'), false, 'anon cannot execute public.remove_member(uuid, uuid)');
select is(has_function_privilege('authenticated', 'public.remove_member(uuid, uuid)', 'execute'), true, 'authenticated can execute public.remove_member(uuid, uuid)');
select is(has_function_privilege('anon', 'public.list_members(uuid, integer, text, uuid)', 'execute'), false, 'anon cannot execute public.list_members(uuid, integer, text, uuid)');
select is(has_function_privilege('authenticated', 'public.list_members(uuid, integer, text, uuid)', 'execute'), true, 'authenticated can execute public.list_members(uuid, integer, text, uuid)');
select is(has_function_privilege('anon', 'private.shares_org_with(uuid)', 'execute'), false, 'anon cannot execute private.shares_org_with(uuid)');
select is(has_function_privilege('authenticated', 'private.shares_org_with(uuid)', 'execute'), true, 'authenticated can execute private.shares_org_with(uuid)');
select is(has_function_privilege('anon', 'private.authorize_member_change(uuid, uuid, text)', 'execute'), false, 'anon cannot execute private.authorize_member_change(uuid, uuid, text)');
select is(has_function_privilege('authenticated', 'private.authorize_member_change(uuid, uuid, text)', 'execute'), false, 'authenticated cannot execute private.authorize_member_change(uuid, uuid, text) (only the RPCs call it)');

select * from finish();
rollback;
