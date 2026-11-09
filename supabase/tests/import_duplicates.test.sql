begin;
select plan(8);

-- Duplicate lookup for imports (CRM-043, D-084). Fixtures: org X has one ACTIVE contact and one
-- ARCHIVED contact with a different email; org Y has an active contact with the same email as X's.
-- The function must see only active rows, only in the organization it is given, and only the
-- service role may execute it.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dups-a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dups-c@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Dups Org X', 'dups-org-x');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Dups Org Y', 'dups-org-y');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'dups-org-x'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'dups-org-y'), true);

insert into public.contacts (organization_id, first_name, email, archived_at) values
  (current_setting('test.org_x')::uuid, 'Active', 'dup@example.com', null),
  (current_setting('test.org_x')::uuid, 'Archived', 'archived@example.com', now()),
  (current_setting('test.org_y')::uuid, 'Other', 'dup@example.com', null);

-- Structure and privileges
select is(
  (select prosecdef from pg_proc where oid = 'public.find_import_duplicates(uuid, text[])'::regprocedure),
  false,
  'find_import_duplicates is security invoker'
);
select is(
  has_function_privilege('service_role', 'public.find_import_duplicates(uuid, text[])', 'execute'),
  true,
  'the service role may execute it'
);
select is(
  has_function_privilege('authenticated', 'public.find_import_duplicates(uuid, text[])', 'execute'),
  false,
  'authenticated clients may not execute it'
);
select is(
  has_function_privilege('anon', 'public.find_import_duplicates(uuid, text[])', 'execute'),
  false,
  'anon may not execute it'
);

-- Behaviour (as postgres = service role bypass, the worker's path)
select is(
  (select array_agg(normalized_email order by normalized_email)
   from public.find_import_duplicates(
     current_setting('test.org_x')::uuid,
     array['dup@example.com', 'archived@example.com', 'new@example.com']
   )),
  array['dup@example.com'],
  'only the ACTIVE contact in the caller''s organization is a duplicate'
);
select is(
  (select count(*) from public.find_import_duplicates(
     current_setting('test.org_x')::uuid,
     array['archived@example.com']
   )),
  0::bigint,
  'an archived contact does not block a new import'
);
select is(
  (select array_agg(normalized_email order by normalized_email)
   from public.find_import_duplicates(
     current_setting('test.org_y')::uuid,
     array['dup@example.com']
   )),
  array['dup@example.com'],
  'positive control: the same email is found in its own organization'
);
select is(
  (select count(*) from public.find_import_duplicates(current_setting('test.org_x')::uuid, array[]::text[])),
  0::bigint,
  'an empty batch returns no rows'
);

select * from finish();
rollback;
