-- Automation rules and executions (CRM-048, D-089; plan sections 36/37).
--
-- A rule is configuration owned by the organization: OWNER/ADMIN (`automations.manage`) may create,
-- edit, enable/disable and delete it; everyone else cannot see it (the UI is hidden for them, but
-- RLS is the enforcement). The payload check duplicates the Zod contract in SQL, so a direct write
-- with an unknown condition/action shape is rejected by the database too.
--
-- Executions are the worker's idempotency log: one row per (rule, event), written with the service
-- role before the action and completed after it (CRM-052). Clients have no grants at all.

create or replace function private.automation_rule_payloads_valid(
  p_conditions jsonb,
  p_actions    jsonb
)
returns boolean
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  c jsonb;
  a jsonb;
  n numeric;
begin
  -- Conditions: 1-5 objects, each exactly {field, operator, value}.
  if p_conditions is null or jsonb_typeof(p_conditions) <> 'array' then
    return false;
  end if;
  if jsonb_array_length(p_conditions) < 1 or jsonb_array_length(p_conditions) > 5 then
    return false;
  end if;
  for c in select * from jsonb_array_elements(p_conditions) loop
    if jsonb_typeof(c) <> 'object' then
      return false;
    end if;
    if exists (
      select 1 from jsonb_object_keys(c) k
      where k not in ('field', 'operator', 'value')
    ) then
      return false;
    end if;
    if (c->>'field') = 'stage' then
      if (c->>'operator') is distinct from 'equals' then
        return false;
      end if;
      if c->>'value' is null
        or (c->>'value') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then
        return false;
      end if;
    elsif (c->>'field') = 'value' then
      if coalesce(c->>'operator', '') not in ('gt', 'gte') then
        return false;
      end if;
      if c->>'value' is null
        or (c->>'value') !~ '^(0|[1-9][0-9]{0,11})(\.[0-9]{1,2})?$'
      then
        return false;
      end if;
    else
      return false;
    end if;
  end loop;

  -- Actions: 1-5 objects, each a create_task with the documented optional fields.
  if p_actions is null or jsonb_typeof(p_actions) <> 'array' then
    return false;
  end if;
  if jsonb_array_length(p_actions) < 1 or jsonb_array_length(p_actions) > 5 then
    return false;
  end if;
  for a in select * from jsonb_array_elements(p_actions) loop
    if jsonb_typeof(a) <> 'object' then
      return false;
    end if;
    if exists (
      select 1 from jsonb_object_keys(a) k
      where k not in ('type', 'title', 'description', 'assignee', 'priority', 'dueInDays')
    ) then
      return false;
    end if;
    if (a->>'type') is distinct from 'create_task' then
      return false;
    end if;
    if char_length(btrim(coalesce(a->>'title', ''))) not between 1 and 200 then
      return false;
    end if;
    if a ? 'description' and a->>'description' is not null
      and char_length(a->>'description') > 2000
    then
      return false;
    end if;
    if a ? 'assignee' and coalesce(a->>'assignee', '') not in ('deal_owner', 'rule_creator') then
      return false;
    end if;
    if a ? 'priority' and coalesce(a->>'priority', '') not in ('LOW', 'MEDIUM', 'HIGH') then
      return false;
    end if;
    if a ? 'dueInDays' then
      if jsonb_typeof(a->'dueInDays') <> 'number' then
        return false;
      end if;
      n := (a->>'dueInDays')::numeric;
      if n < 0 or n > 365 or n <> trunc(n) then
        return false;
      end if;
    end if;
  end loop;

  return true;
end;
$$;

revoke execute on function private.automation_rule_payloads_valid(jsonb, jsonb) from public, anon;
grant execute on function private.automation_rule_payloads_valid(jsonb, jsonb) to authenticated;

create table public.automation_rules (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 100),
  enabled          boolean not null default true,
  trigger_type     text not null default 'deal.stage_changed'
    check (trigger_type = 'deal.stage_changed'),
  conditions       jsonb not null,
  actions          jsonb not null,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  version          integer not null default 1,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint automation_rules_org_id_key unique (organization_id, id),
  constraint automation_rules_payloads_valid
    check (private.automation_rule_payloads_valid(conditions, actions))
);

create index automation_rules_org_created_idx
  on public.automation_rules (organization_id, created_at desc, id desc);
create index automation_rules_org_enabled_idx
  on public.automation_rules (organization_id, enabled);

create trigger automation_rules_set_updated_at
  before update on public.automation_rules
  for each row execute function private.set_updated_at();
create trigger automation_rules_bump_version
  before update on public.automation_rules
  for each row execute function private.bump_version();

alter table public.automation_rules enable row level security;

-- `version`, timestamps, `created_by` and `organization_id` are server-owned; `trigger_type` is
-- insert-only while only one trigger exists.
revoke all on public.automation_rules from anon, authenticated;
grant select on public.automation_rules to authenticated;
grant insert (organization_id, name, enabled, trigger_type, conditions, actions)
  on public.automation_rules to authenticated;
grant update (name, enabled, conditions, actions) on public.automation_rules to authenticated;
grant delete on public.automation_rules to authenticated;

-- OWNER/ADMIN only, mirroring `automations.manage` (D-039). A tripwire pins that list.
create policy automation_rules_select_managers on public.automation_rules
  for select to authenticated
  using (private.has_org_role(organization_id, array['OWNER', 'ADMIN']));

create policy automation_rules_insert_managers on public.automation_rules
  for insert to authenticated
  with check (
    private.has_org_role(organization_id, array['OWNER', 'ADMIN'])
    and created_by = (select auth.uid())
  );

create policy automation_rules_update_managers on public.automation_rules
  for update to authenticated
  using (private.has_org_role(organization_id, array['OWNER', 'ADMIN']))
  with check (private.has_org_role(organization_id, array['OWNER', 'ADMIN']));

create policy automation_rules_delete_managers on public.automation_rules
  for delete to authenticated
  using (private.has_org_role(organization_id, array['OWNER', 'ADMIN']));

create table public.automation_executions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  rule_id          uuid not null,
  event_id         uuid not null,
  status           text not null default 'PENDING'
    check (status in ('PENDING', 'COMPLETED', 'FAILED')),
  error            text check (error is null or char_length(error) between 1 and 2000),
  created_at       timestamptz not null default now(),
  completed_at     timestamptz,
  constraint automation_executions_rule_fkey
    foreign key (organization_id, rule_id)
    references public.automation_rules (organization_id, id) on delete cascade,
  -- CRM-052's idempotency key: one execution per rule and event.
  constraint automation_executions_rule_event_key unique (rule_id, event_id)
);

create index automation_executions_org_rule_idx
  on public.automation_executions (organization_id, rule_id, created_at desc);

alter table public.automation_executions enable row level security;
revoke all on public.automation_executions from anon, authenticated;

-- Service role only (the worker). One policy per command because the catalog test forbids FOR ALL.
create policy automation_executions_service_role_select on public.automation_executions
  for select to service_role using (true);
create policy automation_executions_service_role_insert on public.automation_executions
  for insert to service_role with check (true);
create policy automation_executions_service_role_update on public.automation_executions
  for update to service_role using (true) with check (true);
create policy automation_executions_service_role_delete on public.automation_executions
  for delete to service_role using (true);
