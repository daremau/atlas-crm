-- Tasks (CRM-028): follow-up work assigned to a member, optionally linked to a company, contact or
-- deal. RLS ships with the table (D-001). Copies the domain-table conventions (D-043 to D-046,
-- D-054) and records D-067 to D-069.
--
-- D-067: status OPEN/COMPLETED, priority LOW/MEDIUM/HIGH (default MEDIUM); cancelling is archive;
--   due_at is an optional instant (day and zone semantics are the client's, CRM-029); links are
--   optional; version per D-044.
-- D-068: status and completed_at change ONLY through complete_task / reopen_task (no update grant),
--   which are SECURITY DEFINER because they also write audit_events and, on completion, a SYSTEM
--   activity, neither of which clients can write. They repeat RLS's checks explicitly.
-- D-069: own vs all, with assigned_to as the owner. Every member reads tasks; OWNER/ADMIN/MANAGER
--   (tasks.write.all) write any task, SALES_REP (tasks.write.own) only tasks assigned to them. The
--   policies and RPCs below mirror packages/contracts/src/authz.ts. IF THE CAPABILITY MAP CHANGES
--   who holds tasks.write.all, tasks_insert_own_or_all, tasks_update_own_or_all, complete_task and
--   reopen_task must change with it (tripwire in packages/contracts/src/authz.test.ts).

create table public.tasks (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  company_id      uuid,
  contact_id      uuid,
  deal_id         uuid,
  assigned_to     uuid,
  -- Kept (nulled) if the user is deleted, like activities.actor_id.
  created_by      uuid references auth.users (id) on delete set null,
  title           text not null check (char_length(btrim(title)) between 1 and 200),
  description     text check (description is null or char_length(description) <= 5000),
  priority        text not null default 'MEDIUM',
  status          text not null default 'OPEN',
  due_at          timestamptz,
  completed_at    timestamptz,
  version         integer not null default 1,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  archived_at     timestamptz,
  constraint tasks_org_id_key unique (organization_id, id),
  constraint tasks_company_fkey foreign key (organization_id, company_id)
    references public.companies (organization_id, id) on delete cascade,
  constraint tasks_contact_fkey foreign key (organization_id, contact_id)
    references public.contacts (organization_id, id) on delete cascade,
  constraint tasks_deal_fkey foreign key (organization_id, deal_id)
    references public.deals (organization_id, id) on delete cascade,
  -- Removing a member unassigns their tasks without touching organization_id (as deals_owner_fkey).
  constraint tasks_assignee_fkey foreign key (organization_id, assigned_to)
    references public.organization_members (organization_id, user_id) on delete set null (assigned_to),
  constraint tasks_priority_check check (priority in ('LOW', 'MEDIUM', 'HIGH')),
  constraint tasks_status_check check (status in ('OPEN', 'COMPLETED')),
  constraint tasks_completed_at_rule check ((status = 'COMPLETED') = (completed_at is not null))
);

-- "My open tasks", the due-date keyset (undated tasks sort last), the date sorts and the links.
create index tasks_org_assignee_status_idx on public.tasks (organization_id, assigned_to, status);
create index tasks_org_status_due_idx
  on public.tasks (organization_id, status, (coalesce(due_at, 'infinity'::timestamptz)), id);
create index tasks_org_due_idx on public.tasks (organization_id, due_at);
create index tasks_org_created_at_idx on public.tasks (organization_id, created_at desc, id desc);
create index tasks_org_updated_at_idx on public.tasks (organization_id, updated_at desc, id desc);
create index tasks_org_deal_idx on public.tasks (organization_id, deal_id) where deal_id is not null;
create index tasks_org_company_idx on public.tasks (organization_id, company_id) where company_id is not null;
create index tasks_org_contact_idx on public.tasks (organization_id, contact_id) where contact_id is not null;
-- Substring search (`q`) on the title.
create index tasks_title_trgm_idx on public.tasks using gin (title extensions.gin_trgm_ops);

create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute function private.set_updated_at();
create trigger tasks_bump_version
  before update on public.tasks
  for each row execute function private.bump_version();

alter table public.tasks enable row level security;

-- Grants: read everything, write only user-editable columns. status and completed_at are
-- server-only (D-068); created_by is insert-only and checked by the insert policy; id, version and
-- timestamps are never writable; organization_id is insert-only. No delete grant: archive instead.
revoke all on public.tasks from anon, authenticated;
grant select on public.tasks to authenticated;
grant insert (organization_id, company_id, contact_id, deal_id, assigned_to, created_by, title,
              description, priority, due_at)
  on public.tasks to authenticated;
grant update (company_id, contact_id, deal_id, assigned_to, title, description, priority, due_at,
              archived_at)
  on public.tasks to authenticated;

-- Policies (D-069). A write needs membership AND (a write-all role OR being the assignee). The update
-- policy checks the OLD row in `using` and the NEW row in `with check`, so a rep can neither edit a
-- colleague's task nor take one over, nor hand their own task away. No delete policy.
create policy tasks_select_member on public.tasks
  for select to authenticated
  using (private.is_org_member(organization_id));

create policy tasks_insert_own_or_all on public.tasks
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and created_by = (select auth.uid())
    and (private.has_org_role(organization_id, array['OWNER', 'ADMIN', 'MANAGER'])
         or assigned_to = (select auth.uid()))
  );

create policy tasks_update_own_or_all on public.tasks
  for update to authenticated
  using (
    private.is_org_member(organization_id)
    and (private.has_org_role(organization_id, array['OWNER', 'ADMIN', 'MANAGER'])
         or assigned_to = (select auth.uid()))
  )
  with check (
    private.is_org_member(organization_id)
    and (private.has_org_role(organization_id, array['OWNER', 'ADMIN', 'MANAGER'])
         or assigned_to = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------------------------
-- audit_events now also records task status changes (the CRM-024 table allowed deals only).
-- ---------------------------------------------------------------------------------------------
alter table public.audit_events
  drop constraint audit_events_entity_type_check,
  add constraint audit_events_entity_type_check check (entity_type in ('deal', 'task'));

-- ---------------------------------------------------------------------------------------------
-- complete_task / reopen_task (D-068)
-- ---------------------------------------------------------------------------------------------
-- SECURITY DEFINER: clients have no update grant on status/completed_at and no write grant on
-- audit_events or activities.metadata, so these RPCs are the only way to change a task's status, and
-- each change is atomic with its audit row (and, on completion, its SYSTEM activity). A definer
-- function bypasses RLS, so it repeats RLS's job, in this order:
--   AUTH_REQUIRED (no caller) -> NOT_FOUND (not a member: does not confirm the org exists) ->
--   NOT_FOUND (no such task in the org; the row is locked) -> FORBIDDEN (not a write-all role and
--   not the assignee, mirroring D-069) -> TASK_ARCHIVED -> VERSION_CONFLICT.
-- Completing a completed task (or reopening an open one) is an idempotent no-op after the version
-- check: no version bump, no rows (like archive, D-044). Concurrent calls serialize on the row lock.
-- Both return the task id, its (new) version and whether anything changed; the API re-reads the
-- task through its normal getter.

-- Shared checks; returns the locked task row. Not callable by clients (private schema, execute
-- revoked); it runs inside the definer RPCs, so it may read the row regardless of RLS.
create or replace function private.lock_task_for_status_change(
  p_org_id           uuid,
  p_task_id          uuid,
  p_expected_version integer
)
returns public.tasks
language plpgsql
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_task  public.tasks%rowtype;
begin
  if v_actor is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  if not private.is_org_member(p_org_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  select * into v_task
  from public.tasks t
  where t.organization_id = p_org_id and t.id = p_task_id
  for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  -- `is not true`: an unassigned task (null assignee) is write-all only, never a pass.
  if not private.has_org_role(p_org_id, array['OWNER', 'ADMIN', 'MANAGER'])
     and (v_task.assigned_to = v_actor) is not true then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_task.archived_at is not null then
    raise exception 'TASK_ARCHIVED' using errcode = 'P0001';
  end if;
  -- `is distinct from`: a null expected version is a conflict, never a pass.
  if v_task.version is distinct from p_expected_version then
    raise exception 'VERSION_CONFLICT' using errcode = 'P0001';
  end if;
  return v_task;
end;
$$;

revoke execute on function private.lock_task_for_status_change(uuid, uuid, integer)
  from public, anon, authenticated;

create or replace function public.complete_task(
  p_org_id           uuid,
  p_task_id          uuid,
  p_expected_version integer
)
returns table (out_task_id uuid, out_version integer, out_changed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor         uuid := auth.uid();
  v_task          public.tasks%rowtype;
  v_new_version   integer;
  v_completed_at  timestamptz;
  v_now           timestamptz := now();
begin
  v_task := private.lock_task_for_status_change(p_org_id, p_task_id, p_expected_version);

  if v_task.status = 'COMPLETED' then
    return query select v_task.id, v_task.version, false;
    return;
  end if;

  -- The triggers bump version and updated_at.
  update public.tasks t
  set status = 'COMPLETED', completed_at = v_now
  where t.organization_id = p_org_id and t.id = p_task_id and t.version = p_expected_version
  returning t.version, t.completed_at into v_new_version, v_completed_at;
  if not found then
    -- Unreachable while the row is locked; kept as a guard against a future refactor.
    raise exception 'VERSION_CONFLICT' using errcode = 'P0001';
  end if;

  -- Never the title or description in the audit row: only what the status change touched.
  insert into public.audit_events
    (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data, created_at)
  values (
    p_org_id, v_actor, 'task', p_task_id, 'task.completed',
    jsonb_build_object('status', v_task.status, 'completedAt', v_task.completed_at,
                       'version', v_task.version),
    jsonb_build_object('status', 'COMPLETED', 'completedAt', v_completed_at,
                       'version', v_new_version),
    v_now
  );

  -- The timeline entry, on the records the task is linked to (activities need at least one link,
  -- so a standalone task gets none). The title is snapshotted, like stage names (D-062).
  if num_nonnulls(v_task.company_id, v_task.contact_id, v_task.deal_id) > 0 then
    insert into public.activities
      (organization_id, company_id, contact_id, deal_id, actor_id, type, body, metadata,
       occurred_at, created_at)
    values (
      p_org_id, v_task.company_id, v_task.contact_id, v_task.deal_id, v_actor, 'SYSTEM', null,
      jsonb_build_object('kind', 'task.completed', 'taskId', p_task_id, 'title', v_task.title),
      v_now, v_now
    );
  end if;

  return query select p_task_id, v_new_version, true;
end;
$$;

revoke execute on function public.complete_task(uuid, uuid, integer) from public, anon;
grant execute on function public.complete_task(uuid, uuid, integer) to authenticated;

create or replace function public.reopen_task(
  p_org_id           uuid,
  p_task_id          uuid,
  p_expected_version integer
)
returns table (out_task_id uuid, out_version integer, out_changed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor       uuid := auth.uid();
  v_task        public.tasks%rowtype;
  v_new_version integer;
  v_now         timestamptz := now();
begin
  v_task := private.lock_task_for_status_change(p_org_id, p_task_id, p_expected_version);

  if v_task.status = 'OPEN' then
    return query select v_task.id, v_task.version, false;
    return;
  end if;

  update public.tasks t
  set status = 'OPEN', completed_at = null
  where t.organization_id = p_org_id and t.id = p_task_id and t.version = p_expected_version
  returning t.version into v_new_version;
  if not found then
    raise exception 'VERSION_CONFLICT' using errcode = 'P0001';
  end if;

  insert into public.audit_events
    (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data, created_at)
  values (
    p_org_id, v_actor, 'task', p_task_id, 'task.reopened',
    jsonb_build_object('status', v_task.status, 'completedAt', v_task.completed_at,
                       'version', v_task.version),
    jsonb_build_object('status', 'OPEN', 'completedAt', null, 'version', v_new_version),
    v_now
  );

  return query select p_task_id, v_new_version, true;
end;
$$;

revoke execute on function public.reopen_task(uuid, uuid, integer) from public, anon;
grant execute on function public.reopen_task(uuid, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- list_tasks: keyset-paginated, filterable listing (security invoker: RLS applies, also to joins).
-- Six STATIC branches (sort x dir), never SQL built from input (D-046). The due-date key is
-- coalesce(due_at, +/-infinity) so undated tasks sort last in both directions; the cursor value is
-- that key as text ('infinity' / '-infinity' for an undated task), cast back to timestamptz here.
-- ---------------------------------------------------------------------------------------------
create or replace function public.list_tasks(
  p_org_id      uuid,
  p_limit       integer,
  p_sort        text default 'due_at',
  p_dir         text default 'asc',
  p_after_value text default null,
  p_after_id    uuid default null,
  p_assigned_to uuid default null,
  p_unassigned  boolean default false,
  p_status      text default 'open',
  p_archived    text default 'active',
  p_due_before  timestamptz default null,
  p_due_after   timestamptz default null,
  p_overdue     boolean default false,
  p_company_id  uuid default null,
  p_contact_id  uuid default null,
  p_deal_id     uuid default null,
  p_q           text default null
)
returns table (
  id                  uuid,
  organization_id     uuid,
  company_id          uuid,
  contact_id          uuid,
  deal_id             uuid,
  assigned_to         uuid,
  created_by          uuid,
  title               text,
  description         text,
  priority            text,
  status              text,
  due_at              timestamptz,
  completed_at        timestamptz,
  version             integer,
  created_at          timestamptz,
  updated_at          timestamptz,
  archived_at         timestamptz,
  company_name        text,
  company_archived_at timestamptz,
  contact_full_name   text,
  contact_archived_at timestamptz,
  deal_name           text,
  deal_archived_at    timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_limit   integer := least(greatest(p_limit, 1), 101);
  v_pattern text;
begin
  if p_archived not in ('active', 'archived', 'all')
     or p_status not in ('open', 'completed', 'all')
     or p_unassigned is null or p_overdue is null
     or (p_unassigned and p_assigned_to is not null)
     or (p_after_id is null) <> (p_after_value is null) then
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;

  -- Escape LIKE metacharacters exactly once, here: backslash first, then % and _.
  if p_q is not null and btrim(p_q) <> '' then
    v_pattern := '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  if p_sort = 'due_at' and p_dir = 'asc' then
    return query
      select t.id, t.organization_id, t.company_id, t.contact_id, t.deal_id, t.assigned_to,
             t.created_by, t.title, t.description, t.priority, t.status, t.due_at, t.completed_at,
             t.version, t.created_at, t.updated_at, t.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, d.name, d.archived_at
      from public.tasks t
      left join public.companies co
        on co.organization_id = t.organization_id and co.id = t.company_id
      left join public.contacts ct
        on ct.organization_id = t.organization_id and ct.id = t.contact_id
      left join public.deals d
        on d.organization_id = t.organization_id and d.id = t.deal_id
      where t.organization_id = p_org_id
        and (p_assigned_to is null or t.assigned_to = p_assigned_to)
        and (not p_unassigned or t.assigned_to is null)
        and (p_status = 'all' or t.status = upper(p_status))
        and (p_archived = 'all'
             or (p_archived = 'active' and t.archived_at is null)
             or (p_archived = 'archived' and t.archived_at is not null))
        and (p_due_before is null or t.due_at < p_due_before)
        and (p_due_after is null or t.due_at >= p_due_after)
        and (not p_overdue or (t.status = 'OPEN' and t.due_at < now()))
        and (p_company_id is null or t.company_id = p_company_id)
        and (p_contact_id is null or t.contact_id = p_contact_id)
        and (p_deal_id is null or t.deal_id = p_deal_id)
        and (v_pattern is null or t.title ilike v_pattern)
        and (p_after_id is null or (coalesce(t.due_at, 'infinity'::timestamptz), t.id) > (p_after_value::timestamptz, p_after_id))
      order by coalesce(t.due_at, 'infinity'::timestamptz) asc, t.id asc
      limit v_limit;
  elsif p_sort = 'due_at' and p_dir = 'desc' then
    return query
      select t.id, t.organization_id, t.company_id, t.contact_id, t.deal_id, t.assigned_to,
             t.created_by, t.title, t.description, t.priority, t.status, t.due_at, t.completed_at,
             t.version, t.created_at, t.updated_at, t.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, d.name, d.archived_at
      from public.tasks t
      left join public.companies co
        on co.organization_id = t.organization_id and co.id = t.company_id
      left join public.contacts ct
        on ct.organization_id = t.organization_id and ct.id = t.contact_id
      left join public.deals d
        on d.organization_id = t.organization_id and d.id = t.deal_id
      where t.organization_id = p_org_id
        and (p_assigned_to is null or t.assigned_to = p_assigned_to)
        and (not p_unassigned or t.assigned_to is null)
        and (p_status = 'all' or t.status = upper(p_status))
        and (p_archived = 'all'
             or (p_archived = 'active' and t.archived_at is null)
             or (p_archived = 'archived' and t.archived_at is not null))
        and (p_due_before is null or t.due_at < p_due_before)
        and (p_due_after is null or t.due_at >= p_due_after)
        and (not p_overdue or (t.status = 'OPEN' and t.due_at < now()))
        and (p_company_id is null or t.company_id = p_company_id)
        and (p_contact_id is null or t.contact_id = p_contact_id)
        and (p_deal_id is null or t.deal_id = p_deal_id)
        and (v_pattern is null or t.title ilike v_pattern)
        and (p_after_id is null or (coalesce(t.due_at, '-infinity'::timestamptz), t.id) < (p_after_value::timestamptz, p_after_id))
      order by coalesce(t.due_at, '-infinity'::timestamptz) desc, t.id desc
      limit v_limit;
  elsif p_sort = 'created_at' and p_dir = 'asc' then
    return query
      select t.id, t.organization_id, t.company_id, t.contact_id, t.deal_id, t.assigned_to,
             t.created_by, t.title, t.description, t.priority, t.status, t.due_at, t.completed_at,
             t.version, t.created_at, t.updated_at, t.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, d.name, d.archived_at
      from public.tasks t
      left join public.companies co
        on co.organization_id = t.organization_id and co.id = t.company_id
      left join public.contacts ct
        on ct.organization_id = t.organization_id and ct.id = t.contact_id
      left join public.deals d
        on d.organization_id = t.organization_id and d.id = t.deal_id
      where t.organization_id = p_org_id
        and (p_assigned_to is null or t.assigned_to = p_assigned_to)
        and (not p_unassigned or t.assigned_to is null)
        and (p_status = 'all' or t.status = upper(p_status))
        and (p_archived = 'all'
             or (p_archived = 'active' and t.archived_at is null)
             or (p_archived = 'archived' and t.archived_at is not null))
        and (p_due_before is null or t.due_at < p_due_before)
        and (p_due_after is null or t.due_at >= p_due_after)
        and (not p_overdue or (t.status = 'OPEN' and t.due_at < now()))
        and (p_company_id is null or t.company_id = p_company_id)
        and (p_contact_id is null or t.contact_id = p_contact_id)
        and (p_deal_id is null or t.deal_id = p_deal_id)
        and (v_pattern is null or t.title ilike v_pattern)
        and (p_after_id is null or (t.created_at, t.id) > (p_after_value::timestamptz, p_after_id))
      order by t.created_at asc, t.id asc
      limit v_limit;
  elsif p_sort = 'created_at' and p_dir = 'desc' then
    return query
      select t.id, t.organization_id, t.company_id, t.contact_id, t.deal_id, t.assigned_to,
             t.created_by, t.title, t.description, t.priority, t.status, t.due_at, t.completed_at,
             t.version, t.created_at, t.updated_at, t.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, d.name, d.archived_at
      from public.tasks t
      left join public.companies co
        on co.organization_id = t.organization_id and co.id = t.company_id
      left join public.contacts ct
        on ct.organization_id = t.organization_id and ct.id = t.contact_id
      left join public.deals d
        on d.organization_id = t.organization_id and d.id = t.deal_id
      where t.organization_id = p_org_id
        and (p_assigned_to is null or t.assigned_to = p_assigned_to)
        and (not p_unassigned or t.assigned_to is null)
        and (p_status = 'all' or t.status = upper(p_status))
        and (p_archived = 'all'
             or (p_archived = 'active' and t.archived_at is null)
             or (p_archived = 'archived' and t.archived_at is not null))
        and (p_due_before is null or t.due_at < p_due_before)
        and (p_due_after is null or t.due_at >= p_due_after)
        and (not p_overdue or (t.status = 'OPEN' and t.due_at < now()))
        and (p_company_id is null or t.company_id = p_company_id)
        and (p_contact_id is null or t.contact_id = p_contact_id)
        and (p_deal_id is null or t.deal_id = p_deal_id)
        and (v_pattern is null or t.title ilike v_pattern)
        and (p_after_id is null or (t.created_at, t.id) < (p_after_value::timestamptz, p_after_id))
      order by t.created_at desc, t.id desc
      limit v_limit;
  elsif p_sort = 'updated_at' and p_dir = 'asc' then
    return query
      select t.id, t.organization_id, t.company_id, t.contact_id, t.deal_id, t.assigned_to,
             t.created_by, t.title, t.description, t.priority, t.status, t.due_at, t.completed_at,
             t.version, t.created_at, t.updated_at, t.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, d.name, d.archived_at
      from public.tasks t
      left join public.companies co
        on co.organization_id = t.organization_id and co.id = t.company_id
      left join public.contacts ct
        on ct.organization_id = t.organization_id and ct.id = t.contact_id
      left join public.deals d
        on d.organization_id = t.organization_id and d.id = t.deal_id
      where t.organization_id = p_org_id
        and (p_assigned_to is null or t.assigned_to = p_assigned_to)
        and (not p_unassigned or t.assigned_to is null)
        and (p_status = 'all' or t.status = upper(p_status))
        and (p_archived = 'all'
             or (p_archived = 'active' and t.archived_at is null)
             or (p_archived = 'archived' and t.archived_at is not null))
        and (p_due_before is null or t.due_at < p_due_before)
        and (p_due_after is null or t.due_at >= p_due_after)
        and (not p_overdue or (t.status = 'OPEN' and t.due_at < now()))
        and (p_company_id is null or t.company_id = p_company_id)
        and (p_contact_id is null or t.contact_id = p_contact_id)
        and (p_deal_id is null or t.deal_id = p_deal_id)
        and (v_pattern is null or t.title ilike v_pattern)
        and (p_after_id is null or (t.updated_at, t.id) > (p_after_value::timestamptz, p_after_id))
      order by t.updated_at asc, t.id asc
      limit v_limit;
  elsif p_sort = 'updated_at' and p_dir = 'desc' then
    return query
      select t.id, t.organization_id, t.company_id, t.contact_id, t.deal_id, t.assigned_to,
             t.created_by, t.title, t.description, t.priority, t.status, t.due_at, t.completed_at,
             t.version, t.created_at, t.updated_at, t.archived_at,
             co.name, co.archived_at, ct.full_name, ct.archived_at, d.name, d.archived_at
      from public.tasks t
      left join public.companies co
        on co.organization_id = t.organization_id and co.id = t.company_id
      left join public.contacts ct
        on ct.organization_id = t.organization_id and ct.id = t.contact_id
      left join public.deals d
        on d.organization_id = t.organization_id and d.id = t.deal_id
      where t.organization_id = p_org_id
        and (p_assigned_to is null or t.assigned_to = p_assigned_to)
        and (not p_unassigned or t.assigned_to is null)
        and (p_status = 'all' or t.status = upper(p_status))
        and (p_archived = 'all'
             or (p_archived = 'active' and t.archived_at is null)
             or (p_archived = 'archived' and t.archived_at is not null))
        and (p_due_before is null or t.due_at < p_due_before)
        and (p_due_after is null or t.due_at >= p_due_after)
        and (not p_overdue or (t.status = 'OPEN' and t.due_at < now()))
        and (p_company_id is null or t.company_id = p_company_id)
        and (p_contact_id is null or t.contact_id = p_contact_id)
        and (p_deal_id is null or t.deal_id = p_deal_id)
        and (v_pattern is null or t.title ilike v_pattern)
        and (p_after_id is null or (t.updated_at, t.id) < (p_after_value::timestamptz, p_after_id))
      order by t.updated_at desc, t.id desc
      limit v_limit;
  else
    raise exception 'VALIDATION_FAILED' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function public.list_tasks(uuid, integer, text, text, text, uuid, uuid, boolean, text, text, timestamptz, timestamptz, boolean, uuid, uuid, uuid, text)
  from public, anon;
grant execute on function public.list_tasks(uuid, integer, text, text, text, uuid, uuid, boolean, text, text, timestamptz, timestamptz, boolean, uuid, uuid, uuid, text)
  to authenticated;
