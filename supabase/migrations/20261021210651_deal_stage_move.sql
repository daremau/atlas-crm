-- Transactional stage change (CRM-024): deal_stage_history, audit_events, outbox_events and the
-- move_deal_to_stage RPC. RLS ships with each table (D-001). Records D-055 to D-058.
--
-- D-057: move_deal_to_stage is SECURITY DEFINER. This supersedes the "move RPC is security invoker
--   too" remark in 20261016201520_deals.sql (that migration is not edited). Clients have no write
--   grants on deals.pipeline_stage_id (D-052), deal_stage_history, audit_events or outbox_events, so
--   the RPC is the ONLY way to change a stage and every move is atomic with its history, audit and
--   outbox rows. Because a definer function bypasses RLS, the function repeats RLS's job explicitly.
-- D-058: outbox event contract v1 (payload below; the outbox row id is the consumers' idempotency key).

-- ---------------------------------------------------------------------------------------------
-- deal_stage_history: one row per stage change, read by the CRM-027 timeline.
-- ---------------------------------------------------------------------------------------------
create table public.deal_stage_history (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  deal_id         uuid not null,
  pipeline_id     uuid not null,
  -- Nullable for future "created" rows; the move RPC always sets it.
  from_stage_id   uuid,
  to_stage_id     uuid not null,
  -- Kept (nulled) if the user is deleted; membership removal does not erase who acted.
  actor_id        uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  constraint deal_stage_history_deal_fkey foreign key (organization_id, deal_id)
    references public.deals (organization_id, id) on delete cascade,
  constraint deal_stage_history_from_fkey foreign key (organization_id, pipeline_id, from_stage_id)
    references public.pipeline_stages (organization_id, pipeline_id, id) on delete restrict,
  constraint deal_stage_history_to_fkey foreign key (organization_id, pipeline_id, to_stage_id)
    references public.pipeline_stages (organization_id, pipeline_id, id) on delete restrict
);

create index deal_stage_history_deal_idx
  on public.deal_stage_history (organization_id, deal_id, created_at desc, id desc);

alter table public.deal_stage_history enable row level security;
revoke all on public.deal_stage_history from anon, authenticated;
grant select on public.deal_stage_history to authenticated;

create policy deal_stage_history_select_member on public.deal_stage_history
  for select to authenticated
  using (private.is_org_member(organization_id));

-- ---------------------------------------------------------------------------------------------
-- audit_events: append-only (D-004). RPCs are the only writers; managers and above can read.
-- ---------------------------------------------------------------------------------------------
create table public.audit_events (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_id        uuid references auth.users (id) on delete set null,
  entity_type     text not null check (entity_type in ('deal')),
  entity_id       uuid not null,
  action          text not null check (char_length(action) between 1 and 100),
  before_data     jsonb,
  after_data      jsonb,
  metadata        jsonb,
  created_at      timestamptz not null default now()
);

create index audit_events_org_created_idx
  on public.audit_events (organization_id, created_at desc, id desc);
create index audit_events_org_entity_idx
  on public.audit_events (organization_id, entity_type, entity_id, created_at desc);

alter table public.audit_events enable row level security;
revoke all on public.audit_events from anon, authenticated;
grant select on public.audit_events to authenticated;

-- Mirrors the `audit.read` capability (OWNER, ADMIN, MANAGER). IF THE CAPABILITY MAP CHANGES who
-- holds audit.read, this policy must change with it (tripwire in packages/contracts/src/authz.test.ts).
create policy audit_events_select_audit_readers on public.audit_events
  for select to authenticated
  using (private.has_org_role(organization_id, array['OWNER', 'ADMIN', 'MANAGER']));

-- ---------------------------------------------------------------------------------------------
-- outbox_events: written in the business transaction, published later by the CRM-035 dispatcher.
-- ---------------------------------------------------------------------------------------------
create table public.outbox_events (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  aggregate_type  text not null check (char_length(aggregate_type) between 1 and 100),
  aggregate_id    uuid not null,
  event_type      text not null check (char_length(event_type) between 1 and 100),
  payload         jsonb not null,
  created_at      timestamptz not null default now(),
  published_at    timestamptz,
  attempts        integer not null default 0 check (attempts >= 0),
  last_error      text
);

-- The dispatcher's work queue: only unpublished rows, oldest first.
create index outbox_events_unpublished_idx
  on public.outbox_events (created_at, id) where published_at is null;

alter table public.outbox_events enable row level security;
revoke all on public.outbox_events from anon, authenticated;

-- Clients never see the outbox. The one policy exists so the catalog test (every table has a policy)
-- records an explicit decision: only the service role (the CRM-035 dispatcher) reads and writes it
-- (one policy per command: the catalog test forbids FOR ALL).
create policy outbox_events_service_role_select on public.outbox_events
  for select to service_role using (true);
create policy outbox_events_service_role_insert on public.outbox_events
  for insert to service_role with check (true);
create policy outbox_events_service_role_update on public.outbox_events
  for update to service_role using (true) with check (true);
create policy outbox_events_service_role_delete on public.outbox_events
  for delete to service_role using (true);

-- ---------------------------------------------------------------------------------------------
-- move_deal_to_stage
-- ---------------------------------------------------------------------------------------------
-- Moves a deal to another stage of ITS pipeline, atomically with history, audit and outbox rows.
-- Returns the deal id, its (new) version, whether anything changed and the stage it came from; the API re-reads the deal
-- through its normal getter so there is one mapping of the deal shape.
--
-- Same stage as now: after the version check, a no-op (no version bump, no rows), like archive (D-044).
--
-- SECURITY DEFINER (D-057): see the header. Authorization, in order:
--   AUTH_REQUIRED (no caller) -> NOT_FOUND (not a member: does not confirm the org exists) ->
--   NOT_FOUND (no such deal in the org) -> FORBIDDEN (not write-all role and not the owner, mirroring
--   D-054) -> DEAL_ARCHIVED -> STAGE_NOT_IN_PIPELINE -> VERSION_CONFLICT.
-- Concurrent moves serialize on the deal's row lock, so exactly one wins a given expected version.
create or replace function public.move_deal_to_stage(
  p_org_id           uuid,
  p_deal_id          uuid,
  p_to_stage_id      uuid,
  p_expected_version integer
)
returns table (out_deal_id uuid, out_version integer, out_moved boolean, out_from_stage_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor       uuid := auth.uid();
  v_deal        public.deals%rowtype;
  v_from_type   text;
  v_to_type     text;
  v_new_version integer;
  v_new_closed  timestamptz;
  v_now         timestamptz := now();
begin
  if v_actor is null then
    raise exception 'AUTH_REQUIRED' using errcode = 'P0001';
  end if;
  if not private.is_org_member(p_org_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  select * into v_deal
  from public.deals d
  where d.organization_id = p_org_id and d.id = p_deal_id
  for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;

  if not (private.has_org_role(p_org_id, array['OWNER', 'ADMIN', 'MANAGER'])
          or v_deal.owner_id = v_actor) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_deal.archived_at is not null then
    raise exception 'DEAL_ARCHIVED' using errcode = 'P0001';
  end if;

  select s.type into v_to_type
  from public.pipeline_stages s
  where s.organization_id = p_org_id and s.pipeline_id = v_deal.pipeline_id and s.id = p_to_stage_id;
  if not found then
    raise exception 'STAGE_NOT_IN_PIPELINE' using errcode = 'P0001';
  end if;

  -- `is distinct from`: a null expected version is a conflict, never a pass.
  if v_deal.version is distinct from p_expected_version then
    raise exception 'VERSION_CONFLICT' using errcode = 'P0001';
  end if;

  if v_deal.pipeline_stage_id = p_to_stage_id then
    return query select v_deal.id, v_deal.version, false, v_deal.pipeline_stage_id;
    return;
  end if;

  select s.type into v_from_type
  from public.pipeline_stages s
  where s.organization_id = p_org_id and s.id = v_deal.pipeline_stage_id;

  -- The triggers bump version/updated_at and set closed_at from the destination stage type.
  update public.deals d
  set pipeline_stage_id = p_to_stage_id
  where d.organization_id = p_org_id and d.id = p_deal_id and d.version = p_expected_version
  returning d.version, d.closed_at into v_new_version, v_new_closed;
  if not found then
    -- Unreachable while the row is locked above; kept as a guard against a future refactor.
    raise exception 'VERSION_CONFLICT' using errcode = 'P0001';
  end if;

  insert into public.deal_stage_history
    (organization_id, deal_id, pipeline_id, from_stage_id, to_stage_id, actor_id, created_at)
  values
    (p_org_id, p_deal_id, v_deal.pipeline_id, v_deal.pipeline_stage_id, p_to_stage_id, v_actor, v_now);

  -- Never the amount or description (D-053): only what the stage change itself touched.
  insert into public.audit_events
    (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data, created_at)
  values (
    p_org_id, v_actor, 'deal', p_deal_id, 'deal.stage_changed',
    jsonb_build_object('pipelineStageId', v_deal.pipeline_stage_id, 'stageType', v_from_type,
                       'closedAt', v_deal.closed_at, 'version', v_deal.version),
    jsonb_build_object('pipelineStageId', p_to_stage_id, 'stageType', v_to_type,
                       'closedAt', v_new_closed, 'version', v_new_version),
    v_now
  );

  -- Outbox event contract v1 (D-058); mirrored by dealStageChangedEventSchema in packages/contracts.
  insert into public.outbox_events
    (organization_id, aggregate_type, aggregate_id, event_type, payload, created_at)
  values (
    p_org_id, 'deal', p_deal_id, 'deal.stage_changed',
    jsonb_build_object(
      'schemaVersion', 1,
      'organizationId', p_org_id,
      'dealId', p_deal_id,
      'pipelineId', v_deal.pipeline_id,
      'fromStageId', v_deal.pipeline_stage_id,
      'toStageId', p_to_stage_id,
      'fromStageType', v_from_type,
      'toStageType', v_to_type,
      'actorId', v_actor,
      'dealVersion', v_new_version,
      'occurredAt', to_char(v_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    ),
    v_now
  );

  return query select p_deal_id, v_new_version, true, v_deal.pipeline_stage_id;
end;
$$;

revoke execute on function public.move_deal_to_stage(uuid, uuid, uuid, integer) from public, anon;
grant execute on function public.move_deal_to_stage(uuid, uuid, uuid, integer) to authenticated;
