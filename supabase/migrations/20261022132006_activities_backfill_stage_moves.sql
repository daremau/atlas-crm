-- Activity timeline (CRM-027, D-063): the timeline reads one table, so every stage move made before
-- CRM-026 (when move_deal_to_stage began writing a SYSTEM activity itself) needs its activity row.
--
-- Runs as the migration owner (RLS does not apply); every inserted row keeps the organization_id of
-- its history row. Idempotent: a history row that already has a matching SYSTEM activity (same deal,
-- stages and timestamp) is skipped, so re-running inserts nothing.
--
-- Stage names are read from the CURRENT pipeline_stages, so a move made before a stage was renamed
-- shows the new name. Moves written by CRM-026 onward snapshot the names at move time.
-- from_stage_id is nullable in deal_stage_history ("created" rows are reserved); the move RPC
-- never writes null, and the SYSTEM metadata contract needs both ids, so null rows are skipped.

insert into public.activities
  (organization_id, deal_id, actor_id, type, body, metadata, occurred_at, created_at)
select
  h.organization_id,
  h.deal_id,
  h.actor_id,
  'SYSTEM',
  null,
  jsonb_build_object(
    'kind', 'deal.stage_changed',
    'fromStageId', h.from_stage_id,
    'toStageId', h.to_stage_id,
    'fromStageName', fs.name,
    'toStageName', ts.name
  ),
  h.created_at,
  h.created_at
from public.deal_stage_history h
join public.pipeline_stages fs
  on fs.organization_id = h.organization_id and fs.id = h.from_stage_id
join public.pipeline_stages ts
  on ts.organization_id = h.organization_id and ts.id = h.to_stage_id
where h.from_stage_id is not null
  and not exists (
    select 1
    from public.activities a
    where a.organization_id = h.organization_id
      and a.deal_id = h.deal_id
      and a.type = 'SYSTEM'
      and a.metadata ->> 'toStageId' = h.to_stage_id::text
      and a.metadata ->> 'fromStageId' = h.from_stage_id::text
      and a.occurred_at = h.created_at
  );
