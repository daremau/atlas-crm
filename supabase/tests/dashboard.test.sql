begin;
select plan(20);

-- Fixtures: org X (A owner) holds the dashboard fixtures; org Y (C owner) proves isolation.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Org X', 'org-x-dash');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Org Y', 'org-y-dash');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-dash'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-dash'), true);
select set_config('test.pipe_x', (select id::text from public.pipelines where organization_id = current_setting('test.org_x')::uuid), true);
select set_config('test.lead_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Lead'), true);
select set_config('test.won_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Won'), true);
select set_config('test.lost_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Lost'), true);

-- Grants on the function.
select is(has_function_privilege('anon', 'public.get_dashboard(uuid)', 'execute'), false, 'anon cannot execute get_dashboard');
select is(has_function_privilege('authenticated', 'public.get_dashboard(uuid)', 'execute'), true, 'authenticated can execute get_dashboard');

-- org X deals: 'Open now' is moved to Won through the RPC below (closed_at maintained by
-- the trigger); the rest stay. One open deal closes this UTC month, one is archived, one undated.
insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, value, currency, expected_close_date, archived_at) values
  (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Open now', 100.50, 'USD', (date_trunc('month', (now() at time zone 'UTC'))::date + 5), null),
  (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Open later', 200, 'USD', '2028-06-15', null),
  (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Open undated', 50, 'USD', null, null),
  (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Open this month', 75, 'USD', (date_trunc('month', (now() at time zone 'UTC'))::date + 10), null),
  (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Archived open', 1000, 'USD', (date_trunc('month', (now() at time zone 'UTC'))::date + 5), now());
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.move_deal_to_stage(current_setting('test.org_x')::uuid, (select id from public.deals where name = 'Open now' and organization_id = current_setting('test.org_x')::uuid), current_setting('test.won_x')::uuid, 1);
insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, value, currency, expected_close_date) values
  (current_setting('test.org_x')::uuid, current_setting('test.pipe_x')::uuid, current_setting('test.won_x')::uuid, 'Won direct', 25.25, 'USD', '2027-01-01');

-- org X tasks: one overdue, one due soon (2 days), one far out, one completed overdue, one archived.
insert into public.tasks (organization_id, created_by, title, due_at) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', 'Overdue call', now() - interval '1 day'),
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', 'Due soon', now() + interval '2 days'),
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', 'Far out', now() + interval '30 days'),
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', 'Done late', now() - interval '1 day'),
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', 'Archived task', now() - interval '1 day');
-- Status changes go through the RPCs (D-068); archiving is a version-checked update.
select public.complete_task(current_setting('test.org_x')::uuid, (select id from public.tasks where title = 'Done late' and organization_id = current_setting('test.org_x')::uuid), 1);
update public.tasks set archived_at = now() where title = 'Archived task' and organization_id = current_setting('test.org_x')::uuid;

-- org Y noise: must never leak into X. Inserted as the table owner (RLS bypass); the
-- isolation assertions below all run through RLS as C and A.
reset role;
-- `now()` is frozen for the whole transaction, so every row would share one `updated_at` and the
-- recency order would be untestable: pin explicit times with the stamp trigger off and back on.
alter table public.deals disable trigger deals_set_updated_at;
update public.deals set updated_at = '2026-12-01T00:00:00Z' where name = 'Archived open' and organization_id = current_setting('test.org_x')::uuid;
update public.deals set updated_at = '2027-01-01T00:00:00Z' where name = 'Open later' and organization_id = current_setting('test.org_x')::uuid;
update public.deals set updated_at = '2027-01-02T00:00:00Z' where name = 'Open undated' and organization_id = current_setting('test.org_x')::uuid;
update public.deals set updated_at = '2027-01-03T00:00:00Z' where name = 'Open now' and organization_id = current_setting('test.org_x')::uuid;
update public.deals set updated_at = '2027-01-04T00:00:00Z' where name = 'Open this month' and organization_id = current_setting('test.org_x')::uuid;
update public.deals set updated_at = '2027-01-05T00:00:00Z' where name = 'Won direct' and organization_id = current_setting('test.org_x')::uuid;
alter table public.deals enable trigger deals_set_updated_at;
insert into public.deals (organization_id, pipeline_id, pipeline_stage_id, name, value, currency) values
  (current_setting('test.org_y')::uuid,
   (select id from public.pipelines where organization_id = current_setting('test.org_y')::uuid),
   (select id from public.pipeline_stages where pipeline_id = (select id from public.pipelines where organization_id = current_setting('test.org_y')::uuid) and name = 'Lead'),
   'Y deal', 99999, 'USD');

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');

-- Scalars.
select is((select open_value from public.get_dashboard(current_setting('test.org_x')::uuid)), '325.00', 'open value sums the three active open deals (200 + 50 + 75)');
select is((select won_revenue from public.get_dashboard(current_setting('test.org_x')::uuid)), '125.75', 'won revenue sums the RPC-moved deal and the direct one (100.50 + 25.25)');
select is((select closing_this_month from public.get_dashboard(current_setting('test.org_x')::uuid)), 1, 'one open deal closes this month (archived, undated and won excluded)');
select is((select overdue_tasks from public.get_dashboard(current_setting('test.org_x')::uuid)), 1, 'one overdue open task (completed and archived excluded)');

-- Stage counts for the default pipeline.
select is((select deals_by_stage -> 0 ->> 'stageName' from public.get_dashboard(current_setting('test.org_x')::uuid)), 'Lead', 'first stage group is Lead by position');
select is((select (select count(*)::integer from jsonb_array_elements((select deals_by_stage from public.get_dashboard(current_setting('test.org_x')::uuid))))), 6, 'one group per default-pipeline stage');
select is((select (deals_by_stage -> 0 ->> 'count')::integer from public.get_dashboard(current_setting('test.org_x')::uuid)), 3, 'Lead counts the three active open deals (archived excluded)');

-- Revenue months: six buckets ending this month, each an exact two-decimal string.
select is((select jsonb_array_length(revenue_by_month) from public.get_dashboard(current_setting('test.org_x')::uuid)), 6, 'six month buckets');
select is((select revenue_by_month -> -1 ->> 'month' from public.get_dashboard(current_setting('test.org_x')::uuid)), to_char(date_trunc('month', (now() at time zone 'UTC'))::date, 'YYYY-MM'), 'last bucket is the current month');
select is((select (revenue_by_month -> -1 ->> 'revenue') from public.get_dashboard(current_setting('test.org_x')::uuid)), '125.75', 'this month books both won deals when closed this month');

-- Lists.
select is((select jsonb_array_length(recent_deals) from public.get_dashboard(current_setting('test.org_x')::uuid)), 5, 'five recent deals (archived excluded)');
select is((select recent_deals -> 0 ->> 'name' from public.get_dashboard(current_setting('test.org_x')::uuid)), 'Won direct', 'most recently updated first');
select is((select tasks_due_soon -> 0 ->> 'title' from public.get_dashboard(current_setting('test.org_x')::uuid)), 'Due soon', 'only the task due within seven days (far-out excluded)');
select is((select jsonb_array_length(tasks_due_soon) from public.get_dashboard(current_setting('test.org_x')::uuid)), 1, 'one task due soon');

-- Isolation: Y sees none of X.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is((select open_value from public.get_dashboard(current_setting('test.org_y')::uuid)), '99999.00', 'org Y sees only its own open value');
select is((select closing_this_month from public.get_dashboard(current_setting('test.org_y')::uuid)), 0, 'org Y has nothing closing this month');
select is((select jsonb_array_length(recent_deals) from public.get_dashboard(current_setting('test.org_y')::uuid)), 1, 'org Y lists only its own deal');
select is((select overdue_tasks from public.get_dashboard(current_setting('test.org_y')::uuid)), 0, 'org Y has no overdue tasks');

select * from finish();
rollback;
