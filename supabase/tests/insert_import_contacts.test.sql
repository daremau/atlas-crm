begin;
select plan(20);

-- Batch persistence (CRM-044, D-085). Org X (A owner) and org Y (C owner); one import job each.
-- Companies are pre-seeded to prove link-vs-create: an active "Existing Co" must be reused, an
-- archived "Archived Co" must be ignored (D-048). The batch contains "Acme" and "ACME", which must
-- produce exactly one company.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'batch-a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'batch-c@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Batch Org X', 'batch-org-x');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Batch Org Y', 'batch-org-y');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'batch-org-x'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'batch-org-y'), true);

with created as (
  insert into public.import_jobs (organization_id, created_by, filename)
  values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', 'batch-x.csv')
  returning id
)
select set_config('test.job_x', id::text, true) from created;
with created as (
  insert into public.import_jobs (organization_id, created_by, filename)
  values (current_setting('test.org_y')::uuid, '00000000-0000-0000-0000-0000000000c3', 'batch-y.csv')
  returning id
)
select set_config('test.job_y', id::text, true) from created;

with created as (
  insert into public.companies (organization_id, name)
  values (current_setting('test.org_x')::uuid, 'Existing Co')
  returning id
)
select set_config('test.existing_co', id::text, true) from created;
insert into public.companies (organization_id, name, archived_at)
values (current_setting('test.org_x')::uuid, 'Archived Co', now());

create function pg_temp.import_rows() returns jsonb language sql as $$
  select jsonb_build_array(
    jsonb_build_object('first_name', 'Ada', 'last_name', 'Lovelace', 'email', 'ada@example.com', 'company_name', 'Acme'),
    jsonb_build_object('first_name', 'Grace', 'last_name', 'Hopper', 'email', 'grace@example.com', 'company_name', 'ACME'),
    jsonb_build_object('first_name', 'Alan', 'last_name', 'Turing', 'email', 'alan@example.com', 'company_name', 'Existing Co'),
    jsonb_build_object('first_name', 'Barbara', 'last_name', 'Liskov', 'email', 'barbara@example.com', 'company_name', 'Archived Co'),
    jsonb_build_object('first_name', 'Edsger', 'last_name', 'Dijkstra', 'email', 'edsger@example.com', 'company_name', null)
  )
$$;

-- Privileges (service-role only, D-009)
select is(
  has_function_privilege('service_role', 'public.insert_import_contacts(uuid, uuid, jsonb)', 'execute'),
  true,
  'the service role may execute insert_import_contacts'
);
select is(
  has_function_privilege('authenticated', 'public.insert_import_contacts(uuid, uuid, jsonb)', 'execute'),
  false,
  'authenticated clients may not execute it'
);
select is(
  has_function_privilege('anon', 'public.insert_import_contacts(uuid, uuid, jsonb)', 'execute'),
  false,
  'anon may not execute it'
);

-- First batch
create temp table batch1 as
select * from public.insert_import_contacts(
  current_setting('test.org_x')::uuid,
  current_setting('test.job_x')::uuid,
  pg_temp.import_rows()
);
select is((select inserted from batch1), 5, 'the batch inserts all five contacts');
select is((select skipped from batch1), 0, 'nothing is skipped on the first call');
select is(
  (select count(*) from public.contacts where organization_id = current_setting('test.org_x')::uuid),
  5::bigint,
  'five contacts exist in the organization'
);
select is(
  (select count(*) from public.companies
   where organization_id = current_setting('test.org_x')::uuid
     and archived_at is null and lower(name) = 'acme'),
  1::bigint,
  'Acme and ACME create exactly one company'
);
select is(
  (select count(*) from public.companies
   where organization_id = current_setting('test.org_x')::uuid
     and archived_at is null and lower(name) = 'archived co'),
  1::bigint,
  'the archived company is ignored and a new active one is created'
);
select is(
  (select company_id from public.contacts
   where organization_id = current_setting('test.org_x')::uuid and email = 'alan@example.com'),
  current_setting('test.existing_co')::uuid,
  'an existing active company is linked, not duplicated'
);
select is(
  (select company_id from public.contacts
   where organization_id = current_setting('test.org_x')::uuid and email = 'edsger@example.com'),
  null::uuid,
  'a row without a company name has no company link'
);
select is(
  (select successful_rows from public.import_jobs where id = current_setting('test.job_x')::uuid),
  5,
  'successful_rows advances by the inserted count'
);
select is(
  (select email from public.contacts
   where organization_id = current_setting('test.org_x')::uuid and email = 'ada@example.com'),
  'ada@example.com',
  'the contact email is stored normalized (lowercased)'
);

-- Retry: same batch is a no-op
create temp table batch2 as
select * from public.insert_import_contacts(
  current_setting('test.org_x')::uuid,
  current_setting('test.job_x')::uuid,
  pg_temp.import_rows()
);
select is((select inserted from batch2), 0, 'a retried batch inserts nothing');
select is((select skipped from batch2), 5, 'a retried batch reports every row as skipped');
select is(
  (select count(*) from public.contacts where organization_id = current_setting('test.org_x')::uuid),
  5::bigint,
  'a retry creates no duplicate contacts'
);
select is(
  (select count(*) from public.companies
   where organization_id = current_setting('test.org_x')::uuid
     and archived_at is null and lower(name) = 'acme'),
  1::bigint,
  'a retry creates no duplicate company'
);
select is(
  (select successful_rows from public.import_jobs where id = current_setting('test.job_x')::uuid),
  5,
  'a retry does not inflate successful_rows'
);

-- Tenant and job checks
select throws_ok(
  format($$select public.insert_import_contacts(%L, %L, '[]'::jsonb)$$,
    current_setting('test.org_x'), current_setting('test.job_y')),
  'P0001',
  'NOT_FOUND',
  'a job from another organization is not found'
);
select throws_ok(
  format($$select public.insert_import_contacts(%L, %L, '[]'::jsonb)$$,
    current_setting('test.org_x'), gen_random_uuid()),
  'P0001',
  'NOT_FOUND',
  'an unknown job is not found'
);
select is(
  (select count(*) from public.contacts where organization_id = current_setting('test.org_y')::uuid),
  0::bigint,
  'org Y receives no contacts from org X''s call'
);

select * from finish();
rollback;
