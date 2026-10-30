begin;
select plan(95);

-- Fixtures: org X (A owner, B manager, R sales rep), org Y (C owner, outsider to X),
-- org W (A; sort fixtures), org V (A; filter and search fixtures).
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.com', now()),
  ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Org X', 'org-x-deals');
select public.create_organization('Org W', 'org-w-deals');
select public.create_organization('Org V', 'org-v-deals');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Org Y', 'org-y-deals');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-deals'), true);
select set_config('test.org_w', (select id::text from public.organizations where slug = 'org-w-deals'), true);
select set_config('test.org_v', (select id::text from public.organizations where slug = 'org-v-deals'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-deals'), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'MANAGER'),
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', 'SALES_REP');
-- Pipelines and stages per org (default pipeline created by create_organization).
select set_config('test.pipe_x', (select id::text from public.pipelines where organization_id = current_setting('test.org_x')::uuid), true);
select set_config('test.pipe_y', (select id::text from public.pipelines where organization_id = current_setting('test.org_y')::uuid), true);
select set_config('test.pipe_w', (select id::text from public.pipelines where organization_id = current_setting('test.org_w')::uuid), true);
select set_config('test.pipe_v', (select id::text from public.pipelines where organization_id = current_setting('test.org_v')::uuid), true);
select set_config('test.lead_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Lead'), true);
select set_config('test.won_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Won'), true);
select set_config('test.lost_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Lost'), true);
select set_config('test.lead_y', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_y')::uuid and name = 'Lead'), true);
select set_config('test.lead_w', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_w')::uuid and name = 'Lead'), true);
select set_config('test.won_w', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_w')::uuid and name = 'Won'), true);
select set_config('test.lead_v', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_v')::uuid and name = 'Lead'), true);
select set_config('test.won_v', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_v')::uuid and name = 'Won'), true);
select set_config('test.lost_v', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_v')::uuid and name = 'Lost'), true);
-- A second pipeline in X (a stage that is NOT in the deal's pipeline).
insert into public.pipelines (id, organization_id, name) values
  ('00000000-0000-0000-0000-0000000000f1', current_setting('test.org_x')::uuid, 'Other pipeline');
insert into public.pipeline_stages (id, organization_id, pipeline_id, name, position, type) values
  ('00000000-0000-0000-0000-0000000000f2', current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000f1', 'Other lead', 0, 'OPEN');
insert into public.companies (id, organization_id, name) values
  ('00000000-0000-0000-0000-00000000c0a1', current_setting('test.org_x')::uuid, 'Acme X'),
  ('00000000-0000-0000-0000-00000000c0b1', current_setting('test.org_y')::uuid, 'Bolt Y');
insert into public.contacts (id, organization_id, first_name, last_name) values
  ('00000000-0000-0000-0000-00000000e0a1', current_setting('test.org_x')::uuid, 'Ann', 'Lee'),
  ('00000000-0000-0000-0000-00000000e0b1', current_setting('test.org_y')::uuid, 'Bob', 'Yu');

-- Structure
select is((select relrowsecurity from pg_class where oid = 'public.deals'::regclass), true, 'RLS is enabled on deals');
select is((select array_agg(cmd order by cmd) from pg_policies where tablename = 'deals'), array['INSERT', 'SELECT', 'UPDATE'], 'exactly select, insert and update policies exist (no delete: archive only)');
select is(has_function_privilege('anon', 'public.list_deals(uuid,integer,text,text,text,uuid,uuid,uuid,text,uuid,uuid,uuid,text,text,numeric,numeric,date,date)', 'execute'), false, 'anon cannot execute list_deals');
select is(has_function_privilege('authenticated', 'private.deals_set_closed_at()', 'execute'), false, 'the closed_at trigger function is not executable by clients');

-- Create under RLS (manager B creates a deal owned by A; closed_at starts null)
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select lives_ok($$insert into public.deals (organization_id, owner_id, company_id, primary_contact_id, pipeline_id, pipeline_stage_id, name, value, currency, expected_close_date) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000c0a1', '00000000-0000-0000-0000-00000000e0a1', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Big deal', 1250.50, 'USD', '2027-01-31')$$, 'a manager inserts a deal owned by someone else');
select set_config('test.deal_a0', (select id::text from public.deals where name = 'Big deal'), true);
select is((select version from public.deals where id = current_setting('test.deal_a0')::uuid), 1, 'version starts at 1');
select is((select closed_at from public.deals where id = current_setting('test.deal_a0')::uuid), null, 'an OPEN stage leaves closed_at null');
select is((select value::text from public.deals where id = current_setting('test.deal_a0')::uuid), '1250.50', 'value reads back as exact text');

-- Version bump and server-owned columns
update public.deals set description = 'Renewal' where id = current_setting('test.deal_a0')::uuid;
select is((select version from public.deals where id = current_setting('test.deal_a0')::uuid), 2, 'an update bumps version');
select throws_ok($$update public.deals set version = 99 where name = 'Big deal'$$, '42501', 'permission denied for table deals', 'version is not client-writable');
select throws_ok($$update public.deals set pipeline_stage_id = current_setting('test.won_x')::uuid where name = 'Big deal'$$, '42501', 'permission denied for table deals', 'the stage is not client-updatable (D-052)');
select throws_ok($$update public.deals set pipeline_id = current_setting('test.pipe_x')::uuid where name = 'Big deal'$$, '42501', 'permission denied for table deals', 'the pipeline is not client-updatable (D-052)');
select throws_ok($$update public.deals set closed_at = now() where name = 'Big deal'$$, '42501', 'permission denied for table deals', 'closed_at is not client-writable (update)');
select throws_ok($$update public.deals set organization_id = current_setting('test.org_w')::uuid where name = 'Big deal'$$, '42501', 'permission denied for table deals', 'organization_id cannot be changed');
select throws_ok($$update public.deals set created_at = now() where name = 'Big deal'$$, '42501', 'permission denied for table deals', 'created_at is not client-writable');
select throws_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency, closed_at) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'C', 'USD', now())$$, '42501', 'permission denied for table deals', 'closed_at is not client-writable (insert)');
select throws_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency, version) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'V', 'USD', 50)$$, '42501', 'permission denied for table deals', 'version is not client-writable (insert)');
select throws_ok($$delete from public.deals$$, '42501', 'permission denied for table deals', 'delete is not granted');

-- Stage belongs to the deal's pipeline, in the same organization (composite FKs)
select throws_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, '00000000-0000-0000-0000-0000000000f2', 'Wrong stage', 'USD')$$, '23503', null, 'a stage from another pipeline of the same org violates deals_stage_fkey');
select throws_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_y')::uuid, current_setting('test.lead_y')::uuid, 'Foreign pipeline', 'USD')$$, '23503', null, 'a pipeline and stage from another organization are refused');
select throws_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_y')::uuid, 'Foreign stage', 'USD')$$, '23503', null, 'a stage from another organization is refused');
select throws_ok($$insert into public.deals (organization_id, company_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000c0b1', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Foreign company', 'USD')$$, '23503', null, 'another organization''s company is refused');
select throws_ok($$insert into public.deals (organization_id, primary_contact_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000e0b1', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Foreign contact', 'USD')$$, '23503', null, 'another organization''s contact is refused');
select throws_ok($$insert into public.deals (organization_id, owner_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000c3', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Foreign owner', 'USD')$$, '23503', null, 'an owner from another organization is refused');

-- Money
select throws_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency, value) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Neg', 'USD', -1)$$, '23514', null, 'a negative value is refused');
select throws_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Cur', 'usd')$$, '23514', null, 'a lower-case currency is refused');
select throws_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency, value) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Huge', 'USD', 1000000000000)$$, '22003', null, 'a value beyond numeric(14,2) is refused');
select lives_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency, value) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Max', 'USD', '999999999999.99')$$, 'the maximum value is accepted');
select set_config('test.deal_a9', (select id::text from public.deals where name = 'Max'), true);
select is((select value::text from public.deals where id = current_setting('test.deal_a9')::uuid), '999999999999.99', '999999999999.99 round-trips exactly through ::text');
select is((select value::text from public.list_deals(current_setting('test.org_x')::uuid, 50) where id = current_setting('test.deal_a9')::uuid), '999999999999.99', 'list_deals returns the exact text too');
select lives_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency, value) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Rounds', 'USD', 0.125)$$, 'scale beyond two decimals is rounded by the database');
select set_config('test.deal_a8', (select id::text from public.deals where name = 'Rounds'), true);
select is((select value::text from public.deals where id = current_setting('test.deal_a8')::uuid), '0.13', '...which is why the API rejects three decimals before the database');

-- closed_at trigger (the stage is changed as the table owner here: CRM-024's RPC will do it)
reset role;
update public.deals set pipeline_stage_id = current_setting('test.won_x')::uuid where id = current_setting('test.deal_a0')::uuid;
select isnt((select closed_at from public.deals where id = current_setting('test.deal_a0')::uuid), null, 'moving to a WON stage sets closed_at');
update public.deals set pipeline_stage_id = current_setting('test.lead_x')::uuid where id = current_setting('test.deal_a0')::uuid;
select is((select closed_at from public.deals where id = current_setting('test.deal_a0')::uuid), null, 'moving back to an OPEN stage clears closed_at');
update public.deals set pipeline_stage_id = current_setting('test.lost_x')::uuid where id = current_setting('test.deal_a0')::uuid;
select isnt((select closed_at from public.deals where id = current_setting('test.deal_a0')::uuid), null, 'moving to a LOST stage sets closed_at');
update public.deals set pipeline_stage_id = current_setting('test.lead_x')::uuid where id = current_setting('test.deal_a0')::uuid;
insert into public.deals (id, organization_id, pipeline_id, pipeline_stage_id, name, currency)
  values ('00000000-0000-0000-0000-0000000000a7', current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.won_x')::uuid, 'Born won', 'USD');
select isnt((select closed_at from public.deals where id = '00000000-0000-0000-0000-0000000000a7'), null, 'a deal created in a WON stage has closed_at set');

-- Own vs all at the RLS level (D-054): rep D owns nothing yet; manager-owned and A-owned deals exist
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select is((select count(*) from public.deals where organization_id = current_setting('test.org_x')::uuid), 4::bigint, 'positive control: a rep reads every deal of the organization');
select lives_ok($$insert into public.deals (organization_id, owner_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Rep deal', 'USD')$$, 'a rep inserts a deal owned by themselves');
select set_config('test.deal_d0', (select id::text from public.deals where name = 'Rep deal'), true);
select throws_ok($$insert into public.deals (organization_id, owner_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'For manager', 'USD')$$, '42501', null, 'a rep cannot insert a deal owned by a manager');
select throws_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Unowned', 'USD')$$, '42501', null, 'a rep cannot insert an unowned deal');
with u as (update public.deals set name = 'Rep hijack' where id = current_setting('test.deal_a0')::uuid returning 1) select is((select count(*) from u), 0::bigint, 'a rep updates 0 rows of a manager''s deal');
with u as (update public.deals set owner_id = '00000000-0000-0000-0000-0000000000d4' where id = current_setting('test.deal_a0')::uuid returning 1) select is((select count(*) from u), 0::bigint, 'a rep cannot take over a deal by setting owner_id to themselves');
with u as (update public.deals set name = 'Rep edit', value = 10 where id = current_setting('test.deal_d0')::uuid returning 1) select is((select count(*) from u), 1::bigint, 'a rep updates their own deal');
select throws_ok($$update public.deals set owner_id = '00000000-0000-0000-0000-0000000000b2' where id = current_setting('test.deal_d0')::uuid$$, '42501', null, 'a rep cannot give their deal away (with check on the new row)');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
with u as (update public.deals set name = 'Manager edit' where id = current_setting('test.deal_d0')::uuid returning 1) select is((select count(*) from u), 1::bigint, 'a manager updates a rep''s deal');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
with u as (update public.deals set archived_at = now() where id = current_setting('test.deal_a8')::uuid returning 1) select is((select count(*) from u), 1::bigint, 'an owner archives any deal');

-- Cross-tenant: C (org Y only) versus org X
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is((select count(*) from public.deals where organization_id = current_setting('test.org_x')::uuid), 0::bigint, 'C cannot read X deals');
with u as (update public.deals set name = 'Hijacked' where organization_id = current_setting('test.org_x')::uuid returning 1) select is((select count(*) from u), 0::bigint, 'C updates 0 rows in X');
select throws_ok($$insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Planted', 'USD')$$, '42501', null, 'C cannot insert into X (RLS with check)');
select throws_ok($$insert into public.deals (organization_id, owner_id, pipeline_id, pipeline_stage_id, name, currency) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000c3', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Planted owned', 'USD')$$, '42501', null, 'C cannot insert into X even naming themselves owner');
select is((select count(*) from public.list_deals(current_setting('test.org_x')::uuid, 50)), 0::bigint, 'list_deals for X as C is empty');

-- Listing joins
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select is((select count(*) from public.list_deals(current_setting('test.org_x')::uuid, 50, p_archived => 'all')), 5::bigint, 'positive control: A lists X (all)');
select is((select company_name || '/' || contact_full_name || '/' || stage_name || '/' || stage_type || '/' || pipeline_name from public.list_deals(current_setting('test.org_x')::uuid, 50) where name = 'Big deal'), 'Acme X/Ann Lee/Lead/OPEN/Sales pipeline', 'list_deals joins company, contact, stage and pipeline names');

-- Deleting a company or contact unlinks the deal; removing a member unowns it (superuser)
reset role;
delete from public.companies where id = '00000000-0000-0000-0000-00000000c0a1';
delete from public.contacts where id = '00000000-0000-0000-0000-00000000e0a1';
select is((select company_id from public.deals where id = current_setting('test.deal_a0')::uuid), null, 'deleting a company clears company_id');
select is((select primary_contact_id from public.deals where id = current_setting('test.deal_a0')::uuid), null, 'deleting a contact clears primary_contact_id');
select is((select organization_id from public.deals where id = current_setting('test.deal_a0')::uuid), current_setting('test.org_x')::uuid, '...and leaves organization_id intact');
delete from public.organization_members where organization_id = current_setting('test.org_x')::uuid and user_id = '00000000-0000-0000-0000-0000000000d4';
select is((select owner_id from public.deals where id = current_setting('test.deal_d0')::uuid), null, 'removing the owner''s membership clears owner_id');
select throws_ok($$delete from public.pipeline_stages where id = current_setting('test.lead_x')::uuid$$, '23503', null, 'a stage in use cannot be deleted (restrict)');

-- Sorting fixtures (org W): ties on name, created_at, updated_at and value force the id tie-break.
insert into public.deals (id, organization_id, pipeline_id, pipeline_stage_id, name, currency, value, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000001', current_setting('test.org_w')::uuid, current_setting('test.pipe_w')::uuid, current_setting('test.lead_w')::uuid, 'Beta',  'USD', 100.10, '2026-01-03 00:00:00.000001+00', '2026-02-01 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000002', current_setting('test.org_w')::uuid, current_setting('test.pipe_w')::uuid, current_setting('test.lead_w')::uuid, 'Alpha', 'USD', 0.20,   '2026-01-01 00:00:00+00',        '2026-02-05 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000003', current_setting('test.org_w')::uuid, current_setting('test.pipe_w')::uuid, current_setting('test.lead_w')::uuid, 'Beta',  'USD', 100.10, '2026-01-03 00:00:00.000001+00', '2026-02-03 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000004', current_setting('test.org_w')::uuid, current_setting('test.pipe_w')::uuid, current_setting('test.lead_w')::uuid, 'Gamma', 'USD', 999999999999.99, '2026-01-02 00:00:00+00', '2026-02-03 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000005', current_setting('test.org_w')::uuid, current_setting('test.pipe_w')::uuid, current_setting('test.lead_w')::uuid, 'Beta',  'USD', 0.10,   '2026-01-05 00:00:00+00',        '2026-02-02 00:00:00+00'),
  ('00000000-0000-0000-0000-000000000006', current_setting('test.org_w')::uuid, current_setting('test.pipe_w')::uuid, current_setting('test.lead_w')::uuid, 'Delta', 'USD', 0.20,   '2026-01-04 00:00:00+00',        '2026-02-04 00:00:00+00');

create function pg_temp.walk(p_sort text, p_dir text) returns text language plpgsql as $$
declare
  v_ids text := '';
  v_val text;
  v_id uuid;
  v_n integer;
  r record;
begin
  loop
    v_n := 0;
    for r in select * from public.list_deals(current_setting('test.org_w')::uuid, 2, p_sort, p_dir, v_val, v_id) loop
      v_n := v_n + 1;
      v_ids := v_ids || ltrim(right(r.id::text, 2), '0');
      v_id := r.id;
      v_val := case p_sort when 'name' then r.name when 'value' then r.value when 'created_at' then r.created_at::text else r.updated_at::text end;
    end loop;
    exit when v_n = 0;
  end loop;
  return v_ids;
end;
$$;
select is(pg_temp.walk('name', 'asc'),        '213564', 'name asc, id asc walks every row once');
select is(pg_temp.walk('name', 'desc'),       '465312', 'name desc, id desc');
select is(pg_temp.walk('created_at', 'asc'),  '241365', 'created_at asc (microsecond tie broken by id)');
select is(pg_temp.walk('created_at', 'desc'), '563142', 'created_at desc');
select is(pg_temp.walk('updated_at', 'asc'),  '153462', 'updated_at asc');
select is(pg_temp.walk('updated_at', 'desc'), '264351', 'updated_at desc');
select is(pg_temp.walk('value', 'asc'),       '526134', 'value asc (numeric order, ties broken by id)');
select is(pg_temp.walk('value', 'desc'),      '431625', 'value desc');
select is((select count(*) from public.list_deals(current_setting('test.org_w')::uuid, 0)), 1::bigint, 'a limit below 1 is raised to 1');
select throws_ok($$select * from public.list_deals(current_setting('test.org_w')::uuid, 5, 'name; drop table deals', 'asc')$$, 'P0001', 'VALIDATION_FAILED', 'an unknown sort is refused');
select throws_ok($$select * from public.list_deals(current_setting('test.org_w')::uuid, 5, 'name', 'sideways')$$, 'P0001', 'VALIDATION_FAILED', 'an unknown direction is refused');
select throws_ok($$select * from public.list_deals(current_setting('test.org_w')::uuid, 5, p_status => 'maybe')$$, 'P0001', 'VALIDATION_FAILED', 'an unknown status is refused');
select throws_ok($$select * from public.list_deals(current_setting('test.org_w')::uuid, 5, p_archived => 'maybe')$$, 'P0001', 'VALIDATION_FAILED', 'an unknown archived filter is refused');
select throws_ok($$select * from public.list_deals(current_setting('test.org_w')::uuid, 5, p_after_value => 'Beta')$$, 'P0001', 'VALIDATION_FAILED', 'a cursor value without an id is refused');

-- Filters and search (org V): one open, one won, one lost, one archived, one with owner/company/contact
insert into public.companies (id, organization_id, name) values
  ('00000000-0000-0000-0000-00000000c0c1', current_setting('test.org_v')::uuid, 'Acme V');
insert into public.contacts (id, organization_id, first_name) values
  ('00000000-0000-0000-0000-00000000e0c1', current_setting('test.org_v')::uuid, 'Vic');
insert into public.deals (organization_id, owner_id, company_id, primary_contact_id, pipeline_id, pipeline_stage_id, name, currency, archived_at) values
  (current_setting('test.org_v')::uuid, null, null, null, current_setting('test.pipe_v')::uuid, current_setting('test.lead_v')::uuid, '100% Pure', 'USD', null),
  (current_setting('test.org_v')::uuid, null, null, null, current_setting('test.pipe_v')::uuid, current_setting('test.lead_v')::uuid, 'A_B', 'USD', null),
  (current_setting('test.org_v')::uuid, null, null, null, current_setting('test.pipe_v')::uuid, current_setting('test.won_v')::uuid, 'AxB won', 'USD', null),
  (current_setting('test.org_v')::uuid, null, null, null, current_setting('test.pipe_v')::uuid, current_setting('test.lost_v')::uuid, 'back\slash lost', 'USD', null),
  (current_setting('test.org_v')::uuid, '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000c0c1', '00000000-0000-0000-0000-00000000e0c1', current_setting('test.pipe_v')::uuid, current_setting('test.lead_v')::uuid, 'Plain Deal', 'USD', null),
  (current_setting('test.org_v')::uuid, null, null, null, current_setting('test.pipe_v')::uuid, current_setting('test.lead_v')::uuid, 'Old Deal', 'USD', now());
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select is((select array_agg(name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_q => '%')), array['100% Pure'], 'q = % matches the literal percent sign only');
select is((select array_agg(name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_q => '_')), array['A_B'], 'q = _ matches the literal underscore only');
select is((select array_agg(name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_q => 'PLAIN')), array['Plain Deal'], 'q matches the name case-insensitively');
select is((select array_agg(name order by name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_status => 'open')), array['100% Pure', 'A_B', 'Plain Deal'], 'status = open');
select is((select array_agg(name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_status => 'won')), array['AxB won'], 'status = won');
select is((select array_agg(name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_status => 'lost')), array['back\slash lost'], 'status = lost');
select is((select count(*) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_status => 'all')), 5::bigint, 'status = all (archived excluded by default)');
select is((select array_agg(name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_archived => 'archived')), array['Old Deal'], 'archived = archived');
select is((select array_agg(name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_owner_id => '00000000-0000-0000-0000-0000000000a1')), array['Plain Deal'], 'owner filter');
select is((select array_agg(name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_company_id => '00000000-0000-0000-0000-00000000c0c1')), array['Plain Deal'], 'company filter');
select is((select array_agg(name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_contact_id => '00000000-0000-0000-0000-00000000e0c1')), array['Plain Deal'], 'contact filter');
select is((select array_agg(name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_stage_id => current_setting('test.won_v')::uuid)), array['AxB won'], 'stage filter');
select is((select count(*) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_pipeline_id => current_setting('test.pipe_v')::uuid)), 5::bigint, 'pipeline filter');
select is((select count(*) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_pipeline_id => current_setting('test.pipe_x')::uuid)), 0::bigint, 'another organization''s pipeline matches nothing');

-- Value and close-date ranges (CRM-031): give the org-V rows distinct values and dates.
-- 'Plain Deal' keeps a null close date, so a bound must exclude it but its absence includes it.
update public.deals set value = 100, expected_close_date = '2027-01-10' where name = '100% Pure';
update public.deals set value = 200, expected_close_date = '2027-02-10' where name = 'A_B';
update public.deals set value = 300, expected_close_date = '2027-03-10' where name = 'AxB won';
update public.deals set value = 400, expected_close_date = '2027-04-10' where name = 'back\slash lost';
update public.deals set value = 500, expected_close_date = null where name = 'Plain Deal';
select is((select array_agg(name order by name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_min_value => 200)), array['A_B', 'AxB won', 'back\slash lost', 'Plain Deal'], 'min value is inclusive');
select is((select array_agg(name order by name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_max_value => 200)), array['100% Pure', 'A_B'], 'max value is inclusive');
select is((select array_agg(name order by name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_min_value => 200, p_max_value => 400)), array['A_B', 'AxB won', 'back\slash lost'], 'a value range is inclusive on both ends');
select is((select array_agg(name order by name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_close_from => '2027-02-01')), array['A_B', 'AxB won', 'back\slash lost'], 'close-from is inclusive and drops null close dates');
select is((select array_agg(name order by name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_close_to => '2027-02-10')), array['100% Pure', 'A_B'], 'close-to is inclusive');
select is((select array_agg(name order by name) from public.list_deals(current_setting('test.org_v')::uuid, 50, p_close_from => '2027-02-01', p_close_to => '2027-03-10')), array['A_B', 'AxB won'], 'a close-date range is inclusive on both ends');
select is((select count(*) from public.list_deals(current_setting('test.org_v')::uuid, 50)), 5::bigint, 'no bounds still includes the null close date');
select throws_ok($$select * from public.list_deals(current_setting('test.org_v')::uuid, 50, p_min_value => 400, p_max_value => 200)$$, 'P0001', 'VALIDATION_FAILED', 'min above max is refused');
select throws_ok($$select * from public.list_deals(current_setting('test.org_v')::uuid, 50, p_close_from => '2027-03-01', p_close_to => '2027-01-01')$$, 'P0001', 'VALIDATION_FAILED', 'from after to is refused');

select * from finish();
rollback;
