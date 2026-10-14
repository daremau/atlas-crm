begin;
select plan(22);

-- Fixtures (inserted as the test superuser; the auth trigger creates the profiles).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice@example.com', '{"display_name":"Alice A"}'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob.smith@example.com', '{}'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'carol@example.com', json_build_object('display_name', repeat('x', 150))::jsonb);

select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 'Alice A', 'profile created from metadata display_name');
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000b2'), 'bob.smith', 'display name falls back to email local part');
select is((select char_length(display_name) from public.profiles where id = '00000000-0000-0000-0000-0000000000c3'), 100, 'over-long display name is truncated to 100');
select is((select relrowsecurity from pg_class where oid = 'public.profiles'::regclass), true, 'RLS enabled on profiles');

-- Function privileges
select is(has_function_privilege('anon', 'private.set_updated_at()', 'execute'), false, 'anon cannot execute set_updated_at');
select is(has_function_privilege('authenticated', 'private.set_updated_at()', 'execute'), false, 'authenticated cannot execute set_updated_at');
select is(has_function_privilege('anon', 'private.handle_new_user()', 'execute'), false, 'anon cannot execute handle_new_user');
select is(has_function_privilege('authenticated', 'private.handle_new_user()', 'execute'), false, 'authenticated cannot execute handle_new_user');

-- Backdate updated_at (now() is constant within a transaction) so the trigger is observable.
alter table public.profiles disable trigger profiles_set_updated_at;
update public.profiles set updated_at = '2000-01-01 00:00:00+00' where id = '00000000-0000-0000-0000-0000000000a1';
alter table public.profiles enable trigger profiles_set_updated_at;

-- Alice
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);

select is((select count(*) from public.profiles), 1::bigint, 'alice sees exactly one profile');
select is((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000b2'), 0::bigint, 'alice cannot see bob');

update public.profiles set display_name = 'Alice Renamed' where id = '00000000-0000-0000-0000-0000000000a1';
select is((select display_name from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 'Alice Renamed', 'alice can update her display_name');
select ok((select updated_at > '2000-01-01 00:00:00+00' from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 'updated_at maintained by trigger');

with u as (update public.profiles set display_name = 'Hacked' where id = '00000000-0000-0000-0000-0000000000b2' returning 1)
select is((select count(*) from u), 0::bigint, 'alice updating bob affects 0 rows');

select throws_ok($$update public.profiles set id = '00000000-0000-0000-0000-0000000000f6' where id = '00000000-0000-0000-0000-0000000000a1'$$, '42501', null, 'cannot update id');
select throws_ok($$update public.profiles set created_at = now() where id = '00000000-0000-0000-0000-0000000000a1'$$, '42501', null, 'cannot update created_at');
select throws_ok($$insert into public.profiles (id, display_name) values ('00000000-0000-0000-0000-0000000000f6', 'X')$$, '42501', null, 'authenticated cannot insert');
select throws_ok($$delete from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'$$, '42501', null, 'authenticated cannot delete');

-- Constraints (alice may update her own display_name / avatar_url)
select throws_ok($$update public.profiles set display_name = '' where id = '00000000-0000-0000-0000-0000000000a1'$$, '23514', null, 'empty display name rejected');
select throws_ok(format($$update public.profiles set display_name = %L where id = '00000000-0000-0000-0000-0000000000a1'$$, repeat('x', 101)), '23514', null, '101-char display name rejected');
select throws_ok($$update public.profiles set avatar_url = 'http://example.com/a.png' where id = '00000000-0000-0000-0000-0000000000a1'$$, '23514', null, 'http avatar rejected');

reset role;

-- anon
set local role anon;
select throws_ok($$select * from public.profiles$$, '42501', null, 'anon cannot select profiles');
reset role;

-- Cascade
delete from auth.users where id = '00000000-0000-0000-0000-0000000000a1';
select is((select count(*) from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), 0::bigint, 'deleting the auth user removes the profile');

select * from finish();
rollback;
