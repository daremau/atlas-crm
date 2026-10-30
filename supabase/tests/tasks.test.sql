-- CRM-028: tasks table, RLS own/all, column grants, complete_task / reopen_task, list_tasks
-- (D-067 to D-069).
begin;
select plan(93);

-- Fixtures: org X (A owner, B manager, D rep, E rep), org Y (C owner; outsider to X).
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.com', now()),
  ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd@example.com', now()),
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Org X', 'org-x-tasks');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Org Y', 'org-y-tasks');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-tasks'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-tasks'), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'MANAGER'),
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', 'SALES_REP'),
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000e5', 'SALES_REP');
select set_config('test.pipe_x', (select id::text from public.pipelines where organization_id = current_setting('test.org_x')::uuid), true);
select set_config('test.lead_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Lead'), true);
insert into public.companies (id, organization_id, name) values
  ('00000000-0000-0000-0000-00000000c0a1', current_setting('test.org_x')::uuid, 'Acme X'),
  ('00000000-0000-0000-0000-00000000c0b1', current_setting('test.org_y')::uuid, 'Bolt Y');
insert into public.contacts (id, organization_id, first_name) values
  ('00000000-0000-0000-0000-00000000c1a1', current_setting('test.org_x')::uuid, 'Ann');
insert into public.deals (id, organization_id, owner_id, pipeline_id, pipeline_stage_id, name, value, currency) values
  ('00000000-0000-0000-0000-00000000dea1', current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Deal X', 10, 'USD');

-- Tasks (inserted as the table owner): ab01 is D's and linked to all three records, ab02 is E's,
-- ab03 is unassigned and standalone, ab04 is D's but archived, ab05 is D's (atomicity).
insert into public.tasks (id, organization_id, company_id, contact_id, deal_id, assigned_to, created_by, title, description, due_at) values
  ('00000000-0000-0000-0000-00000000ab01', current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000c0a1', '00000000-0000-0000-0000-00000000c1a1', '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d4', 'Send proposal', 'Secret notes', now() - interval '1 day'),
  ('00000000-0000-0000-0000-00000000ab02', current_setting('test.org_x')::uuid, null, null, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000e5', 'Call back', null, now() + interval '1 day'),
  ('00000000-0000-0000-0000-00000000ab03', current_setting('test.org_x')::uuid, null, null, null, null, '00000000-0000-0000-0000-0000000000b2', 'Standalone', null, null),
  ('00000000-0000-0000-0000-00000000ab04', current_setting('test.org_x')::uuid, null, null, null, '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d4', 'Archived', null, null),
  ('00000000-0000-0000-0000-00000000ab05', current_setting('test.org_x')::uuid, null, null, '00000000-0000-0000-0000-00000000dea1', '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d4', 'Atomicity', null, null);
update public.tasks set archived_at = now() where id = '00000000-0000-0000-0000-00000000ab04';

-- Structure and grants
select is((select relrowsecurity from pg_class where oid = 'public.tasks'::regclass), true, 'RLS is enabled on tasks');
select is((select array_agg(cmd order by cmd) from pg_policies where tablename = 'tasks'), array['INSERT', 'SELECT', 'UPDATE'], 'tasks has select, insert and update policies (no delete)');
select is(has_table_privilege('authenticated', 'public.tasks', 'delete'), false, 'authenticated cannot delete tasks');
select is(has_column_privilege('authenticated', 'public.tasks', 'status', 'update'), false, 'no update grant on status (D-068)');
select is(has_column_privilege('authenticated', 'public.tasks', 'completed_at', 'update'), false, 'no update grant on completed_at (D-068)');
select is(has_column_privilege('authenticated', 'public.tasks', 'created_by', 'update'), false, 'no update grant on created_by');
select is(has_column_privilege('authenticated', 'public.tasks', 'version', 'update'), false, 'no update grant on version');
select is(has_column_privilege('authenticated', 'public.tasks', 'organization_id', 'update'), false, 'no update grant on organization_id');
select is(has_column_privilege('authenticated', 'public.tasks', 'status', 'insert'), false, 'no insert grant on status');
select is(has_column_privilege('authenticated', 'public.tasks', 'completed_at', 'insert'), false, 'no insert grant on completed_at');
select is(has_column_privilege('authenticated', 'public.tasks', 'title', 'update'), true, 'title is client-editable');
select is(has_function_privilege('anon', 'public.complete_task(uuid,uuid,integer)', 'execute'), false, 'anon cannot execute complete_task');
select is(has_function_privilege('authenticated', 'public.complete_task(uuid,uuid,integer)', 'execute'), true, 'authenticated can execute complete_task');
select is(has_function_privilege('anon', 'public.reopen_task(uuid,uuid,integer)', 'execute'), false, 'anon cannot execute reopen_task');
select is(has_function_privilege('authenticated', 'private.lock_task_for_status_change(uuid,uuid,integer)', 'execute'), false, 'clients cannot call the private lock helper');

-- Constraints (as the table owner)
select throws_ok($$insert into public.tasks (organization_id, title) values (current_setting('test.org_x')::uuid, '   ')$$, '23514', null, 'a blank title is rejected');
select throws_ok($$insert into public.tasks (organization_id, title) values (current_setting('test.org_x')::uuid, repeat('x', 201))$$, '23514', null, 'a title over 200 characters is rejected');
select throws_ok($$insert into public.tasks (organization_id, title, description) values (current_setting('test.org_x')::uuid, 't', repeat('x', 5001))$$, '23514', null, 'a description over 5000 characters is rejected');
select throws_ok($$insert into public.tasks (organization_id, title, priority) values (current_setting('test.org_x')::uuid, 't', 'URGENT')$$, '23514', null, 'an unknown priority is rejected');
select throws_ok($$insert into public.tasks (organization_id, title, status) values (current_setting('test.org_x')::uuid, 't', 'COMPLETED')$$, '23514', null, 'COMPLETED without completed_at is rejected (tasks_completed_at_rule)');
select throws_ok($$insert into public.tasks (organization_id, title, completed_at) values (current_setting('test.org_x')::uuid, 't', now())$$, '23514', null, 'OPEN with completed_at is rejected');
select throws_ok($$insert into public.tasks (organization_id, title, company_id) values (current_setting('test.org_x')::uuid, 't', '00000000-0000-0000-0000-00000000c0b1')$$, '23503', null, 'another organization''s company cannot be linked');
select throws_ok($$insert into public.tasks (organization_id, title, assigned_to) values (current_setting('test.org_x')::uuid, 't', '00000000-0000-0000-0000-0000000000c3')$$, '23503', null, 'a non-member cannot be the assignee');
select results_eq(
  $$select priority, status, version, completed_at is null from public.tasks where id = '00000000-0000-0000-0000-00000000ab03'$$,
  $$values ('MEDIUM', 'OPEN', 1, true)$$,
  'defaults: MEDIUM priority, OPEN status, version 1');

-- RLS: inserts
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select lives_ok($$insert into public.tasks (organization_id, title, assigned_to, created_by) values (current_setting('test.org_x')::uuid, 'Rep own', '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d4')$$, 'a rep creates a task assigned to themselves');
select throws_ok($$insert into public.tasks (organization_id, title, assigned_to, created_by) values (current_setting('test.org_x')::uuid, 'For E', '00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000d4')$$, '42501', null, 'a rep cannot create a task for a colleague');
select throws_ok($$insert into public.tasks (organization_id, title, created_by) values (current_setting('test.org_x')::uuid, 'Nobody', '00000000-0000-0000-0000-0000000000d4')$$, '42501', null, 'a rep cannot create an unassigned task');
select throws_ok($$insert into public.tasks (organization_id, title, assigned_to, created_by) values (current_setting('test.org_x')::uuid, 'Forged', '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000b2')$$, '42501', null, 'created_by must be the caller');
select throws_ok($$insert into public.tasks (organization_id, title, status, assigned_to, created_by) values (current_setting('test.org_x')::uuid, 'Done', 'COMPLETED', '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d4')$$, '42501', 'permission denied for table tasks', 'a client cannot set the status on insert');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select lives_ok($$insert into public.tasks (organization_id, title, assigned_to, created_by) values (current_setting('test.org_x')::uuid, 'For D', '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000b2')$$, 'a manager creates a task for a rep');
select lives_ok($$insert into public.tasks (organization_id, title, created_by) values (current_setting('test.org_x')::uuid, 'Unassigned by B', '00000000-0000-0000-0000-0000000000b2')$$, 'a manager creates an unassigned task');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select throws_ok($$insert into public.tasks (organization_id, title, assigned_to, created_by) values (current_setting('test.org_x')::uuid, 'Intruder', '00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000c3')$$, '42501', null, 'a non-member cannot create a task in the organization');

-- RLS: updates
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select results_eq($$with u as (update public.tasks set title = 'Send proposal v2' where id = '00000000-0000-0000-0000-00000000ab01' returning 1) select count(*)::int from u$$, $$values (1)$$, 'a rep updates their own task');
select results_eq($$with u as (update public.tasks set title = 'Hijack' where id = '00000000-0000-0000-0000-00000000ab02' returning 1) select count(*)::int from u$$, $$values (0)$$, 'a rep cannot update a colleague''s task');
select results_eq($$with u as (update public.tasks set title = 'Hijack' where id = '00000000-0000-0000-0000-00000000ab03' returning 1) select count(*)::int from u$$, $$values (0)$$, 'a rep cannot update an unassigned task');
select throws_ok($$update public.tasks set assigned_to = '00000000-0000-0000-0000-0000000000e5' where id = '00000000-0000-0000-0000-00000000ab01'$$, '42501', null, 'a rep cannot hand their task to a colleague');
select throws_ok($$update public.tasks set status = 'COMPLETED', completed_at = now() where id = '00000000-0000-0000-0000-00000000ab01'$$, '42501', 'permission denied for table tasks', 'a client cannot complete a task by updating it (D-068)');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select results_eq($$with u as (update public.tasks set priority = 'HIGH' where id = '00000000-0000-0000-0000-00000000ab02' returning 1) select count(*)::int from u$$, $$values (1)$$, 'a manager updates a rep''s task');
select results_eq($$with u as (update public.tasks set assigned_to = '00000000-0000-0000-0000-0000000000d4' where id = '00000000-0000-0000-0000-00000000ab02' returning 1) select count(*)::int from u$$, $$values (1)$$, 'a manager reassigns a task');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select results_eq($$with u as (update public.tasks set title = 'Hijack' where organization_id = current_setting('test.org_x')::uuid returning 1) select count(*)::int from u$$, $$values (0)$$, 'another organization''s owner updates nothing');
select is((select count(*)::int from public.tasks where organization_id = current_setting('test.org_x')::uuid), 0, 'another organization''s owner reads no tasks');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e5');
select is((select count(*)::int from public.tasks where organization_id = current_setting('test.org_x')::uuid), 8, 'every member reads every task of the organization');
reset role;
select is((select version from public.tasks where id = '00000000-0000-0000-0000-00000000ab02'), 3, 'each update bumped the version by one');
-- Hand ab02 back to E for the RPC tests below.
update public.tasks set assigned_to = '00000000-0000-0000-0000-0000000000e5' where id = '00000000-0000-0000-0000-00000000ab02';

-- complete_task: the rep completes their own linked task.
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select results_eq(
  $$select out_task_id, out_version, out_changed from public.complete_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab01', 2)$$,
  $$values ('00000000-0000-0000-0000-00000000ab01'::uuid, 3, true)$$,
  'a rep completes their own task: changed, version 3');
reset role;
select results_eq(
  $$select status, completed_at is not null from public.tasks where id = '00000000-0000-0000-0000-00000000ab01'$$,
  $$values ('COMPLETED', true)$$,
  'the task is COMPLETED with completed_at set');
select is((select count(*)::int from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000ab01'), 1, 'exactly one audit row');
select results_eq(
  $$select entity_type, action, actor_id, before_data->>'status', after_data->>'status', (before_data->>'version')::int, (after_data->>'version')::int, before_data->>'completedAt' is null, after_data->>'completedAt' is not null from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000ab01'$$,
  $$values ('task', 'task.completed', '00000000-0000-0000-0000-0000000000d4'::uuid, 'OPEN', 'COMPLETED', 2, 3, true, true)$$,
  'the audit row records the status change');
select is((select (before_data ?| array['title', 'description']) or (after_data ?| array['title', 'description']) from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000ab01'), false, 'the audit row never contains the title or description');
select is((select count(*)::int from public.activities where metadata->>'taskId' = '00000000-0000-0000-0000-00000000ab01'), 1, 'exactly one SYSTEM activity');
select results_eq(
  $$select type, body is null, actor_id, company_id, contact_id, deal_id, metadata->>'kind', metadata->>'title' from public.activities where metadata->>'taskId' = '00000000-0000-0000-0000-00000000ab01'$$,
  $$values ('SYSTEM', true, '00000000-0000-0000-0000-0000000000d4'::uuid, '00000000-0000-0000-0000-00000000c0a1'::uuid, '00000000-0000-0000-0000-00000000c1a1'::uuid, '00000000-0000-0000-0000-00000000dea1'::uuid, 'task.completed', 'Send proposal v2')$$,
  'the activity carries the task''s links and the snapshotted title');

-- Completing a completed task: version checked, then a no-op.
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select results_eq(
  $$select out_version, out_changed from public.complete_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab01', 3)$$,
  $$values (3, false)$$,
  'completing a completed task is a no-op');
select throws_ok($$select * from public.complete_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab01', 2)$$, 'P0001', 'VERSION_CONFLICT', 'the no-op still reports a stale version');
select throws_ok($$select * from public.complete_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab01', null)$$, 'P0001', 'VERSION_CONFLICT', 'a null expected version is a conflict');
reset role;
select is((select count(*)::int from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000ab01') + (select count(*)::int from public.activities where metadata->>'taskId' = '00000000-0000-0000-0000-00000000ab01'), 2, 'the no-op wrote no audit row and no activity');
select is((select version from public.tasks where id = '00000000-0000-0000-0000-00000000ab01'), 3, 'the no-op did not bump the version');

-- Reopen: audit row, no activity.
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select results_eq(
  $$select out_version, out_changed from public.reopen_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab01', 3)$$,
  $$values (4, true)$$,
  'a rep reopens their own task');
select results_eq(
  $$select out_version, out_changed from public.reopen_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab01', 4)$$,
  $$values (4, false)$$,
  'reopening an open task is a no-op');
reset role;
select results_eq(
  $$select status, completed_at is null from public.tasks where id = '00000000-0000-0000-0000-00000000ab01'$$,
  $$values ('OPEN', true)$$,
  'the task is OPEN again with completed_at cleared');
select results_eq(
  $$select action, before_data->>'status', after_data->>'status', (after_data->>'version')::int from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000ab01' and action = 'task.reopened'$$,
  $$values ('task.reopened', 'COMPLETED', 'OPEN', 4)$$,
  'reopening writes a task.reopened audit row');
select is((select count(*)::int from public.activities where metadata->>'taskId' = '00000000-0000-0000-0000-00000000ab01'), 1, 'reopening writes no activity');

-- A manager completes the standalone unassigned task: audit row, no activity (no links).
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select results_eq(
  $$select out_changed from public.complete_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab03', 1)$$,
  $$values (true)$$,
  'a manager completes an unassigned task');
reset role;
select is((select count(*)::int from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000ab03'), 1, 'one audit row for the standalone task');
select is((select count(*)::int from public.activities where metadata->>'taskId' = '00000000-0000-0000-0000-00000000ab03'), 0, 'a task without links writes no activity');

-- Refusals, in order, and they write nothing.
set local role authenticated;
select set_config('request.jwt.claims', '', true);
select throws_ok($$select * from public.complete_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab02', 1)$$, 'P0001', 'AUTH_REQUIRED', 'no caller is AUTH_REQUIRED');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select throws_ok($$select * from public.complete_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab02', 4)$$, 'P0001', 'NOT_FOUND', 'a non-member gets NOT_FOUND');
select throws_ok($$select * from public.complete_task(current_setting('test.org_y')::uuid, '00000000-0000-0000-0000-00000000ab02', 4)$$, 'P0001', 'NOT_FOUND', 'org Y''s owner cannot reach an org X task through their own org id');
select throws_ok($$select * from public.reopen_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab03', 2)$$, 'P0001', 'NOT_FOUND', 'reopen refuses a non-member too');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select throws_ok($$select * from public.complete_task(current_setting('test.org_x')::uuid, gen_random_uuid(), 1)$$, 'P0001', 'NOT_FOUND', 'an unknown task is NOT_FOUND');
select throws_ok($$select * from public.complete_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab02', 4)$$, 'P0001', 'FORBIDDEN', 'a rep cannot complete a colleague''s task');
select throws_ok($$select * from public.reopen_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab03', 2)$$, 'P0001', 'FORBIDDEN', 'a rep cannot reopen an unassigned task');
select throws_ok($$select * from public.complete_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab04', 1)$$, 'P0001', 'TASK_ARCHIVED', 'an archived task is TASK_ARCHIVED');
select throws_ok($$select * from public.complete_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab05', 7)$$, 'P0001', 'VERSION_CONFLICT', 'a stale version is VERSION_CONFLICT');
reset role;
select is((select count(*)::int from public.audit_events where entity_id in ('00000000-0000-0000-0000-00000000ab02', '00000000-0000-0000-0000-00000000ab04', '00000000-0000-0000-0000-00000000ab05')), 0, 'refusals wrote no audit rows');
select results_eq(
  $$select status, version from public.tasks where id = '00000000-0000-0000-0000-00000000ab02'$$,
  $$values ('OPEN', 4)$$,
  'refusals did not touch the task');

-- Atomicity: a failing audit insert undoes the status change and the activity.
create function pg_temp.fail_audit() returns trigger language plpgsql as $$ begin raise exception 'forced audit failure'; end $$;
create trigger fail_audit_insert before insert on public.audit_events for each row execute function pg_temp.fail_audit();
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select throws_ok($$select * from public.complete_task(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000ab05', 1)$$, 'P0001', 'forced audit failure', 'a failing audit insert fails the whole completion');
reset role;
drop trigger fail_audit_insert on public.audit_events;
select results_eq(
  $$select status, completed_at is null, version from public.tasks where id = '00000000-0000-0000-0000-00000000ab05'$$,
  $$values ('OPEN', true, 1)$$,
  'the task is unchanged after the failure');
select is((select count(*)::int from public.activities where metadata->>'taskId' = '00000000-0000-0000-0000-00000000ab05'), 0, 'no activity is left behind by the failed completion');

-- audit_events accepts task rows and still rejects unknown entity types.
select lives_ok($$insert into public.audit_events (organization_id, entity_type, entity_id, action) values (current_setting('test.org_x')::uuid, 'task', gen_random_uuid(), 'x')$$, 'audit_events accepts entity_type task');
select throws_ok($$insert into public.audit_events (organization_id, entity_type, entity_id, action) values (current_setting('test.org_x')::uuid, 'spaceship', gen_random_uuid(), 'x')$$, '23514', null, 'audit_events still rejects unknown entity types');
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select is((select count(*)::int from public.audit_events where entity_type = 'task'), 0, 'a rep reads no task audit rows');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select cmp_ok((select count(*)::int from public.audit_events where entity_type = 'task'), '>=', 3, 'a manager reads the task audit rows');

-- list_tasks (security invoker): filters, nulls-last due sort, validation.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select is(
  (select (array_agg(s.title order by s.ordinality))[1:2] from public.list_tasks(current_setting('test.org_x')::uuid, 100, p_assigned_to => '00000000-0000-0000-0000-0000000000d4') with ordinality s),
  array['Send proposal v2', 'Atomicity'],
  'my open active tasks: the dated one first, undated ones after it by id');
select is(
  (select array_agg(title order by title) from public.list_tasks(current_setting('test.org_x')::uuid, 100, p_assigned_to => '00000000-0000-0000-0000-0000000000d4')),
  array['Atomicity', 'For D', 'Rep own', 'Send proposal v2'],
  'my open active tasks are exactly the four assigned to me');
select is(
  (select array_agg(title) from public.list_tasks(current_setting('test.org_x')::uuid, 100, p_overdue => true)),
  array['Send proposal v2'],
  'overdue: open tasks due in the past');
select is(
  (select array_agg(title) from public.list_tasks(current_setting('test.org_x')::uuid, 100, p_status => 'completed')),
  array['Standalone'],
  'completed tasks');
select is(
  (select array_agg(title order by title) from public.list_tasks(current_setting('test.org_x')::uuid, 100, p_unassigned => true)),
  array['Unassigned by B'],
  'open unassigned tasks');
select is(
  (select array_agg(title order by title) from public.list_tasks(current_setting('test.org_x')::uuid, 100, p_deal_id => '00000000-0000-0000-0000-00000000dea1')),
  array['Atomicity', 'Call back', 'Send proposal v2'],
  'tasks linked to a deal');
select is(
  (select array_agg(title) from public.list_tasks(current_setting('test.org_x')::uuid, 100, p_archived => 'archived')),
  array['Archived'],
  'archived tasks');
select is(
  (select array_agg(title) from public.list_tasks(current_setting('test.org_x')::uuid, 100, p_q => 'PROPOSAL')),
  array['Send proposal v2'],
  'q is a case-insensitive title match');
select is(
  (select count(*)::int from public.list_tasks(current_setting('test.org_x')::uuid, 100, p_q => '%')),
  0,
  'q escapes %');
select throws_ok($$select * from public.list_tasks(current_setting('test.org_x')::uuid, 10, p_status => 'done')$$, 'P0001', 'VALIDATION_FAILED', 'an unknown status is VALIDATION_FAILED');
select throws_ok($$select * from public.list_tasks(current_setting('test.org_x')::uuid, 10, p_unassigned => true, p_assigned_to => '00000000-0000-0000-0000-0000000000d4')$$, 'P0001', 'VALIDATION_FAILED', 'unassigned plus an assignee is VALIDATION_FAILED');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is((select count(*)::int from public.list_tasks(current_setting('test.org_x')::uuid, 100, p_status => 'all', p_archived => 'all')), 0, 'list_tasks returns nothing to another organization''s owner');
reset role;

select * from finish();
rollback;
