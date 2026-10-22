-- CRM-027: deal_stage_history and the SYSTEM activities stay in step (D-063), and the backfill
-- migration is idempotent and fills the gap left by moves made before CRM-026.
begin;
select plan(8);

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Org X', 'org-x-invariants');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-invariants'), true);
select set_config('test.pipe_x', (select id::text from public.pipelines where organization_id = current_setting('test.org_x')::uuid), true);
select set_config('test.lead_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Lead'), true);
select set_config('test.qual_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Qualified'), true);
select set_config('test.prop_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Proposal'), true);
insert into public.deals (id, organization_id, owner_id, pipeline_id, pipeline_stage_id, name, value, currency) values
  ('00000000-0000-0000-0000-00000000dea1', current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000a1', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Deal', 10, 'USD');

-- A few real moves through the RPC.
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', current_setting('test.qual_x')::uuid, 1);
select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', current_setting('test.prop_x')::uuid, 2);
select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', current_setting('test.lead_x')::uuid, 3);
reset role;

create function pg_temp.unmatched_history() returns bigint language sql as $$
  select count(*) from public.deal_stage_history h
  where (select count(*) from public.activities a
         where a.organization_id = h.organization_id and a.deal_id = h.deal_id and a.type = 'SYSTEM'
           and a.metadata ->> 'toStageId' = h.to_stage_id::text
           and a.metadata ->> 'fromStageId' = h.from_stage_id::text
           and a.occurred_at = h.created_at) <> 1
$$;
create function pg_temp.unmatched_system() returns bigint language sql as $$
  select count(*) from public.activities a
  where a.type = 'SYSTEM' and a.metadata ->> 'kind' = 'deal.stage_changed'
    and not exists (select 1 from public.deal_stage_history h
         where h.organization_id = a.organization_id and h.deal_id = a.deal_id
           and a.metadata ->> 'toStageId' = h.to_stage_id::text
           and a.metadata ->> 'fromStageId' = h.from_stage_id::text
           and a.occurred_at = h.created_at)
$$;

select is((select count(*)::int from public.deal_stage_history), 3, 'three history rows after three moves');
select is(pg_temp.unmatched_history(), 0::bigint, 'every history row has exactly one matching SYSTEM activity');
select is(pg_temp.unmatched_system(), 0::bigint, 'every SYSTEM stage activity has a history row');

-- Simulate pre-CRM-026 moves: drop two SYSTEM activities, then run the migration statement.
delete from public.activities where deal_id = '00000000-0000-0000-0000-00000000dea1' and metadata ->> 'toStageId' <> current_setting('test.qual_x');
select is((select count(*)::int from public.activities where type = 'SYSTEM'), 1, 'two activities removed to mimic pre-CRM-026 moves');

create function pg_temp.backfill() returns integer language plpgsql as $$
declare n integer;
begin
  with ins as (
    insert into public.activities
      (organization_id, deal_id, actor_id, type, body, metadata, occurred_at, created_at)
    select h.organization_id, h.deal_id, h.actor_id, 'SYSTEM', null,
      jsonb_build_object('kind', 'deal.stage_changed', 'fromStageId', h.from_stage_id,
        'toStageId', h.to_stage_id, 'fromStageName', fs.name, 'toStageName', ts.name),
      h.created_at, h.created_at
    from public.deal_stage_history h
    join public.pipeline_stages fs on fs.organization_id = h.organization_id and fs.id = h.from_stage_id
    join public.pipeline_stages ts on ts.organization_id = h.organization_id and ts.id = h.to_stage_id
    where h.from_stage_id is not null
      and not exists (
        select 1 from public.activities a
        where a.organization_id = h.organization_id and a.deal_id = h.deal_id and a.type = 'SYSTEM'
          and a.metadata ->> 'toStageId' = h.to_stage_id::text
          and a.metadata ->> 'fromStageId' = h.from_stage_id::text
          and a.occurred_at = h.created_at)
    returning 1)
  select count(*) into n from ins;
  return n;
end $$;

select is(pg_temp.backfill(), 2, 'the backfill inserts exactly the two missing activities');
select is(pg_temp.unmatched_history(), 0::bigint, 'history and activities are in step after the backfill');
select is(pg_temp.backfill(), 0, 'running the backfill again inserts nothing');
select results_eq(
  $$select a.metadata ->> 'fromStageName', a.metadata ->> 'toStageName', a.body is null, a.actor_id from public.activities a where a.metadata ->> 'toStageId' = current_setting('test.prop_x')$$,
  $$values ('Qualified', 'Proposal', true, '00000000-0000-0000-0000-0000000000a1'::uuid)$$,
  'a backfilled activity carries the stage names and the actor');

select * from finish();
rollback;
