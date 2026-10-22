-- Activities (CRM-026): the interaction log (notes, calls, meetings, emails) plus SYSTEM entries
-- written by definer RPCs. RLS ships with the table (D-001). Records D-061 and D-062.
--
-- D-061: append-only in M1. Clients get select + insert only; there is no update or delete grant.
-- D-062: links are optional but at least one is required; composite FKs keep every link inside the
--   tenant; SYSTEM rows are written only by definer RPCs (clients are barred by the column grant
--   on `metadata` AND by the insert policy).

create table public.activities (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  company_id      uuid,
  contact_id      uuid,
  deal_id         uuid,
  -- Nullable so a deleted user's history survives (as deal_stage_history, D-058).
  actor_id        uuid references auth.users (id) on delete set null,
  type            text not null,
  body            text,
  metadata        jsonb,
  occurred_at     timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  constraint activities_company_fkey foreign key (organization_id, company_id)
    references public.companies (organization_id, id) on delete cascade,
  constraint activities_contact_fkey foreign key (organization_id, contact_id)
    references public.contacts (organization_id, id) on delete cascade,
  constraint activities_deal_fkey foreign key (organization_id, deal_id)
    references public.deals (organization_id, id) on delete cascade,
  constraint activities_type_check check (type in ('NOTE', 'CALL', 'MEETING', 'EMAIL', 'SYSTEM')),
  -- coalesce: char_length(btrim(null)) is null and a null check result would pass.
  constraint activities_body_rule check (
    (type = 'SYSTEM' and body is null)
    or (type <> 'SYSTEM' and coalesce(char_length(btrim(body)) between 1 and 10000, false))
  ),
  constraint activities_metadata_rule check (
    (type = 'SYSTEM') = (metadata is not null)
    and (metadata is null or jsonb_typeof(metadata) = 'object')
  ),
  constraint activities_has_link check (num_nonnulls(company_id, contact_id, deal_id) >= 1)
);

-- The three list filters, keyset on (occurred_at desc, id desc).
create index activities_org_deal_idx on public.activities (organization_id, deal_id, occurred_at desc, id desc)
  where deal_id is not null;
create index activities_org_company_idx on public.activities (organization_id, company_id, occurred_at desc, id desc)
  where company_id is not null;
create index activities_org_contact_idx on public.activities (organization_id, contact_id, occurred_at desc, id desc)
  where contact_id is not null;

alter table public.activities enable row level security;
revoke all on public.activities from anon, authenticated;
grant select on public.activities to authenticated;
-- No `metadata` (only definer RPCs set it) and no update/delete grants.
grant insert (organization_id, company_id, contact_id, deal_id, actor_id, type, body, occurred_at)
  on public.activities to authenticated;

-- Every role holds activities.read and activities.write (authz.ts), so plain membership is the
-- right predicate. IF THE CAPABILITY MAP EVER RESTRICTS activities.write, the insert policy must
-- switch to private.has_org_role(...) (tripwire in packages/contracts/src/authz.test.ts).
create policy activities_select_member on public.activities
  for select to authenticated
  using (private.is_org_member(organization_id));

create policy activities_insert_member on public.activities
  for insert to authenticated
  with check (
    private.is_org_member(organization_id)
    and actor_id = (select auth.uid())
    and type <> 'SYSTEM'
  );

-- ---------------------------------------------------------------------------------------------
-- move_deal_to_stage: SUPERSEDES the body in 20261021210651_deal_stage_move.sql (that migration is
-- not edited). Identical signature, return shape, error codes and SECURITY DEFINER (D-057), plus
-- one SYSTEM activity per real move, in the same transaction (D-056). A same-stage no-op writes
-- nothing. See that migration for the authorization order.
-- ---------------------------------------------------------------------------------------------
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
