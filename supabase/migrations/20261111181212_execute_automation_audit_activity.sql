-- Automation audit + timeline entries (CRM-053, D-094): extends `execute_automation_actions`
-- (created in CRM-052; replaced here, same signature and grants) so every automation-created task
-- also writes its `task.created` audit row and SYSTEM timeline activity in the same transaction.
-- The claim/skip/tenant logic is untouched.
--
-- Assignee and actor semantics, documented here and in D-094: `deal_owner` resolves to the deal's
-- `owner_id` at execution time and `rule_creator` to the rule's `created_by`; either may be null
-- (unowned deal, deleted creator) and then the task is simply unassigned. The audit and activity
-- `actor_id` is the action's `created_by` — the human on whose behalf the rule acted — possibly
-- null for the same reason. Audit `after_data` holds `{title, status, priority, assignedTo,
-- dealId}` and never the description (the `complete_task` minimality rule); the activity snapshots
-- the title like stage names (D-062) and carries the `ruleId` for traceability.
create or replace function public.execute_automation_actions(
  p_org_id       uuid,
  p_execution_id uuid,
  p_rule_id      uuid,
  p_event_id     uuid,
  p_actions      jsonb,
  p_deal_id      uuid
)
returns table (out_task_ids uuid[], out_completed boolean)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_execution        public.automation_executions%rowtype;
  v_now              timestamptz := now();
  v_action           jsonb;
  v_task_id          uuid;
  v_task_title       text;
  v_task_priority    text;
  v_task_assigned_to uuid;
begin
  select e.* into v_execution
  from public.automation_executions e
  where e.id = p_execution_id
  for update;

  if not found then
    -- Rule deleted mid-flight (executions cascade) or never existed: nothing to complete.
    return query select array[]::uuid[], false;
    return;
  end if;

  if v_execution.organization_id is distinct from p_org_id
    or v_execution.rule_id is distinct from p_rule_id
    or v_execution.event_id is distinct from p_event_id
  then
    raise exception 'AUTOMATION_EXECUTION_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_execution.status <> 'PENDING' then
    -- A concurrent claimer (or an earlier sweep) already finished this execution.
    return query select array[]::uuid[], false;
    return;
  end if;

  -- Every action becomes a task linked to the triggering deal (nullable FK: the deal may be
  -- gone, in which case the executor marks FAILED before calling here — this insert is the last
  -- line of defence). Table CHECKs (title 1–200, description length, priority) backstop the
  -- validated rule config; a violation raises and the executor records FAILED. A loop (at most
  -- 5 actions) keeps each task paired with its audit and activity rows.
  out_task_ids := array[]::uuid[];
  for v_action in select * from jsonb_array_elements(p_actions) loop
    insert into public.tasks
      (organization_id, deal_id, assigned_to, created_by, title, description, priority, due_at)
    values (
      p_org_id,
      p_deal_id,
      (v_action->>'assigned_to')::uuid,
      (v_action->>'created_by')::uuid,
      v_action->>'title',
      nullif(v_action->>'description', ''),
      v_action->>'priority',
      case when v_action->>'due_in_days' is null then null
           else v_now + make_interval(days => (v_action->>'due_in_days')::integer) end
    )
    returning public.tasks.id, public.tasks.title, public.tasks.priority, public.tasks.assigned_to
    into v_task_id, v_task_title, v_task_priority, v_task_assigned_to;
    out_task_ids := out_task_ids || v_task_id;

    insert into public.audit_events
      (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data,
       created_at)
    values (
      p_org_id, (v_action->>'created_by')::uuid, 'task', v_task_id, 'task.created', null,
      jsonb_build_object('title', v_task_title, 'status', 'OPEN', 'priority', v_task_priority,
                         'assignedTo', v_task_assigned_to, 'dealId', p_deal_id),
      v_now
    );

    -- The timeline entry lives on the triggering deal (activities need a link, and the executor
    -- only calls here for existing deals — the guard is defence in depth).
    if p_deal_id is not null then
      insert into public.activities
        (organization_id, deal_id, actor_id, type, body, metadata, occurred_at, created_at)
      values (
        p_org_id, p_deal_id, (v_action->>'created_by')::uuid, 'SYSTEM', null,
        jsonb_build_object('kind', 'task.created', 'taskId', v_task_id, 'title', v_task_title,
                           'ruleId', p_rule_id),
        v_now, v_now
      );
    end if;
  end loop;

  out_completed := true;

  update public.automation_executions e
  set status = 'COMPLETED', completed_at = v_now, error = null
  where e.id = p_execution_id;

  return next;
end;
$$;

revoke execute on function public.execute_automation_actions(uuid, uuid, uuid, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.execute_automation_actions(uuid, uuid, uuid, uuid, jsonb, uuid) to service_role;
