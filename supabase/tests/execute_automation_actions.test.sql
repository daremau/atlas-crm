begin;
select plan(14);

-- CRM-052 (D-093): the atomic perform-and-complete RPC. Fixtures run as the table owner;
-- caller-behavior tests switch role explicitly.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select public.create_organization('Org Z', 'org-z-exec');
reset role;
select set_config('test.org_z', (select id::text from public.organizations where slug = 'org-z-exec'), true);
select set_config('test.user_z', '00000000-0000-0000-0000-0000000000c1', true);

-- A rule with one action, an event, and its PENDING execution.
insert into public.automation_rules (id, organization_id, name, conditions, actions) values
  ('00000000-0000-0000-0000-000000000021', current_setting('test.org_z')::uuid, 'Review',
   '[{"field": "stage", "operator": "equals", "value": "00000000-0000-0000-0000-000000000031"}]',
   '[{"type": "create_task", "title": "Manager review required", "assignee": "rule_creator"}]');
insert into public.automation_executions (id, organization_id, rule_id, event_id) values
  ('00000000-0000-0000-0000-000000000041', current_setting('test.org_z')::uuid,
   '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000051');

-- Only service_role executes the function.
select is(has_function_privilege('anon', 'public.execute_automation_actions(uuid, uuid, uuid, uuid, jsonb, uuid)', 'execute'), false, 'anon cannot execute execute_automation_actions');
select is(has_function_privilege('authenticated', 'public.execute_automation_actions(uuid, uuid, uuid, uuid, jsonb, uuid)', 'execute'), false, 'authenticated cannot execute execute_automation_actions');

-- A deal to link automation tasks (and their timeline entries) to.
insert into public.deals (id, organization_id, pipeline_id, pipeline_stage_id, name, currency) values
  ('00000000-0000-0000-0000-000000000061',
   current_setting('test.org_z')::uuid,
   (select id from public.pipelines where organization_id = current_setting('test.org_z')::uuid and is_default),
   (select s.id from public.pipeline_stages s
     join public.pipelines p on p.organization_id = s.organization_id and p.id = s.pipeline_id
    where p.organization_id = current_setting('test.org_z')::uuid and p.is_default
    order by s.position limit 1),
   'Linked deal',
   'USD');

-- Happy path: one task linked to the deal plus a COMPLETED execution, atomically.
select results_eq(
  $$select out_completed from public.execute_automation_actions(
    current_setting('test.org_z')::uuid, '00000000-0000-0000-0000-000000000041',
    '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000051',
    '[{"title": "Manager review required", "description": null, "assigned_to": null, "created_by": null, "priority": "HIGH", "due_in_days": 3}]'::jsonb,
    '00000000-0000-0000-0000-000000000061')$$,
  $$values (true)$$,
  'first claim completes');
select results_eq(
  $$select title, e.status from public.tasks t join public.automation_executions e on e.organization_id = t.organization_id where e.id = '00000000-0000-0000-0000-000000000041'$$,
  $$values ('Manager review required'::text, 'COMPLETED'::text)$$,
  'the task and the completion land together');

-- CRM-053 (D-094): the same transaction writes the audit row and the timeline activity.
select results_eq(
  $$select entity_type, action, after_data->>'title', after_data->>'status', before_data is null from public.audit_events where entity_id = (select id from public.tasks where organization_id = current_setting('test.org_z')::uuid)$$,
  $$values ('task'::text, 'task.created'::text, 'Manager review required'::text, 'OPEN'::text, true)$$,
  'one task.created audit row with the created shape');
select results_eq(
  $$select type, body is null, metadata->>'kind', metadata->>'title', metadata->>'ruleId', deal_id is not null from public.activities where organization_id = current_setting('test.org_z')::uuid$$,
  $$values ('SYSTEM'::text, true, 'task.created'::text, 'Manager review required'::text, '00000000-0000-0000-0000-000000000021'::text, true)$$,
  'one SYSTEM activity on the deal with the task reference');

-- Re-running is a no-op, not a second task.
select results_eq(
  $$select out_completed, out_task_ids from public.execute_automation_actions(
    current_setting('test.org_z')::uuid, '00000000-0000-0000-0000-000000000041',
    '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000051',
    '[{"title": "Manager review required", "description": null, "assigned_to": null, "created_by": null, "priority": "HIGH", "due_in_days": 3}]'::jsonb,
    null)$$,
  $$values (false, '{}'::uuid[])$$,
  'a completed execution is never performed twice');
select is((select count(*)::int from public.tasks where organization_id = current_setting('test.org_z')::uuid), 1, 'still exactly one task');
select is((select count(*)::int from public.audit_events where entity_type = 'task' and organization_id = current_setting('test.org_z')::uuid), 1, 'still exactly one audit row');
select is((select count(*)::int from public.activities where organization_id = current_setting('test.org_z')::uuid), 1, 'still exactly one activity');

-- Unknown execution ids skip quietly (rule deleted mid-flight cascades to this).
select results_eq(
  $$select out_completed from public.execute_automation_actions(
    current_setting('test.org_z')::uuid, gen_random_uuid(),
    '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000051',
    '[]'::jsonb, null)$$,
  $$values (false)$$,
  'a missing execution completes nothing');

-- Cross-tenant calls raise instead of completing.
select throws_ok(
  $$select public.execute_automation_actions(
    '00000000-0000-0000-0000-000000000099', '00000000-0000-0000-0000-000000000041',
    '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000051',
    '[]'::jsonb, null)$$,
  'P0001', 'AUTOMATION_EXECUTION_NOT_FOUND',
  'another tenant cannot complete the execution');

-- CRM-054 (F-054-1): a non-member assignee fails closed on the composite FK instead of dangling.
-- Fresh execution so the claim runs against PENDING.
insert into public.automation_executions (id, organization_id, rule_id, event_id) values
  ('00000000-0000-0000-0000-000000000042', current_setting('test.org_z')::uuid,
   '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000052');
select throws_ok(
  $$select public.execute_automation_actions(
    current_setting('test.org_z')::uuid, '00000000-0000-0000-0000-000000000042',
    '00000000-0000-0000-0000-000000000021', '00000000-0000-0000-0000-000000000052',
    '[{"title": "Stale assignee", "description": null, "assigned_to": "00000000-0000-0000-0000-000000000099", "created_by": null, "priority": "MEDIUM", "due_in_days": null}]'::jsonb,
    '00000000-0000-0000-0000-000000000061')$$,
  '23503', 'insert or update on table "tasks" violates foreign key constraint "tasks_assignee_fkey"',
  'a non-member assignee violates the composite FK');
select is((select status::text from public.automation_executions where id = '00000000-0000-0000-0000-000000000042'), 'PENDING', 'the failed claim leaves the execution PENDING');

select * from finish();
rollback;
