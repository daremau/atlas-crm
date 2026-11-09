begin;
select plan(25);

-- Automations (CRM-048, D-089). Org X: A owner, B admin, M manager, R rep. Org Y: C owner
-- (outsider to X). Rules are OWNER/ADMIN configuration; executions are service-role only.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'auto-a@example.com', now()),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'auto-b@example.com', now()),
  ('00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'auto-m@example.com', now()),
  ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'auto-r@example.com', now()),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'auto-c@example.com', now());

create function pg_temp.act_as(p_user uuid) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.create_organization('Auto Org X', 'auto-org-x');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select public.create_organization('Auto Org Y', 'auto-org-y');
reset role;
select set_config('test.org_x', (select id::text from public.organizations where slug = 'auto-org-x'), true);
select set_config('test.org_y', (select id::text from public.organizations where slug = 'auto-org-y'), true);
insert into public.organization_members (organization_id, user_id, role) values
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000b2', 'ADMIN'),
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000d4', 'MANAGER'),
  (current_setting('test.org_x')::uuid, '00000000-0000-0000-0000-0000000000e5', 'SALES_REP');

-- Structure and privileges
select is(
  (select relrowsecurity from pg_class where oid = 'public.automation_rules'::regclass),
  true,
  'RLS is enabled on automation_rules'
);
select is(
  (select array_agg(cmd::text order by cmd) from pg_policies where tablename = 'automation_rules'),
  array['DELETE', 'INSERT', 'SELECT', 'UPDATE'],
  'rules have one policy per command'
);
select is(
  has_function_privilege('anon', 'private.automation_rule_payloads_valid(jsonb, jsonb)', 'execute'),
  false,
  'anon cannot execute the payload validator'
);
select is(
  has_table_privilege('authenticated', 'public.automation_executions', 'select'),
  false,
  'clients have no access to executions'
);

-- Valid rule as the owner
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
with inserted as (
  insert into public.automation_rules (organization_id, name, conditions, actions)
  values (
    current_setting('test.org_x')::uuid,
    'Manager review',
    '[{"field":"stage","operator":"equals","value":"11111111-1111-4111-8111-111111111111"},
      {"field":"value","operator":"gt","value":"20000"}]'::jsonb,
    '[{"type":"create_task","title":"Review the deal","assignee":"deal_owner","priority":"HIGH","dueInDays":1}]'::jsonb
  )
  returning id
)
select set_config('test.rule_a', id::text, true) from inserted;
select is((select version from public.automation_rules where id = current_setting('test.rule_a')::uuid), 1, 'a new rule starts at version 1');
select is((select created_by from public.automation_rules where id = current_setting('test.rule_a')::uuid), '00000000-0000-0000-0000-0000000000a1'::uuid, 'created_by defaults to the caller');
select is((select enabled from public.automation_rules where id = current_setting('test.rule_a')::uuid), true, 'rules are enabled by default');

-- Owner/Admin may manage; managers and reps cannot see or change anything.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select is((select count(*) from public.automation_rules), 1::bigint, 'an admin sees the rule');
update public.automation_rules set name = 'Manager review v2', enabled = false where id = current_setting('test.rule_a')::uuid;
select is((select version from public.automation_rules where id = current_setting('test.rule_a')::uuid), 2, 'an admin edit bumps the version');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select is((select count(*) from public.automation_rules), 0::bigint, 'a manager cannot see rules');
select throws_ok(
  format($$insert into public.automation_rules (organization_id, name, conditions, actions)
           values (%L, 'Planted', '[{"field":"stage","operator":"equals","value":"11111111-1111-4111-8111-111111111111"}]'::jsonb,
                   '[{"type":"create_task","title":"x"}]'::jsonb)$$, current_setting('test.org_x')),
  '42501',
  null,
  'a manager cannot create a rule'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e5');
select is((select count(*) from public.automation_rules), 0::bigint, 'a sales rep cannot see rules');

-- Outsider
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is((select count(*) from public.automation_rules), 0::bigint, 'an outsider sees no rules');
select throws_ok(
  format($$insert into public.automation_rules (organization_id, name, conditions, actions)
           values (%L, 'Planted', '[{"field":"stage","operator":"equals","value":"11111111-1111-4111-8111-111111111111"}]'::jsonb,
                   '[{"type":"create_task","title":"x"}]'::jsonb)$$, current_setting('test.org_x')),
  '42501',
  null,
  'an outsider cannot create a rule in another organization'
);

-- Invalid payloads are rejected by the database check, not only by Zod.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select throws_ok(
  format($$insert into public.automation_rules (organization_id, name, conditions, actions)
           values (%L, 'Empty conditions', '[]'::jsonb, '[{"type":"create_task","title":"x"}]'::jsonb)$$, current_setting('test.org_x')),
  '23514', null, 'an empty condition list is rejected'
);
select throws_ok(
  format($$insert into public.automation_rules (organization_id, name, conditions, actions)
           values (%L, 'Bad field', '[{"field":"name","operator":"equals","value":"x"}]'::jsonb, '[{"type":"create_task","title":"x"}]'::jsonb)$$, current_setting('test.org_x')),
  '23514', null, 'an unknown condition field is rejected'
);
select throws_ok(
  format($$insert into public.automation_rules (organization_id, name, conditions, actions)
           values (%L, 'Bad money', '[{"field":"value","operator":"gt","value":"1.234"}]'::jsonb, '[{"type":"create_task","title":"x"}]'::jsonb)$$, current_setting('test.org_x')),
  '23514', null, 'a malformed money value is rejected'
);
select throws_ok(
  format($$insert into public.automation_rules (organization_id, name, conditions, actions)
           values (%L, 'Bad action', '[{"field":"stage","operator":"equals","value":"11111111-1111-4111-8111-111111111111"}]'::jsonb, '[{"type":"send_email","title":"x"}]'::jsonb)$$, current_setting('test.org_x')),
  '23514', null, 'an unknown action type is rejected'
);
select throws_ok(
  format($$insert into public.automation_rules (organization_id, name, conditions, actions)
           values (%L, 'Bad priority', '[{"field":"stage","operator":"equals","value":"11111111-1111-4111-8111-111111111111"}]'::jsonb, '[{"type":"create_task","title":"x","priority":"URGENT"}]'::jsonb)$$, current_setting('test.org_x')),
  '23514', null, 'an unknown priority is rejected'
);
select throws_ok(
  format($$insert into public.automation_rules (organization_id, name, conditions, actions)
           values (%L, 'Bad due', '[{"field":"stage","operator":"equals","value":"11111111-1111-4111-8111-111111111111"}]'::jsonb, '[{"type":"create_task","title":"x","dueInDays":400}]'::jsonb)$$, current_setting('test.org_x')),
  '23514', null, 'dueInDays outside 0-365 is rejected'
);

-- Executions are service-role only, unique per (rule, event), and cascade with the rule.
reset role;
insert into public.automation_executions (organization_id, rule_id, event_id)
values (current_setting('test.org_x')::uuid, current_setting('test.rule_a')::uuid, gen_random_uuid());
select is(
  (select status from public.automation_executions where rule_id = current_setting('test.rule_a')::uuid),
  'PENDING',
  'an execution starts PENDING'
);
select throws_ok(
  format($$insert into public.automation_executions (organization_id, rule_id, event_id)
           values (%L, %L, (select event_id from public.automation_executions limit 1))$$,
    current_setting('test.org_x'), current_setting('test.rule_a')),
  '23505',
  null,
  'a duplicate (rule, event) execution is refused'
);
select throws_ok(
  format($$insert into public.automation_executions (organization_id, rule_id, event_id)
           values (%L, %L, gen_random_uuid())$$,
    current_setting('test.org_y'), current_setting('test.rule_a')),
  '23503',
  null,
  'an execution cannot point at another organization''s rule'
);

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select throws_ok(
  $$select * from public.automation_executions limit 1$$,
  '42501',
  null,
  'clients cannot read executions'
);
delete from public.automation_rules where id = current_setting('test.rule_a')::uuid;
reset role;
select is(
  (select count(*) from public.automation_executions),
  0::bigint,
  'deleting a rule cascades its executions'
);

select * from finish();
rollback;
