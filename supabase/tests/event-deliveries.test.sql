begin;
select plan(7);

-- CRM-038 (D-079): the consumer-side idempotency table. Fixtures run as the table owner;
-- caller-behavior tests switch role explicitly.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select public.create_organization('Org Y', 'org-y-deliveries');
reset role;
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-deliveries'), true);

-- RLS is on and client roles have no grants: only the service role (the worker) touches it.
select is((select relrowsecurity from pg_class where oid = 'public.event_deliveries'::regclass), true, 'event_deliveries has RLS enabled');
select is(has_table_privilege('anon', 'public.event_deliveries', 'select'), false, 'anon cannot select event_deliveries');
select is(has_table_privilege('authenticated', 'public.event_deliveries', 'select'), false, 'authenticated cannot select event_deliveries');
select is(has_table_privilege('authenticated', 'public.event_deliveries', 'insert'), false, 'authenticated cannot insert event_deliveries');

-- First insert wins; the conflict upsert is the race-free "already handled" signal.
insert into public.event_deliveries (job_id, organization_id, event_type) values
  ('00000000-0000-0000-0000-000000000011', current_setting('test.org_y')::uuid, 'deal.stage_changed');
select is((select count(*)::int from public.event_deliveries where job_id = '00000000-0000-0000-0000-000000000011'), 1, 'the first delivery is recorded');
insert into public.event_deliveries (job_id, organization_id, event_type) values
  ('00000000-0000-0000-0000-000000000011', current_setting('test.org_y')::uuid, 'deal.stage_changed')
  on conflict (job_id) do nothing;
select is((select count(*)::int from public.event_deliveries where job_id = '00000000-0000-0000-0000-000000000011'), 1, 'a redelivery changes nothing');

-- Deliveries die with their organization.
delete from public.organizations where slug = 'org-y-deliveries';
select is((select count(*)::int from public.event_deliveries), 0, 'deliveries cascade with the organization');

select * from finish();
rollback;
