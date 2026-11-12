-- HTTP request correlation (CRM-061, D-102): `move_deal_to_stage` accepts the caller's request
-- id and stores it on the outbox row (and, when present, in the audit row's metadata), so one id
-- traces HTTP → outbox → queue envelope → worker log. `p_request_id` defaults to null, so existing
-- callers keep working; the dispatcher publishes `request_id` when set and mints one otherwise.
-- The CHECK mirrors the API's accepted shape (D-023).
--
-- The body below is the version from 20261022130119_activities.sql (SYSTEM activity, snapshotted
-- stage names) plus the request-id plumbing — that migration is not edited.
alter table public.outbox_events
  add column request_id text check (request_id is null or request_id ~ '^[A-Za-z0-9._:-]{1,128}$'),
  add column traceparent text check (traceparent is null or traceparent ~ '^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$');

-- A new parameter is a new signature: drop the 4-argument overload first so no stale callable
-- survives beside the new one (overload-drop rule, D-074).
drop function if exists public.move_deal_to_stage(uuid, uuid, uuid, integer);
drop function if exists public.move_deal_to_stage(uuid, uuid, uuid, integer, text);

create or replace function public.move_deal_to_stage(
  p_org_id           uuid,
  p_deal_id          uuid,
  p_to_stage_id      uuid,
  p_expected_version integer,
  p_request_id       text default null,
  p_traceparent      text default null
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
  v_from_name   text;
  v_to_name     text;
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

  select s.type, s.name into v_to_type, v_to_name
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

  select s.type, s.name into v_from_type, v_from_name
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

  -- D-062: the timeline entry for this move. Stage names are snapshotted so the timeline still
  -- reads correctly after a stage is renamed. No body: SYSTEM rows carry structured metadata only.
  insert into public.activities
    (organization_id, deal_id, actor_id, type, body, metadata, occurred_at, created_at)
  values (
    p_org_id, p_deal_id, v_actor, 'SYSTEM', null,
    jsonb_build_object('kind', 'deal.stage_changed',
                       'fromStageId', v_deal.pipeline_stage_id, 'toStageId', p_to_stage_id,
                       'fromStageName', v_from_name, 'toStageName', v_to_name),
    v_now, v_now
  );

  -- Never the amount or description (D-053): only what the stage change itself touched. The
  -- request id rides in metadata (nullable) so the audit trail joins the same trace.
  insert into public.audit_events
    (organization_id, actor_id, entity_type, entity_id, action, before_data, after_data, metadata,
     created_at)
  values (
    p_org_id, v_actor, 'deal', p_deal_id, 'deal.stage_changed',
    jsonb_build_object('pipelineStageId', v_deal.pipeline_stage_id, 'stageType', v_from_type,
                       'closedAt', v_deal.closed_at, 'version', v_deal.version),
    jsonb_build_object('pipelineStageId', p_to_stage_id, 'stageType', v_to_type,
                       'closedAt', v_new_closed, 'version', v_new_version),
    case when p_request_id is null then null
         else jsonb_build_object('requestId', p_request_id) end,
    v_now
  );

  -- Outbox event contract v1 (D-058); mirrored by dealStageChangedEventSchema in packages/contracts.
  -- The traceparent continues the HTTP trace across the async boundary (CRM-063, D-104).
  insert into public.outbox_events
    (organization_id, aggregate_type, aggregate_id, event_type, payload, request_id, traceparent, created_at)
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
    p_request_id,
    p_traceparent,
    v_now
  );

  return query select p_deal_id, v_new_version, true, v_deal.pipeline_stage_id;
end;
$$;

revoke execute on function public.move_deal_to_stage(uuid, uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.move_deal_to_stage(uuid, uuid, uuid, integer, text, text) to authenticated;
