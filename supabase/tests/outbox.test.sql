begin;
select plan(11);

-- CRM-035 (D-077): the dispatcher's claim function, backoff math and grants. Fixtures run as the
-- table owner; caller-behavior tests switch role explicitly.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Org X', 'org-x-outbox');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'org-x-outbox'), true);

-- Three unpublished rows with staggered creation: two due, one far-future.
insert into public.outbox_events (id, organization_id, aggregate_type, aggregate_id, event_type, payload, created_at) values
  ('00000000-0000-0000-0000-000000000001', current_setting('test.org_x')::uuid, 'deal', gen_random_uuid(), 'deal.stage_changed', '{}', now() - interval '3 seconds'),
  ('00000000-0000-0000-0000-000000000002', current_setting('test.org_x')::uuid, 'deal', gen_random_uuid(), 'deal.stage_changed', '{}', now() - interval '2 seconds'),
  ('00000000-0000-0000-0000-000000000003', current_setting('test.org_x')::uuid, 'deal', gen_random_uuid(), 'deal.stage_changed', '{}', now() - interval '1 second');
update public.outbox_events set next_attempt_at = now() + interval '1 hour' where id = '00000000-0000-0000-0000-000000000003';

-- Only service_role executes the claim and fail functions.
select is(has_function_privilege('anon', 'public.claim_outbox_events(integer)', 'execute'), false, 'anon cannot execute claim_outbox_events');
select is(has_function_privilege('authenticated', 'public.claim_outbox_events(integer)', 'execute'), false, 'authenticated cannot execute claim_outbox_events');
select is(has_function_privilege('anon', 'public.fail_outbox_event(uuid, text)', 'execute'), false, 'anon cannot execute fail_outbox_event');
select is(has_function_privilege('authenticated', 'public.fail_outbox_event(uuid, text)', 'execute'), false, 'authenticated cannot execute fail_outbox_event');

-- Claim: due rows oldest-first, future rows excluded.
select results_eq(
  $$select id from public.claim_outbox_events(10)$$,
  $$values ('00000000-0000-0000-0000-000000000001'::uuid), ('00000000-0000-0000-0000-000000000002'::uuid)$$,
  'claim returns due rows oldest first and skips the future one');
select is((select count(*)::int from public.claim_outbox_events(1)), 1, 'the limit is honored');
-- The limit is clamped (CRM-068): non-positive floors to 1, huge values cap at 1000.
select is((select count(*)::int from public.claim_outbox_events(0)), 1, 'a zero limit still claims one row');
select is((select count(*)::int from public.claim_outbox_events(2000)), 2, 'a huge limit claims every due row without error');

-- Failure accounting: counter, error, backoff, then death at 10 attempts.
select public.fail_outbox_event('00000000-0000-0000-0000-000000000001', 'boom');
select results_eq(
  $$select attempts, last_error, next_attempt_at > now(), next_attempt_at <= now() + interval '1 minute', failed_at is null from public.outbox_events where id = '00000000-0000-0000-0000-000000000001'$$,
  $$values (1, 'boom'::text, true, true, true)$$,
  'one failure records the attempt, the error and a near-future retry');
update public.outbox_events set attempts = 9 where id = '00000000-0000-0000-0000-000000000002';
select public.fail_outbox_event('00000000-0000-0000-0000-000000000002', 'boom');
select results_eq(
  $$select attempts, failed_at is not null from public.outbox_events where id = '00000000-0000-0000-0000-000000000002'$$,
  $$values (10, true)$$,
  'the tenth failure marks the row dead');
select is((select count(*)::int from public.claim_outbox_events(10) where id = '00000000-0000-0000-0000-000000000002'), 0, 'dead rows are never claimed');

select * from finish();
rollback;
