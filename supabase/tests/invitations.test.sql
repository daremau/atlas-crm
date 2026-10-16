begin;
select plan(60);

-- Fixtures: org X (A owner, B admin, C manager), org Y (E owner); invitees F and G (confirmed),
-- H (unconfirmed email).
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.com', now()),
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e@example.com', now()),
  ('00000000-0000-0000-0000-0000000000f6', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'f@example.com', now()),
  ('00000000-0000-0000-0000-0000000000a7', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'g@example.com', now());
insert into auth.users (id, instance_id, aud, role, email) values ('00000000-0000-0000-0000-0000000000a8', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'h@example.com');
update public.profiles set display_name = 'Ann' where id = '00000000-0000-0000-0000-0000000000a1';
update public.profiles set display_name = 'Bob' where id = '00000000-0000-0000-0000-0000000000b2';
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select public.create_organization('Org X', 'org-x-invites');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000e5', 'role', 'authenticated')::text, true);
select public.create_organization('Org Y', 'org-y-invites');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-invites'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-invites'), true);
insert into public.organization_members (organization_id, user_id, role) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'ADMIN'), (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000c3', 'MANAGER');

select is((select relrowsecurity from pg_class where oid = 'public.organization_invitations'::regclass), true, 'RLS is enabled on organization_invitations');
select is((select count(*) from pg_policies where tablename = 'organization_invitations' and cmd <> 'SELECT'), 0::bigint, 'there are no write policies');
select is(has_function_privilege('anon', 'public.create_invitation(uuid,text,text,text)', 'execute'), false, 'anon cannot execute create_invitation');
select is(has_function_privilege('anon', 'public.revoke_invitation(uuid,uuid)', 'execute'), false, 'anon cannot execute revoke_invitation');
select is(has_function_privilege('anon', 'public.get_invitation_preview(text)', 'execute'), false, 'anon cannot execute get_invitation_preview');
select is(has_function_privilege('anon', 'public.accept_invitation(text)', 'execute'), false, 'anon cannot execute accept_invitation');
select is(has_function_privilege('anon', 'public.list_invitations(uuid,integer,timestamptz,uuid)', 'execute'), false, 'anon cannot execute list_invitations');

-- Create
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000b2', 'role', 'authenticated')::text, true);
select is((select (public.create_invitation(current_setting('test.org_x')::uuid, 'F@Example.com ', 'MANAGER', '1111111111111111111111111111111111111111111111111111111111111111')).email), 'f@example.com'::text, 'B (ADMIN) invites F as MANAGER; email is lowercased and trimmed');
select throws_ok($$select public.create_invitation(current_setting('test.org_x')::uuid, 'x@example.com', 'OWNER', '9999999999999999999999999999999999999999999999999999999999999999')$$, 'P0001', 'FORBIDDEN', 'ADMIN cannot invite an OWNER');
select throws_ok($$select public.create_invitation(current_setting('test.org_x')::uuid, 'f@example.com', 'MANAGER', '9999999999999999999999999999999999999999999999999999999999999999')$$, 'P0001', 'INVITATION_ALREADY_PENDING', 'a second pending invitation for the same email is refused');
select throws_ok($$select public.create_invitation(current_setting('test.org_x')::uuid, 'c@example.com', 'MANAGER', '9999999999999999999999999999999999999999999999999999999999999999')$$, 'P0001', 'ALREADY_MEMBER', 'inviting an existing member is refused');
select throws_ok($$select public.create_invitation(current_setting('test.org_x')::uuid, 'not-an-email', 'MANAGER', '9999999999999999999999999999999999999999999999999999999999999999')$$, 'P0001', 'VALIDATION_FAILED', 'a bad email is refused');
select throws_ok($$select public.create_invitation(current_setting('test.org_x')::uuid, 'y@example.com', 'GOD', '9999999999999999999999999999999999999999999999999999999999999999')$$, 'P0001', 'VALIDATION_FAILED', 'a bad role is refused');
select throws_ok($$select public.create_invitation(current_setting('test.org_x')::uuid, 'y@example.com', 'MANAGER', 'not-a-hash')$$, 'P0001', 'VALIDATION_FAILED', 'a bad token hash is refused');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000c3', 'role', 'authenticated')::text, true);
select throws_ok($$select public.create_invitation(current_setting('test.org_x')::uuid, 'x@example.com', 'SALES_REP', '9999999999999999999999999999999999999999999999999999999999999999')$$, 'P0001', 'FORBIDDEN', 'MANAGER cannot invite');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000e5', 'role', 'authenticated')::text, true);
select throws_ok($$select public.create_invitation(current_setting('test.org_x')::uuid, 'x@example.com', 'SALES_REP', '9999999999999999999999999999999999999999999999999999999999999999')$$, 'P0001', 'NOT_FOUND', 'an outsider cannot invite into X (NOT_FOUND)');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$select public.create_invitation(current_setting('test.org_x')::uuid, 'x@example.com', 'SALES_REP', '9999999999999999999999999999999999999999999999999999999999999999')$$, 'P0001', 'AUTH_REQUIRED', 'no sub raises AUTH_REQUIRED');

-- Visibility
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select is((select count(*) from public.organization_invitations where organization_id = current_setting('test.org_x')::uuid), 1::bigint, 'A (OWNER) sees the pending invitation');
select is((select email from public.organization_invitations limit 1), 'f@example.com'::text, 'A can select the non-secret columns');
select throws_ok($$select token_hash from public.organization_invitations$$, '42501', 'permission denied for table organization_invitations', 'token_hash is not selectable by authenticated');
select throws_ok($$select * from public.organization_invitations$$, '42501', 'permission denied for table organization_invitations', 'select * is refused because token_hash is not granted');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000b2', 'role', 'authenticated')::text, true);
select is((select count(*) from public.organization_invitations where organization_id = current_setting('test.org_x')::uuid), 1::bigint, 'B (ADMIN) sees the pending invitation');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000c3', 'role', 'authenticated')::text, true);
select is((select count(*) from public.organization_invitations where organization_id = current_setting('test.org_x')::uuid), 0::bigint, 'C (MANAGER) sees no invitations');
select is((select count(*) from public.list_invitations(current_setting('test.org_x')::uuid, 10)), 0::bigint, 'C (MANAGER) lists no invitations');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000e5', 'role', 'authenticated')::text, true);
select is((select count(*) from public.organization_invitations where organization_id = current_setting('test.org_x')::uuid), 0::bigint, 'E (outsider) sees no invitations');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select results_eq($$select email, role, invited_by_name from public.list_invitations(current_setting('test.org_x')::uuid, 10)$$, $$values ('f@example.com'::text, 'MANAGER'::text, 'Bob'::text)$$, 'list_invitations returns the pending invitation with the inviter name');
select is((select count(*) from public.list_invitations(current_setting('test.org_x')::uuid, 10, now() - interval '1 hour', 'ffffffff-ffff-ffff-ffff-ffffffffffff')), 0::bigint, 'list_invitations keyset excludes rows at or after the cursor');

-- Direct writes are refused
select throws_ok($$insert into public.organization_invitations (organization_id, email, role, token_hash, expires_at) values (current_setting('test.org_x')::uuid, 'z@example.com', 'MANAGER', '8888888888888888888888888888888888888888888888888888888888888888', now() + interval '1 day')$$, '42501', 'permission denied for table organization_invitations', 'direct insert is refused');
select throws_ok($$update public.organization_invitations set role = 'OWNER'$$, '42501', 'permission denied for table organization_invitations', 'direct update is refused');
select throws_ok($$delete from public.organization_invitations$$, '42501', 'permission denied for table organization_invitations', 'direct delete is refused');

-- Preview
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000f6', 'role', 'authenticated')::text, true);
select results_eq($$select organization_name, role, inviter_name, status from public.get_invitation_preview('1111111111111111111111111111111111111111111111111111111111111111')$$, $$values ('Org X'::text, 'MANAGER'::text, 'Bob'::text, 'pending'::text)$$, 'preview shows org, role, inviter and status');
select is((select count(*) from public.get_invitation_preview('7777777777777777777777777777777777777777777777777777777777777777')), 0::bigint, 'preview of an unknown hash returns nothing');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select is((select count(*) from public.get_invitation_preview('1111111111111111111111111111111111111111111111111111111111111111')), 0::bigint, 'preview requires a signed-in user');

-- Accept
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a7', 'role', 'authenticated')::text, true);
select throws_ok($$select * from public.accept_invitation('1111111111111111111111111111111111111111111111111111111111111111')$$, 'P0001', 'INVITATION_EMAIL_MISMATCH', 'G cannot accept the invitation sent to F');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000f6', 'role', 'authenticated')::text, true);
select throws_ok($$select * from public.accept_invitation('7777777777777777777777777777777777777777777777777777777777777777')$$, 'P0001', 'INVITATION_NOT_FOUND', 'an unknown token is INVITATION_NOT_FOUND');
select results_eq($$select role from public.accept_invitation('1111111111111111111111111111111111111111111111111111111111111111')$$, $$values ('MANAGER'::text)$$, 'F accepts and gets the invited role');
select is((select role from public.organization_members where organization_id = current_setting('test.org_x')::uuid and user_id = '00000000-0000-0000-0000-0000000000f6'), 'MANAGER'::text, 'F is now a MANAGER of X');
select throws_ok($$select * from public.accept_invitation('1111111111111111111111111111111111111111111111111111111111111111')$$, 'P0001', 'INVITATION_ALREADY_USED', 'a used token cannot be reused');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select is((select accepted_at is not null from public.organization_invitations where email = 'f@example.com'), true, 'accepted_at is set');
select set_config('test.inv_f', (select id::text from public.organization_invitations where email = 'f@example.com'), true);
select throws_ok($$select public.revoke_invitation(current_setting('test.org_x')::uuid, current_setting('test.inv_f')::uuid)$$, 'P0001', 'INVITATION_ALREADY_USED', 'an accepted invitation cannot be revoked');
select results_eq($$select status from public.get_invitation_preview('1111111111111111111111111111111111111111111111111111111111111111')$$, $$values ('accepted'::text)$$, 'preview reports accepted');

-- Expiry, and re-inviting an expired address
select is((select (public.create_invitation(current_setting('test.org_x')::uuid, 'f2@example.com', 'SALES_REP', '2222222222222222222222222222222222222222222222222222222222222222')).role), 'SALES_REP'::text, 'A invites f2');
reset role;
update public.organization_invitations set expires_at = now() - interval '1 minute' where email = 'f2@example.com';
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000f6', 'role', 'authenticated')::text, true);
select results_eq($$select status from public.get_invitation_preview('2222222222222222222222222222222222222222222222222222222222222222')$$, $$values ('expired'::text)$$, 'preview reports expired');
select throws_ok($$select * from public.accept_invitation('2222222222222222222222222222222222222222222222222222222222222222')$$, 'P0001', 'INVITATION_EXPIRED', 'an expired invitation cannot be accepted');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select lives_ok($$select public.create_invitation(current_setting('test.org_x')::uuid, 'f2@example.com', 'ADMIN', '3333333333333333333333333333333333333333333333333333333333333333')$$, 'an expired invitation does not block inviting the same address again');

-- Revoke
select is((select (public.create_invitation(current_setting('test.org_x')::uuid, 'f3@example.com', 'SALES_REP', '4444444444444444444444444444444444444444444444444444444444444444')).role), 'SALES_REP'::text, 'A invites f3');
select set_config('test.inv_f3', (select id::text from public.organization_invitations where email = 'f3@example.com'), true);
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000c3', 'role', 'authenticated')::text, true);
select throws_ok($$select public.revoke_invitation(current_setting('test.org_x')::uuid, current_setting('test.inv_f3')::uuid)$$, 'P0001', 'FORBIDDEN', 'MANAGER cannot revoke');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000e5', 'role', 'authenticated')::text, true);
select throws_ok($$select public.revoke_invitation(current_setting('test.org_x')::uuid, current_setting('test.inv_f3')::uuid)$$, 'P0001', 'NOT_FOUND', 'an outsider cannot revoke (NOT_FOUND)');
select throws_ok($$select public.revoke_invitation(current_setting('test.org_y')::uuid, current_setting('test.inv_f3')::uuid)$$, 'P0001', 'NOT_FOUND', 'an id from another org cannot reach the invitation in X');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select lives_ok($$select public.revoke_invitation(current_setting('test.org_x')::uuid, current_setting('test.inv_f3')::uuid)$$, 'A revokes f3');
select throws_ok($$select public.revoke_invitation(current_setting('test.org_x')::uuid, current_setting('test.inv_f3')::uuid)$$, 'P0001', 'NOT_FOUND', 'revoking twice is NOT_FOUND');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000f6', 'role', 'authenticated')::text, true);
select throws_ok($$select * from public.accept_invitation('4444444444444444444444444444444444444444444444444444444444444444')$$, 'P0001', 'INVITATION_NOT_FOUND', 'a revoked invitation cannot be accepted');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select is((select (public.create_invitation(current_setting('test.org_x')::uuid, 'o@example.com', 'OWNER', '5555555555555555555555555555555555555555555555555555555555555555')).role), 'OWNER'::text, 'OWNER can invite an OWNER');
select set_config('test.inv_o', (select id::text from public.organization_invitations where email = 'o@example.com'), true);
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000b2', 'role', 'authenticated')::text, true);
select throws_ok($$select public.revoke_invitation(current_setting('test.org_x')::uuid, current_setting('test.inv_o')::uuid)$$, 'P0001', 'FORBIDDEN', 'ADMIN cannot revoke an OWNER invitation');

-- Already a member, unconfirmed email
reset role;
insert into public.organization_invitations (organization_id, email, role, token_hash, expires_at) values (current_setting('test.org_x')::uuid, 'c@example.com', 'ADMIN', '6666666666666666666666666666666666666666666666666666666666666666', now() + interval '1 day'), (current_setting('test.org_x')::uuid, 'h@example.com', 'ADMIN', 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', now() + interval '1 day');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000c3', 'role', 'authenticated')::text, true);
select throws_ok($$select * from public.accept_invitation('6666666666666666666666666666666666666666666666666666666666666666')$$, 'P0001', 'ALREADY_MEMBER', 'an existing member cannot accept');
reset role;
select is((select accepted_at is null from public.organization_invitations where email = 'c@example.com'), true, 'the invitation stays pending after ALREADY_MEMBER');
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a8', 'role', 'authenticated')::text, true);
select throws_ok($$select * from public.accept_invitation('cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc')$$, 'P0001', 'INVITATION_EMAIL_MISMATCH', 'an unconfirmed email cannot accept');

-- Atomicity: a failing membership insert leaves the invitation pending
reset role;
create function public.test_boom() returns trigger language plpgsql as $f$ begin raise exception 'boom' using errcode = 'P0001'; end $f$;
insert into public.organization_invitations (organization_id, email, role, token_hash, expires_at) values (current_setting('test.org_x')::uuid, 'g@example.com', 'SALES_REP', 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd', now() + interval '1 day');
create trigger organization_members_boom before insert on public.organization_members for each row execute function public.test_boom();
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a7', 'role', 'authenticated')::text, true);
select throws_ok($$select * from public.accept_invitation('dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd')$$, 'P0001', 'boom', 'accept fails when the membership insert fails');
reset role;
select is((select accepted_at is null from public.organization_invitations where email = 'g@example.com'), true, 'the invitation is still pending after the failure');
drop trigger organization_members_boom on public.organization_members;

-- Pending limit
insert into public.organization_invitations (organization_id, email, role, token_hash, expires_at) select current_setting('test.org_x')::uuid, 'l' || n || '@example.com', 'SALES_REP', encode(sha256(n::text::bytea), 'hex'), now() + interval '1 day' from generate_series(1, 100) n;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
select throws_ok($$select public.create_invitation(current_setting('test.org_x')::uuid, 'late@example.com', 'SALES_REP', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')$$, 'P0001', 'INVITATION_LIMIT_REACHED', 'more than 100 pending invitations are refused');
select * from finish();
rollback;
