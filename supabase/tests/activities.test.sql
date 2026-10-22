-- CRM-026: activities table, constraints, RLS and grants (D-061, D-062). The SYSTEM rows written by
-- move_deal_to_stage are covered in deal_stage_move.test.sql.
begin;
select plan(34);

-- Fixtures: org X (A owner, B sales rep), org Y (C owner; outsider to X).
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Org X', 'org-x-activities');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Org Y', 'org-y-activities');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-activities'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-activities'), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'SALES_REP');
select set_config('test.pipe_x', (select id::text from public.pipelines where organization_id = current_setting('test.org_x')::uuid), true);
select set_config('test.lead_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Lead'), true);
select set_config('test.pipe_y', (select id::text from public.pipelines where organization_id = current_setting('test.org_y')::uuid), true);
select set_config('test.lead_y', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_y')::uuid and name = 'Lead'), true);
insert into public.companies (id, organization_id, name) values
  ('00000000-0000-0000-0000-00000000c0a1', current_setting('test.org_x')::uuid, 'Acme X'),
  ('00000000-0000-0000-0000-00000000c0b1', current_setting('test.org_y')::uuid, 'Bolt Y');
insert into public.contacts (id, organization_id, first_name) values
  ('00000000-0000-0000-0000-00000000c1a1', current_setting('test.org_x')::uuid, 'Ann'),
  ('00000000-0000-0000-0000-00000000c1b1', current_setting('test.org_y')::uuid, 'Bob');
insert into public.deals (id, organization_id, owner_id, pipeline_id, pipeline_stage_id, name, value, currency) values
  ('00000000-0000-0000-0000-00000000dea1', current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Deal X', 10, 'USD'),
  ('00000000-0000-0000-0000-00000000deb1', current_setting('test.org_y')::uuid, '00000000-0000-0000-0000-0000000000c3', current_setting('test.pipe_y')::uuid, current_setting('test.lead_y')::uuid, 'Deal Y', 10, 'USD');

-- Structure and grants
select is((select relrowsecurity from pg_class where oid = 'public.activities'::regclass), true, 'RLS is enabled on activities');
select is((select array_agg(cmd order by cmd) from pg_policies where tablename = 'activities'), array['INSERT', 'SELECT'], 'only select and insert policies exist (append-only, D-061)');
select is(has_table_privilege('anon', 'public.activities', 'select'), false, 'anon has no privileges on activities');
select is(has_column_privilege('authenticated', 'public.activities', 'metadata', 'insert'), false, 'metadata is not client-insertable');
select is(has_table_privilege('authenticated', 'public.activities', 'update'), false, 'authenticated has no update grant');
select is(has_table_privilege('authenticated', 'public.activities', 'delete'), false, 'authenticated has no delete grant');

-- Inserts as a member
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select lives_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000b2', 'NOTE', 'Called the buyer')$$, 'a rep logs a note on a colleague''s deal');
select lives_ok($$insert into public.activities (organization_id, company_id, contact_id, actor_id, type, body, occurred_at) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000c0a1', '00000000-0000-0000-0000-00000000c1a1', '00000000-0000-0000-0000-0000000000b2', 'CALL', 'Intro call', now() - interval '1 day')$$, 'an activity may link a company and a contact together');
select is((select count(*)::int from public.activities), 2, 'the member reads their organization''s activities');
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000a1', 'NOTE', 'Forged author')$$, '42501', 'new row violates row-level security policy for table "activities"', 'inserting with someone else''s actor_id is refused');
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', null, 'NOTE', 'No author')$$, '42501', 'new row violates row-level security policy for table "activities"', 'inserting without an actor is refused');
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000b2', 'SYSTEM')$$, '42501', 'new row violates row-level security policy for table "activities"', 'clients cannot insert SYSTEM rows');
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body, metadata) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000b2', 'NOTE', 'x', '{}')$$, '42501', 'permission denied for table activities', 'clients cannot set metadata');
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body, created_at) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000b2', 'NOTE', 'x', now())$$, '42501', 'permission denied for table activities', 'created_at is not client-writable');
select throws_ok($$update public.activities set body = 'edited'$$, '42501', 'permission denied for table activities', 'activities cannot be updated');
select throws_ok($$delete from public.activities$$, '42501', 'permission denied for table activities', 'activities cannot be deleted');

-- Another tenant's records cannot be linked (composite FKs); nonexistent ones fail the same way
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000deb1', '00000000-0000-0000-0000-0000000000b2', 'NOTE', 'x')$$, '23503', null, 'another organization''s deal violates the composite FK');
select throws_ok($$insert into public.activities (organization_id, company_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000c0b1', '00000000-0000-0000-0000-0000000000b2', 'NOTE', 'x')$$, '23503', null, 'another organization''s company violates the composite FK');
select throws_ok($$insert into public.activities (organization_id, contact_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000c1b1', '00000000-0000-0000-0000-0000000000b2', 'NOTE', 'x')$$, '23503', null, 'another organization''s contact violates the composite FK');
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, gen_random_uuid(), '00000000-0000-0000-0000-0000000000b2', 'NOTE', 'x')$$, '23503', null, 'a nonexistent deal violates the same FK');

-- Check constraints
select throws_ok($$insert into public.activities (organization_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'NOTE', 'no link')$$, '23514', null, 'an activity needs at least one link');
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000b2', 'NOTE', '   ')$$, '23514', null, 'a blank body is refused');
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000b2', 'NOTE')$$, '23514', null, 'a null body is refused for a user type (null-safe check)');
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000b2', 'NOTE', repeat('x', 10001))$$, '23514', null, 'a body over 10000 characters is refused');
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000b2', 'TASK', 'x')$$, '23514', null, 'an unknown type is refused');

-- Owner-level checks of the constraints RLS and grants would hide
reset role;
select throws_ok($$insert into public.activities (organization_id, deal_id, type, body, metadata) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', 'SYSTEM', 'text', '{"kind":"x"}')$$, '23514', null, 'a SYSTEM row cannot carry a body');
select throws_ok($$insert into public.activities (organization_id, deal_id, type) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', 'SYSTEM')$$, '23514', null, 'a SYSTEM row needs metadata');
select throws_ok($$insert into public.activities (organization_id, deal_id, type, body, metadata) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', 'NOTE', 'x', '{"kind":"x"}')$$, '23514', null, 'a user row cannot carry metadata');
select throws_ok($$insert into public.activities (organization_id, deal_id, type, metadata) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', 'SYSTEM', '[1]')$$, '23514', null, 'metadata must be a JSON object');

-- Tenant isolation under RLS
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is((select count(*)::int from public.activities), 0, 'an outsider reads nothing');
select throws_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000c3', 'NOTE', 'x')$$, '42501', 'new row violates row-level security policy for table "activities"', 'a non-member cannot insert into the organization');
select lives_ok($$insert into public.activities (organization_id, deal_id, actor_id, type, body) values (current_setting('test.org_y')::uuid, '00000000-0000-0000-0000-00000000deb1', '00000000-0000-0000-0000-0000000000c3', 'NOTE', 'Y note')$$, 'org Y''s owner logs on their own deal');
reset role;
select is((select count(*)::int from public.activities where organization_id = current_setting('test.org_x')::uuid), 2, 'org X still has exactly its two activities');
set local role anon;
select throws_ok($$select * from public.activities$$, '42501', 'permission denied for table activities', 'anon cannot read activities');
reset role;

select * from finish();
rollback;
