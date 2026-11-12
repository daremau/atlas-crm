-- CRM-024: move_deal_to_stage, deal_stage_history, audit_events, outbox_events (D-055 to D-058).
begin;
select plan(77);

-- Fixtures: org X (A owner, B manager, D rep, E rep), org Y (C owner; outsider to X).
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.com', now()),
  ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'd@example.com', now()),
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'e@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Org X', 'org-x-move');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Org Y', 'org-y-move');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-move'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'org-y-move'), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'MANAGER'),
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', 'SALES_REP'),
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000e5', 'SALES_REP');
select set_config('test.pipe_x', (select id::text from public.pipelines where organization_id = current_setting('test.org_x')::uuid), true);
select set_config('test.lead_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Lead'), true);
select set_config('test.qual_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Qualified'), true);
select set_config('test.won_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Won'), true);
select set_config('test.lost_x', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_x')::uuid and name = 'Lost'), true);
select set_config('test.pipe_y', (select id::text from public.pipelines where organization_id = current_setting('test.org_y')::uuid), true);
select set_config('test.lead_y', (select id::text from public.pipeline_stages where pipeline_id = current_setting('test.pipe_y')::uuid and name = 'Lead'), true);
-- A second pipeline in X: its stage is not in the deals' pipeline.
insert into public.pipelines (id, organization_id, name) values
  ('00000000-0000-0000-0000-0000000000f1', current_setting('test.org_x')::uuid, 'Other pipeline');
insert into public.pipeline_stages (id, organization_id, pipeline_id, name, position, type) values
  ('00000000-0000-0000-0000-0000000000f2', current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000f1', 'Other lead', 0, 'OPEN');

-- Deals (inserted as the table owner): D owns deal_d, B owns deal_b, deal_arch is archived.
insert into public.deals (id, organization_id, owner_id, pipeline_id, pipeline_stage_id, name, value, currency) values
  ('00000000-0000-0000-0000-00000000dea1', current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Rep deal', 1250.50, 'USD'),
  ('00000000-0000-0000-0000-00000000dea2', current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Manager deal', 10, 'USD'),
  ('00000000-0000-0000-0000-00000000dea3', current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Archived deal', 10, 'USD'),
  ('00000000-0000-0000-0000-00000000dea4', current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Atomicity deal', 10, 'USD');
update public.deals set archived_at = now() where id = '00000000-0000-0000-0000-00000000dea3';

-- Structure and grants
select is((select relrowsecurity from pg_class where oid = 'public.deal_stage_history'::regclass), true, 'RLS is enabled on deal_stage_history');
select is((select relrowsecurity from pg_class where oid = 'public.audit_events'::regclass), true, 'RLS is enabled on audit_events');
select is((select relrowsecurity from pg_class where oid = 'public.outbox_events'::regclass), true, 'RLS is enabled on outbox_events');
select is(has_function_privilege('anon', 'public.move_deal_to_stage(uuid,uuid,uuid,integer,text,text)', 'execute'), false, 'anon cannot execute move_deal_to_stage');
select is(has_function_privilege('authenticated', 'public.move_deal_to_stage(uuid,uuid,uuid,integer,text,text)', 'execute'), true, 'authenticated can execute move_deal_to_stage');
select is((select array_agg(cmd order by cmd) from pg_policies where tablename = 'audit_events'), array['SELECT'], 'audit_events has a select policy only (append-only)');
select is((select array_agg(cmd order by cmd) from pg_policies where tablename = 'deal_stage_history'), array['SELECT'], 'deal_stage_history has a select policy only');

-- Happy path: rep D moves their own deal Lead -> Won
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select results_eq(
  $$select out_moved, out_version, out_from_stage_id = current_setting('test.lead_x')::uuid from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', current_setting('test.won_x')::uuid, 1)$$,
  $$values (true, 2, true)$$,
  'a rep moves their own deal: moved, version 2, from the Lead stage');
reset role;
select is((select pipeline_stage_id from public.deals where id = '00000000-0000-0000-0000-00000000dea1'), current_setting('test.won_x')::uuid, 'the deal is in the new stage');
select is((select version from public.deals where id = '00000000-0000-0000-0000-00000000dea1'), 2, 'version is bumped by exactly 1');
select isnt((select closed_at from public.deals where id = '00000000-0000-0000-0000-00000000dea1'), null, 'a WON stage sets closed_at');
select is((select count(*)::int from public.deal_stage_history where deal_id = '00000000-0000-0000-0000-00000000dea1'), 1, 'exactly one history row');
select results_eq(
  $$select organization_id = current_setting('test.org_x')::uuid, pipeline_id = current_setting('test.pipe_x')::uuid, from_stage_id = current_setting('test.lead_x')::uuid, to_stage_id = current_setting('test.won_x')::uuid, actor_id from public.deal_stage_history where deal_id = '00000000-0000-0000-0000-00000000dea1'$$,
  $$values (true, true, true, true, '00000000-0000-0000-0000-0000000000d4'::uuid)$$,
  'the history row has the right org, pipeline, stages and actor');
select is((select count(*)::int from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000dea1' and action = 'deal.stage_changed'), 1, 'exactly one stage-change audit row');
select is((select count(*)::int from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000dea1' and action = 'deal.created'), 1, 'the insert wrote exactly one deal.created row (CRM-033 trigger)');
select results_eq(
  $$select entity_type, action, actor_id, before_data->>'stageType', after_data->>'stageType', (before_data->>'version')::int, (after_data->>'version')::int, before_data->>'closedAt' is null, after_data->>'closedAt' is not null from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000dea1' and action = 'deal.stage_changed'$$,
  $$values ('deal', 'deal.stage_changed', '00000000-0000-0000-0000-0000000000d4'::uuid, 'OPEN', 'WON', 1, 2, true, true)$$,
  'the audit row records the stage change');
select is((select (before_data ?| array['value', 'description', 'name']) or (after_data ?| array['value', 'description', 'name']) from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000dea1' and action = 'deal.stage_changed'), false, 'the stage-change audit row never contains the amount, description or name (D-053)');
select is((select count(*)::int from public.outbox_events where aggregate_id = '00000000-0000-0000-0000-00000000dea1'), 1, 'exactly one outbox row');
select is((select count(*)::int from public.activities where deal_id = '00000000-0000-0000-0000-00000000dea1'), 1, 'exactly one SYSTEM activity (CRM-026)');
select results_eq(
  $$select type, body is null, actor_id, company_id is null and contact_id is null, metadata->>'kind', metadata->>'fromStageId' = current_setting('test.lead_x'), metadata->>'toStageId' = current_setting('test.won_x'), metadata->>'fromStageName', metadata->>'toStageName' from public.activities where deal_id = '00000000-0000-0000-0000-00000000dea1'$$,
  $$values ('SYSTEM', true, '00000000-0000-0000-0000-0000000000d4'::uuid, true, 'deal.stage_changed', true, true, 'Lead', 'Won')$$,
  'the SYSTEM activity carries the actor, the ids and the snapshotted stage names');
select results_eq(
  $$select event_type, aggregate_type, published_at is null, attempts, payload->>'schemaVersion', payload->>'organizationId' = current_setting('test.org_x'), payload->>'dealId', payload->>'fromStageType', payload->>'toStageType', payload->>'actorId', payload->>'dealVersion' from public.outbox_events where aggregate_id = '00000000-0000-0000-0000-00000000dea1'$$,
  $$values ('deal.stage_changed', 'deal', true, 0, '1', true, '00000000-0000-0000-0000-00000000dea1', 'OPEN', 'WON', '00000000-0000-0000-0000-0000000000d4', '2')$$,
  'the outbox row carries the v1 payload');
select is((select payload ?| array['value', 'description', 'name'] from public.outbox_events where aggregate_id = '00000000-0000-0000-0000-00000000dea1'), false, 'the outbox payload never contains the amount or description');

-- Request correlation (CRM-061, D-102): the caller passes its HTTP request id; the row and the
-- audit metadata carry it, and omitting it (the old 4-argument call shape) stores null.
insert into public.deals (id, organization_id, owner_id, pipeline_id, pipeline_stage_id, name, value, currency) values
  ('00000000-0000-0000-0000-00000000dea5', current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', current_setting('test.pipe_x')::uuid, current_setting('test.lead_x')::uuid, 'Traced deal', 10, 'USD');
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select results_eq(
  $$select out_moved from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea5', current_setting('test.qual_x')::uuid, 1, p_request_id => 'req_pgtap_trace_1', p_traceparent => '00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01')$$,
  $$values (true)$$,
  'a move carrying a request id and traceparent succeeds');
reset role;
select is((select request_id from public.outbox_events where aggregate_id = '00000000-0000-0000-0000-00000000dea5'), 'req_pgtap_trace_1', 'the outbox row stores the request id');
select is((select traceparent from public.outbox_events where aggregate_id = '00000000-0000-0000-0000-00000000dea5'), '00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01', 'the outbox row stores the traceparent');
select is((select metadata->>'requestId' from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000dea5' and action = 'deal.stage_changed'), 'req_pgtap_trace_1', 'the audit row carries the request id in metadata');
select is((select request_id from public.outbox_events where aggregate_id = '00000000-0000-0000-0000-00000000dea1'), null, 'moves without a request id store null');
select throws_ok(
  $$select public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea5', current_setting('test.lead_x')::uuid, 2, p_request_id => 'no spaces allowed!')$$,
  '23514',
  null,
  'a malformed request id violates the check constraint'
);
select throws_ok(
  $$select public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea5', current_setting('test.lead_x')::uuid, 2, p_traceparent => 'not-a-traceparent')$$,
  '23514',
  null,
  'a malformed traceparent violates the check constraint'
);

-- Moving back to an OPEN stage clears closed_at; LOST sets it.
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select lives_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', current_setting('test.qual_x')::uuid, 2)$$, 'a manager moves a rep''s deal back to an OPEN stage');
reset role;
select is((select closed_at from public.deals where id = '00000000-0000-0000-0000-00000000dea1'), null, 'an OPEN stage clears closed_at again');
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select lives_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', current_setting('test.lost_x')::uuid, 3)$$, 'a manager moves the deal to LOST');
reset role;
select isnt((select closed_at from public.deals where id = '00000000-0000-0000-0000-00000000dea1'), null, 'a LOST stage sets closed_at');
select is((select count(*)::int from public.deal_stage_history where deal_id = '00000000-0000-0000-0000-00000000dea1'), 3, 'each move added one history row');
select is((select count(*)::int from public.activities where deal_id = '00000000-0000-0000-0000-00000000dea1' and type = 'SYSTEM'), 3, 'each move added exactly one SYSTEM activity');

-- Same stage: version checked, then a no-op with no rows.
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select results_eq(
  $$select out_moved, out_version from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', current_setting('test.lost_x')::uuid, 4)$$,
  $$values (false, 4)$$,
  'moving to the current stage is a no-op that returns the current version');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', current_setting('test.lost_x')::uuid, 1)$$, 'P0001', 'VERSION_CONFLICT', 'the same stage with a stale version still reports the conflict');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', current_setting('test.lost_x')::uuid, null)$$, 'P0001', 'VERSION_CONFLICT', 'a null expected version is a conflict, even on the current stage');
reset role;
select is((select count(*)::int from public.deal_stage_history where deal_id = '00000000-0000-0000-0000-00000000dea1'), 3, 'the no-op wrote no history row');
select is((select count(*)::int from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000dea1' and action = 'deal.stage_changed'), 3, 'the no-op wrote no stage-change audit row');
select is((select count(*)::int from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000dea1'), 4, 'the no-op wrote no audit row at all (3 moves plus the created row)');
select is((select count(*)::int from public.outbox_events where aggregate_id = '00000000-0000-0000-0000-00000000dea1'), 3, 'the no-op wrote no outbox row');
select is((select count(*)::int from public.activities where deal_id = '00000000-0000-0000-0000-00000000dea1'), 3, 'the no-op wrote no activity');
select is((select version from public.deals where id = '00000000-0000-0000-0000-00000000dea1'), 4, 'the no-op did not bump the version');

-- Refusals write nothing at all.
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea2', current_setting('test.won_x')::uuid, 7)$$, 'P0001', 'VERSION_CONFLICT', 'a stale version is a VERSION_CONFLICT');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea2', '00000000-0000-0000-0000-0000000000f2', 1)$$, 'P0001', 'STAGE_NOT_IN_PIPELINE', 'a stage of another pipeline is STAGE_NOT_IN_PIPELINE');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea2', current_setting('test.lead_y')::uuid, 1)$$, 'P0001', 'STAGE_NOT_IN_PIPELINE', 'a stage of another organization is STAGE_NOT_IN_PIPELINE');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea2', gen_random_uuid(), 1)$$, 'P0001', 'STAGE_NOT_IN_PIPELINE', 'an unknown stage is STAGE_NOT_IN_PIPELINE');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea3', current_setting('test.won_x')::uuid, 2)$$, 'P0001', 'DEAL_ARCHIVED', 'an archived deal is DEAL_ARCHIVED');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, gen_random_uuid(), current_setting('test.won_x')::uuid, 1)$$, 'P0001', 'NOT_FOUND', 'an unknown deal is NOT_FOUND');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea2', current_setting('test.won_x')::uuid, 1)$$, 'P0001', 'NOT_FOUND', 'a non-member gets NOT_FOUND (the org''s existence is not confirmed)');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_y')::uuid, '00000000-0000-0000-0000-00000000dea2', current_setting('test.lead_y')::uuid, 1)$$, 'P0001', 'NOT_FOUND', 'org Y''s owner cannot move an org X deal through their own org id either');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e5');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea2', current_setting('test.won_x')::uuid, 1)$$, 'P0001', 'FORBIDDEN', 'a rep cannot move a manager''s deal');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea1', current_setting('test.won_x')::uuid, 4)$$, 'P0001', 'FORBIDDEN', 'a rep cannot move a colleague''s deal');
reset role;
select is((select count(*)::int from public.deal_stage_history where deal_id = '00000000-0000-0000-0000-00000000dea2'), 0, 'refused moves wrote no history');
select is((select count(*)::int from public.audit_events where entity_id in ('00000000-0000-0000-0000-00000000dea2', '00000000-0000-0000-0000-00000000dea3') and action = 'deal.stage_changed'), 0, 'refused moves wrote no stage-change audit rows');
select is((select count(*)::int from public.activities where deal_id in ('00000000-0000-0000-0000-00000000dea2', '00000000-0000-0000-0000-00000000dea3')), 0, 'refused moves wrote no activities');
select is((select version from public.deals where id = '00000000-0000-0000-0000-00000000dea2'), 1, 'refused moves did not touch the deal');

-- Atomicity under failure: a failure after the deal update (the outbox insert) undoes everything.
create function pg_temp.fail_outbox() returns trigger language plpgsql as $$ begin raise exception 'forced outbox failure'; end $$;
create trigger fail_outbox_insert before insert on public.outbox_events for each row execute function pg_temp.fail_outbox();
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select throws_ok($$select * from public.move_deal_to_stage(current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea4', current_setting('test.won_x')::uuid, 1)$$, 'P0001', 'forced outbox failure', 'a failing outbox insert fails the whole move');
reset role;
drop trigger fail_outbox_insert on public.outbox_events;
select results_eq(
  $$select pipeline_stage_id = current_setting('test.lead_x')::uuid, version, closed_at is null from public.deals where id = '00000000-0000-0000-0000-00000000dea4'$$,
  $$values (true, 1, true)$$,
  'the deal stage, version and closed_at are unchanged after the failure');
select is((select count(*)::int from public.deal_stage_history where deal_id = '00000000-0000-0000-0000-00000000dea4') + (select count(*)::int from public.audit_events where entity_id = '00000000-0000-0000-0000-00000000dea4' and action = 'deal.stage_changed'), 0, 'history and move audit rows are absent after the failure');
select is((select count(*)::int from public.activities where deal_id = '00000000-0000-0000-0000-00000000dea4'), 0, 'no activity is left behind by the failed move (atomic)');

-- Clients cannot write the new tables or the stage directly.
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select throws_ok($$insert into public.deal_stage_history (organization_id, deal_id, pipeline_id, to_stage_id) values (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-00000000dea2', current_setting('test.pipe_x')::uuid, current_setting('test.won_x')::uuid)$$, '42501', 'permission denied for table deal_stage_history', 'clients cannot insert history');
select throws_ok($$update public.deal_stage_history set to_stage_id = to_stage_id$$, '42501', 'permission denied for table deal_stage_history', 'clients cannot update history');
select throws_ok($$delete from public.deal_stage_history$$, '42501', 'permission denied for table deal_stage_history', 'clients cannot delete history');
select throws_ok($$insert into public.audit_events (organization_id, entity_type, entity_id, action) values (current_setting('test.org_x')::uuid, 'deal', gen_random_uuid(), 'x')$$, '42501', 'permission denied for table audit_events', 'clients cannot insert audit rows');
select throws_ok($$update public.audit_events set action = 'x'$$, '42501', 'permission denied for table audit_events', 'clients cannot update audit rows');
select throws_ok($$delete from public.audit_events$$, '42501', 'permission denied for table audit_events', 'clients cannot delete audit rows');
select throws_ok($$select * from public.outbox_events$$, '42501', 'permission denied for table outbox_events', 'clients cannot read the outbox');
select throws_ok($$insert into public.outbox_events (organization_id, aggregate_type, aggregate_id, event_type, payload) values (current_setting('test.org_x')::uuid, 'deal', gen_random_uuid(), 'x', '{}')$$, '42501', 'permission denied for table outbox_events', 'clients cannot write the outbox');
select throws_ok($$update public.deals set pipeline_stage_id = current_setting('test.won_x')::uuid where id = '00000000-0000-0000-0000-00000000dea2'$$, '42501', 'permission denied for table deals', 'clients still cannot update the stage directly (D-052)');

-- Reads: history for members, audit for managers and above, own org only.
select is((select count(*)::int from public.deal_stage_history where deal_id = '00000000-0000-0000-0000-00000000dea1'), 3, 'a manager reads the deal''s history');
select cmp_ok((select count(*)::int from public.audit_events), '>=', 3, 'a manager reads the audit events');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select is((select count(*)::int from public.deal_stage_history where deal_id = '00000000-0000-0000-0000-00000000dea1'), 3, 'a rep reads the history');
select is((select count(*)::int from public.audit_events), 0, 'a rep reads no audit events');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is((select count(*)::int from public.deal_stage_history), 0, 'another organization''s owner sees no history');
select results_eq(
  $$select entity_type, action from public.audit_events$$,
  $$values ('organization'::text, 'organization.created'::text)$$,
  'another organization''s owner sees only their own org creation, nothing of X');
reset role;

select * from finish();
rollback;
