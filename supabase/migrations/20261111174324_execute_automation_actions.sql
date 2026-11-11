-- Idempotent automation execution (CRM-052, D-093): performs a rule's `create_task` actions
-- and completes its execution in a single transaction, so "action + execution completion" is
-- atomic (the issue's scope line). The evaluator (CRM-051) writes PENDING rows first with an
-- ignore-conflict upsert on the unique `(rule_id, event_id)` key; this function then claims each
-- row exactly once: it locks the execution row, and a missing row (rule deleted → executions
-- cascade) or a non-PENDING status (already completed, or a concurrent claimer won) returns
-- `completed = false` instead of a second set of tasks. Crash before commit leaves PENDING behind
-- for the next sweep; crash after commit finds COMPLETED and skips. All of the rule's actions run
-- in the same transaction because one execution covers the whole rule firing.
--
-- SECURITY INVOKER, executable by `service_role` only (same shape as the outbox claim
-- functions): the service role bypasses RLS, so the organization check below is explicit —
-- an execution from another tenant raises rather than completing.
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
  v_execution public.automation_executions%rowtype;
  v_now       timestamptz := now();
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
  -- validated rule config; a violation raises and the executor records FAILED.
  with actions as (
    select
      elem->>'title' as title,
      nullif(elem->>'description', '') as description,
      (elem->>'assigned_to')::uuid as assigned_to,
      (elem->>'created_by')::uuid as created_by,
      elem->>'priority' as priority,
      (elem->>'due_in_days')::integer as due_in_days
    from jsonb_array_elements(p_actions) as elem
  ),
  new_tasks as (
    insert into public.tasks
      (organization_id, deal_id, assigned_to, created_by, title, description, priority, due_at)
    select
      p_org_id,
      p_deal_id,
      actions.assigned_to,
      actions.created_by,
      actions.title,
      actions.description,
      actions.priority,
      case when actions.due_in_days is null then null
           else v_now + make_interval(days => actions.due_in_days) end
    from actions
    returning public.tasks.id
  )
  select array_agg(new_tasks.id), true into out_task_ids, out_completed
  from new_tasks;

  -- `array_agg` over zero rows yields no row (unreachable: rules carry 1–5 actions, but total).
  out_task_ids := coalesce(out_task_ids, array[]::uuid[]);
  out_completed := coalesce(out_completed, true);

  update public.automation_executions e
  set status = 'COMPLETED', completed_at = v_now, error = null
  where e.id = p_execution_id;

  return next;
end;
$$;

revoke execute on function public.execute_automation_actions(uuid, uuid, uuid, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.execute_automation_actions(uuid, uuid, uuid, uuid, jsonb, uuid) to service_role;
