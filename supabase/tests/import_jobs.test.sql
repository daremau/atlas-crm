begin;
select plan(28);

-- Import jobs (CRM-040, D-081). Fixtures: org X (A owner, B manager), org Y (C owner, outsider).
-- `set local role authenticated` plus request.jwt.claims is the path the API's user-scoped client
-- takes; a direct insert therefore exercises the same RLS and column grants.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'imports-a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'imports-b@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'imports-c@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Imports Org X', 'imports-org-x');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Imports Org Y', 'imports-org-y');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'imports-org-x'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'imports-org-y'), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'MANAGER');

-- Structure and grants
select is(
  (select relrowsecurity from pg_class where oid = 'public.import_jobs'::regclass),
  true,
  'RLS is enabled on import_jobs'
);
select is(
  (select array_agg(cmd::text order by cmd) from pg_policies where tablename = 'import_jobs'),
  array['INSERT', 'SELECT'],
  'exactly select and insert policies exist (no update or delete)'
);
select is(has_table_privilege('anon', 'public.import_jobs', 'select'), false, 'anon cannot select import jobs');
select is(
  has_column_privilege('authenticated', 'public.import_jobs', 'filename', 'insert'),
  true,
  'authenticated may insert the display filename'
);
select is(
  has_column_privilege('authenticated', 'public.import_jobs', 'status', 'insert'),
  false,
  'status is not insertable'
);
select is(
  has_table_privilege('authenticated', 'public.import_jobs', 'update'),
  false,
  'clients have no update grant (the worker owns progress)'
);

-- Create under RLS; the path and owner are server-generated.
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
with inserted as (
  insert into public.import_jobs (organization_id, filename)
  values (current_setting('test.org_x')::uuid, 'contacts.csv')
  returning id
)
select set_config('test.import_a', id::text, true) from inserted;
select is(
  (select storage_path from public.import_jobs where id = current_setting('test.import_a')::uuid),
  current_setting('test.org_x') || '/imports/' || current_setting('test.import_a') || '/source.csv',
  'storage_path is generated from the organization and job id'
);
select is(
  (select status from public.import_jobs where id = current_setting('test.import_a')::uuid),
  'PENDING',
  'a new job starts PENDING'
);
select is(
  (select processed_rows + successful_rows + failed_rows from public.import_jobs
   where id = current_setting('test.import_a')::uuid),
  0,
  'counters start at zero'
);
select is(
  (select created_by from public.import_jobs where id = current_setting('test.import_a')::uuid),
  '00000000-0000-0000-0000-0000000000a1'::uuid,
  'created_by defaults to the caller'
);
select is(
  (select count(*) from public.import_jobs where id = current_setting('test.import_a')::uuid),
  1::bigint,
  'positive control: the creator reads their own job'
);

-- A member may create an import; created_by can never be chosen.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
with inserted as (
  insert into public.import_jobs (organization_id, filename)
  values (current_setting('test.org_x')::uuid, 'b-import.csv')
  returning id
)
select set_config('test.import_b', id::text, true) from inserted;
select is(
  (select created_by from public.import_jobs where id = current_setting('test.import_b')::uuid),
  '00000000-0000-0000-0000-0000000000b2'::uuid,
  'a manager creates an import attributed to themselves'
);
select throws_ok(
  format($$insert into public.import_jobs (organization_id, filename, created_by)
           values (%L, 'spoof.csv', '00000000-0000-0000-0000-0000000000a1')$$,
    current_setting('test.org_x')),
  '42501',
  null,
  'created_by is not client-writable'
);

-- Outsider C (org Y only) cannot read, write or fail org X's jobs.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is(
  (select count(*) from public.import_jobs),
  0::bigint,
  'an outsider reads no import jobs'
);
select throws_ok(
  format($$insert into public.import_jobs (organization_id, filename) values (%L, 'planted.csv')$$,
    current_setting('test.org_x')),
  '42501',
  null,
  'an outsider cannot insert into another organization (RLS with check)'
);
select throws_ok(
  format($$select public.fail_import_job(%L, %L, 'hijack')$$,
    current_setting('test.org_x'), current_setting('test.import_a')),
  'P0001',
  'NOT_FOUND',
  'an outsider cannot fail another organization''s job (existence is not confirmed)'
);
select lives_ok(
  format($$insert into public.import_jobs (organization_id, filename) values (%L, 'c-own.csv')$$,
    current_setting('test.org_y')),
  'positive control: the outsider creates an import in their own organization'
);

-- Clients cannot rewrite a job; only fail_import_job changes its state.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select throws_ok(
  format($$update public.import_jobs set status = 'COMPLETED' where id = %L$$,
    current_setting('test.import_a')),
  '42501',
  null,
  'clients cannot update a job directly'
);
select throws_ok(
  $$delete from public.import_jobs where id = current_setting('test.import_a')::uuid$$,
  '42501',
  null,
  'delete is not granted'
);

-- fail_import_job: creator only, idempotent, records the reason.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select throws_ok(
  format($$select public.fail_import_job(%L, %L, 'not mine')$$,
    current_setting('test.org_x'), current_setting('test.import_a')),
  'P0001',
  'FORBIDDEN',
  'a member who is not the creator cannot fail the job'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select is(
  (select status from public.fail_import_job(
     current_setting('test.org_x')::uuid, current_setting('test.import_a')::uuid, 'storage down')),
  'FAILED',
  'the creator can fail a PENDING job'
);
select isnt(
  (select completed_at from public.import_jobs where id = current_setting('test.import_a')::uuid),
  null,
  'failing a job stamps completed_at'
);
select is(
  (select error from public.import_jobs where id = current_setting('test.import_a')::uuid),
  'storage down',
  'the failure reason is stored'
);
select set_config(
  'test.completed_a',
  (select completed_at::text from public.import_jobs where id = current_setting('test.import_a')::uuid),
  true
);
select is(
  (select count(*) from public.fail_import_job(
     current_setting('test.org_x')::uuid, current_setting('test.import_a')::uuid, 'again')
   where status = 'FAILED'
     and error = 'storage down'
     and completed_at = current_setting('test.completed_a')::timestamptz),
  1::bigint,
  'failing an already-failed job is an idempotent no-op'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select is(
  (select error from public.fail_import_job(
     current_setting('test.org_x')::uuid, current_setting('test.import_b')::uuid, '  ')),
  'The import could not be started',
  'a blank reason falls back to a safe default message'
);

-- Constraints (as the table owner; clients cannot reach these states).
reset role;
select throws_ok(
  format($$insert into public.import_jobs (organization_id, filename, status)
           values (%L, 'x.csv', 'BOGUS')$$, current_setting('test.org_x')),
  '23514',
  null,
  'an unknown status is refused'
);
select throws_ok(
  format($$insert into public.import_jobs (organization_id, filename) values (%L, '   ')$$,
    current_setting('test.org_x')),
  '23514',
  null,
  'a blank filename is refused'
);
select throws_ok(
  format($$update public.import_jobs set reject_path = 'elsewhere/rejected-rows.csv' where id = %L$$,
    current_setting('test.import_a')),
  '23514',
  null,
  'a reject path outside the job''s storage prefix is refused'
);

select * from finish();
rollback;
